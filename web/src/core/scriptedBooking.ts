import {
  type BookedVisit,
  type BookingAPI,
  type BookingChange,
  type BookingRules,
  type CalendarVisit,
  type DayPlaces,
  type DaysQuestion,
  type DropOff,
  endOf,
  type Household,
  type HouseholdPage,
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
  type TimesQuestion,
} from "./booking";
import { addDays, weekdayOf } from "./bookingDates";
import type { BookingRefusal } from "./bookingRefusals";
import { type Failure, fail } from "./failure";
import type { Attempt, VisitDetail, VisitStatus } from "./salon";
import { serviceDate } from "./dayWords";
import { type ScriptedSalon, stepsFrom } from "./scripted";

export type BookingCall = "rules" | "visits" | "places" | "households" | "household" | "petFile" | "lastVisit" | "openTimes" | "suitableDays" | "book" | "booked" | "change";

export interface BookingScript {
  rules: BookingRules;
  households?: Household[];
  files?: Record<string, PetFile>;
  /** The visits already on the calendar. */
  visits?: CalendarVisit[];
  /** Each of them in full, for the ones a test opens. */
  details?: BookedVisit[];
  /** The latest completed visit of each pet that has one. */
  lastVisits?: Record<string, BookedVisit>;
  places?: DayPlaces;
  /** The drop-offs a day offers. Each groomer who does the services and works that day has them all. */
  dropOffs?: (serviceDate: string) => DropOff[];
  /** The visits kept by the salon's own script, so a check-in after a booking finds the visit. */
  salon?: ScriptedSalon;
}

/** A calendar that answers from a script and keeps the server's rules: one pet in each place, and never the same visit twice. */
export class ScriptedBooking implements BookingAPI {
  readonly calls: BookingCall[] = [];
  /** Every booking and change that arrived, in order, whether or not it was a repeat. */
  readonly bookings: { visit: NewVisit; attempt: Attempt }[] = [];
  readonly changes: { change: BookingChange; visitId: string; attempt: Attempt }[] = [];
  readonly questions: TimesQuestion[] = [];
  readonly dayQuestions: DaysQuestion[] = [];
  /** The first and last day of each reading of the calendar. */
  readonly ranges: string[] = [];
  readonly searches: string[] = [];

  private readonly saved = new Map<string, BookedVisit>();
  private readonly failures = new Map<BookingCall, Failure>();
  private readonly refusals = new Map<string, BookingRefusal>();
  private readonly applied = new Set<string>();
  /** What each booking was answered. The same request again gets the same answer, however the visit stands by then. */
  private readonly answers = new Map<string, VisitDetail>();
  private readonly taken = new Set<string>();
  private lostAnswers = 0;
  /** How many answers still come before those are lost. */
  private answersFirst = 0;
  private holds: { calls: readonly BookingCall[]; until: Promise<void> } | undefined;

  constructor(public script: BookingScript) {
    for (const entry of [...(script.details ?? []), ...Object.values(script.lastVisits ?? {})]) this.saved.set(entry.detail.visit.id, entry);
  }

  /** Makes every later call of this kind fail, until `succeed` undoes it. */
  fail(call: BookingCall, failure: Failure): void {
    this.failures.set(call, failure);
  }

  succeed(call: BookingCall): void {
    this.failures.delete(call);
  }

  /** Refuses this pet's bookings and moves, until `accept` undoes it. */
  refuse(petId: string, reason: BookingRefusal): void {
    this.refusals.set(petId, reason);
  }

  accept(petId: string): void {
    this.refusals.delete(petId);
  }

  /** Somebody else takes a groomer's place at a time. */
  take(groomerId: string, dropOff: DropOff): void {
    this.taken.add(placeKey(groomerId, dropOff));
  }

  /** Someone else at the salon moves a visit on. */
  setStatus(visitId: string, status: VisitStatus): void {
    const entry = this.saved.get(visitId);
    if (!entry) return;
    const { groomer, dropOffFrom } = entry.detail.visit;
    // Its place is free for somebody else.
    if (groomer && (status === "cancelled" || status === "no_show")) this.taken.delete(placeKey(groomer.id, { kind: "exact", at: dropOffFrom }));
    this.keep({ ...entry, detail: { ...entry.detail, visit: { ...entry.detail.visit, status, steps: stepsFrom(status) } } });
  }

  /** Saves the next bookings or changes and then loses the answer, as a connection that drops on the way back does. */
  loseAnswers(count: number, { after = 0 } = {}): void {
    this.lostAnswers = count;
    this.answersFirst = after;
  }

  /** Keeps these answers back until the returned function is called. */
  hold(...calls: BookingCall[]): () => void {
    let release = () => {};
    this.holds = {
      calls,
      until: new Promise((resolve) => {
        release = resolve;
      }),
    };
    return release;
  }

