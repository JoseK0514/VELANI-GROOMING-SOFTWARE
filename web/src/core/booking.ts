import type { components } from "@/api/schema";
import { type UnpaidVisit, unpaidVisits } from "./clients";
import { call } from "./http";
import { detailFrom, type Attempt, type DayVisit, type PersonRef, type PetSize, type TwoNames, type VisitDetail, visitFrom } from "./salon";

type Schemas = components["schemas"];


/** One location, as far as booking needs to know it. Times of day are the salon's, such as "08:00". */
export interface BookingLocation {
  id: string;
  name: string;
  timeZone: string;
  holdingPlaces: number;
  dropOffWindows: { id: string; opensAt: string; closesAt: string }[];
  /** A weekday that is missing is a day the salon is closed. 0 is Sunday. */
  hours: { weekday: number; opensAt: string; closesAt: string }[];
}

export type { PetSize };

export interface PriceRange {
  fromCents: number;
  toCents: number;
}

export interface BookableService {
  id: string;
  name: TwoNames;
  isAddOn: boolean;
  /** What the salon charges for each size. A size that is missing has no price. */
  prices: Partial<Record<PetSize, PriceRange>>;
}

export interface BookingGroomer {
  id: string;
  name: string;
  serviceIds: string[];
  shifts: { locationId: string; weekday: number; startsAt: string; endsAt: string }[];
}

/** How this salon takes bookings, as its owner set it up. */
export interface BookingRules {
  offersWindows: boolean;
  offersExactTimes: boolean;
  locations: BookingLocation[];
  /** The services the salon offers now, in its own order. */
  services: BookableService[];
  groomers: BookingGroomer[];
}

/** Something an owner has to set up before the salon can take a booking. */
export type Gap = "hours" | "dropOffTimes" | "services" | "prices" | "groomers" | "groomerServices" | "shifts";

export function gapsOf(rules: BookingRules, location: BookingLocation): Gap[] {
  const gaps: Gap[] = [];
  if (location.hours.length === 0) gaps.push("hours");
  if (!rules.offersExactTimes && (!rules.offersWindows || location.dropOffWindows.length === 0)) gaps.push("dropOffTimes");
  if (rules.services.length === 0) gaps.push("services");
  else if (rules.services.every((service) => Object.keys(service.prices).length === 0)) gaps.push("prices");
  if (rules.groomers.length === 0) gaps.push("groomers");
  else {
    if (rules.services.length > 0 && rules.groomers.every((groomer) => groomer.serviceIds.length === 0)) gaps.push("groomerServices");
    if (rules.groomers.every((groomer) => groomer.shifts.every((shift) => shift.locationId !== location.id))) gaps.push("shifts");
  }
  return gaps;
}

/** A visit on the calendar. */
export interface CalendarVisit {
  serviceDate: string;
  visit: DayVisit;
}

/** How full a day gets, by the server's count. */
export interface DayPlaces {
  holdingPlaces: number;
  /** The most places booked at any one moment of the day. */
  plannedPlaces: number;
}

export interface HouseholdPet {
  id: string;
  name: string;
  size: PetSize;
  /** False for a pet that was archived or died. */
  isActive: boolean;
}

export interface Household {
  id: string;
  name: string;
  phone?: string;
  pets: HouseholdPet[];
  /** What it still owes from earlier visits. A search does not say, and neither does the server to a groomer. */
  unpaid?: UnpaidVisit[];
}

export interface HouseholdPage {
  households: Household[];
  /** The salon has more that match than the server sent. */
  hasMore: boolean;
}

/** What booking needs from a pet's record. */
export interface PetFile {
  usualGroomerId?: string;
  /** How often the pet comes, in weeks. */
  usualWeeks?: number;
  /** Prices agreed for this pet, by service. They stand in for the price of its size. */
  agreedCents: Record<string, number>;
}

/** What a service costs for this pet, as the salon wrote it. Undefined when the salon has no price for it. */
export function priceFor(service: BookableService, size: PetSize, file: PetFile | undefined): PriceRange | undefined {
  const agreed = file?.agreedCents[service.id];
  return agreed === undefined ? service.prices[size] : { fromCents: agreed, toCents: agreed };
}

export type DropOff = { kind: "window"; id: string; from: Date; to: Date } | { kind: "exact"; at: Date };

