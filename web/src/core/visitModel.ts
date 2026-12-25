import type { Membership } from "./account";
import { priceFor } from "./booking";
import { type Failure, failureOf } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import { PaymentsModel, type PaymentsStart } from "./paymentsModel";
import type { OfferedService, PriceDraft } from "./priceDraft";
import type {
  AcceptedPrice,
  Attempt,
  DayVisit,
  ServiceOutcome,
  Surcharge,
  VisitChange,
  VisitDetail,
  VisitStatus,
} from "./salon";
import type { Session } from "./session";

/** What is on its way to the server. */
export type Work = "checkingIn" | "undoingCheckIn" | "savingPrice" | "loweringPrice" | "starting" | "markingReady" | "returning";

/** How a step ended, for the dialog that asked for it. */
export type Outcome =
  /** The server confirmed it. */
  | "saved"
  /** Not saved. The reason is in `trouble`, and the same step can be sent again. */
  | "notSaved"
  /** The visit is no longer where the step started from. The screen shows where it stands. */
  | "overtaken";

/** A step that did not go through. */
export interface Trouble {
  work: Work;
  failure: Failure;
  /** The day the appointment is for, when that is why the pet was not checked in. */
  day?: Date;
}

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
  surcharges?: Surcharge[];
  offers?: OfferedService[];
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
 * the screen says what is being saved, and a step that fails stays undone on
 * screen with the reason. Sending a failed step again uses the same try, so
 * the server applies it once however often it arrives.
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
  offers: OfferedService[] | undefined;
  offersFailure: Failure | undefined;
  readonly startingPrice: PriceDraft | undefined;
  /** How many steps the server has confirmed from this screen. */
  saves = 0;
  /** The money on this visit, and handing the pet over. */
  readonly payments: PaymentsModel;
  /** How many times a step, or another part of the screen, brought a newer visit. */
  private taken = 0;
  private running: Promise<void> | undefined;

  readonly now: () => Date;
  private readonly onChange: (visit: DayVisit) => void;
  /** The last try that did not go through, kept to send again as it was. */
  private unsent: { step: string; attempt: Attempt; statusThen?: VisitStatus; acceptedThen: boolean; totalThen?: number } | undefined;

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
    this.surcharges = start.surcharges;
    this.offers = start.offers;
    this.startingPrice = start.price;
    this.now = start.now ?? (() => new Date());
    this.onChange = start.onChange ?? (() => {});
    this.payments = new PaymentsModel(session, salon, this, { now: this.now, ...start.payments });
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
      const taken = this.taken;
      const fresh = await this.session.salon.visit(this.visitId, this.salon.businessId);
      // An answer that left before a step or newer money was saved would take it back on the screen.
      if (taken === this.taken) this.show(fresh);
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
        return price ? [{ service: { id: service.id, name: service.name, ...price }, isAddOn: service.isAddOn }] : [];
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

  accept(price: AcceptedPrice): Promise<Outcome> {
    return this.send({ kind: "price", price }, this.visit?.status === "ready" ? "loweringPrice" : "savingPrice");
  }

  /** Forgets a step that did not go through, when the person closes the dialog it came from. */
  dismissTrouble(): void {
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
    if (this.working !== undefined) return "notSaved";
    // The same step after a failure is the same try. Anything else is a new one.
    const written = JSON.stringify(step);
    const attempt = this.unsent?.step === written ? this.unsent.attempt : { key: newId(), at: this.now() };
    this.working = work;
    this.done = undefined;
    this.trouble = undefined;
    this.changed();
    try {
      if (step.kind === "change") {
        const fresh = await this.session.salon.apply(step.change, this.visitId, this.salon.businessId, attempt);
        this.unsent = undefined;
        this.taken += 1;
        this.show(fresh);
        this.failure = undefined;
      } else {
        const total = await this.session.salon.accept(step.price, this.visitId, this.salon.businessId, attempt);
        this.unsent = undefined;
        this.taken += 1;
        // The price is saved. Show it at once, then read the balance that follows from it.
        if (this.visit) this.visit = { ...this.visit, isPriceAccepted: true };
        if (this.detail && this.visit) this.detail = { ...this.detail, visit: this.visit, acceptedTotalCents: total, acceptedLines: step.price.lines };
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
        this.unsent = undefined;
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
          this.unsent = undefined;
          this.trouble = { work, failure };
          await this.loadAfterChange();
          return "overtaken";
        default:
          this.unsent = {
            step: written,
            attempt,
            statusThen: this.visit?.status,
            acceptedThen: this.visit?.isPriceAccepted ?? false,
            totalThen: this.detail?.acceptedTotalCents,
          };
          this.trouble = { work, failure };
          return "notSaved";
      }
    } finally {
      this.working = undefined;
      this.changed();
    }
  }

  /** Shows a visit that another part of the screen read or changed, and tells Today. */
  take(fresh: VisitDetail): void {
    this.taken += 1;
    this.failure = undefined;
    this.show(fresh);
    this.changed();
  }

  private show(fresh: VisitDetail): void {
    const moved = JSON.stringify(fresh.visit) !== JSON.stringify(this.visit);
    this.detail = fresh;
    this.visit = fresh.visit;
    // A step that got no answer may have been saved all the same. Once the
    // visit is seen to have moved, the note that it was not saved is wrong.
    const then = this.unsent;
    if (then && (fresh.visit.status !== then.statusThen || fresh.visit.isPriceAccepted !== then.acceptedThen || fresh.acceptedTotalCents !== then.totalThen)) {
      this.unsent = undefined;
      this.trouble = undefined;
    }
    // Once it is on another day, the note about the old one is wrong too.
    if (this.trouble?.day && this.trouble.day.getTime() !== fresh.visit.dropOffFrom.getTime()) this.trouble = undefined;
    if (moved) this.onChange(fresh.visit);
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
