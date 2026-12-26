import type { Membership } from "./account";
import { IdentityGate, NotConfirmed } from "./accountErrands";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import type { Attempt } from "./salon";
import type { Session } from "./session";
import { type ComingVisits, holderOf, type SetupBook, type SetupChange, type SetupLocation, type TeamMember } from "./setup";
import { type SetupProgress, setupProgress, type SetupStep } from "./setupProgress";

/** What is on its way to the server. */
export type SetupWork =
  | "salon"
  | "hours"
  | "arrival"
  | "service"
  | "serviceRetired"
  | "serviceBack"
  | "charge"
  | "chargeRetired"
  | "chargeBack"
  | "agreement"
  | "agreementRetired"
  | "agreementBack"
  | "rules"
  | "invite"
  /** Emailing the invitation, the first time or again. */
  | "invitation"
  | "groomer"
  | "roles"
  | "shifts"
  | "performs"
  | "pay"
  | "timeOff"
  | "timeOffEnded"
  | "removal";

/** The step of a new salon that a save can finish. */
function stepOf(work: SetupWork): SetupStep | undefined {
  switch (work) {
    case "hours":
    case "arrival":
      return "hours";
    case "service":
    case "serviceBack":
      return "services";
    case "groomer":
    case "shifts":
    case "performs":
    case "invite":
      return "team";
    default:
      return undefined;
  }
}

/** How a save ended, for the dialog that asked for it. */
export type SetupOutcome =
  /** The server confirmed all of it. */
  | "saved"
  /** Not all of it was confirmed. The reason is in `trouble`, and the rest can be sent again. */
  | "notSaved"
  /** Someone else changed the same thing first. The screen shows what the salon has now. */
  | "overtaken";

export interface SetupTrouble {
  work: SetupWork;
  /** Why, unless coming visits stand in the way. */
  failure: Failure | undefined;
  /** Some of what was sent is saved. The rest is not. */
  isPartly: boolean;
  /** Visits that keep a person from being removed. */
  visits?: ComingVisits;
}

/** Why a save stopped. Closing "Confirm it is you" halfway leaves the rest unsaved for that reason. */
const reasonOf = (error: unknown): Failure => (error instanceof NotConfirmed ? { kind: "account", reason: "identityNeeded" } : failureOf(error));

/** What the server confirmed last, for the screen to say so. */
export interface SetupSaved {
  work: SetupWork;
  /** Who or what it was about, such as a service's name. */
  about: string;
  /** This was the last thing the salon needed before its first booking. */
  opensBookings: boolean;
  /** Raised on each save, so saving the same thing twice says so twice. */
  count: number;
}

export interface SetupStart {
  book?: SetupBook;
  failure?: Failure;
  working?: SetupWork;
  about?: string;
  trouble?: SetupTrouble;
  saved?: SetupSaved;
  now?: () => Date;
}

/**
 * Everything the salon has set up, read whole and changed one save at a time.
 *
 * One save can take several requests, such as a person's role, shifts and
 * services. They go one after another. When one fails, the ones before it
 * stay saved, the screen says so, and saving again sends only what is
 * missing. A request that got no answer is sent again as the same try, so the
 * server applies it once.
 */
export class SetupModel extends Model {
  book: SetupBook | undefined;
  failure: Failure | undefined;
  isLoading = false;
  /** Asks who it is when a change is about an owner. */
  readonly gate: IdentityGate;
  private running: SetupWork | undefined;
  /** Who or what the latest save is about, such as a service's name. */
  about = "";
  trouble: SetupTrouble | undefined;
  saved: SetupSaved | undefined;

  private readonly now: () => Date;
  /** The tries that may have reached the server, by what they said. */
  private unsent = new Map<string, Attempt>();

  constructor(
    private readonly session: Session,
    private readonly given: Membership,
    start: SetupStart = {},
  ) {
    super();
    this.book = start.book;
    this.failure = start.failure;
    this.running = start.working;
    this.gate = new IdentityGate(session);
    this.gate.subscribe(() => this.changed());
    this.about = start.about ?? "";
    this.trouble = start.trouble;
    this.saved = start.saved;
    this.now = start.now ?? (() => new Date());
  }

  /** The person's place in the salon as it stands now. An owner can change their own roles here. */
  get salon(): Membership {
    return this.session.person?.salons.find((salon) => salon.businessId === this.given.businessId) ?? this.given;
  }

  /** What is on its way to the server. Nothing is while the person is asked who they are. */
  get working(): SetupWork | undefined {
    return this.gate.isOpen ? undefined : this.running;
  }

