import type { Membership } from "./account";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import type { Memory } from "./memory";
import { Model } from "./model";
import {
  type AttentionKind,
  attentionKinds,
  type DayGroup,
  dayGroups,
  type DayVisit,
  groupOf,
  type SalonDay,
  type SalonLocation,
  type StaffMember,
} from "./salon";
import type { Session } from "./session";

/** One group of the day with the visits in it, in drop-off order. */
export interface Section {
  group: DayGroup;
  visits: DayVisit[];
}

/** Everything of one kind that needs a person. */
export interface Attention {
  kind: AttentionKind;
  /** How many items the server listed, including those about no visit on this day. */
  count: number;
  /** The visits they are about, each once, in drop-off order. A visit whose groomer left can be on a later day. */
  visits: DayVisit[];
}

/** The names beside it say how many there are, until they are too many to count at a glance. */
export const showsCount = ({ count, visits }: Attention): boolean => count > Math.max(1, visits.length) || count > 3;

/** Without accents or capitals, so "pena" finds Peña. */
const plain = (text: string): string => text.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();

/** True when the pet, the client or the breed has every word of the search at the start of one of its words. */
export function matches(visit: DayVisit, search: string): boolean {
  const said = plain([visit.petName, visit.customerName, visit.breed ?? ""].join(" ")).split(/\s+/);
  return plain(search).split(/\s+/).filter(Boolean).every((word) => said.some((one) => one.startsWith(word)));
}

export interface TodayStart {
  now?: () => Date;
  search?: string;
  location?: SalonLocation;
  day?: SalonDay;
  loadedAt?: Date;
  failure?: Failure;
  staff?: StaffMember[];
}

/**
 * What Today shows and when it asks the server again.
 *
 * The list on screen stays where it is while a reload runs. When a reload
 * fails, the last list stays too, with the time it was read, because an old
 * list a person can see is worth more than an empty screen.
 */
export class TodayModel extends Model {
  /** How long a list may sit on screen before Today reads it again. */
  static readonly refreshEveryMs = 30_000;
  /** After a longer break than this, what changed meanwhile is news to nobody's eyes: it shows at once and nothing plays. */
  static readonly longBreakMs = 90_000;

  /** The day as it was last read, with the visits that moved since. */
  day: SalonDay | undefined;
  /** The day as the list shows it. It waits while the list is covered, so a row travels where the person can see it. */
  shown: SalonDay | undefined;
  /** The pets that just became ready in front of the person. Their rows get the combed line. */
  justReady: ReadonlySet<string> = new Set();
  /** True once the last pet left in front of the person. */
  sawLastLeave = false;
  /** Why the latest load failed. Undefined after a load that worked. */
  failure: Failure | undefined;
  /** When the list on screen was read. */
  loadedAt: Date | undefined;
  isLoading = false;
  locations: SalonLocation[] = [];
  location: SalonLocation | undefined;
  staff: StaffMember[] = [];
  /** What is typed over the list, as typed. It filters what is on the day and asks the server nothing. */
  search = "";

