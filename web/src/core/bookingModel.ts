import type { Membership } from "./account";
import {
  type BookableService,
  type BookedVisit,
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
  type SuitableDay,
  type SuitableDays,
  endOf,
} from "./booking";
import { type BookingDraft, BookingDrafts } from "./bookingDrafts";
import type { BookingRefusal } from "./bookingRefusals";
import { addDays, weekdayOf } from "./bookingDates";
import { isOffice } from "./clientsList";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import { dayAfterWeeks, type LastGroomer, lastGroomer, nearLast, type SinceLast, sinceLast, stillHolds, stillOffered, usualChoice, type WeekChoice, weekChoices } from "./returnVisit";
import type { Attempt, DayVisit, PersonRef, VisitDetail, VisitStatus } from "./salon";
import type { Session } from "./session";

/** A visit that was cancelled, or that nobody came to, is over. One the pet came to counts, also once it has left. */
export const isBooking = (status: VisitStatus): boolean => status !== "cancelled" && status !== "no_show";

/** What is still true after the person changed something: nobody knows whether the try before was saved. */
const stillUnsure = ({ mayBeSaved, trouble }: PetBooking): Failure | undefined => (mayBeSaved ? trouble : undefined);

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
  /** The last completed visit, for a next one like it. */
  last?: BookedVisit;
  /** It starts from the last visit, and looks for dates after it instead of times on one day. */
  isAgain?: boolean;
  /** Left unfinished before on this device. It is offered, and used only when the person says so. */
  kept?: BookingDraft;
  /** A try from before that nobody saw an answer to. The server had saved it. */
  bookedBefore?: DayVisit;
  /**
   * A try was sent, and the server has not said what became of it. It stays
   * so whatever the person changes, and `visitId` stays the one that was sent.
   */
  mayBeSaved?: boolean;
  services: string[];
  /** What the server says the services cost and how long they take. */
  quote?: { price: PriceRange; minutes: number };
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
  /** Starts from the pet's last visit: the one with this id, or the latest one there is. */
  again?: { visitId?: string };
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

/** What the household owes from earlier visits, as far as this person may know and the server has said. */
export type Balance = "hidden" | "checking" | "clear" | "owed" | "unread";