  /** Only an owner changes what the salon has set up, and only with their own sign-in. */
  get canEdit(): boolean {
    return this.salon.roles.owner && !this.isByPin;
  }

  /** An owner a PIN let in reads the setup. The page says why nothing on it opens, and offers their own sign-in. */
  get needsOwnSignIn(): boolean {
    return this.salon.roles.owner && this.isByPin;
  }

  private get isByPin(): boolean {
    return this.session.person?.session.isStaff === true;
  }

  /** Ends the session the PIN opened, and opens the sign-in with an email. */
  signInWithOwnEmail(): Promise<void> {
    return this.session.signInWithOwnEmail();
  }

  /** Owners and front desk keep everyone's days off. */
  get canPlanDaysOff(): boolean {
    return this.salon.roles.owner || this.salon.roles.frontDesk;
  }

  /** The locations in use. Archived ones stay out of the way. */
  get locations(): SetupLocation[] {
    return this.book?.locations.filter((location) => !location.isArchived) ?? [];
  }

  get team(): TeamMember[] {
    return this.book?.members.filter((member) => member.status !== "removed") ?? [];
  }

  get me(): TeamMember | undefined {
    return this.book?.members.find((member) => member.id === this.salon.memberId);
  }

  /** Whether what a form is about is still in the salon. */
  has(form: { kind: string; id?: string; memberId?: string }): boolean {
    if (!this.book) return false;
    if (form.memberId !== undefined) return this.book.members.some((one) => one.id === form.memberId);
    if (form.id === undefined) return true;
    const list = form.kind === "service" ? this.book.services : form.kind === "charge" ? this.book.charges : this.book.agreements;
    return list.some((one) => one.id === form.id);
  }

  /** How far a new salon is. Only for an owner, because nobody else can take the steps. */
  get progress(): SetupProgress | undefined {
    return this.book && this.canEdit ? setupProgress(this.book) : undefined;
  }

  /** True while Today still shows the steps to someone who has seen them unfinished. */
  private showsSteps = false;

  /** The steps on Today: while one is missing, and once more when the last one is done. */
  get steps(): SetupProgress | undefined {
    const progress = this.progress;
    return progress && (!progress.isDone || this.showsSteps) ? progress : undefined;
  }

  /** Today shows the steps now, so it will also show the last one done. */
  sawSteps(): void {
    if (this.progress?.isDone === false) this.showsSteps = true;
  }

  /** The person has seen every step done, and Today no longer needs them. */
  closeSteps(): void {
    if (!this.showsSteps || !this.progress?.isDone) return;
    this.showsSteps = false;
    this.changed();
  }

  /** True when only the step that is being saved is missing, so its last words are known from the start. */
  get mayOpenBookings(): boolean {
    const missing = this.missingAtStart;
    return this.working !== undefined && missing.length === 1 && missing[0] === stepOf(this.working);
  }
  private missingAtStart: SetupStep[] = [];

  /** The salon's own clock. */
  get zone(): string {
    return this.locations[0]?.timeZone ?? "UTC";
  }

  /** Today at the salon, as the server writes days. */
  get today(): string {
    return serviceDate(this.now(), this.zone);
  }