  private readonly now: () => Date;
  private knowsStaff = false;
  /** This model read the locations itself, and was not given one to start with. */
  private hasReadSalon = false;
  /** The locations and the staff are read again with the next load. */
  private isSalonOld = false;
  private running: Promise<void> | undefined;
  /** How many times a visit was put in the list by hand. */
  private taken = 0;
  private isCovered = false;
  /** A move was asked for and the screen has not made it yet. It shows whatever is known by then. */
  private isMoving = false;
  /** The pets whose line was combed already. Each gets it once. */
  private readonly combed = new Set<string>();
  /** How a change that moves rows is made. The screen says it, because only the screen can move them. */
  private move: (change: () => void) => void = (change) => change();

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    private readonly memory: Memory,
    start: TodayStart = {},
  ) {
    super();
    this.now = start.now ?? (() => new Date());
    this.search = start.search ?? "";
    this.location = start.location;
    this.locations = start.location ? [start.location] : [];
    this.day = start.day;
    this.shown = start.day;
    this.loadedAt = start.loadedAt;
    this.failure = start.failure;
    if (start.staff) {
      this.staff = start.staff;
      this.knowsStaff = true;
    }
  }

  /** Reads the day again. The first call also reads the locations and the staff. */
  load(): Promise<void> {
    if (this.running) return this.running;
    this.running = this.read().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /**
   * Reads the day as the list comes on screen. Someone may have changed the
   * locations or the staff on another page, so those are read again with it.
   */
  refresh(): Promise<void> {
    if (this.hasReadSalon) this.isSalonOld = true;
    return this.load();
  }

  private async read(): Promise<void> {
    this.isLoading = true;
    this.changed();
    const isAgain = this.isSalonOld;
    this.isSalonOld = false;
    try {
      if (this.locations.length === 0 || isAgain) {
        const found = await this.session.salon.locations(this.salon.businessId);
        const [first] = found;
        if (!first) {
          this.failure = { kind: "notFound" };
          return;
        }
        this.hasReadSalon = true;
        this.locations = found;
        const wanted = this.location?.id ?? this.memory.read(this.locationKey);
        const location = found.find((one) => one.id === wanted) ?? first;
        // The location on screen is no longer in use, and its day goes with it.
        if (this.location && this.location.id !== location.id) this.clearDay();
        this.location = location;
      }
      const location = this.location;
      if (!location) return;
      if (!this.knowsStaff || isAgain) {
        this.staff = await this.session.salon.staff(this.salon.businessId);
        this.knowsStaff = true;
      }
      const before = this.taken;
      const fresh = await this.session.salon.day(serviceDate(this.now(), location.timeZone), location.id, this.salon.businessId);
      // The person may have switched location while the answer travelled.
      if (location.id !== this.location?.id) return;
      // An answer that left before a visit moved here would send its row back. A newer read is on its way.
      if (before !== this.taken) return;
      const now = this.now();
      const isLate = this.loadedAt !== undefined && now.getTime() - this.loadedAt.getTime() > TodayModel.longBreakMs;
      this.day = fresh;
      this.loadedAt = now;
      this.show(isLate);
      this.failure = undefined;
    } catch (error) {
      if (isAgain) this.isSalonOld = true;
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else this.failure = failure;
    } finally {
      this.isLoading = false;
      this.changed();
    }
  }

  /**
   * Puts a visit that just moved into the list at once, then reads the day
   * again: the places taken and what needs attention are the server's to say.
   */
  took(visit: DayVisit): void {
    if (!this.day) return;
    this.taken += 1;
    const index = this.day.visits.findIndex((item) => item.id === visit.id);
    // A visit that was just booked is not in the list yet. The read below brings it if it is for today.
    if (index >= 0) {
      const visits = [...this.day.visits];
      visits[index] = visit;
      this.day = { ...this.day, visits };
      this.show();
      this.changed();
    }
    void this.readAfterChange();
  }

  /** The list is on the screen, and `move` is how it moves its rows. */
  uncover(move: (change: () => void) => void): void {
    this.move = move;
    this.isCovered = false;
    this.show();
  }

  /** Something else is over the list, such as an open visit. What changes meanwhile shows when it is seen again. */
  cover(): void {
    this.isCovered = true;
    this.justReady = new Set();
  }

  /** The lines have been combed. */
  endCombing(): void {
    if (this.justReady.size === 0) return;
    this.justReady = new Set();
    this.changed();
  }

  /**
   * Brings the list up to date. Rows travel only when a pet changed group in
   * front of the person. A first look, another day or location, and a list
   * read after a long break are in their place at once.
   */
  private show(isLate = false): void {
    if (this.shown === this.day) return;
    if (!this.shown || !this.day || this.shown.serviceDate !== this.day.serviceDate || isLate) {
      if (this.shown?.serviceDate !== this.day?.serviceDate) this.sawLastLeave = false;
      this.shown = this.day;
      return;
    }
    if (this.isCovered || this.isMoving) return;
    const groups = new Map(this.shown.visits.map((visit) => [visit.id, groupOf(visit.status)]));
    const travels = this.day.visits.some((visit) => groups.has(visit.id) && groups.get(visit.id) !== groupOf(visit.status));
    if (!travels) return this.place();
    this.isMoving = true;
    this.move(() => {
      this.isMoving = false;
      if (this.isCovered) return;
      this.place();
      this.changed();
    });
  }

  /** Shows the day as it stands, and notes what the person just saw happen. */
  private place(): void {
    const { shown, day } = this;
    if (!shown || !day) return;
    const wasReady = new Map(shown.visits.map((visit) => [visit.id, visit.status === "ready"]));
    const fresh = day.visits.filter((visit) => visit.status === "ready" && wasReady.get(visit.id) === false && !this.combed.has(visit.id));
    if (fresh.length > 0) this.justReady = new Set(fresh.map((visit) => visit.id));
    for (const visit of fresh) this.combed.add(visit.id);
    if (!everyoneHasGone(day)) this.sawLastLeave = false;
    else if (!everyoneHasGone(shown) && shown.occupancy.occupiedPlaces > 0) this.sawLastLeave = true;
    this.shown = day;
  }

  /** A read already on its way may have left before the change, so this one starts after it. */
  private async readAfterChange(): Promise<void> {
    if (this.running) await this.running;
    await this.load();
  }

  /** Shows another location's day. The browser remembers the choice for this salon. */
  async choose(other: SalonLocation): Promise<void> {
    if (other.id === this.location?.id) return;
    this.location = other;
    this.memory.write(this.locationKey, other.id);
    this.clearDay();
    this.failure = undefined;
    this.changed();
    // A load for the old location may be on its way. Wait for it, then read the new one.
    if (this.running) await this.running;
    await this.load();
  }

  private clearDay(): void {
    this.search = "";
    this.day = undefined;
    this.shown = undefined;
    this.justReady = new Set();
    this.sawLastLeave = false;
    this.loadedAt = undefined;
  }

  /** Filters the list on screen. */
  find(text: string): void {
    this.search = text;
    this.changed();
  }

  get isSearching(): boolean {
    return this.search.trim() !== "";
  }

  /** The groups of the list on screen, with only what matches while someone looks for a pet. */
  get sections(): Section[] {
    const day = this.shown;
    if (!day) return [];
    const found = day.visits.filter((visit) => matches(visit, this.search));
    return dayGroups
      .map((group) => ({ group, visits: found.filter((visit) => groupOf(visit.status) === group) }))
      .filter((section) => section.visits.length > 0);
  }

  /** What needs a person now. The list itself passes the day it shows to `attentionIn`. */
  get attention(): Attention[] {
    return this.attentionIn(this.day);
  }

  attentionIn(day: SalonDay | undefined): Attention[] {
    if (!day) return [];
    return attentionKinds.flatMap((kind) => {
      const items = day.attention.filter((item) => item.kind === kind);
      if (items.length === 0) return [];
      const ids = new Set(items.map((item) => item.visitId));
      // A visit on a later day comes with its item.
      const elsewhere = items.flatMap(({ visit }) => (visit ? [visit] : []));
      return [{ kind, count: items.length, visits: elsewhere.length > 0 ? elsewhere : day.visits.filter((visit) => ids.has(visit.id)) }];
    });
  }

  /**
   * Owners and front desk see every groomer's pets, so each row says whose it
   * is, once the salon has more than one groomer. A groomer sees only their own.
   */
  get showsGroomers(): boolean {
    return (this.salon.roles.owner || this.salon.roles.frontDesk) && this.staff.filter((member) => member.isGroomer).length > 1;
  }

  get hasSeveralLocations(): boolean {
    return this.locations.length > 1;
  }

  /** The name of a person at the salon, for the history of a visit. */
  nameOf(memberId: string): string | undefined {
    return this.staff.find((member) => member.id === memberId)?.name;
  }

  /** The day on screen, as a moment inside it, for the line above the title. */
  get shownDate(): Date {
    if (!this.location || !this.day) return this.now();
    return noon(this.day.serviceDate, this.location.timeZone) ?? this.now();
  }

  private get locationKey(): string {
    return `chosenLocationId.${this.salon.businessId}`;
  }
}

