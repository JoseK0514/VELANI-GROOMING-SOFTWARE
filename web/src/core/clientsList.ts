import type { Membership } from "./account";
import type { ClientRow } from "./clients";
import { phoneDigits } from "./clientsForms";
import { type Failure, failureOf } from "./failure";
import { Model } from "./model";
import type { StaffMember } from "./salon";
import type { Session } from "./session";

/** The names with one first letter. */
export interface LetterSection {
  letter: string;
  rows: ClientRow[];
}

/** The letter a name is filed under: "Ángel" is under A. A name that starts with anything else goes under "#". */
export function letterOf(name: string): string {
  const first = name.trim().normalize("NFD").charAt(0).toUpperCase();
  return first >= "A" && first <= "Z" ? first : "#";
}

export interface ListStart {
  search?: string;
  rows?: ClientRow[];
  failure?: Failure;
}

/** The Clients tab: everyone from A to Z, or whoever matches the search. The server searches and pages. */
export class ClientListModel extends Model {
  search: string;
  /** Undefined until the first answer. */
  rows: ClientRow[] | undefined;
  /** Why the latest read failed. */
  failure: Failure | undefined;
  isLoading = false;
  isLoadingMore = false;
  /** The search the rows answer. */
  shownSearch: string;
  private next: string | undefined;
  /** Counts the reads, so an answer to an older search is not shown over a newer one. */
  private latest = 0;

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    start: ListStart = {},
  ) {
    super();
    this.search = start.search ?? "";
    this.shownSearch = this.search.trim();
    this.rows = start.rows;
    this.failure = start.failure;
  }

  setSearch(text: string): void {
    this.search = text;
    this.changed();
  }

  /**
   * Reads what is in the search field from its first page. The rows that
   * answer the same search are read again to the end of what is on screen, so
   * a person who comes back to the list finds it where they left it.
   */
  async load(): Promise<void> {
    const search = this.search.trim();
    const mine = (this.latest += 1);
    this.isLoading = true;
    this.isLoadingMore = false;
    this.changed();
    try {
      const { clients } = this.session.desk;
      const { businessId } = this.salon;
      const shown = search === this.shownSearch ? (this.rows?.length ?? 0) : 0;
      let page = await clients.clients(search, undefined, businessId);
      const rows = [...page.items];
      while (mine === this.latest && page.next !== undefined && rows.length < shown) {
        page = await clients.clients(search, page.next, businessId);
        const known = new Set(rows.map((row) => row.id));
        rows.push(...page.items.filter((row) => !known.has(row.id)));
      }
      if (mine !== this.latest) return;
      this.rows = rows;
      this.next = page.next;
      this.shownSearch = search;
      this.failure = undefined;
    } catch (error) {
      if (mine !== this.latest) return;
      this.fell(error);
    }
    this.isLoading = false;
    this.changed();
  }

  get hasMore(): boolean {
    return this.next !== undefined;
  }

  /** Reads the page after the last one on screen. */
  async loadMore(): Promise<void> {
    if (this.next === undefined || this.isLoading || this.isLoadingMore) return;
    const mine = this.latest;
    this.isLoadingMore = true;
    this.changed();
    try {
      const page = await this.session.desk.clients.clients(this.shownSearch, this.next, this.salon.businessId);
      if (mine !== this.latest) return;
      const known = new Set(this.rows?.map((row) => row.id));
      this.rows = [...(this.rows ?? []), ...page.items.filter((row) => !known.has(row.id))];
      this.next = page.next;
      this.failure = undefined;
    } catch (error) {
      if (mine !== this.latest) return;
      this.fell(error);
    }
    this.isLoadingMore = false;
    this.changed();
  }

  private fell(error: unknown): void {
    const failure = failureOf(error);
    if (failure.kind === "signedOut") this.session.expire();
    else this.failure = failure;
  }

  /** The rows under their letters. */
  get sections(): LetterSection[] {
    const letters = new Map<string, ClientRow[]>();
    for (const row of this.rows ?? []) {
      const letter = letterOf(row.name);
      letters.set(letter, [...(letters.get(letter) ?? []), row]);
    }
    const place = (letter: string) => (letter === "#" ? "~" : letter);
    return [...letters.entries()].map(([letter, rows]) => ({ letter, rows })).sort((a, b) => (place(a.letter) < place(b.letter) ? -1 : 1));
  }
}

/** Owners and front desk keep the clients. A groomer reads the ones whose pets they groom. */
export const isOffice = (salon: Membership): boolean => salon.roles.owner || salon.roles.frontDesk;

/** The salon's clock and its people, read once for every client and pet that is opened. */
export class SalonFacts {
  zone: string | undefined;
  staff: StaffMember[] = [];
  private reading: Promise<void> | undefined;

  constructor(
    private readonly session: Session,
    private readonly salon: Membership,
    zone?: string,
    staff: StaffMember[] = [],
  ) {
    this.zone = zone;
    this.staff = staff;
  }

  /** Throws when the salon cannot be read. The next call asks again. */
  read(): Promise<void> {
    if (this.zone !== undefined) return Promise.resolve();
    this.reading ??= (async () => {
      const locations = await this.session.salon.locations(this.salon.businessId);
      this.staff = await this.session.salon.staff(this.salon.businessId);
      this.zone = locations[0]?.timeZone ?? "America/Puerto_Rico";
    })().finally(() => {
      this.reading = undefined;
    });
    return this.reading;
  }

  nameOf(memberId: string): string | undefined {
    return this.staff.find((member) => member.id === memberId)?.name;
  }
}

/** The clients who already have this phone number, as the server's search finds them. */
export async function samePhone(session: Session, businessId: string, phone: string): Promise<ClientRow[]> {
  return (await session.desk.clients.clients(phoneDigits(phone), undefined, businessId)).items;
}