  private async run<T>(call: BookingCall, answer: () => T): Promise<T> {
    await Promise.resolve();
    if (this.holds && (this.holds.calls.length === 0 || this.holds.calls.includes(call))) await this.holds.until;
    this.calls.push(call);
    const failure = this.failures.get(call);
    if (failure) throw fail(failure);
    return answer();
  }

  rules(): Promise<BookingRules> {
    return this.run("rules", () => this.script.rules);
  }

  visits(from: string, to: string): Promise<CalendarVisit[]> {
    return this.run("visits", () => {
      this.ranges.push(`${from}/${to}`);
      const known = (this.script.visits ?? []).filter((entry) => !this.saved.has(entry.visit.id));
      const saved = [...this.saved.values()].map((entry) => ({ serviceDate: entry.serviceDate, visit: entry.detail.visit }));
      return [...known, ...saved].filter((entry) => entry.serviceDate >= from && entry.serviceDate <= to);
    });
  }

  places(): Promise<DayPlaces> {
    return this.run("places", () => this.script.places ?? { holdingPlaces: 8, plannedPlaces: 0 });
  }

  households(search: string): Promise<HouseholdPage> {
    return this.run("households", () => {
      this.searches.push(search);
      const text = search.toLowerCase();
      const all = this.script.households ?? [];
      return {
        // The list does not say what a household owes.
        households: all.map((one) => ({ ...one, unpaid: undefined })).filter((one) => [one.name, one.phone ?? "", ...one.pets.map((pet) => pet.name)].some((word) => word.toLowerCase().includes(text))),
        hasMore: false,
      };
    });
  }

  household(customerId: string): Promise<Household> {
    return this.run("household", () => {
      const found = this.script.households?.find((one) => one.id === customerId);
      if (!found) throw fail({ kind: "notFound" });
      return { ...found, unpaid: this.script.salon?.stillUnpaid(found.unpaid) ?? found.unpaid ?? [] };
    });
  }

  petFile(petId: string): Promise<PetFile> {
    return this.run("petFile", () => this.script.files?.[petId] ?? { agreedCents: {} });
  }

  openTimes(question: TimesQuestion): Promise<OpenTimes> {
    return this.run("openTimes", () => {
      this.questions.push(question);
      const weekday = weekdayOf(question.serviceDate);
      const moving = question.movingVisitId ? this.saved.get(question.movingVisitId)?.detail.visit : undefined;
      return {
        price: this.quote(question.petId, question.serviceIds),
        minutes: 90,
        groomers: this.script.rules.groomers
          .filter((groomer) => question.serviceIds.every((id) => groomer.serviceIds.includes(id)))
          .filter((groomer) => groomer.shifts.some((shift) => shift.weekday === weekday))
          .map((groomer) => ({
            groomer: { id: groomer.id, name: groomer.name },
            times: (this.script.dropOffs?.(question.serviceDate) ?? [])
              .filter((dropOff) => {
                const itsOwn = moving?.groomer?.id === groomer.id && moving.dropOffFrom.getTime() === startOf(dropOff).getTime();
                return itsOwn || !this.taken.has(placeKey(groomer.id, dropOff));
              })
              .map((dropOff) => ({ dropOff, placesLeft: 1 })),
          })),
      };
    });
  }

  lastVisit(petId: string): Promise<BookedVisit | undefined> {
    return this.run("lastVisit", () => this.script.lastVisits?.[petId]);
  }

  suitableDays(question: DaysQuestion): Promise<SuitableDays> {
    return this.run("suitableDays", () => {
      this.dayQuestions.push(question);
      // Someone who left the salon takes no appointments.
      const works = (id: string) => this.script.rules.groomers.some((groomer) => groomer.id === id);
      if (question.pets.some(({ groomerId }) => groomerId && !works(groomerId))) throw fail({ kind: "booking", reason: "groomerGone" });
      const days: SuitableDay[] = [];
      let until = question.from;
      for (let ahead = 0; ahead < 28 && days.length < 3; ahead += 1) {
        until = addDays(question.from, ahead);
        const places = this.placesOn(until, question);
        if (places) days.push({ serviceDate: until, places });
      }
      const quotes = question.pets.map(({ petId, serviceIds }) => ({ petId, price: this.quote(petId, serviceIds), minutes: 90 }));
      return { from: question.from, until, quotes, days };
    });
  }

