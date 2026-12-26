import type { Membership } from "./account";
import { priceFor } from "./booking";
import { type Failure, failureOf, mayBeSaved } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import { PaymentsModel, type PaymentsStart } from "./paymentsModel";
import { PriceDraft } from "./priceDraft";
import type {
  AcceptedPrice,
  Attempt,
  BookedService,
  DayVisit,
  ServiceOutcome,
  Surcharge,
  VisitChange,
  VisitDetail,
  VisitStatus,
} from "./salon";
import type { Session } from "./session";
import { Unfinished } from "./unfinished";

/** A step as this device keeps it until the server confirms it. */
export interface KeptStep {
  work: Work;
  /** What was sent, word for word. */
  step: string;
  attempt: { key: string; at: string };
  /** How the visit stood when it was sent. */
  statusThen?: VisitStatus;
  acceptedThen: boolean;
  totalThen?: number;
  eventsThen?: string[];
}
type Unsent = Omit<KeptStep, "attempt"> & { attempt: Attempt };

/** Where a visit stands after each step that moves it. */
const endOf: Record<Exclude<Work, "savingPrice" | "loweringPrice">, VisitStatus> = {
  checkingIn: "checked_in",
  undoingCheckIn: "scheduled",
  starting: "in_progress",
  markingReady: "ready",
  returning: "in_progress",
};
const isPriceWork = (work: Work): work is "savingPrice" | "loweringPrice" => work === "savingPrice" || work === "loweringPrice";

/** Whether the visit shows this very try: the price under its key, or a new entry in the history by this person or at its time. */
function wasSaved({ work, attempt, eventsThen }: Unsent, fresh: VisitDetail, me: string): boolean {
  if (isPriceWork(work)) return fresh.acceptance?.id.toLowerCase() === attempt.key.toLowerCase();
  const before = new Set(eventsThen);
  return fresh.events.some(
    (event) =>
      event.status === endOf[work] &&
      (event.at.getTime() === attempt.at.getTime() || (eventsThen !== undefined && !before.has(event.id) && event.actorId === me)),
  );
}

/** What is on its way to the server. */
export type Work = "checkingIn" | "undoingCheckIn" | "savingPrice" | "loweringPrice" | "starting" | "markingReady" | "returning";

/** How a step ended, for the dialog that asked for it. */
export type Outcome =
  /** The server confirmed it. */
  | "saved"
  /** Not saved, or not confirmed. `trouble` says which and why, and the same step can be sent again. */
  | "notSaved"
  /** The visit is no longer where the step started from. The screen shows where it stands. */
  | "overtaken";

/** A step that did not go through. */
export interface Trouble {
  work: Work;
  failure: Failure;
  /** The day the appointment is for, when that is why the pet was not checked in. */
  day?: Date;
  /** What reading the visit afterwards said about a step that got no answer. */
  checked?: "notThere" | "notRead";
}

/** True while nobody knows whether the server saved it. */
export const isUnconfirmed = (trouble: Trouble): boolean => mayBeSaved(trouble.failure) && trouble.checked !== "notThere";

export type MainStep =
  | "checkIn"
  | "confirmPrice"
  | "start"
  /** An owner starts while something required is missing, and says why. */
  | "startAnyway"
  | "markReady";

type Step = { kind: "change"; change: VisitChange } | { kind: "price"; price: AcceptedPrice };

export interface VisitStart {
  known?: DayVisit;
  detail?: VisitDetail;
  failure?: Failure;
  working?: Work;
  done?: Work;
  trouble?: Trouble;
  isChecking?: boolean;
  surcharges?: Surcharge[];
  offers?: BookedService[];
  /** A price already filled in when its dialog opens. */
  price?: PriceDraft;
  payments?: PaymentsStart;
  now?: () => Date;
  /** Tells Today that the visit moved, so its list is right at once. */
  onChange?: (visit: DayVisit) => void;
}

