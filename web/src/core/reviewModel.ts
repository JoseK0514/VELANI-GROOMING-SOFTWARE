import type { Membership } from "./account";
import { ClientsSender } from "./clientsSend";
import { isClientsOvertaken } from "./clientsWords";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import { Model } from "./model";
import type { FlaggedChange } from "./review";
import type { DayVisit, VisitDetail } from "./salon";
import type { Session } from "./session";

/** A change with what a person needs to understand it. */
export interface ReviewEntry {
  change: FlaggedChange;
  /** Who took the step. Missing once they have left the salon. */
  by?: string;
  /** The visit as it stands now. Missing when it could not be found. */
  detail?: VisitDetail;
}

export interface ReviewDay {
  /** The salon's date, such as "2026-12-24". */
  date: string;
  entries: ReviewEntry[];
}

/** Each entry brings its visit, so a page stays small. */
const pageSize = 20;
const countedAtMost = 100;

/**
 * The steps that were not applied and wait for the owner or the front desk.
 *
 * An entry leaves the list once the server confirms that it was reviewed,
 * and the visit it was about stays as it is.
 */
export class ReviewModel extends Model {
  entries: ReviewEntry[] | undefined;
  failure: Failure | undefined;
  /** An older page that could not be read. */
  moreFailure: Failure | undefined;
  isLoading = false;
  isLoadingMore = false;
  zone = "UTC";
  staff: { id: string; name: string; isGroomer: boolean }[] = [];
  /** How many wait, for the row in More. The server is asked for a hundred at most. */
  waiting: { count: number; hasMore: boolean } | undefined;
  /** The last count did not work, so how many wait is not known. That is not the same as none. */
  countFailure: Failure | undefined;
  readonly sender: ClientsSender;

  private next: string | undefined;
  private reads = 0;
  private counts = 0;

  constructor(
    readonly session: Session,
    readonly salon: Membership,
    readonly now: () => Date = () => new Date(),
    /** For scenes: why the last review was not saved. */
    trouble?: Failure,
  ) {
    super();
    this.sender = new ClientsSender(session, now, () => this.changed());
    this.sender.trouble = trouble && { work: "reviewing", failure: trouble };
  }

  get hasMore(): boolean {
    return this.next !== undefined;
  }

  /** The entries by the day of the step, in the order the server gave them. */
  get days(): ReviewDay[] {
    const days = new Map<string, ReviewEntry[]>();
    for (const entry of this.entries ?? []) {
      const date = serviceDate(entry.change.at, this.zone);
      days.set(date, [...(days.get(date) ?? []), entry]);
    }
    return [...days].map(([date, entries]) => ({ date, entries }));
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  /** Counts the ones that wait, now and each time the person comes back. */
  async count(): Promise<void> {
    this.counts += 1;
    const mine = this.counts;
    try {
      const page = await this.session.desk.review.waiting(this.salon.businessId, countedAtMost);
      if (mine !== this.counts) return;
      this.countFailure = undefined;
      this.waiting = { count: page.items.length, hasMore: page.next !== undefined };
    } catch (error) {
      if (mine !== this.counts) return;
      // The row says that it has to be checked, and the page it opens says what is wrong.
      this.countFailure = this.failed(error);
      this.waiting = undefined;
    }
    this.changed();
  }

  async load(): Promise<void> {
    this.reads += 1;
    const mine = this.reads;
    this.isLoading = true;
    this.changed();
    try {
      const { session, salon } = this;
      const [page, staff, locations] = await Promise.all([
        session.desk.review.waiting(salon.businessId, pageSize),
        session.salon.staff(salon.businessId),
        session.salon.locations(salon.businessId),
      ]);
      const entries = await this.entriesOf(page.items, staff);
      if (mine !== this.reads) return;
      this.staff = staff;
      this.zone = locations[0]?.timeZone ?? this.zone;
      this.entries = entries;
      this.next = page.next;
      this.failure = undefined;
      this.moreFailure = undefined;
    } catch (error) {
      if (mine !== this.reads) return;
      this.failure = this.failed(error);
    }
    this.isLoading = false;
    this.changed();
  }

  async loadMore(): Promise<void> {
    const from = this.next;
    if (!from || this.isLoadingMore) return;
    const mine = this.reads;
    this.isLoadingMore = true;
    this.moreFailure = undefined;
    this.changed();
    try {
      const page = await this.session.desk.review.waiting(this.salon.businessId, pageSize, from);
      const older = await this.entriesOf(page.items, this.staff);
      if (mine === this.reads) {
        this.entries = [...(this.entries ?? []), ...older];
        this.next = page.next;
      }
    } catch (error) {
      if (mine === this.reads) this.moreFailure = this.failed(error);
    }
    this.isLoadingMore = false;
    this.changed();
  }

  /** The visits say why each step was not applied. One that is gone leaves its entry to say so in general. */
  private async entriesOf(changes: FlaggedChange[], staff: ReviewModel["staff"]): Promise<ReviewEntry[]> {
    const ids = [...new Set(changes.flatMap((change) => change.visitId ?? []))];
    const read = async (id: string): Promise<[string, VisitDetail | undefined]> => {
      try {
        return [id, await this.session.salon.visit(id, this.salon.businessId)];
      } catch (error) {
        if (failureOf(error).kind === "notFound") return [id, undefined];
        throw error;
      }
    };
    const visits = new Map(await Promise.all(ids.map(read)));
    return changes.map((change) => ({
      change,
      by: staff.find((member) => member.id === change.memberId)?.name,
      detail: change.visitId ? visits.get(change.visitId) : undefined,
    }));
  }

  private failed(error: unknown): Failure {
    const failure = failureOf(error);
    if (failure.kind === "signedOut") this.session.expire();
    return failure;
  }

  /** The visit moved on while it was open beside the list. */
  took(visit: DayVisit): void {
    this.entries = this.entries?.map((entry) => (entry.detail?.visit.id === visit.id ? { ...entry, detail: { ...entry.detail, visit } } : entry));
    this.changed();
  }

  // ── Reviewing ─────────────────────────────────────────────────────────────

  /** True once the server has confirmed it. The entry stays until `leave`, so what was saved can be read first. */
  async finish(changeId: string, note: string): Promise<boolean> {
    const written = note.trim() || undefined;
    const sent = await this.sender.send("reviewing", { changeId, note: written }, (attempt) =>
      this.session.desk.review.finish(changeId, written, this.salon.businessId, attempt),
    );
    return typeof sent === "object";
  }

  /** A form about a change was closed. */
  settle(): void {
    const { trouble } = this.sender;
    this.sender.trouble = undefined;
    this.changed();
    // It is no longer waiting, so the list here is old.
    if (trouble && isClientsOvertaken(trouble)) void this.load();
  }

  leave(changeId: string): void {
    this.entries = this.entries?.filter((entry) => entry.change.id !== changeId);
    this.changed();
    // What was on the screen is done, and more is waiting.
    if (this.entries?.length === 0 && this.hasMore) void this.load();
  }
}
