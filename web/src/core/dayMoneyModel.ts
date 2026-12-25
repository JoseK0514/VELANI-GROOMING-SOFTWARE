import type { Membership } from "./account";
import { addDays } from "./bookingDates";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import type { Memory } from "./memory";
import { Model } from "./model";
import type { DayMoney } from "./paymentsMoney";
import type { SalonLocation } from "./salon";
import type { Session } from "./session";

export interface DayMoneyStart {
  now?: () => Date;
  /** Opens on this day and not on today. */
  day?: string;
}

/** The money one location received on one day. It opens on today, goes back as far as the person wants, and never past today. */
export class DayMoneyModel extends Model {
  /** The day on screen. Undefined until the salon's time zone is known, unless the start names one. */
  day: string | undefined;
  locations: SalonLocation[] = [];
  location: SalonLocation | undefined;
  /** Why the latest read failed. Undefined after a read that worked. */
  failure: Failure | undefined;

  private readonly now: () => Date;
  /** What was read for each day, which stays on screen while it is read again. */
  private readonly read = new Map<string, DayMoney>();
  /** Counts the questions, so a late answer about another day changes nothing on screen. */
  private asked = 0;

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    private readonly memory: Memory,
    start: DayMoneyStart = {},
  ) {
    super();
    this.now = start.now ?? (() => new Date());
    this.day = start.day;
  }

  async load(): Promise<void> {
    this.asked += 1;
    const mine = this.asked;
    try {
      if (!this.location) {
        const found = await this.session.salon.locations(this.salon.businessId);
        const wanted = this.memory.read(this.locationKey);
        this.locations = found;
        this.location = found.find((location) => location.id === wanted) ?? found[0];
      }
      const { location } = this;
      if (!location) {
        this.failure = { kind: "notFound" };
        return;
      }
      const day = (this.day ??= this.today);
      this.changed();
      const money = await this.session.desk.payments.dayMoney(day, location.id, this.salon.businessId);
      // An answer that left before the last question may be older than what is on screen.
      if (mine === this.asked || !this.read.has(keyOf(day, location))) this.read.set(keyOf(day, location), money);
      if (mine === this.asked) this.failure = undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else if (mine === this.asked) this.failure = failure;
    } finally {
      this.changed();
    }
  }

  /** The day before, or the day after. Tomorrow has no money yet. */
  async move(by: 1 | -1): Promise<void> {
    if (!this.day || (by === 1 && !this.canGoForward)) return;
    await this.show(addDays(this.day, by));
  }

  async show(day: string): Promise<void> {
    this.day = day;
    this.failure = undefined;
    await this.load();
  }

  async choose(id: string): Promise<void> {
    const other = this.locations.find((location) => location.id === id);
    if (!other || other.id === this.location?.id) return;
    this.location = other;
    this.memory.write(this.locationKey, other.id);
    this.failure = undefined;
    await this.load();
  }

  get today(): string {
    return serviceDate(this.now(), this.location?.timeZone ?? "UTC");
  }

  get isToday(): boolean {
    return this.day === this.today;
  }

  get canGoForward(): boolean {
    return this.day !== undefined && this.day < this.today;
  }

  /** The money of the day on screen. Undefined until it is read. */
  get money(): DayMoney | undefined {
    return this.day && this.location ? this.read.get(keyOf(this.day, this.location)) : undefined;
  }

  private get locationKey(): string {
    return `chosenLocationId.${this.salon.businessId}`;
  }
}

const keyOf = (day: string, location: SalonLocation): string => `${day}/${location.id}`;