/**
 * True when pets came today and the last one has left. The places taken are
 * the whole salon's, so a groomer who sees only their own pets is not told
 * so while others still wait.
 */
export function everyoneHasGone(day: SalonDay): boolean {
  const isDone = (visit: DayVisit) => groupOf(visit.status) !== "arriving" && groupOf(visit.status) !== "inSalon" && groupOf(visit.status) !== "ready";
  return day.occupancy.occupiedPlaces === 0 && day.visits.every(isDone) && day.visits.some((visit) => visit.status === "completed");
}

/** Noon of a date the server named, in the salon's time zone. */
export function noon(date: string, zone: string): Date | undefined {
  const parts = date.split("-").map(Number);
  const [year, month, day] = parts;
  if (parts.length !== 3 || !year || !month || !day || parts.some(Number.isNaN)) return undefined;
  // Noon somewhere on Earth on that date is within a day of noon UTC. Step to the hour that reads 12 in the zone.
  const guess = Date.UTC(year, month - 1, day, 12);
  for (let hours = -14; hours <= 14; hours += 1) {
    const moment = new Date(guess + hours * 3_600_000);
    const hour = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: zone }).format(moment);
    if (serviceDate(moment, zone) === date && Number(hour) === 12) return moment;
  }
  return undefined;
}