/** The refusals that mean the time chosen will not do, so another has to be picked. */
const timeRefusals: readonly BookingRefusal[] = ["full", "petBusy", "outsideShift", "wayNotOffered", "past", "closed", "cannotDoService", "groomerGone"];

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

  /** The dates after the last visit that have room. */
  suitable: SuitableDays | undefined;
  isFindingDays = false;
  daysFailure: Failure | undefined;
  /** The person looks for a day themselves, instead of taking one of those dates. */
  choosesDate = false;
  /** Every time of the chosen date shows under it. */
  showsTimes = false;
  /** The dates are for any groomer, and not only the one of the last visit. */
  anyGroomer = false;

  private readonly now: () => Date;
  private readonly pause: () => Promise<void>;
  private readonly onSaved: (visit: DayVisit) => void;
  private readonly groupId = newId();
  /** The first pet to tick, when the booking starts from one. */
  private firstPetId: string | undefined;
  private readonly firstCustomerId: string | undefined;
  private readonly firstLocationId: string | undefined;
  private readonly startsFrom: { visitId?: string; petId?: string } | undefined;
  private readonly drafts: BookingDrafts;
  private pickedWeeks: WeekChoice | undefined;
  private dayQuestions = 0;
  private balanceQuestions = 0;
  private isReadingBalance = false;
  private balanceFailure: Failure | undefined;
  /** Just added, so there is no earlier visit to owe for. */
  private isNewHousehold = false;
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
    this.startsFrom = start.again && { ...start.again, petId: start.petId };
    this.day = start.day;
    this.now = start.now ?? (() => new Date());
    this.drafts = new BookingDrafts(session.memory, salon.businessId, salon.memberId, this.now);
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
    await this.readAgain();
  }

  /** Takes a household the server just saved. The list that was read before is out of date. */
  async chooseNew(household: Household): Promise<void> {
    this.households = undefined;
    const work = this.choose({ ...household, unpaid: [] });
    this.isNewHousehold = true;
    this.changed();
    await work;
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
    this.isNewHousehold = false;
    this.balanceQuestions += 1;
    this.balanceFailure = undefined;
    this.isReadingBalance = false;
    this.forgetDates();
    if (!household.unpaid) void this.readUnpaid();
    this.changed();
    const active = this.bookable;
    const first = active.find((pet) => pet.id === this.firstPetId) ?? (active.length === 1 ? active[0] : undefined);
    this.firstPetId = undefined;
    if (first) await this.toggle(first);
  }

  /**
   * Reads what the household owes from earlier visits. Booking never waits
   * for it. An answer that comes after another household was chosen counts
   * for nothing.
   */
  async readUnpaid({ again = false } = {}): Promise<void> {
    const id = this.household?.id;
    if (!id || !isOffice(this.salon) || this.isNewHousehold) return;
    this.balanceQuestions += 1;
    const mine = this.balanceQuestions;
    this.isReadingBalance = true;
    if (again) this.balanceFailure = undefined;
    this.changed();
    let failure: Failure | undefined;
    let unpaid = this.household?.unpaid;
    try {
      ({ unpaid } = await this.session.desk.booking.household(id, this.salon.businessId));
    } catch (error) {
      failure = this.noted(error);
    }
    if (mine !== this.balanceQuestions || !this.household) return;
    this.household = { ...this.household, unpaid };
    this.balanceFailure = failure;
    this.isReadingBalance = false;
    this.changed();
  }

  get balance(): Balance {
    if (!this.household || this.isNewHousehold || !isOffice(this.salon)) return "hidden";
    if (this.balanceFailure) return "unread";
    const { unpaid } = this.household;
    if (!unpaid) return this.isReadingBalance ? "checking" : "hidden";
    return unpaid.length > 0 ? "owed" : "clear";
  }

  /** Goes back to the list of households. Not once a pet of this one is booked. */
  leaveHousehold(): void {
    if (!this.canLeaveHousehold) return;
    this.household = undefined;
    this.pets = [];
    this.balanceQuestions += 1;
    this.forgetDates();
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
      // One that was offered again and not taken stays for another time, and so does one that may be saved.
      if (known.file && !known.kept && !this.drafts.read(pet.id)?.isSent) this.drafts.forget(pet.id);
      this.changed();
      if (this.suggestsDates) await this.readDays();
      return;
    }
    this.pets = [...this.pets, { pet, visitId: newId(), services: [], isReading: true, wasSavedBefore: false }];
    this.changed();
    await this.readFile(pet.id);
  }

  private async readFile(petId: string): Promise<void> {
    const booking = this.session.desk.booking;
    const draft = this.drafts.read(petId);
    try {
      const [file, last, before] = await Promise.all([booking.petFile(petId, this.salon.businessId), this.readLast(petId), draft?.isSent ? this.readSent(draft.visitId) : undefined]);
      const entry = this.entry(petId);
      if (!entry) return;
      const stands = before && isBooking(before.status) ? before : undefined;
      // A booking left unfinished keeps its visit, so it can never become two. One that was called off leaves only what was chosen.
      const left = !draft || stands ? undefined : before ? { ...draft, visitId: entry.visitId, isSent: false } : draft;
      if (before) this.drafts.forget(petId);
      if (before && left && this.purpose === "appointment") this.drafts.keep(petId, left);
      this.edit(petId, {
        file,
        last,
        bookedBefore: stands,
        ...(left ? { visitId: left.visitId, mayBeSaved: left.isSent, kept: this.purpose === "appointment" ? left : undefined } : {}),
        isReading: false,
        readFailure: undefined,
      });
      if (this.startsFrom && last) return await this.bookAgain(petId);
      // With one main service there is nothing to choose.
      const main = this.servicesFor(petId).filter((offer) => !offer.service.isAddOn);
      const [only] = main;
      if (only && main.length === 1 && this.entry(petId)?.services.length === 0) await this.toggleService(petId, only.service.id);
      else if (this.suggestsDates) await this.readDays();
    } catch (error) {
      this.edit(petId, { isReading: false, readFailure: this.noted(error) });
    }
  }

  /** The visit to start from. Only a booking that was opened for that says so when it cannot be read. */
  private async readLast(petId: string): Promise<BookedVisit | undefined> {
    const { startsFrom } = this;
    const booking = this.session.desk.booking;
    try {
      if (startsFrom?.visitId && startsFrom.petId === petId) return await booking.booked(startsFrom.visitId, this.salon.businessId);
      return await booking.lastVisit(petId, this.salon.businessId);
    } catch (error) {
      if (startsFrom) throw error;
      this.noted(error);
      return undefined;
    }
  }

  /** The visit of a try nobody saw an answer to, as it stands now, when the server has it. */
  private async readSent(visitId: string): Promise<DayVisit | undefined> {
    try {
      const { visit } = (await this.session.desk.booking.booked(visitId, this.salon.businessId)).detail;
      this.onSaved(visit);
      return visit;
    } catch (error) {
      this.noted(error);
      return undefined;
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
    this.edit(petId, { services, trouble: stillUnsure(entry) });
    if (entry.isAgain) this.keep(petId, { withTime: false });
    await (this.suggestsDates ? this.readDays() : this.readTimes(petId));
  }

  /** Books for another day instead. The client, the pets and their services stay as chosen. */
  async chooseAnotherDay(): Promise<void> {
    if (this.working) return;
    this.purpose = "appointment";
    this.choosesDate = true;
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
      this.edit(entry.pet.id, { choice: undefined, trouble: stillUnsure(entry) });
    }
    this.changed();
    await Promise.all(waiting.map((entry) => this.readTimes(entry.pet.id)));
  }

  chooseTime(petId: string, choice: TimeChoice): void {
    const entry = this.entry(petId);
    if (this.working || !entry || entry.saved) return;
    this.unsent.delete(petId);
    this.edit(petId, { choice, trouble: stillUnsure(entry) });
    this.keep(petId);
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
      this.keepUp(petId);
      return;
    }
    this.edit(petId, { isReading: true, readFailure: undefined });
    // Until the server answers, nobody knows whether the time still holds.
    this.keepUp(petId, { withTime: false });
    try {
      const open = await this.session.desk.booking.openTimes(
        { locationId: this.location.id, serviceDate: this.day, petId, serviceIds: entry.services },
        this.salon.businessId,
      );
      if (this.questions.get(petId) !== mine) return;
      const groomers = usualFirst(open.groomers, this.firstGroomer(entry)?.id);
      const chosen = this.entry(petId)?.choice;
      const sorted = { ...open, groomers };
      this.edit(petId, {
        open: sorted,
        quote: { price: open.price, minutes: open.minutes },
        isReading: false,
        choice: this.nowWith(sorted, chosen?.groomer.id) ?? this.nowWith(sorted) ?? (chosen && isOpen(open, chosen) ? chosen : undefined),
      });
      this.keepUp(petId);
    } catch (error) {
      if (this.questions.get(petId) !== mine) return;
      const failure = this.noted(error);
      this.edit(petId, { isReading: false, open: undefined, readFailure: failure, ...(this.suggestsDates ? {} : { choice: undefined }) });
      this.keepUp(petId);
    }
  }

  // ── The next visit after the last one ─────────────────────────────────────

  /** The booking was opened to repeat a visit. */
  get startsAgain(): boolean {
    return this.startsFrom !== undefined;
  }

  private get waiting(): PetBooking[] {
    return this.pets.filter((entry) => !entry.saved);
  }

  /** At least one pet starts from its last visit. */
  get isReturning(): boolean {
    return this.purpose === "appointment" && this.waiting.some((entry) => entry.isAgain);
  }

  /** Dates that have room are offered, in place of the days of a week. */
  get suggestsDates(): boolean {
    return this.isReturning && !this.choosesDate;
  }

  /** Its services are the ones of the last visit that the salon still offers. */
  isSameAsLast({ isAgain, last, file, pet, services }: PetBooking): boolean {
    if (!isAgain || !last || !file || !this.rules) return false;
    const before = stillOffered(last.detail.services, this.rules, pet, file);
    return before.length === services.length && before.every((id) => services.includes(id));
  }

  /** What is not as it was at the last visit. */
  sinceLast({ isAgain, last, file, pet }: PetBooking): SinceLast[] {
    return isAgain && last && file && this.rules ? sinceLast(last.detail.services, this.rules, pet, file) : [];
  }

  groomerOfLast({ isAgain, last, services }: PetBooking): LastGroomer | undefined {
    return isAgain && last && this.rules ? lastGroomer(last, this.rules, services) : undefined;
  }

  /** The groomer whose times come first, and why. */
  firstGroomer(entry: PetBooking): { id: string; isUsual: boolean } | undefined {
    const last = this.groomerOfLast(entry);
    const usual = entry.file?.usualGroomerId;
    if (last && !last.problem) return { id: last.id, isUsual: last.id === usual };
    return usual ? { id: usual, isUsual: true } : undefined;
  }

  /** The day the weeks count from. */
  get lastDay(): string | undefined {
    return this.waiting.find((entry) => entry.isAgain)?.last?.serviceDate;
  }

  get weekChoices(): WeekChoice[] {
    return this.lastDay ? weekChoices(this.lastDay, this.today) : [];
  }

  get weeks(): WeekChoice {
    const choices = this.weekChoices;
    if (this.pickedWeeks && choices.includes(this.pickedWeeks)) return this.pickedWeeks;
    return usualChoice(choices, this.waiting.find((entry) => entry.isAgain)?.file?.usualWeeks);
  }

  /** Takes the services and the groomer of the last visit, or lets go of them. The services stay as they are then. */
  async toggleAgain(petId: string): Promise<void> {
    const entry = this.entry(petId);
    if (!entry || entry.saved || this.working) return;
    if (!this.isSameAsLast(entry)) return this.bookAgain(petId);
    // A next visit keeps its dates. Only the services are let go of, for others to be chosen.
    if (this.startsAgain) {
      if (entry.services.length === 0) return;
      this.unsent.delete(petId);
      this.edit(petId, { services: [], trouble: stillUnsure(entry) });
      this.keep(petId, { withTime: false });
      return this.readAgain();
    }
    this.edit(petId, { isAgain: false });
    await this.readAgain();
  }

  private async bookAgain(petId: string): Promise<void> {
    const entry = this.entry(petId);
    if (!entry?.file || !entry.last || !this.rules) return;
    const others = this.pets.filter((one) => one.pet.id !== petId);
    // A day that was chosen for another pet stays the day.
    if (!this.suggestsDates) this.choosesDate = others.some((one) => one.saved || one.choice);
    const place = this.rules.locations.find((one) => one.id === entry.last?.locationId);
    if (place && others.length === 0) this.location = place;
    this.unsent.delete(petId);
    this.edit(petId, { isAgain: true, services: stillOffered(entry.last.detail.services, this.rules, entry.pet, entry.file), trouble: stillUnsure(entry) });
    await (this.suggestsDates ? this.readDays() : this.readTimes(petId));
  }

  async chooseWeeks(weeks: WeekChoice): Promise<void> {
    if (this.working || weeks === this.weeks) return;
    this.pickedWeeks = weeks;
    for (const entry of this.waiting) if (entry.isAgain) this.keep(entry.pet.id, { withTime: false });
    await this.readDays();
  }

  async chooseAnyGroomer(any: boolean): Promise<void> {
    if (this.working || any === this.anyGroomer) return;
    this.anyGroomer = any;
    await this.readDays();
  }

  /** The dates with room for every pet that waits, after the last visit. */
  async readDays(isSecondTry = false): Promise<void> {
    this.dayQuestions += 1;
    const mine = this.dayQuestions;
    const { waiting, location, lastDay } = this;
    if (!location || !lastDay || waiting.some((entry) => !entry.file || entry.services.length === 0)) {
      this.suitable = undefined;
      this.isFindingDays = false;
      this.daysFailure = undefined;
      this.clearChoices();
      return;
    }
    this.isFindingDays = true;
    this.daysFailure = undefined;
    this.changed();
    for (const { pet } of waiting) this.keepUp(pet.id, { withTime: false });
    try {
      const found = await this.session.desk.booking.suitableDays(
        {
          locationId: location.id,
          from: dayAfterWeeks(this.weeks, lastDay, this.today),
          pets: waiting.map((entry) => {
            const groomer = this.groomerOfLast(entry);
            return {
              petId: entry.pet.id,
              serviceIds: entry.services,
              ...(groomer && !groomer.problem && !this.anyGroomer ? { groomerId: groomer.id } : {}),
              ...(entry.isAgain && entry.last ? { near: nearLast(entry.last, location.timeZone) } : {}),
            };
          }),
        },
        this.salon.businessId,
      );
      if (mine !== this.dayQuestions) return;
      this.suitable = found;
      for (const { petId, price, minutes } of found.quotes) this.edit(petId, { quote: { price, minutes } });
      const same = found.days.find((day) => day.serviceDate === this.day);
      const chosen = this.waiting.flatMap(({ pet, choice }) => (choice ? [{ petId: pet.id, groomerId: choice.groomer.id, dropOff: choice.dropOff }] : []));
      if (!same || !stillHolds(same, chosen)) this.clearChoices();
    } catch (error) {
      if (mine !== this.dayQuestions) return;
      const failure = this.noted(error);
      if (failure.kind === "booking" && failure.reason === "groomerGone" && !isSecondTry) {
        // The groomer of the last visit left a moment ago. The salon as it is now says so in words, and others have dates.
        await this.readRulesAgain();
        if (mine === this.dayQuestions) await this.readDays(true);
        return;
      }
      this.suitable = undefined;
      this.daysFailure = failure;
      this.clearChoices();
    }
    this.isFindingDays = false;
    this.changed();
    for (const { pet } of this.waiting) this.keepUp(pet.id);
    // The other times of that day are read again too, for the services as they are now.
    if (this.showsTimes) await this.readAllTimes();
  }

  /** Looks for dates again after it did not work, with the services as the salon offers them now. */
  async tryDaysAgain(): Promise<void> {
    const wasRefused = this.daysFailure?.kind === "booking";
    this.daysFailure = undefined;
    this.isFindingDays = true;
    this.changed();
    if (wasRefused) await this.readRulesAgain();
    await this.readDays();
  }

  /** The date that is chosen, once every pet has its time on it. */
  get chosenDate(): string | undefined {
    const { waiting } = this;
    return this.suggestsDates && waiting.length > 0 && waiting.every((entry) => entry.choice) ? this.day : undefined;
  }

  /** Where a pet would be on a date: the time chosen for it, or the one the server found. */
  placeOn(day: SuitableDay, petId: string): TimeChoice | undefined {
    const chosen = this.chosenDate === day.serviceDate ? this.entry(petId)?.choice : undefined;
    return chosen ?? day.places.find((place) => place.petId === petId);
  }

  async chooseDate(serviceDate: string): Promise<void> {
    const found = this.suitable?.days.find((day) => day.serviceDate === serviceDate);
    if (!found || this.working || this.isFindingDays || serviceDate === this.chosenDate) return;
    this.day = serviceDate;
    for (const entry of this.waiting) {
      const { pet } = entry;
      const place = found.places.find((one) => one.petId === pet.id);
      this.unsent.delete(pet.id);
      this.edit(pet.id, { open: undefined, readFailure: undefined, trouble: stillUnsure(entry), choice: place && { groomer: place.groomer, dropOff: place.dropOff } });
      this.keep(pet.id);
    }
    if (this.showsTimes) await this.readAllTimes();
  }

  /** Opens every other time of the chosen date. */
  async showTimes(): Promise<void> {
    if (!this.chosenDate) return;
    this.showsTimes = true;
    this.changed();
    await this.readAllTimes();
  }

  /** Lets the person look for a day themselves, from the date they were at. */
  async lookForDay(): Promise<void> {
    if (this.working || !this.lastDay) return;
    const from = this.chosenDate ?? this.suitable?.days[0]?.serviceDate ?? dayAfterWeeks(this.weeks, this.lastDay, this.today);
    this.choosesDate = true;
    this.day = from;
    this.changed();
    await this.readAllTimes();
  }

  /** Goes back to the dates the server finds. */
  async showDates(): Promise<void> {
    if (this.working) return;
    this.choosesDate = false;
    this.showsTimes = false;
    await this.readDays();
  }

  private async readAllTimes(): Promise<void> {
    await Promise.all(this.waiting.map((entry) => this.readTimes(entry.pet.id)));
  }

  private readAgain(): Promise<void> {
    return this.suggestsDates ? this.readDays() : this.readAllTimes();
  }

  private clearChoices(): void {
    this.showsTimes = false;
    this.pets = this.pets.map((entry) => (entry.saved ? entry : { ...entry, choice: undefined, open: undefined }));
    this.changed();
  }

  private forgetDates(): void {
    this.dayQuestions += 1;
    this.suitable = undefined;
    this.isFindingDays = false;
    this.daysFailure = undefined;
    this.choosesDate = false;
    this.showsTimes = false;
    this.anyGroomer = false;
    this.pickedWeeks = undefined;
  }

  // ── A booking that was left unfinished ────────────────────────────────────

  /** Remembers what was chosen for a pet, in case the person leaves. For a pet at the counter only a try that was sent matters. */
  private keep(petId: string, { withTime = true } = {}): void {
    const entry = this.entry(petId);
    if (!entry || (this.purpose === "walkIn" && !entry.mayBeSaved)) return;
    const { choice, visitId, services, isAgain = false, mayBeSaved: isSent = false } = entry;
    // Dates that are suggested come from the weeks, so no day of the person's own goes with them.
    const day = this.suggestsDates ? undefined : this.day;
    const time = withTime && choice && this.day && this.location ? { locationId: this.location.id, serviceDate: this.day, groomerId: choice.groomer.id, dropOff: choice.dropOff } : undefined;
    this.drafts.keep(petId, { visitId, isSent, services, isAgain, weeks: this.pickedWeeks, day, time });
    if (entry.kept) this.edit(petId, { kept: undefined });
  }

  /**
   * Brings what is kept for a pet up to what is chosen now, once something is
   * kept. What an earlier booking left stays as it was until the person takes
   * it or chooses anew.
   */
  private keepUp(petId: string, { withTime = true } = {}): void {
    const entry = this.entry(petId);
    if (!entry || entry.saved || entry.kept || this.drafts.read(petId)?.visitId !== entry.visitId) return;
    if (entry.services.length === 0 && !entry.isAgain && !entry.mayBeSaved) this.drafts.forget(petId);
    else this.keep(petId, { withTime });
  }

  /** Goes on with the booking that was left, as far as the salon still offers it. */
  async useKept(petId: string): Promise<void> {
    const entry = this.entry(petId);
    if (!entry?.kept || !this.rules || this.working) return;
    const { services, isAgain, weeks, day, time } = entry.kept;
    const offered = new Set(this.servicesFor(petId).map((offer) => offer.service.id));
    this.pickedWeeks = weeks ?? this.pickedWeeks;
    this.edit(petId, { services: services.filter((id) => offered.has(id)), isAgain: isAgain && entry.last !== undefined, kept: undefined, trouble: stillUnsure(entry) });
    const groomer = this.rules.groomers.find((one) => one.id === time?.groomerId);
    const place = this.rules.locations.find((one) => one.id === time?.locationId);
    const canMove = place?.id === this.location?.id || this.pets.length === 1;
    // Without a time, the day alone comes back. Several pets share one, so there it stays the one on the page.
    if (!time && day && day >= this.today && this.pets.length === 1) {
      this.day = day;
      this.choosesDate = true;
    }
    if (!time || !groomer || !place || !canMove || time.serviceDate < this.today) return this.readAgain();
    this.location = place;
    this.choosesDate = true;
    if (this.day !== time.serviceDate) this.clearChoices();
    this.day = time.serviceDate;
    this.edit(petId, { choice: { groomer: { id: groomer.id, name: groomer.name }, dropOff: time.dropOff } });
    await this.readAllTimes();
    const now = this.entry(petId);
    if (now?.open && !now.choice) this.edit(petId, { trouble: { kind: "booking", reason: "full" } });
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
    if (this.working || (this.suggestsDates && this.isFindingDays) || this.pets.length === 0 || this.isDone) return false;
    if (this.needsDeposit && this.depositCents === 0) return false;
    // While its services or its day are being read again, the time and the price on the page are those of before.
    return this.pets.every((entry) => entry.saved || (entry.choice && entry.services.length > 0 && !entry.isReading));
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
    // The dates made way for the times of one day, and a pet that was not tried has none yet.
    if (!this.suggestsDates) await Promise.all(this.waiting.filter((entry) => !entry.open && !entry.isReading && !entry.readFailure).map((entry) => this.readTimes(entry.pet.id)));
  }

  /** @returns False when the pets after this one should not be tried either. */
  private async book(petId: string): Promise<boolean> {
    const entry = this.entry(petId);
    if (!entry?.choice || !this.location || !this.day) return true;
    this.working = { kind: "booking", pet: entry.pet.name };
    const wasUnsure = entry.mayBeSaved === true;
    this.edit(petId, { trouble: undefined, isHere: this.purpose === "walkIn" && !entry.choice.isLater, mayBeSaved: true });
    const again = this.unsent.get(petId);
    const { visit, attempt } = again ?? { visit: this.visitFor(entry, entry.choice, this.location.id, this.day), attempt: { key: newId(), at: this.now() } };
    this.keep(petId);
    try {
      const detail = await this.session.desk.booking.book(visit, this.salon.businessId, attempt);
      // The same request again gets its first answer, so the visit may have been called off since. Only the visit itself says.
      if (again) return await this.findSaved(petId);
      this.saved(petId, detail);
      return true;
    } catch (error) {
      const failure = this.noted(error);
      this.unsent.delete(petId);
      if (failure.kind === "signedOut") return false;
      if (failure.kind === "booking") {
        this.notSaved(petId);
        if (failure.reason === "depositNeeded") this.needsDeposit = true;
        const pickAgain = timeRefusals.includes(failure.reason);
        // Another time that day comes first. The dates are one press away.
        if (pickAgain) this.choosesDate = true;
        this.edit(petId, { trouble: failure, ...(pickAgain ? { choice: undefined } : {}) });
        if (failure.reason === "serviceRetired" || failure.reason === "noPrice") await this.readServicesAgain(petId);
        else if (pickAgain) await this.readTimes(petId);
        // A household that needs a deposit needs it for each of its pets.
        return failure.reason !== "depositNeeded";
      }
      if (failure.kind === "invalid" && failure.fields.includes("id")) return this.findSaved(petId, { wasSavedBefore: true });
      this.edit(petId, { trouble: failure });
      if (failure.kind === "invalid" || failure.kind === "notFound" || failure.kind === "refused" || failure.kind === "conflict") {
        // This one was not saved. It says nothing about a try before it.
        if (!wasUnsure) this.notSaved(petId);
        return failure.kind === "invalid" || failure.kind === "notFound";
      }
      this.unsent.set(petId, { visit, attempt });
      // A server that is busy did not even look at it.
      if (failure.kind === "wait" && !wasUnsure) this.notSaved(petId);
      else this.inDoubt.add(petId);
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
   * Reads a visit the server already has, and takes it as it stands now.
   * `wasSavedBefore` when an earlier try was saved, its answer was lost and
   * something else may have been chosen since. While it cannot be read,
   * nobody says it is booked, and the same try can go again.
   */
  private async findSaved(petId: string, { wasSavedBefore = false } = {}): Promise<boolean> {
    const entry = this.entry(petId);
    if (!entry) return true;
    let detail: VisitDetail;
    try {
      ({ detail } = await this.session.desk.booking.booked(entry.visitId, this.salon.businessId));
    } catch (error) {
      this.edit(petId, { trouble: this.noted(error) });
      if (!entry.saved) this.inDoubt.add(petId);
      return false;
    }
    if (!isBooking(detail.visit.status)) return this.bookAnew(petId);
    this.edit(petId, { wasSavedBefore });
    this.saved(petId, detail);
    return true;
  }

  /** The visit was called off, so the pet has none. What is chosen now becomes a visit of its own. */
  private bookAnew(petId: string): Promise<boolean> {
    this.unsent.delete(petId);
    this.inDoubt.delete(petId);
    this.checkIns.delete(petId);
    this.edit(petId, { visitId: newId(), mayBeSaved: false, saved: undefined, wasSavedBefore: false });
    return this.book(petId);
  }

  private async checkIn(entry: PetBooking): Promise<boolean> {
    const petId = entry.pet.id;
    this.working = { kind: "checkingIn", pet: entry.pet.name };
    this.edit(petId, { trouble: undefined });
    const again = this.checkIns.get(petId);
    const attempt = again ?? { key: newId(), at: this.now() };
    this.checkIns.set(petId, attempt);
    try {
      const detail = await this.session.salon.apply({ kind: "checkIn" }, entry.visitId, this.salon.businessId, attempt);
      if (!again) {
        this.saved(petId, detail);
        return true;
      }
    } catch (error) {
      const failure = this.noted(error);
      if (failure.kind !== "moved" && failure.kind !== "conflict") {
        this.edit(petId, { trouble: failure });
        return failure.kind !== "signedOut";
      }
    }
    // Someone at the salon got to the visit first, or this is the answer to an earlier try. Where it stands now decides.
    const goesOn = await this.findSaved(petId);
    const now = this.entry(petId);
    return goesOn && now && now.visitId !== entry.visitId && this.awaitsCheckIn(now) ? this.checkIn(now) : goesOn;
  }

  private saved(petId: string, detail: VisitDetail): void {
    this.unsent.delete(petId);
    this.inDoubt.delete(petId);
    this.drafts.forget(petId);
    this.edit(petId, { saved: detail, trouble: undefined, mayBeSaved: false, bookedBefore: undefined });
    this.onSaved(detail.visit);
  }

  /** The server said no, so nothing of the pet's was saved. */
  private notSaved(petId: string): void {
    this.inDoubt.delete(petId);
    this.edit(petId, { mayBeSaved: false });
    if (this.purpose === "walkIn") this.drafts.forget(petId);
    else this.keep(petId);
  }

  private async readServicesAgain(petId: string): Promise<void> {
    await this.readRulesAgain();
    this.edit(petId, { choice: undefined });
    await (this.suggestsDates ? this.readDays() : this.readTimes(petId));
  }

  /** The services as the salon offers them now. One it stopped offering leaves every pet that waits. */
  private async readRulesAgain(): Promise<void> {
    try {
      this.rules = await this.session.desk.booking.rules(this.salon.businessId);
    } catch (error) {
      this.noted(error);
    }
    for (const { pet, services } of this.waiting) {
      const offered = new Set(this.servicesFor(pet.id).map((offer) => offer.service.id));
      this.edit(pet.id, { services: services.filter((id) => offered.has(id)) });
    }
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