/**
 * One visit: read in full when it opens, then moved step by step.
 *
 * It opens with what the row on Today already knew, so the pet's name and
 * status are there at once and the rest follows.
 *
 * A step changes the screen only after the server confirms it. Until then
 * the screen says what is being saved. A step the server refused was not
 * saved, and one whose answer was lost is not confirmed: the person checks the
 * visit, or sends the same try again, which the server applies once however
 * often it arrives.
 */
export class VisitModel extends Model {
  visit: DayVisit | undefined;
  detail: VisitDetail | undefined;
  failure: Failure | undefined;
  isLoading = false;
  working: Work | undefined;
  /** What the server just confirmed, for as long as the screen says so. */
  done: Work | undefined;
  trouble: Trouble | undefined;
  /** The salon's extra charges. Undefined until they are read. */
  surcharges: Surcharge[] | undefined;
  surchargesFailure: Failure | undefined;
  /** What this pet can have now, in the salon's order. Undefined until someone changes the services. */
  offers: BookedService[] | undefined;
  offersFailure: Failure | undefined;
  readonly startingPrice: PriceDraft | undefined;
  /** How many steps the server has confirmed from this screen. */
  saves = 0;
  /** The money on this visit, and handing the pet over. */
  readonly payments: PaymentsModel;
  /** How many times a step, or another part of the screen, brought a newer visit. */
  private taken = 0;
  /** Goes up when a step leaves and when it ends, so that a read knows whether it began after one. */
  private sends = 0;
  private running: Promise<void> | undefined;

  readonly now: () => Date;
  private readonly onChange: (visit: DayVisit) => void;
  /** The last try that did not go through, kept to send again as it was. */
  private unsent: Unsent | undefined;
  /** The price as it is being agreed. It outlives its dialog. */
  private draft: PriceDraft | undefined;
  /** The same things on this device, for when the visit or the app is closed before they end. */
  private readonly unfinished: Unfinished | undefined;
  /** The visit is being read to see whether a step was saved. */
  isChecking = false;

  constructor(
    readonly session: Session,
    readonly salon: Membership,
    readonly visitId: string,
    start: VisitStart = {},
  ) {
    super();
    this.visit = start.detail?.visit ?? start.known;
    this.detail = start.detail;
    this.failure = start.failure;
    this.working = start.working;
    this.done = start.done;
    this.trouble = start.trouble;
    this.isChecking = start.isChecking ?? false;
    this.surcharges = start.surcharges;
    this.offers = start.offers;
    this.startingPrice = start.price;
    this.now = start.now ?? (() => new Date());
    this.onChange = start.onChange ?? (() => {});
    const person = session.person?.id;
    this.unfinished = person ? new Unfinished(session.memory, person, salon.businessId, this.now, () => session.person?.id === person) : undefined;
    const step = this.unfinished?.read(visitId).step;
    if (step && !this.trouble) {
      this.unsent = { ...step, attempt: { key: step.attempt.key, at: new Date(step.attempt.at) } };
      this.trouble = { work: step.work, failure: { kind: "noAnswer" } };
    }
    this.payments = new PaymentsModel(session, salon, this, { now: this.now, unfinished: this.unfinished, ...start.payments });
  }

  // ── The price while it is agreed ──────────────────────────────────────────

  /** The price as it was left, or a new one when the visit changed since. */
  openPrice(): PriceDraft | undefined {
    if (!this.detail) return undefined;
    if (this.startingPrice) return this.startingPrice;
    const kept = this.draft?.kept ?? this.unfinished?.read(this.visitId).price;
    this.draft = new PriceDraft(this.detail, { surcharges: () => this.surcharges, offers: () => this.offers }, kept);
    return this.draft;
  }

  /** Call after each change to the price, so this device keeps it. */
  priceEdited(): void {
    if (this.draft) this.unfinished?.write(this.visitId, "price", this.draft.kept);
  }