  /** A place for each pet, with one pet in each. Nothing when one of them is left out. */
  private placesOn(day: string, question: DaysQuestion): SuitableDay["places"] | undefined {
    const places: SuitableDay["places"] = [];
    const drops = this.script.dropOffs?.(day) ?? [];
    for (const { petId, serviceIds, groomerId, near } of question.pets) {
      const clock = near && Number(near.time.slice(0, 2)) * 60 + Number(near.time.slice(3));
      const away = (dropOff: DropOff) => {
        if (clock === undefined) return 0;
        const [hour, minute] = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: this.script.rules.locations[0]?.timeZone }).format(startOf(dropOff)).split(":");
        return Math.abs(Number(hour) * 60 + Number(minute) - clock) + ((dropOff.kind === "window") === near?.isWindow ? 0 : 10_000);
      };
      const free = this.script.rules.groomers
        .filter((groomer) => groomerId === undefined || groomer.id === groomerId)
        .filter((groomer) => serviceIds.every((id) => groomer.serviceIds.includes(id)) && groomer.shifts.some((shift) => shift.weekday === weekdayOf(day)))
        .flatMap((groomer) => drops.map((dropOff) => ({ petId, groomer: { id: groomer.id, name: groomer.name }, dropOff })))
        .filter(({ groomer, dropOff }) => !this.taken.has(placeKey(groomer.id, dropOff)) && !places.some((one) => one.groomer.id === groomer.id && sameTime(one.dropOff, dropOff)))
        .sort((one, other) => away(one.dropOff) - away(other.dropOff));
      const [first] = free;
      if (!first) return undefined;
      places.push(first);
    }
    return places;
  }

  book(visit: NewVisit, _businessId: string, attempt: Attempt): Promise<VisitDetail> {
    return this.run("book", () => {
      this.bookings.push({ visit, attempt });
      if (!this.applied.has(attempt.key)) {
        // The server checks the visit's own id before anything else.
        if (this.saved.has(visit.id)) throw fail({ kind: "invalid", fields: ["id"] });
        this.mustFit(visit.petId, visit.groomerId, visit.dropOff);
        this.applied.add(attempt.key);
        this.answers.set(attempt.key, this.detailOf(visit, attempt));
        this.keep({ detail: this.detailOf(visit, attempt), locationId: visit.locationId, serviceDate: visit.serviceDate, petId: visit.petId });
        this.taken.add(placeKey(visit.groomerId, visit.dropOff));
      }
      const now = this.answer(visit.id);
      return this.answers.get(attempt.key) ?? now;
    });
  }

  booked(visitId: string): Promise<BookedVisit> {
    return this.run("booked", () => {
      const found = this.saved.get(visitId);
      if (!found) throw fail({ kind: "notFound" });
      // The salon may have moved it on since.
      return { ...found, detail: this.script.salon?.current(visitId) ?? found.detail };
    });
  }

  change(change: BookingChange, visitId: string, _businessId: string, attempt: Attempt): Promise<VisitDetail> {
    return this.run("change", () => {
      this.changes.push({ change, visitId, attempt });
      const entry = this.saved.get(visitId);
      if (!entry) throw fail({ kind: "notFound" });
      if (!this.applied.has(attempt.key)) {
        const { visit } = entry.detail;
        const allowed = visit.status === "scheduled" || (change.kind === "reassign" && (visit.status === "checked_in" || visit.status === "in_progress"));
        if (!allowed) throw fail({ kind: "moved", conflict: { status: visit.status, at: visit.statusSince } });
        this.keep(this.changed(entry, change, attempt));
        this.applied.add(attempt.key);
      }
      return this.answer(visitId);
    });
  }

  private changed(entry: BookedVisit, change: BookingChange, attempt: Attempt): BookedVisit {
    const { detail } = entry;
    const { visit } = detail;
    const ended = (status: "cancelled" | "no_show", cancellationReason?: string): BookedVisit => ({
      ...entry,
      detail: {
        ...detail,
        cancellationReason,
        visit: { ...visit, status, statusSince: attempt.at, steps: [] },
        events: [...detail.events, { id: `event-${detail.events.length + 1}`, status, from: visit.status, at: attempt.at, actorId: detail.events.at(-1)?.actorId ?? "" }],
      },
    });
    switch (change.kind) {
      case "confirm":
        return { ...entry, detail: { ...detail, visit: { ...visit, isConfirmed: true } } };
      case "cancel":
        return ended("cancelled", change.reason);
      case "noShow":
        return ended("no_show");
      case "reassign":
        this.mustFit(entry.petId, change.groomerId, { kind: "window", id: "", from: visit.dropOffFrom, to: visit.dropOffTo });
        return { ...entry, detail: { ...detail, visit: { ...visit, groomer: this.groomer(change.groomerId) } } };
      case "services": {
        const refusal = this.refusals.get(entry.petId);
        if (refusal) throw fail({ kind: "booking", reason: refusal });
        const services = this.script.rules.services.filter((service) => change.serviceIds.includes(service.id));
        const price = this.quote(entry.petId, change.serviceIds);
        return {
          ...entry,
          detail: {
            ...detail,
            services: services.map((service) => ({ id: service.id, name: service.name, ...this.quote(entry.petId, [service.id]), isAddOn: service.isAddOn })),
            visit: { ...visit, services: services.map((service) => service.name), quotedFromCents: price.fromCents, quotedToCents: price.toCents },
          },
        };
      }
      case "move": {
        this.mustFit(entry.petId, change.groomerId, change.dropOff);
        const from = startOf(change.dropOff);
        const lasts = visit.expectedPickupAt.getTime() - visit.dropOffFrom.getTime();
        return {
          ...entry,
          serviceDate: change.serviceDate,
          detail: {
            ...detail,
            visit: {
              ...visit,
              groomer: this.groomer(change.groomerId),
              dropOffFrom: from,
              dropOffTo: endOf(change.dropOff),
              expectedPickupAt: new Date(from.getTime() + lasts),
              isConfirmed: false,
              steps: stepsFrom("scheduled", change.serviceDate === this.dayOf(attempt)),
            },
          },
        };
      }
    }
  }

  private mustFit(petId: string, groomerId: string, dropOff: DropOff): void {
    const refusal = this.refusals.get(petId);
    if (refusal) throw fail({ kind: "booking", reason: refusal });
    if (this.taken.has(placeKey(groomerId, dropOff))) throw fail({ kind: "booking", reason: "full" });
  }

  private answer(visitId: string): VisitDetail {
    if (this.answersFirst > 0) this.answersFirst -= 1;
    else if (this.lostAnswers > 0) {
      this.lostAnswers -= 1;
      throw fail({ kind: "noAnswer" });
    }
    const entry = this.saved.get(visitId);
    if (!entry) throw fail({ kind: "notFound" });
    return entry.detail;
  }

  private keep(entry: BookedVisit): void {
    this.saved.set(entry.detail.visit.id, entry);
    this.script.salon?.setVisit(entry.detail);
  }

  private dayOf(attempt: Attempt): string {
    return serviceDate(attempt.at, this.script.rules.locations[0]?.timeZone ?? "UTC");
  }

  private groomer(id: string) {
    const found = this.script.rules.groomers.find((groomer) => groomer.id === id);
    return found ? { id: found.id, name: found.name } : undefined;
  }

  private find(petId: string): { household?: Household; pet?: HouseholdPet } {
    const household = this.script.households?.find((one) => one.pets.some((pet) => pet.id === petId));
    return { household, pet: household?.pets.find((pet) => pet.id === petId) };
  }

  private quote(petId: string, serviceIds: string[]): PriceRange {
    const size = this.find(petId).pet?.size ?? "small";
    const prices = this.script.rules.services
      .filter((service) => serviceIds.includes(service.id))
      .map((service) => priceFor(service, size, this.script.files?.[petId]) ?? { fromCents: 0, toCents: 0 });
    return prices.reduce((sum, price) => ({ fromCents: sum.fromCents + price.fromCents, toCents: sum.toCents + price.toCents }), { fromCents: 0, toCents: 0 });
  }

  private detailOf(visit: NewVisit, attempt: Attempt): VisitDetail {
    const { household, pet } = this.find(visit.petId);
    const price = this.quote(visit.petId, visit.serviceIds);
    const services = this.script.rules.services.filter((service) => visit.serviceIds.includes(service.id));
    const from = startOf(visit.dropOff);
    return {
      visit: {
        id: visit.id,
        status: "scheduled",
        statusSince: attempt.at,
        dropOffFrom: from,
        dropOffTo: endOf(visit.dropOff),
        expectedPickupAt: new Date(from.getTime() + 90 * 60_000),
        petId: visit.petId,
        petSize: pet?.size ?? "small",
        petName: pet?.name ?? "",
        alerts: [],
        customerId: household?.id ?? "",
        customerName: household?.name ?? "",
        groomer: this.groomer(visit.groomerId),
        services: services.map((service) => service.name),
        quotedFromCents: price.fromCents,
        quotedToCents: price.toCents,
        isConfirmed: false,
        isPriceAccepted: false,
        dueCents: 0,
        steps: stepsFrom("scheduled", visit.serviceDate === this.dayOf(attempt)),
      },
      contacts: [],
      events: [{ id: "event-1", status: "scheduled", at: attempt.at, actorId: "" }],
      missingAgreements: [],
      missingDocuments: [],
      services: services.map((service) => {
        const range = pet ? (priceFor(service, pet.size, this.script.files?.[visit.petId]) ?? price) : price;
        return { id: service.id, name: service.name, ...range, isAddOn: service.isAddOn };
      }),
    };
  }
}

const placeKey = (groomerId: string, dropOff: DropOff): string => `${groomerId}/${startOf(dropOff).getTime()}`;
