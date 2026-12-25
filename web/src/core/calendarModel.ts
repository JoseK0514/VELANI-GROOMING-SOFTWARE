import type { Membership } from "./account";
import { type BookingLocation, type BookingRules, type CalendarVisit, type DayPlaces, type Gap, gapsOf } from "./booking";
import { addDays, addMonths, monthOf, weekdayOf, weekOf } from "./bookingDates";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import type { Memory } from "./memory";
import { Model } from "./model";
import type { DayVisit } from "./salon";
import type { Session } from "./session";

export type CalendarSpan = "week" | "month";

export interface CalendarStart {
  now?: () => Date;
  span?: CalendarSpan;
  day?: string;
}

/**
 * The calendar: a week or a month of days, and the visits of the one chosen.
 *
 * The visits of every day on screen come in one question, so the number under
 * a day is how many pets are booked. How many places a day has left is only
 * known one day at a time, so the calendar asks it for the chosen day alone.
 */
export class CalendarModel extends Model {
  span: CalendarSpan;
  /** The chosen day. Undefined until the salon's time zone is known, unless the start names one. */
  day: string | undefined;
  rules: BookingRules | undefined;
  location: BookingLocation | undefined;
  failure: Failure | undefined;
  isLoading = false;

  private readonly now: () => Date;
  /** What was read for each week or month, by its first day. It stays on screen while it is read again. */
  private readonly read = new Map<string, CalendarVisit[]>();
  private readonly dayPlaces = new Map<string, DayPlaces>();
  /** Counts the questions, so an answer for days no longer on screen changes nothing there. */
  private asked = 0;
  /** The salon's rules are read again with the next load. */
  private areRulesOld = false;

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    private readonly memory: Memory,
    start: CalendarStart = {},
  ) {
    super();
    this.now = start.now ?? (() => new Date());
    this.span = start.span ?? "week";
    this.day = start.day;
  }

  /** Owners and front desk book. A groomer sees their own visits. */
  get canBook(): boolean {
    return this.salon.roles.owner || this.salon.roles.frontDesk;
  }

  async load(): Promise<void> {
    this.asked += 1;
    const mine = this.asked;
    this.isLoading = true;
    this.changed();
    try {
      // What is missing may have been set up since.
      if (!this.rules || this.areRulesOld || this.gaps.length > 0) {
        const rules = await this.session.desk.booking.rules(this.salon.businessId);
        const wanted = this.location?.id ?? this.memory.read(this.locationKey);
        this.rules = rules;
        this.location = rules.locations.find((location) => location.id === wanted) ?? rules.locations[0];
        this.areRulesOld = false;
      }
      const location = this.location;
      if (!location) {
        this.failure = { kind: "notFound" };
        return;
      }
      this.day ??= this.today;
      this.changed();
      const { key, from, to } = this.shown;
      const visits = await this.session.desk.booking.visits(from, to, location.id, this.salon.businessId);
      // An answer that left before the last question may be older than what is on screen.
      if (mine === this.asked || !this.read.has(key)) this.read.set(key, visits);
      if (mine !== this.asked) return;
      this.failure = undefined;
      this.changed();
      await this.loadPlaces();
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else if (mine === this.asked) this.failure = failure;
    } finally {
      if (mine === this.asked) this.isLoading = false;
      this.changed();
    }
  }

  /** Reads the calendar as it comes on screen, with the hours, the services and the staff that may have changed meanwhile. */
  async refresh(): Promise<void> {
    this.areRulesOld = true;
    await this.load();
  }

  /** How full the chosen day gets. The calendar works without it, so a failure only leaves the line out. */
  private async loadPlaces(): Promise<void> {
    const { day, location } = this;
    if (!day || !location || this.isClosed(day)) return;
    try {
      this.dayPlaces.set(this.keyOf(day), await this.session.desk.booking.places(day, location.id, this.salon.businessId));
    } catch (error) {
      if (failureOf(error).kind === "signedOut") this.session.expire();
      else this.dayPlaces.delete(this.keyOf(day));
    }
    this.changed();
  }

  async choose(day: string): Promise<void> {
    if (day === this.day) return;
    const before = this.shown.key;
    this.day = day;
    this.changed();
    if (this.shown.key === before && this.read.has(before)) await this.loadPlaces();
    else await this.load();
  }

  async show(span: CalendarSpan): Promise<void> {
    if (span === this.span) return;
    this.span = span;
    await this.load();
  }

  /** The week or the month before, or after. */
  async move(by: 1 | -1): Promise<void> {
    if (!this.day) return;
    await this.choose(this.span === "week" ? addDays(this.day, 7 * by) : addMonths(this.day, by));
  }

  async chooseLocation(id: string): Promise<void> {
    const other = this.rules?.locations.find((location) => location.id === id);
    if (!other || other.id === this.location?.id) return;
    this.location = other;
    this.memory.write(this.locationKey, other.id);
    this.read.clear();
    this.dayPlaces.clear();
    await this.load();
  }

  /** Shows the day a visit was just booked for or moved to, and reads it again. */
  async savedAt(dropOff: Date): Promise<void> {
    this.day = serviceDate(dropOff, this.location?.timeZone ?? "UTC");
    await this.load();
  }

  get today(): string {
    return serviceDate(this.now(), this.location?.timeZone ?? "UTC");
  }

  get days(): string[] {
    if (!this.day) return [];
    return this.span === "week" ? weekOf(this.day) : monthOf(this.day);
  }

  get showsToday(): boolean {
    return this.days.includes(this.today);
  }

  /** The visits of the week or month on screen. Undefined until they are read. */
  get visits(): CalendarVisit[] | undefined {
    return this.day ? this.read.get(this.shown.key) : undefined;
  }

  /** How many pets are booked on a day, or undefined while that is not known. A cancelled visit does not count. */
  countOn(day: string): number | undefined {
    return this.visits?.filter((entry) => entry.serviceDate === day && isBooked(entry.visit)).length;
  }

  /** The chosen day's visits, in drop-off order. */
  get booked(): DayVisit[] {
    return this.ofTheDay.filter(isBooked);
  }

  /** The chosen day's cancelled visits and no-shows. */
  get notComing(): DayVisit[] {
    return this.ofTheDay.filter((visit) => !isBooked(visit));
  }

  private get ofTheDay(): DayVisit[] {
    return (this.visits ?? [])
      .filter((entry) => entry.serviceDate === this.day)
      .map((entry) => entry.visit)
      .sort((one, other) => one.dropOffFrom.getTime() - other.dropOffFrom.getTime() || one.petName.localeCompare(other.petName));
  }

  get places(): DayPlaces | undefined {
    return this.day ? this.dayPlaces.get(this.keyOf(this.day)) : undefined;
  }

  isClosed(day: string): boolean {
    const hours = this.location?.hours ?? [];
    return hours.length > 0 && hours.every((entry) => entry.weekday !== weekdayOf(day));
  }

  /** What an owner still has to set up before anything can be booked. */
  get gaps(): Gap[] {
    return this.canBook && this.rules && this.location ? gapsOf(this.rules, this.location) : [];
  }

  get showsGroomers(): boolean {
    return this.canBook && (this.rules?.groomers.length ?? 0) > 1;
  }

  /** The days asked for in one question, and the name they are kept under. */
  private get shown(): { key: string; from: string; to: string } {
    const days = this.days;
    const from = days[0] ?? "";
    return { key: `${this.span}/${from}/${this.location?.id}`, from, to: days.at(-1) ?? "" };
  }

  private keyOf(day: string): string {
    return `${day}/${this.location?.id}`;
  }

  private get locationKey(): string {
    return `chosenLocationId.${this.salon.businessId}`;
  }
}

const isBooked = (visit: DayVisit): boolean => visit.status !== "cancelled" && visit.status !== "no_show";