  private forgetPrice(): void {
    this.draft = undefined;
    this.unfinished?.write(this.visitId, "price", undefined);
  }

  load(): Promise<void> {
    this.running ??= this.read().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** A read already on its way may have left before the change, so this one starts after it. */
  async loadAfterChange(): Promise<void> {
    if (this.running) await this.running;
    await this.load();
  }

  private async read(): Promise<void> {
    this.isLoading = true;
    this.changed();
    try {
      const { taken, sends } = this;
      const fresh = await this.session.salon.visit(this.visitId, this.salon.businessId);
      // An answer that left before a step or newer money was saved would take it back on the screen.
      if (taken === this.taken) this.show(fresh, sends === this.sends);
      this.failure = undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else this.failure = failure;
    }
    this.isLoading = false;
    this.changed();
  }

  /** Reads the salon's extra charges for the price. A failure leaves the price usable without them. */
  async loadSurcharges(): Promise<void> {
    if (this.surcharges !== undefined) return;
    try {
      this.surcharges = await this.session.salon.surcharges(this.salon.businessId);
      this.surchargesFailure = undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else this.surchargesFailure = failure;
    }
    this.changed();
  }

  /** Reads the services this pet can have. One the salon has no price for is left out. */
  async loadOffers(): Promise<void> {
    const pet = this.visit;
    if (!pet || this.offers !== undefined) return;
    this.offersFailure = undefined;
    this.changed();
    const { booking } = this.session.desk;
    try {
      const [rules, file] = await Promise.all([booking.rules(this.salon.businessId), booking.petFile(pet.petId, this.salon.businessId)]);
      this.offers = rules.services.flatMap((service) => {
        const price = priceFor(service, pet.petSize, file);
        return price ? [{ id: service.id, name: service.name, ...price, isAddOn: service.isAddOn }] : [];
      });
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else this.offersFailure = failure;
    }
    this.changed();
  }

  checkIn(): Promise<Outcome> {
    return this.send({ kind: "change", change: { kind: "checkIn" } }, "checkingIn");
  }

  undoCheckIn(reason: string): Promise<Outcome> {
    return this.send({ kind: "change", change: { kind: "undoCheckIn", reason } }, "undoingCheckIn");
  }

  /** @param exceptionReason An owner's reason for starting while something required is missing. */
  start(exceptionReason?: string): Promise<Outcome> {
    return this.send({ kind: "change", change: { kind: "start", exceptionReason } }, "starting");
  }

  markReady(outcome: ServiceOutcome, reason?: string): Promise<Outcome> {
    return this.send({ kind: "change", change: { kind: "markReady", outcome, reason } }, "markingReady");
  }

  returnToGrooming(reason: string): Promise<Outcome> {
    return this.send({ kind: "change", change: { kind: "returnToGrooming", reason } }, "returning");
  }

  /** Nothing is sent while something is missing. The screen then says what. */
  accept(price: AcceptedPrice | undefined): Promise<Outcome> {
    if (!price) return Promise.resolve("notSaved");
    return this.send({ kind: "price", price }, this.visit?.status === "ready" ? "loweringPrice" : "savingPrice");
  }

  /** Sends the step that got no answer again, exactly as it was and under the same key. */
  sendAgain(): Promise<Outcome> {
    return this.unsent ? this.send(JSON.parse(this.unsent.step) as Step, this.unsent.work) : Promise.resolve("notSaved");
  }

  /** The last step can go out again as it was. */
  get canSendAgain(): boolean {
    return this.unsent !== undefined && this.trouble !== undefined;
  }

  /** Reads the visit to see whether the step that got no answer was saved. The screen then says what the salon really has. */
  async check(): Promise<Outcome> {
    if (!this.unsent || this.working !== undefined || this.isChecking) return "notSaved";
    this.isChecking = true;
    this.changed();
    await this.loadAfterChange();
    this.isChecking = false;
    if (this.trouble && this.unsent && this.failure) this.trouble = { ...this.trouble, checked: "notRead" };
    this.changed();
    if (this.unsent) return "notSaved";
    return this.trouble ? "overtaken" : "saved";
  }

  /** Forgets a step that did not go through, when the person closes the dialog it came from. One that may be saved stays said. */
  dismissTrouble(): void {
    if (this.trouble && isUnconfirmed(this.trouble)) return;
    this.trouble = undefined;
    this.changed();
  }

  /** The confirmation has been read. */
  settle(): void {
    if (this.done === undefined) return;
    this.done = undefined;
    this.changed();
  }

  private async send(step: Step, work: Work): Promise<Outcome> {
    // A second press while the first is on its way does nothing.
    if (this.working !== undefined || this.isChecking) return "notSaved";
    // The same step after a failure is the same try. Anything else is a new one.
    const written = JSON.stringify(step);
    const attempt = this.unsent?.step === written ? this.unsent.attempt : { key: newId(), at: this.now() };
    this.working = work;
    this.done = undefined;
    this.trouble = undefined;
    const sent: Unsent = {
      work,
      step: written,
      attempt,
      statusThen: this.visit?.status,
      acceptedThen: this.visit?.isPriceAccepted ?? false,
      totalThen: this.detail?.acceptedTotalCents,
      eventsThen: this.detail?.events.map((event) => event.id),
    };
    // Written down before it leaves, so that closing the app does not lose what became of it.
    this.keep(sent);
    this.sends += 1;
    this.changed();
    try {
      if (step.kind === "change") {
        const fresh = await this.session.salon.apply(step.change, this.visitId, this.salon.businessId, attempt);
        this.forgetStep();
        this.taken += 1;
        this.show(fresh);
        this.failure = undefined;
      } else {
        const total = await this.session.salon.accept(step.price, this.visitId, this.salon.businessId, attempt);
        this.forgetStep();
        this.forgetPrice();
        this.taken += 1;
        // The price is saved. Show it at once, then read the balance that follows from it.
        if (this.visit) this.visit = { ...this.visit, isPriceAccepted: true };
        if (this.detail && this.visit) {
          const acceptance = { id: attempt.key, by: step.price.acceptedBy, method: step.price.method, at: attempt.at };
          this.detail = { ...this.detail, visit: this.visit, acceptedTotalCents: total, acceptedLines: step.price.lines, acceptance };
        }
        if (this.visit) this.onChange(this.visit);
        await this.loadAfterChange();
      }
      this.saves += 1;
      this.done = work;
      return "saved";
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "refused" && failure.reason === "notToday") {
        // The day passed, or someone moved the appointment, since this screen read it.
        this.forgetStep();
        await this.loadAfterChange();
        this.trouble = { work, failure, day: this.visit?.dropOffFrom };
        return "overtaken";
      }
      switch (failure.kind) {
        case "signedOut":
          this.session.expire();
          return "notSaved";
        case "moved":
        case "conflict":
        case "notFound":
          // Someone else got there first. Show where the visit stands now.
          this.forgetStep();
          this.trouble = { work, failure };
          await this.loadAfterChange();
          return "overtaken";
        default:
          this.unsent = sent;
          // The server refused it, so there is nothing to find out later.
          if (!mayBeSaved(failure)) this.unfinished?.write(this.visitId, "step", undefined);
          this.trouble = { work, failure };
          return "notSaved";
      }
    } finally {
      this.sends += 1;
      this.working = undefined;
      this.changed();
    }
  }