export const startOf = (dropOff: DropOff): Date => (dropOff.kind === "window" ? dropOff.from : dropOff.at);
export const endOf = (dropOff: DropOff): Date => (dropOff.kind === "window" ? dropOff.to : dropOff.at);
export const sameTime = (one: DropOff, other: DropOff): boolean =>
  one.kind === other.kind && startOf(one).getTime() === startOf(other).getTime() && endOf(one).getTime() === endOf(other).getTime();

export interface OpenTime {
  dropOff: DropOff;
  placesLeft: number;
}

/** One groomer and the times that still have a place. None, when the groomer is full or the day is over. */
export interface GroomerTimes {
  groomer: PersonRef;
  times: OpenTime[];
}

/** What the server offers for one pet, its services and one day. */
export interface OpenTimes {
  price: PriceRange;
  minutes: number;
  groomers: GroomerTimes[];
}

export interface TimesQuestion {
  locationId: string;
  serviceDate: string;
  petId: string;
  serviceIds: string[];
  batherId?: string;
  /** The visit being moved. Its own place counts as free. */
  movingVisitId?: string;
}

/** Which days have room for these pets at once, each with its own services. */
export interface DaysQuestion {
  locationId: string;
  from: string;
  pets: {
    petId: string;
    serviceIds: string[];
    /** Left out, any groomer who does the services will do. */
    groomerId?: string;
    /** The salon's clock time of the last drop-off, to stay near it. */
    near?: { time: string; isWindow: boolean };
  }[];
}

/** A day with room, and the place of each pet on it. */
export interface SuitableDay {
  serviceDate: string;
  places: { petId: string; groomer: PersonRef; dropOff: DropOff }[];
}

export interface SuitableDays {
  from: string;
  /** The last day the server looked at. */
  until: string;
  quotes: { petId: string; price: PriceRange; minutes: number }[];
  days: SuitableDay[];
}

export interface NewVisit {
  /** Chosen by the app, so the same visit can never be booked twice. */
  id: string;
  locationId: string;
  petId: string;
  serviceIds: string[];
  groomerId: string;
  serviceDate: string;
  dropOff: DropOff;
  depositCents?: number;
  /** Joins the visits of pets that come together. */
  groupId?: string;
}

/** A visit and what the server needs to be asked about moving it. */
export interface BookedVisit {
  detail: VisitDetail;
  locationId: string;
  serviceDate: string;
  petId: string;
}

export type BookingChange =
  | { kind: "move"; serviceDate: string; dropOff: DropOff; groomerId: string }
  | { kind: "reassign"; groomerId: string }
  | { kind: "services"; serviceIds: string[] }
  | { kind: "confirm" }
  | { kind: "cancel"; reason: string }
  | { kind: "noShow" };

/** The calendar and booking, in the app's own types. */
export interface BookingAPI {
  rules(businessId: string): Promise<BookingRules>;
  /** Every visit from one date to another, both included, whatever became of it. */
  visits(from: string, to: string, locationId: string, businessId: string): Promise<CalendarVisit[]>;
  places(serviceDate: string, locationId: string, businessId: string): Promise<DayPlaces>;
  households(search: string, businessId: string): Promise<HouseholdPage>;
  household(customerId: string, businessId: string): Promise<Household>;
  petFile(petId: string, businessId: string): Promise<PetFile>;
  /** The pet's most recent completed visit. Undefined for a pet that has none. */
  lastVisit(petId: string, businessId: string): Promise<BookedVisit | undefined>;
  openTimes(question: TimesQuestion, businessId: string): Promise<OpenTimes>;
  /** The next three days with room, by the server's own rules. Nothing is held. */
  suitableDays(question: DaysQuestion, businessId: string): Promise<SuitableDays>;
  book(visit: NewVisit, businessId: string, attempt: Attempt): Promise<VisitDetail>;
  booked(visitId: string, businessId: string): Promise<BookedVisit>;
  change(change: BookingChange, visitId: string, businessId: string, attempt: Attempt): Promise<VisitDetail>;
}

const dropOffBody = (dropOff: DropOff): Schemas["DropOffChoice"] =>
  dropOff.kind === "window" ? { windowId: dropOff.id } : { exactTime: dropOff.at.toISOString() };

function householdFrom(customer: Schemas["CustomerSummary"]): Household {
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.primaryContact?.phone ?? undefined,
    pets: customer.pets.map(petFrom),
  };
}

const petFrom = (pet: Schemas["PetSummary"]): HouseholdPet => ({ id: pet.id, name: pet.name, size: pet.size, isActive: pet.status === "active" });

