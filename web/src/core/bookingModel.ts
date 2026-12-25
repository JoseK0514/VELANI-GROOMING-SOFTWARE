import type { Membership } from "./account";
import {
  type BookableService,
  type BookingLocation,
  type BookingRules,
  type DropOff,
  type Gap,
  gapsOf,
  type GroomerTimes,
  type Household,
  type HouseholdPet,
  type NewVisit,
  type OpenTimes,
  type PetFile,
  type PriceRange,
  priceFor,
  sameTime,
  startOf,
  endOf,
} from "./booking";
import type { BookingRefusal } from "./bookingRefusals";
import { addDays, weekdayOf } from "./bookingDates";
import { isOffice } from "./clientsList";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import type { Attempt, DayVisit, PersonRef, VisitDetail } from "./salon";
import type { Session } from "./session";

/** A booking for later, or one for a pet that is standing at the counter. */
export type BookingPurpose = "appointment" | "walkIn";

/** A groomer and a time with them. */
export interface TimeChoice {
  groomer: PersonRef;
  dropOff: DropOff;
  /** Chosen for a pet at the counter that comes back later today, when nobody could take it at once. */
  isLater?: boolean;
}

/** One pet of the booking: its own services, price, time and visit. */
export interface PetBooking {
  pet: HouseholdPet;
  /** Fixed from the start, so this pet can never be booked twice however often the booking is sent. */
  visitId: string;
  file?: PetFile;
  services: string[];
  open?: OpenTimes;
  isReading: boolean;
  /** Why its times could not be read. */
  readFailure?: Failure;
  choice?: TimeChoice;
  /** It was sent for a pet that is here, so it is checked in once it is booked. */
  isHere?: boolean;
  /** The visit as the server saved it. */
  saved?: VisitDetail;
  /** The first try had been saved although its answer was lost, so what was chosen after it does not count. */
  wasSavedBefore: boolean;
  /** Why it was not booked, or booked and not checked in. */
  trouble?: Failure;
}

export type BookingWork = { kind: "booking" | "checkingIn"; pet: string };

export interface BookingStart {
  purpose?: BookingPurpose;
  /** The location the screen behind shows. The salon's first one otherwise. */
  locationId?: string;
  /** The household to book for, when the person comes from its page. */
  customerId?: string;
  petId?: string;
  /** The day to start on. */
  day?: string;
  now?: () => Date;
  /** How long to wait after a letter before searching. */
  pause?: () => Promise<void>;
  /** Tells the screens behind that the server saved a visit. */
  onSaved?: (visit: DayVisit) => void;
}

/** How soon a walk-in has to be able to start. */
const soonMs = 30 * 60_000;
/** How many later times to offer when nobody is free. */
const laterTimes = 5;

/** The groomer the pet usually sees, then those with a time, then those who are full. The server's order otherwise. */
export function usualFirst(groomers: GroomerTimes[], usualId: string | undefined): GroomerTimes[] {
  const rank = (entry: GroomerTimes) => (entry.groomer.id === usualId ? 0 : entry.times.length > 0 ? 1 : 2);
  return [...groomers].sort((one, other) => rank(one) - rank(other));
}

export const isOpen = (open: OpenTimes, choice: TimeChoice): boolean =>
  open.groomers.some((entry) => entry.groomer.id === choice.groomer.id && entry.times.some((time) => sameTime(time.dropOff, choice.dropOff)));

/** The refusals that mean the time chosen will not do, so another has to be picked. */
const timeRefusals: readonly BookingRefusal[] = ["full", "petBusy", "outsideShift", "wayNotOffered", "past", "closed", "cannotDoService"];

/**
 * One booking: a household, one or more of its pets, a day, and for each pet
 * its services and a time.
 *
 * The times and the prices are the server's. Each pet becomes a visit of its
 * own, sent one after another. A pet the server saved is never sent again; a
 * pet it refused stays on screen with the reason, and gets another time.
 */
export class BookingModel extends Model {
  purpose: BookingPurpose;
  rules: BookingRules | undefined;
  location: BookingLocation | undefined;
  /** Why the salon's rules, or the household the booking starts with, could not be read. */
  failure: Failure | undefined;
  isLoading = false;