  private keep(sent: Unsent): void {
    this.unfinished?.write(this.visitId, "step", { ...sent, attempt: { key: sent.attempt.key, at: sent.attempt.at.toISOString() } });
  }

  private forgetStep(): void {
    this.unsent = undefined;
    this.unfinished?.write(this.visitId, "step", undefined);
  }

  /** Shows a visit that another part of the screen read or changed, and tells Today. */
  take(fresh: VisitDetail): void {
    this.taken += 1;
    this.failure = undefined;
    this.show(fresh);
    this.changed();
  }

  /** @param isAfter The visit was read after the last step ended, so what it does not show was not saved. */
  private show(fresh: VisitDetail, isAfter = false): void {
    const moved = JSON.stringify(fresh.visit) !== JSON.stringify(this.visit);
    this.detail = fresh;
    this.visit = fresh.visit;
    this.settleStep(fresh, isAfter);
    this.payments.seen(fresh);
    // Once it is on another day, the note about the old one is wrong too.
    if (this.trouble?.day && this.trouble.day.getTime() !== fresh.visit.dropOffFrom.getTime()) this.trouble = undefined;
    if (moved) this.onChange(fresh.visit);
  }

  /** A step that got no answer may have been saved all the same. A visit read after it says which. */
  private settleStep(fresh: VisitDetail, isAfter: boolean): void {
    const then = this.unsent;
    if (!then || !this.trouble || this.working !== undefined) return;
    const { work } = then;
    if (wasSaved(then, fresh, this.salon.memberId)) {
      this.forgetStep();
      this.trouble = undefined;
      this.saves += 1;
      if (isPriceWork(work)) this.forgetPrice();
      // Said as any other step that was saved, unless the visit is already past it.
      if (isPriceWork(work) || fresh.visit.status === endOf[work]) this.done = work;
    } else if (fresh.visit.status !== then.statusThen || fresh.visit.isPriceAccepted !== then.acceptedThen || fresh.acceptedTotalCents !== then.totalThen) {
      this.forgetStep();
      this.trouble = { work, failure: { kind: "conflict" } };
    } else if (isAfter && isUnconfirmed(this.trouble)) {
      this.trouble = { ...this.trouble, checked: "notThere" };
      this.unfinished?.write(this.visitId, "step", undefined);
    }
  }

