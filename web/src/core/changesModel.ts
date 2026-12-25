import { type BookedVisit, type BookingChange, type BookingLocation, type BookingRules, endOf, type OpenTimes, startOf } from "./booking";
import { weekdayOf } from "./bookingDates";
import { isOpen, type TimeChoice, usualFirst } from "./bookingModel";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import type { Attempt, DayVisit, PersonRef } from "./salon";
import type { Outcome, VisitModel } from "./visitModel";

export type ChangeWork = BookingChange["kind"];

export interface ChangeTrouble {
  work: ChangeWork;
  failure: Failure;
}

export interface ChangesStart {
  now?: () => Date;
  working?: ChangeWork;
  trouble?: ChangeTrouble;
  saved?: ChangeWork;
  /** The time a move starts with. */
  choice?: TimeChoice;
}

/**
 * Changes to a booked visit: another time, another groomer, a confirmation,
 * a cancellation or a no-show. Offered to owners and front desk, and only
 * where the server takes them.
 *
 * The screen changes after the server confirms, and a change that got no
 * answer is sent again as the same try.
 */
export class ChangesModel extends Model {
  working: ChangeWork | undefined;
  trouble: ChangeTrouble | undefined;
  /** The last change the server confirmed, and where the visit stood after it. */
  private kept: { work: ChangeWork; status: DayVisit["status"] | undefined } | undefined;

  /** The visit as it stands, read when a move or another groomer is asked for. */
  booked: BookedVisit | undefined;
  rules: BookingRules | undefined;
  /** The day looked at. */
  day: string | undefined;
  open: OpenTimes | undefined;
  choice: TimeChoice | undefined;
  isReading = false;
  readFailure: Failure | undefined;

  private readonly now: () => Date;
  private unsent: { written: string; attempt: Attempt } | undefined;
  private questions = 0;
  private readonly firstChoice: TimeChoice | undefined;

  constructor(
    private readonly visit: VisitModel,
    start: ChangesStart = {},
  ) {
    super();
    this.now = start.now ?? (() => new Date());
    this.working = start.working;
    this.trouble = start.trouble;
    this.firstChoice = start.choice;
    this.kept = start.saved && { work: start.saved, status: visit.visit?.status };
  }

  // ── What is offered ───────────────────────────────────────────────────────

  private get may(): boolean {
    return this.visit.salon.roles.owner || this.visit.salon.roles.frontDesk;
  }

  private get shown(): DayVisit | undefined {
    return this.visit.visit;
  }

  get canMove(): boolean {
    return this.may && (this.shown?.steps.includes("reschedule") ?? false);
  }

  /** Before check-in the services change here. After it they change with the price. */
  get canChangeServices(): boolean {
    return this.may && (this.shown?.steps.includes("change_services") ?? false);
  }

  get canReassign(): boolean {
    const status = this.shown?.status;
    return this.may && (status === "scheduled" || status === "checked_in" || status === "in_progress");
  }

  get canConfirm(): boolean {
    return this.may && this.shown?.status === "scheduled" && !this.shown.isConfirmed;
  }

  get canCancel(): boolean {
    return this.may && (this.shown?.steps.includes("cancel") ?? false);
  }

  /** The server takes a no-show once the drop-off time has begun. */
  get canMarkNoShow(): boolean {
    return this.may && (this.shown?.steps.includes("mark_no_show") ?? false);
  }

  /** The last change saved, for the note that says so. The note goes once the visit moves on. */
  get saved(): ChangeWork | undefined {
    return this.kept?.status === this.shown?.status ? this.kept?.work : undefined;
  }

  get offersAny(): boolean {
    return this.canMove || this.canChangeServices || this.canReassign || this.canConfirm || this.canCancel || this.canMarkNoShow;
  }

  // ── Times for a move ──────────────────────────────────────────────────────

  /** Reads where the visit stands and what is open on its day, or today when that has passed. */
  async startOver(): Promise<void> {
    this.booked = undefined;
    this.open = undefined;
    this.choice = this.firstChoice;
    this.day = undefined;
    this.kept = undefined;
    await this.read();
  }

  async chooseDay(day: string): Promise<void> {
    if (day === this.day || day < this.today || this.working) return;
    this.day = day;
    this.choice = undefined;
    await this.read();
  }

  chooseTime(choice: TimeChoice): void {
    if (this.working) return;
    this.choice = choice;
    this.trouble = undefined;
    this.changed();
  }