  async load(): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;
    this.changed();
    await this.read();
    this.isLoading = false;
    this.changed();
  }

  /** @param about Who or what it is about, for the words once it is saved. */
  async save(changes: SetupChange[], work: SetupWork, about = ""): Promise<SetupOutcome> {
    // A second press while the first is on its way does nothing.
    if (this.running !== undefined) return "notSaved";
    this.begin(work, about);
    const wasReady = this.progress?.isDone;
    let confirmed = 0;
    // Each step raises the version of the location or person it changed, and the next one names that version.
    const versions = new Map<string, number>();
    try {
      for (const planned of changes) {
        const holder = holderOf(planned);
        const version = holder === undefined ? undefined : versions.get(holder);
        const change = version !== undefined && "version" in planned ? { ...planned, version } : planned;
        const attempt = this.attempt(JSON.stringify(change));
        const after = await this.gate.run(() => this.session.desk.setup.apply(change, this.given.businessId, attempt));
        if (holder !== undefined && after !== undefined) versions.set(holder, after);
        confirmed += 1;
      }
      this.unsent.clear();
      await this.read();
      await this.refreshPerson(changes);
      // The one save that makes a new salon bookable says so.
      this.confirm(work, wasReady === false && this.progress?.isDone === true);
      return "saved";
    } catch (error) {
      // The email goes out last. When only it fails, the person is invited all the same.
      const isEmail = changes[confirmed]?.kind === "invitation";
      if (error instanceof NotConfirmed && confirmed === 0) return "notSaved";
      return await this.stopped(reasonOf(error), isEmail ? "invitation" : work, confirmed > 0);
    } finally {
      this.running = undefined;
      this.changed();
    }
  }

  /** Takes a person off the team, unless visits still name them. */
  async remove(member: TeamMember): Promise<SetupOutcome> {
    if (this.running !== undefined) return "notSaved";
    this.begin("removal", member.name);
    try {
      const attempt = this.attempt(`remove ${member.id}`);
      const visits = await this.gate.run(() => this.session.desk.setup.remove(member.id, this.given.businessId, attempt));
      this.unsent.clear();
      if (visits) {
        this.trouble = { work: "removal", failure: undefined, isPartly: false, visits };
        return "notSaved";
      }
      await this.read();
      this.confirm("removal", false);
      return "saved";
    } catch (error) {
      if (error instanceof NotConfirmed) return "notSaved";
      return await this.stopped(failureOf(error), "removal", false);
    } finally {
      this.running = undefined;
      this.changed();
    }
  }

  /** Forgets how the last save ended, once the person has moved on. */
  settle(): void {
    if (!this.saved && !this.trouble) return;
    this.saved = undefined;
    this.trouble = undefined;
    this.changed();
  }

  private begin(work: SetupWork, about: string): void {
    this.running = work;
    // A groomer who only waits for a service is ready with it.
    this.missingAtStart = this.progress?.gaps.filter((one) => one.gap !== undefined && one.gap !== "waitsForServices").map((one) => one.step) ?? [];
    this.about = about;
    this.trouble = undefined;
    this.saved = undefined;
    this.changed();
  }

  private confirmations = 0;
  private confirm(work: SetupWork, opensBookings: boolean): void {
    this.confirmations += 1;
    this.saved = { work, about: this.about, opensBookings, count: this.confirmations };
  }

  private attempt(written: string): Attempt {
    const attempt = this.unsent.get(written) ?? { key: newId(), at: this.now() };
    this.unsent.set(written, attempt);
    return attempt;
  }

  private async stopped(answer: Failure, work: SetupWork, isPartly: boolean): Promise<SetupOutcome> {
    // The server refuses to email someone who joined or was removed since.
    const failure: Failure = work === "invitation" && answer.kind === "invalid" ? { kind: "conflict" } : answer;
    switch (failure.kind) {
      case "signedOut":
        this.session.expire();
        return "notSaved";
      case "conflict":
      case "notFound":
        this.unsent.clear();
        this.trouble = { work, failure, isPartly };
        await this.read();
        return "overtaken";
      default:
        this.trouble = { work, failure, isPartly };
        // What was saved shows as saved, and saving again leaves it out.
        if (isPartly) await this.read();
        return "notSaved";
    }
  }

  private reads = 0;
  private async read(): Promise<void> {
    // An answer that a later read has overtaken would show what a save just changed.
    this.reads += 1;
    const mine = this.reads;
    try {
      const book = await this.session.desk.setup.book(this.given.businessId, (zone) => serviceDate(this.now(), zone));
      if (mine !== this.reads) return;
      this.book = book;
      this.failure = undefined;
    } catch (error) {
      if (mine !== this.reads) return;
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else this.failure = failure;
    }
  }

  /** The rest of the app knows the salon's name and the person's roles from the account, so it is read again when they changed. */
  private async refreshPerson(changes: SetupChange[]): Promise<void> {
    const isOurs = changes.some((change) => change.kind === "salon" || (change.kind === "member" && change.member.id === this.given.memberId));
    if (!isOurs) return;
    try {
      this.session.update(await this.session.account.me());
    } catch {
      // The save itself is confirmed. The name and roles follow when the app next starts.
    }
  }
}

const models = new WeakMap<Session, Map<string, SetupModel>>();

/** The one model of a salon's setup in a session, so Today and More show the same and nothing is read twice. */
export function setupOf(session: Session, salon: Membership, start?: SetupStart): SetupModel {
  const byPlace = models.get(session) ?? new Map<string, SetupModel>();
  models.set(session, byPlace);
  // Someone else who signs in later starts from nothing.
  const key = `${session.person?.id} ${salon.businessId}`;
  const model = byPlace.get(key) ?? new SetupModel(session, salon, start);
  byPlace.set(key, model);
  return model;
}

/** Lets go of every salon read in this session, when the person who read them leaves. */
export function forgetSetups(session: Session): void {
  models.delete(session);
}