  /** The one main step for this person now, when the server allows one. */
  get mainStep(): MainStep | undefined {
    const visit = this.visit;
    if (!visit) return undefined;
    switch (visit.status) {
      case "scheduled":
        // A check-in that got no answer keeps the time it was made at, so it can still be sent after its day has passed.
        return visit.steps.includes("check_in") || (this.unsent && this.trouble?.work === "checkingIn") ? "checkIn" : undefined;
      case "checked_in": {
        if (!visit.isPriceAccepted) {
          return visit.steps.includes("accept_price") && this.detail ? "confirmPrice" : undefined;
        }
        if (!visit.steps.includes("start") || !this.detail) return undefined;
        if (this.detail.missingAgreements.length === 0 && this.detail.missingDocuments.length === 0) return "start";
        return this.salon.roles.owner ? "startAnyway" : undefined;
      }
      case "in_progress":
        return visit.steps.includes("mark_ready") ? "markReady" : undefined;
      default:
        return undefined;
    }
  }

  /** Owners and front desk may take back a check-in made by mistake. */
  get canUndoCheckIn(): boolean {
    return this.visit?.status === "checked_in" && (this.salon.roles.owner || this.salon.roles.frontDesk);
  }

  /** Owners and front desk may send a ready pet back when it needs more work. */
  get canReturnToGrooming(): boolean {
    return this.visit?.steps.includes("return_to_grooming") ?? false;
  }

  /** An owner may take something off until the pet leaves. */
  get canLowerPrice(): boolean {
    return this.detail !== undefined && (this.visit?.steps.includes("lower_price") ?? false);
  }

  /** The price can be agreed again while the pet is in the salon, when the work turns out different. */
  get canChangePrice(): boolean {
    return this.visit !== undefined && this.detail !== undefined && this.visit.isPriceAccepted && this.visit.steps.includes("accept_price");
  }
}