  async read(): Promise<void> {
    this.questions += 1;
    const mine = this.questions;
    this.isReading = true;
    this.readFailure = undefined;
    this.changed();
    const { session, salon, visitId } = this.visit;
    const booking = session.desk.booking;
    try {
      this.rules ??= await booking.rules(salon.businessId);
      const booked = this.booked ?? (await booking.booked(visitId, salon.businessId));
      this.booked = booked;
      this.day ??= booked.serviceDate < this.today ? this.today : booked.serviceDate;
      const open = await booking.openTimes(
        {
          locationId: booked.locationId,
          serviceDate: this.day,
          petId: booked.petId,
          serviceIds: booked.detail.services.map((service) => service.id),
          batherId: booked.detail.visit.bather?.id,
          movingVisitId: visitId,
        },
        salon.businessId,
      );
      if (mine !== this.questions) return;
      this.open = { ...open, groomers: usualFirst(open.groomers, booked.detail.visit.groomer?.id) };
      if (this.choice && !isOpen(open, this.choice)) this.choice = undefined;
    } catch (error) {
      if (mine !== this.questions) return;
      const failure = failureOf(error);
      if (failure.kind === "signedOut") session.expire();
      this.open = undefined;
      this.readFailure = failure;
    }
    this.isReading = false;
    this.changed();
  }

  get location(): BookingLocation | undefined {
    return this.rules?.locations.find((location) => location.id === this.booked?.locationId);
  }

  get today(): string {
    return serviceDate(this.now(), this.location?.timeZone ?? "UTC");
  }

  isClosed(day: string): boolean {
    return this.location?.hours.every((entry) => entry.weekday !== weekdayOf(day)) ?? false;
  }

  /** True when the time chosen is the one the visit already has, with the same groomer. */
  get staysAsItIs(): boolean {
    const visit = this.booked?.detail.visit;
    return visit !== undefined && this.choice !== undefined && this.choice.groomer.id === visit.groomer?.id && this.isNow(this.choice);
  }

  private isNow(choice: TimeChoice): boolean {
    const visit = this.booked?.detail.visit;
    return startOf(choice.dropOff).getTime() === visit?.dropOffFrom.getTime() && endOf(choice.dropOff).getTime() === visit.dropOffTo.getTime();
  }

  // ── Another groomer ───────────────────────────────────────────────────────

  /**
   * Who else does these services and works that day. The server says who has
   * a place at the visit's time only while that time is still ahead, so
   * someone full is left out only then.
   */
  get otherGroomers(): { free: PersonRef[]; full: PersonRef[] } {
    const current = this.booked?.detail.visit.groomer?.id;
    const entries = this.open?.groomers ?? [];
    const hasTime = (entry: (typeof entries)[number]) => entry.times.some((time) => this.isNow({ groomer: entry.groomer, dropOff: time.dropOff }));
    const known = entries.some((entry) => entry.groomer.id === current && hasTime(entry));
    const others = entries.filter((entry) => entry.groomer.id !== current);
    return {
      free: others.filter((entry) => !known || hasTime(entry)).map((entry) => entry.groomer),
      full: others.filter((entry) => known && !hasTime(entry)).map((entry) => entry.groomer),
    };
  }

  // ── Saving ────────────────────────────────────────────────────────────────

  async move(): Promise<Outcome> {
    const { day, choice } = this;
    if (!day || !choice) return "notSaved";
    return this.send({ kind: "move", serviceDate: day, dropOff: choice.dropOff, groomerId: choice.groomer.id });
  }

  reassign(groomerId: string): Promise<Outcome> {
    return this.send({ kind: "reassign", groomerId });
  }

  changeServices(serviceIds: string[]): Promise<Outcome> {
    return this.send({ kind: "services", serviceIds });
  }

  confirm(): Promise<Outcome> {
    return this.send({ kind: "confirm" });
  }

  cancel(reason: string): Promise<Outcome> {
    return this.send({ kind: "cancel", reason });
  }

  markNoShow(): Promise<Outcome> {
    return this.send({ kind: "noShow" });
  }

  dismissTrouble(): void {
    this.trouble = undefined;
    this.changed();
  }

  private async send(change: BookingChange): Promise<Outcome> {
    if (this.working) return "notSaved";
    // The same change after a failure is the same try. Anything else is a new one.
    const written = JSON.stringify(change);
    const attempt = this.unsent?.written === written ? this.unsent.attempt : { key: newId(), at: this.now() };
    const { session, salon, visitId } = this.visit;
    this.working = change.kind;
    this.trouble = undefined;
    this.kept = undefined;
    this.changed();
    try {
      const fresh = await session.desk.booking.change(change, visitId, salon.businessId, attempt);
      this.unsent = undefined;
      this.kept = { work: change.kind, status: fresh.visit.status };
      this.visit.take(fresh);
      return "saved";
    } catch (error) {
      const failure = failureOf(error);
      this.unsent = undefined;
      if (failure.kind === "signedOut") {
        session.expire();
        return "notSaved";
      }
      this.trouble = { work: change.kind, failure };
      if (failure.kind === "moved" || failure.kind === "conflict" || failure.kind === "notFound") {
        await this.visit.loadAfterChange();
        return "overtaken";
      }
      if (failure.kind !== "booking") this.unsent = { written, attempt };
      else if (change.kind === "move") {
        // That time will not do. Show what is still open.
        this.choice = undefined;
        await this.read();
      }
      return "notSaved";
    } finally {
      this.working = undefined;
      this.changed();
    }
  }
}