  search = "";
  households: Household[] | undefined;
  hasMore = false;
  isSearching = false;
  searchFailure: Failure | undefined;

  household: Household | undefined;
  pets: PetBooking[] = [];
  day: string | undefined;
  working: BookingWork | undefined;
  /** Front desk needs a deposit to book this household. An owner does not. */
  needsDeposit = false;
  depositCents = 0;

  private readonly now: () => Date;
  private readonly pause: () => Promise<void>;
  private readonly onSaved: (visit: DayVisit) => void;
  private readonly groupId = newId();
  /** The first pet to tick, when the booking starts from one. */
  private firstPetId: string | undefined;
  private readonly firstCustomerId: string | undefined;
  private readonly firstLocationId: string | undefined;
  private searches = 0;
  private readonly questions = new Map<string, number>();
  /** Tries whose answer was lost, by pet, kept to send again as they were. */
  private readonly unsent = new Map<string, { visit: NewVisit; attempt: Attempt }>();
  /** Pets that may be booked although no answer came. They stay in the booking until the server says. */
  private readonly inDoubt = new Set<string>();
  private readonly checkIns = new Map<string, Attempt>();

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    start: BookingStart = {},
  ) {
    super();
    this.purpose = start.purpose ?? "appointment";
    this.firstCustomerId = start.customerId;
    this.firstPetId = start.petId;
    this.firstLocationId = start.locationId;
    this.day = start.day;
    this.now = start.now ?? (() => new Date());
    this.pause = start.pause ?? (() => new Promise((resolve) => setTimeout(resolve, 250)));
    this.onSaved = start.onSaved ?? (() => {});
  }

  // ── The salon and the household ───────────────────────────────────────────

  async load(): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;
    this.failure = undefined;
    this.changed();
    const booking = this.session.desk.booking;
    try {
      const rules = await booking.rules(this.salon.businessId);
      this.rules = rules;
      this.location = rules.locations.find((location) => location.id === (this.location?.id ?? this.firstLocationId)) ?? rules.locations[0];
      if (!this.location) this.failure = { kind: "notFound" };
      const today = this.today;
      if (this.purpose === "walkIn" || !this.day || this.day < today) this.day = today;
      if (!this.failure && this.gaps.length === 0 && !this.household) {
        if (this.firstCustomerId) await this.choose(await booking.household(this.firstCustomerId, this.salon.businessId));
        // The person may have typed while the rules were read.
        else void this.find(this.search);
      }
    } catch (error) {
      this.failure = this.noted(error);
    }
    this.isLoading = false;
    this.changed();
  }

  async chooseLocation(id: string): Promise<void> {
    const other = this.rules?.locations.find((location) => location.id === id);
    if (!other || other.id === this.location?.id || !this.canLeaveHousehold) return;
    this.location = other;
    this.unsent.clear();
    this.pets = this.pets.map((entry) => ({ ...entry, choice: undefined, open: undefined, trouble: undefined }));
    this.changed();
    await Promise.all(this.pets.map((entry) => this.readTimes(entry.pet.id)));
  }

  /** Takes a household the server just saved. The list that was read before is out of date. */
  async chooseNew(household: Household): Promise<void> {
    this.households = undefined;
    await this.choose({ ...household, unpaid: [] });
  }

  /** Adds a pet the server just saved to this household, and to the booking. What was chosen for the others stays. */
  async addNew(pet: HouseholdPet): Promise<void> {
    if (!this.household || this.household.pets.some((one) => one.id === pet.id)) return;
    this.household = { ...this.household, pets: [...this.household.pets, pet] };
    this.households = undefined;
    await this.toggle(pet);
  }

  /** Searches households by name, phone, email or pet. Nothing typed lists them by name. */
  async find(text: string): Promise<void> {
    this.search = text;
    this.searches += 1;
    const mine = this.searches;
    this.isSearching = true;
    this.changed();
    if (text !== "") await this.pause();
    if (mine !== this.searches) return;
    try {
      const page = await this.session.desk.booking.households(text, this.salon.businessId);
      if (mine !== this.searches) return;
      this.households = page.households;
      this.hasMore = page.hasMore;
      this.searchFailure = undefined;
    } catch (error) {
      if (mine !== this.searches) return;
      this.searchFailure = this.noted(error);
    }
    this.isSearching = false;
    this.changed();
  }

  /** Takes a household. Its only pet, or the one the booking started from, is chosen with it. */
  async choose(household: Household): Promise<void> {
    this.household = household;
    this.pets = [];
    this.needsDeposit = false;
    this.depositCents = 0;
    this.changed();
    if (!household.unpaid) void this.readUnpaid();
    const active = this.bookable;
    const first = active.find((pet) => pet.id === this.firstPetId) ?? (active.length === 1 ? active[0] : undefined);
    this.firstPetId = undefined;
    if (first) await this.toggle(first);
  }

  /** Reads what the household owes from earlier visits. Booking never waits for it, and goes on without it. */
  async readUnpaid(): Promise<void> {
    const id = this.household?.id;
    if (!id || !isOffice(this.salon)) return;
    try {
      const { unpaid } = await this.session.desk.booking.household(id, this.salon.businessId);
      if (this.household?.id !== id) return;
      this.household = { ...this.household, unpaid };
      this.changed();
    } catch (error) {
      this.noted(error);
    }
  }

  /** Goes back to the list of households. Not once a pet of this one is booked. */
  leaveHousehold(): void {
    if (!this.canLeaveHousehold) return;
    this.household = undefined;
    this.pets = [];
    if (!this.households) void this.find(this.search);
    this.changed();
  }

  get canLeaveHousehold(): boolean {
    return !this.working && this.inDoubt.size === 0 && !this.pets.some((entry) => entry.saved);
  }

  /** False for a pet that is booked, or may be. */
  canDrop(petId: string): boolean {
    return !this.working && !this.inDoubt.has(petId) && !this.entry(petId)?.saved;
  }

  /** The household's pets that can be booked: not the archived ones, nor those that died. */
  get bookable(): HouseholdPet[] {
    return this.household?.pets.filter((pet) => pet.isActive) ?? [];
  }

  // ── What each pet comes for ───────────────────────────────────────────────

  async toggle(pet: HouseholdPet): Promise<void> {
    const known = this.pets.find((entry) => entry.pet.id === pet.id);
    if (this.working || (known && !this.canDrop(pet.id))) return;
    if (known) {
      this.pets = this.pets.filter((entry) => entry !== known);
      this.changed();
      return;
    }
    this.pets = [...this.pets, { pet, visitId: newId(), services: [], isReading: true, wasSavedBefore: false }];
    this.changed();
    await this.readFile(pet.id);
  }

  private async readFile(petId: string): Promise<void> {
    try {
      const file = await this.session.desk.booking.petFile(petId, this.salon.businessId);
      this.edit(petId, { file, isReading: false, readFailure: undefined });
      // With one main service there is nothing to choose.
      const main = this.servicesFor(petId).filter((offer) => !offer.service.isAddOn);
      const [only] = main;
      if (only && main.length === 1 && this.entry(petId)?.services.length === 0) await this.toggleService(petId, only.service.id);
    } catch (error) {
      this.edit(petId, { isReading: false, readFailure: this.noted(error) });
    }
  }

  /** The services this pet can have, each with the salon's price for it. One without a price cannot be booked. */
  servicesFor(petId: string): { service: BookableService; price: PriceRange }[] {
    const entry = this.entry(petId);
    if (!entry?.file) return [];
    return (this.rules?.services ?? []).flatMap((service) => {
      const price = priceFor(service, entry.pet.size, entry.file);
      return price ? [{ service, price }] : [];
    });
  }

  async toggleService(petId: string, serviceId: string): Promise<void> {
    const entry = this.entry(petId);
    if (!entry || entry.saved || this.working) return;
    const services = entry.services.includes(serviceId) ? entry.services.filter((id) => id !== serviceId) : [...entry.services, serviceId];
    this.unsent.delete(petId);
    this.edit(petId, { services, trouble: undefined });
    await this.readTimes(petId);
  }

  /** Books for another day instead. The client, the pets and their services stay as chosen. */
  async chooseAnotherDay(): Promise<void> {
    if (this.working) return;
    this.purpose = "appointment";
    let day = addDays(this.today, 1);
    for (let tries = 0; tries < 6 && this.isClosed(day); tries += 1) day = addDays(day, 1);
    await this.chooseDay(day);
  }

  /** The day for every pet that is not booked yet. */
  async chooseDay(day: string): Promise<void> {
    if (day === this.day || day < this.today || this.working) return;
    this.day = day;
    const waiting = this.pets.filter((entry) => !entry.saved);
    for (const entry of waiting) {
      this.unsent.delete(entry.pet.id);
      this.edit(entry.pet.id, { choice: undefined, trouble: undefined });
    }
    this.changed();
    await Promise.all(waiting.map((entry) => this.readTimes(entry.pet.id)));
  }

  chooseTime(petId: string, choice: TimeChoice): void {
    if (this.working || this.entry(petId)?.saved) return;
    this.unsent.delete(petId);
    this.edit(petId, { choice, trouble: undefined });
  }

  setDeposit(cents: number): void {
    this.depositCents = Math.max(0, cents);
    for (const entry of this.pets) this.unsent.delete(entry.pet.id);
    this.changed();
  }

  /** Reads what the server offers for this pet, its services and the day. */
  async readTimes(petId: string): Promise<void> {
    const entry = this.entry(petId);
    if (!entry || !this.location || !this.day) return;
    if (!entry.file) return this.readFile(petId);
    const mine = (this.questions.get(petId) ?? 0) + 1;
    this.questions.set(petId, mine);
    if (entry.services.length === 0) {
      this.edit(petId, { open: undefined, choice: undefined, isReading: false, readFailure: undefined });
      return;
    }
    this.edit(petId, { isReading: true, readFailure: undefined });
    try {
      const open = await this.session.desk.booking.openTimes(
        { locationId: this.location.id, serviceDate: this.day, petId, serviceIds: entry.services },
        this.salon.businessId,
      );
      if (this.questions.get(petId) !== mine) return;
      const groomers = usualFirst(open.groomers, entry.file.usualGroomerId);
      const chosen = this.entry(petId)?.choice;
      const sorted = { ...open, groomers };
      this.edit(petId, {
        open: sorted,
        isReading: false,
        choice: this.nowWith(sorted, chosen?.groomer.id) ?? this.nowWith(sorted) ?? (chosen && isOpen(open, chosen) ? chosen : undefined),
      });
    } catch (error) {
      if (this.questions.get(petId) !== mine) return;
      this.edit(petId, { isReading: false, open: undefined, choice: undefined, readFailure: this.noted(error) });
    }
  }

  // ── A pet that is already here ────────────────────────────────────────────

  /** The groomers who can take the pet now, the usual one first, each with the drop-off to book. */
  hereNow(open: OpenTimes): TimeChoice[] {
    return open.groomers.flatMap((entry) => {
      const dropOff = this.nowFor(entry);
      return dropOff ? [{ groomer: entry.groomer, dropOff }] : [];
    });
  }

  /** The next times that are open today, the nearest first, for a pet nobody can take now. */
  laterToday(open: OpenTimes): TimeChoice[] {
    const now = this.now();
    const ahead = open.groomers.flatMap(({ groomer, times }) =>
      times.filter((time) => startOf(time.dropOff) > now).map(({ dropOff }): TimeChoice => ({ groomer, dropOff, isLater: true })),
    );
    const exact = ahead.filter((choice) => choice.dropOff.kind === "exact");
    return (exact.length > 0 ? exact : ahead).sort((one, other) => startOf(one.dropOff).getTime() - startOf(other.dropOff).getTime()).slice(0, laterTimes);
  }

  /** Nobody can take any of the pets now, so what is left is an appointment. */
  get isForLater(): boolean {
    const waiting = this.pets.filter((entry) => !entry.saved);
    return waiting.length > 0 && waiting.length === this.pets.length && waiting.every(({ open, choice }) => choice?.isLater || (open !== undefined && this.hereNow(open).length === 0));
  }

  /** A pet at the counter can neither stay nor come back today, so only another day is left. */
  get needsAnotherDay(): boolean {
    if (this.purpose !== "walkIn") return false;
    return this.pets.some(({ saved, services, open }) => {
      if (saved || services.length === 0) return false;
      if (this.isClosed(this.today)) return true;
      return open !== undefined && this.hereNow(open).length === 0 && this.laterToday(open).length === 0;
    });
  }

  private nowWith(open: OpenTimes, groomerId?: string): TimeChoice | undefined {
    if (this.purpose !== "walkIn") return undefined;
    return this.hereNow(open).find((choice) => groomerId === undefined || choice.groomer.id === groomerId);
  }

  /**
   * This minute, when the salon takes exact times and the groomer is in and
   * has a place in the next half hour. Otherwise the drop-off window that is
   * open or opens that soon.
   */
  private nowFor(entry: GroomerTimes): DropOff | undefined {
    const now = new Date(Math.floor(this.now().getTime() / 60_000) * 60_000);
    const isSoon = (dropOff: DropOff) => startOf(dropOff).getTime() - now.getTime() <= soonMs;
    const soon = entry.times.find((time) => time.dropOff.kind === "exact" && isSoon(time.dropOff));
    if (soon) return this.isIn(entry.groomer.id, now) ? { kind: "exact", at: now } : soon.dropOff;
    return entry.times.find((time) => time.dropOff.kind === "window" && endOf(time.dropOff) >= now && isSoon(time.dropOff))?.dropOff;
  }

  /** True while the salon is open and the groomer works. */
  private isIn(groomerId: string, moment: Date): boolean {
    const location = this.location;
    if (!location) return false;
    const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: location.timeZone }).format(moment);
    const weekday = weekdayOf(serviceDate(moment, location.timeZone));
    const hours = location.hours.find((entry) => entry.weekday === weekday);
    if (!hours || clock < hours.opensAt || clock >= hours.closesAt) return false;
    const shifts = this.rules?.groomers.find((groomer) => groomer.id === groomerId)?.shifts ?? [];
    return shifts.some((shift) => shift.locationId === location.id && shift.weekday === weekday && shift.startsAt <= clock && clock < shift.endsAt);
  }

  // ── Sending it ────────────────────────────────────────────────────────────

  get canSend(): boolean {
    if (this.working || this.pets.length === 0 || this.isDone) return false;
    if (this.needsDeposit && this.depositCents === 0) return false;
    return this.pets.every((entry) => entry.saved || (entry.choice && entry.services.length > 0));
  }

  /** Every pet is booked, and checked in when it is already here. */
  get isDone(): boolean {
    return this.pets.length > 0 && this.pets.every((entry) => entry.saved && !this.awaitsCheckIn(entry));
  }

  awaitsCheckIn(entry: PetBooking): boolean {
    return entry.isHere === true && entry.saved?.visit.status === "scheduled";
  }

  /** Books each pet that is not booked yet, and checks in one that is already here. */
  async send(): Promise<void> {
    if (!this.canSend) return;
    for (const { pet } of this.pets) {
      if (!this.entry(pet.id)?.saved && !(await this.book(pet.id))) break;
      const entry = this.entry(pet.id);
      if (entry && this.awaitsCheckIn(entry) && !(await this.checkIn(entry))) break;
    }
    this.working = undefined;
    this.changed();
  }

  /** @returns False when the pets after this one should not be tried either. */
  private async book(petId: string): Promise<boolean> {
    const entry = this.entry(petId);
    if (!entry?.choice || !this.location || !this.day) return true;
    this.working = { kind: "booking", pet: entry.pet.name };
    this.edit(petId, { trouble: undefined, isHere: this.purpose === "walkIn" && !entry.choice.isLater });
    const { visit, attempt } = this.unsent.get(petId) ?? { visit: this.visitFor(entry, entry.choice, this.location.id, this.day), attempt: { key: newId(), at: this.now() } };
    try {
      this.saved(petId, await this.session.desk.booking.book(visit, this.salon.businessId, attempt));
      return true;
    } catch (error) {
      const failure = this.noted(error);
      this.unsent.delete(petId);
      if (failure.kind === "signedOut") return false;
      if (failure.kind === "booking") {
        this.inDoubt.delete(petId);
        if (failure.reason === "depositNeeded") this.needsDeposit = true;
        const pickAgain = timeRefusals.includes(failure.reason);
        this.edit(petId, { trouble: failure, ...(pickAgain ? { choice: undefined } : {}) });
        if (failure.reason === "serviceRetired" || failure.reason === "noPrice") await this.readServicesAgain(petId);
        else if (pickAgain) await this.readTimes(petId);
        // A household that needs a deposit needs it for each of its pets.
        return failure.reason !== "depositNeeded";
      }
      if (failure.kind === "invalid" && failure.fields.includes("id")) return this.findSaved(petId, true);
      this.edit(petId, { trouble: failure });
      if (failure.kind === "invalid" || failure.kind === "notFound") return true;
      if (failure.kind === "refused" || failure.kind === "conflict") return false;
      this.unsent.set(petId, { visit, attempt });
      this.inDoubt.add(petId);
      return false;
    }
  }

  private visitFor(entry: PetBooking, choice: TimeChoice, locationId: string, day: string): NewVisit {
    const here = !choice.isLater && entry.open ? this.nowWith(entry.open, choice.groomer.id) : undefined;
    return {
      id: entry.visitId,
      locationId,
      petId: entry.pet.id,
      serviceIds: entry.services,
      groomerId: choice.groomer.id,
      serviceDate: day,
      dropOff: here?.dropOff ?? choice.dropOff,
      ...(this.needsDeposit && this.depositCents > 0 ? { depositCents: this.depositCents } : {}),
      ...(this.pets.length > 1 ? { groupId: this.groupId } : {}),
    };
  }

  /**
   * Reads a visit the server says it already has. `wasSavedBefore` when an
   * earlier try was saved and its answer was lost.
   */
  private async findSaved(petId: string, wasSavedBefore = false): Promise<boolean> {
    const entry = this.entry(petId);
    if (!entry) return true;
    try {
      const found = await this.session.desk.booking.booked(entry.visitId, this.salon.businessId);
      this.edit(petId, { wasSavedBefore });
      this.saved(petId, found.detail);
      return true;
    } catch (error) {
      this.edit(petId, { trouble: this.noted(error) });
      return false;
    }
  }

  private async checkIn(entry: PetBooking): Promise<boolean> {
    const petId = entry.pet.id;
    this.working = { kind: "checkingIn", pet: entry.pet.name };
    this.edit(petId, { trouble: undefined });
    const attempt = this.checkIns.get(petId) ?? { key: newId(), at: this.now() };
    this.checkIns.set(petId, attempt);
    try {
      this.saved(petId, await this.session.salon.apply({ kind: "checkIn" }, entry.visitId, this.salon.businessId, attempt));
      return true;
    } catch (error) {
      const failure = this.noted(error);
      // Someone at the salon got to the visit first. Where it stands now decides.
      if (failure.kind === "moved" || failure.kind === "conflict") return this.findSaved(petId);
      this.edit(petId, { trouble: failure });
      return failure.kind !== "signedOut";
    }
  }

  private saved(petId: string, detail: VisitDetail): void {
    this.unsent.delete(petId);
    this.inDoubt.delete(petId);
    this.edit(petId, { saved: detail, trouble: undefined });
    this.onSaved(detail.visit);
  }

  private async readServicesAgain(petId: string): Promise<void> {
    try {
      this.rules = await this.session.desk.booking.rules(this.salon.businessId);
    } catch (error) {
      this.noted(error);
    }
    const offered = new Set(this.servicesFor(petId).map((offer) => offer.service.id));
    this.edit(petId, { services: this.entry(petId)?.services.filter((id) => offered.has(id)) ?? [], choice: undefined });
    await this.readTimes(petId);
  }

  // ── What the screen asks ──────────────────────────────────────────────────

  entry(petId: string): PetBooking | undefined {
    return this.pets.find((entry) => entry.pet.id === petId);
  }

  get zone(): string {
    return this.location?.timeZone ?? "UTC";
  }

  get today(): string {
    return serviceDate(this.now(), this.zone);
  }

  get gaps(): Gap[] {
    return this.rules && this.location ? gapsOf(this.rules, this.location) : [];
  }

  isClosed(day: string): boolean {
    return this.location?.hours.every((entry) => entry.weekday !== weekdayOf(day)) ?? false;
  }

  private edit(petId: string, some: Partial<PetBooking>): void {
    this.pets = this.pets.map((entry) => (entry.pet.id === petId ? { ...entry, ...some } : entry));
    this.changed();
  }

  /** What went wrong. A session that ended closes the app. */
  private noted(error: unknown): Failure {
    const failure = failureOf(error);
    if (failure.kind === "signedOut") this.session.expire();
    return failure;
  }
}