const query = (values: Record<string, string | number | undefined>, services: string[] = []): string => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value !== undefined) params.set(name, String(value));
  for (const id of services) params.append("serviceIds", id);
  return `?${params}`;
};

export const liveBooking: BookingAPI = {
  async rules(businessId) {
    const base = `/businesses/${businessId}`;
    const [business, locations, services, members] = await Promise.all([
      call<Schemas["Business"]>("GET", base),
      call<Schemas["LocationList"]>("GET", `${base}/locations`),
      call<Schemas["ServiceList"]>("GET", `${base}/services`),
      call<Schemas["MemberList"]>("GET", `${base}/members`),
    ]);
    return {
      offersWindows: business.body.offersDropOffWindows,
      offersExactTimes: business.body.offersExactTimes,
      locations: locations.body.items
        .filter((location) => location.archivedAt === null)
        .map(({ id, name, timeZone, holdingPlaces, dropOffWindows, hours }) => ({ id, name, timeZone, holdingPlaces, dropOffWindows, hours })),
      services: services.body.items
        .filter((service) => service.retiredAt === null)
        .map((service) => ({
          id: service.id,
          name: { en: service.nameEn, es: service.nameEs },
          isAddOn: service.kind === "add_on",
          prices: Object.fromEntries(service.prices.map((price) => [price.size, { fromCents: price.priceFromCents, toCents: price.priceToCents }])),
        })),
      groomers: members.body.items
        .filter((member) => member.isGroomer && member.status !== "removed")
        // A groomer sees only the names of the others, and never books.
        .map((member) => ({
          id: member.id,
          name: member.name,
          serviceIds: "serviceIds" in member ? member.serviceIds : [],
          shifts: "shifts" in member ? member.shifts : [],
        })),
    };
  },
  async visits(from, to, locationId, businessId) {
    const found: CalendarVisit[] = [];
    let cursor: string | undefined;
    do {
      const page: Schemas["AppointmentRowPage"] = (
        await call<Schemas["AppointmentRowPage"]>("GET", `/businesses/${businessId}/appointments${query({ from, to, locationId, limit: 100, cursor })}`)
      ).body;
      found.push(...page.items.map((row) => ({ serviceDate: row.serviceDate, visit: visitFrom(row) })));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return found;
  },
  async places(serviceDate, locationId, businessId) {
    const answer = await call<Schemas["Day"]>("GET", `/businesses/${businessId}/locations/${locationId}/days/${serviceDate}`);
    return { holdingPlaces: answer.body.occupancy.holdingPlaces, plannedPlaces: answer.body.occupancy.plannedPeakPlaces };
  },
  async households(search, businessId) {
    const text = search.trim();
    const answer = await call<Schemas["CustomerPage"]>("GET", `/businesses/${businessId}/customers${query({ search: text || undefined, limit: 50 })}`);
    return {
      households: answer.body.items.filter((customer) => customer.archivedAt === null).map(householdFrom),
      hasMore: answer.body.nextCursor !== null,
    };
  },
  async household(customerId, businessId) {
    const customer = (await call<Schemas["Customer"]>("GET", `/businesses/${businessId}/customers/${customerId}`)).body;
    const contacts = customer.contacts.filter((contact) => contact.archivedAt === null);
    return {
      id: customer.id,
      name: customer.name,
      phone: (contacts.find((contact) => contact.isPrimary) ?? contacts[0])?.phone ?? undefined,
      pets: customer.pets.map(petFrom),
      unpaid: unpaidVisits(customer),
    };
  },
  async petFile(petId, businessId) {
    const profile = (await call<Schemas["PetProfile"]>("GET", `/businesses/${businessId}/pets/${petId}`)).body;
    return {
      usualGroomerId: profile.pet.preferredGroomerId ?? undefined,
      usualWeeks: profile.pet.usualIntervalWeeks ?? undefined,
      agreedCents: Object.fromEntries(profile.servicePrices.flatMap((price) => (price.priceCents === null ? [] : [[price.serviceId, price.priceCents]]))),
    };
  },
  async lastVisit(petId, businessId) {
    const card = (await call<Schemas["GroomCard"]>("GET", `/businesses/${businessId}/pets/${petId}/groom-card`)).body;
    return card.latestVisit ? this.booked(card.latestVisit.appointmentId, businessId) : undefined;
  },
  async suitableDays(question, businessId) {
    const answer = (await call<Schemas["OpenDays"]>("POST", `/businesses/${businessId}/availability/days`, { body: question satisfies Schemas["FindOpenDaysBody"] })).body;
    return {
      from: answer.from,
      until: answer.until,
      quotes: answer.pets.map((pet) => ({ petId: pet.petId, price: { fromCents: pet.quotedFromCents, toCents: pet.quotedToCents }, minutes: pet.totalMinutes })),
      days: answer.days.map((day) => ({
        serviceDate: day.serviceDate,
        places: day.pets.flatMap(({ petId, groomer, windowId, dropOffFrom, dropOffTo }) =>
          groomer
            ? [
                {
                  petId,
                  groomer: { id: groomer.id, name: groomer.name },
                  dropOff: windowId ? { kind: "window" as const, id: windowId, from: new Date(dropOffFrom), to: new Date(dropOffTo) } : { kind: "exact" as const, at: new Date(dropOffFrom) },
                },
              ]
            : [],
        ),
      })),
    };
  },
  async openTimes(question, businessId) {
    const { locationId, serviceDate, petId, batherId, movingVisitId } = question;
    const answer = await call<Schemas["Availability"]>(
      "GET",
      `/businesses/${businessId}/availability${query({ locationId, serviceDate, petId, batherId, movingAppointmentId: movingVisitId }, question.serviceIds)}`,
    );
    return {
      price: { fromCents: answer.body.quotedFromCents, toCents: answer.body.quotedToCents },
      minutes: answer.body.totalMinutes,
      groomers: answer.body.groomers.flatMap(({ groomer, windows, exactTimes }) =>
        groomer
          ? [
              {
                groomer: { id: groomer.id, name: groomer.name },
                times: [
                  ...windows.map((window): OpenTime => ({
                    dropOff: { kind: "window", id: window.windowId, from: new Date(window.dropOffFrom), to: new Date(window.dropOffTo) },
                    placesLeft: window.placesLeft,
                  })),
                  ...exactTimes.map((time): OpenTime => ({ dropOff: { kind: "exact", at: new Date(time.exactTime) }, placesLeft: time.placesLeft })),
                ],
              },
            ]
          : [],
      ),
    };
  },
  async book(visit, businessId, attempt) {
    const body: Schemas["CreateAppointmentBody"] = {
      id: visit.id,
      locationId: visit.locationId,
      petId: visit.petId,
      serviceIds: visit.serviceIds,
      groomerId: visit.groomerId,
      serviceDate: visit.serviceDate,
      dropOff: dropOffBody(visit.dropOff),
      ...(visit.depositCents ? { depositRequiredCents: visit.depositCents } : {}),
      ...(visit.groupId ? { groupId: visit.groupId } : {}),
    };
    return detailFrom((await call<Schemas["Appointment"]>("POST", `/businesses/${businessId}/appointments`, { body, idempotencyKey: attempt.key })).body);
  },
  async booked(visitId, businessId) {
    const appointment = (await call<Schemas["Appointment"]>("GET", `/businesses/${businessId}/appointments/${visitId}`)).body;
    return { detail: detailFrom(appointment), locationId: appointment.locationId, serviceDate: appointment.serviceDate, petId: appointment.pet.id };
  },
  async change(change, visitId, businessId, attempt) {
    const send = async (path: string, body?: object, method: "POST" | "PUT" = "POST") =>
      detailFrom((await call<Schemas["Appointment"]>(method, `/businesses/${businessId}/appointments/${visitId}${path}`, { body, idempotencyKey: attempt.key })).body);
    switch (change.kind) {
      case "move":
        return send("/reschedule", {
          serviceDate: change.serviceDate,
          dropOff: dropOffBody(change.dropOff),
          groomerId: change.groomerId,
        } satisfies Schemas["RescheduleAppointmentBody"]);
      case "reassign":
        return send("/reassign", { groomerId: change.groomerId } satisfies Schemas["ReassignAppointmentBody"]);
      case "services":
        return send("/services", { serviceIds: change.serviceIds } satisfies Schemas["ReplaceAppointmentServicesBody"], "PUT");
      case "confirm":
        return send("/confirm");
      case "cancel":
        return send("/cancel", { reason: change.reason } satisfies Schemas["CancelAppointmentBody"]);
      case "noShow":
        return send("/no-show");
    }
  },
};
