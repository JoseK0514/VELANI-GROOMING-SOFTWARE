import { and, asc, eq, gte, inArray, lte, ne, notInArray, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  type availabilitySchema,
  type CapacityFullData,
  cancelAppointmentBodySchema,
  createAppointmentBodySchema,
  type dropOffChoiceSchema,
  findOpenDaysBodySchema,
  getAvailabilityQuerySchema,
  type openDaysSchema,
  reassignAppointmentBodySchema,
  replaceAppointmentServicesBodySchema,
  rescheduleAppointmentBodySchema,
} from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import {
  type AppointmentRecord,
  appointmentFor,
  awayFromMerges,
  catalogOrder,
  freed,
  inCatalog,
  loadsOn,
  noShowFrom,
  shownAppointment,
  wrongStatus,
} from "./appointments";
import { type Limits, type Load, parts, pickupOf, room } from "./capacity";
import { fits } from "./locations";
import { queueMessage, withdrawMessages } from "./messages";
import { clock, invalid, salonRoute, taken } from "./scope";
import { clockNow, dayAfter, instantsAt, localTimes, nowAt, weekdayOf } from "./zone";

type Availability = z.infer<typeof availabilitySchema>;
type DropOff = z.infer<typeof dropOffChoiceSchema>;
type Business = typeof s.businesses.$inferSelect;
type Location = typeof s.locations.$inferSelect;
type Hours = typeof s.locationHours.$inferSelect;

/** Exact times are offered on the hour and the half hour. */
const slotMinutes = 30;
const minute = 60_000;
const dayLong = 86_400_000;

/** A service as it is kept on an appointment: the name, the time and the price quoted. */
export interface Quoted {
  serviceId: string;
  nameEn: string;
  nameEs: string;
  bathMinutes: number;
  finishMinutes: number;
  quotedFromCents: number;
  quotedToCents: number;
}

const total = (services: Quoted[], field: "bathMinutes" | "finishMinutes" | "quotedFromCents" | "quotedToCents") =>
  services.reduce((sum, service) => sum + service[field], 0);

// ── Holding what a booking depends on ───────────────────────────────────────

/**
 * Bookings that could take the same place wait for one another: everything
 * that adds to a day holds that day, and everything that books a pet holds
 * the pet. The names are taken in one order, so two bookings never wait on
 * each other. A booking also waits for a merge of households to finish, and
 * a merge waits for bookings, because a merge moves pets between households.
 */
async function hold(tx: Transaction, businessId: string, serviceDate: string, petId: string): Promise<void> {
  await awayFromMerges(tx, businessId);
  // A visit can run past midnight, so a booking also holds the day after its own.
  for (const name of [`day:${serviceDate}`, `day:${dayAfter(serviceDate)}`, `pet:${petId}`].sort()) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${businessId}:${name}`}, 0))`);
  }
}

async function businessOf(tx: Transaction, businessId: string): Promise<Business> {
  const [business] = await tx.select().from(s.businesses).where(eq(s.businesses.id, businessId));
  return business!;
}

async function openLocation(tx: Transaction, businessId: string, id: string, path: string): Promise<Location> {
  const [location] = await tx
    .select()
    .from(s.locations)
    .where(and(eq(s.locations.businessId, businessId), eq(s.locations.id, id)));
  if (!location || location.archivedAt) throw invalid(path);
  return location;
}

/** The pet to book, with its household. A pet that is archived or has died, or whose household is archived, is not booked. */
async function bookablePet(tx: Transaction, businessId: string, id: string, path: string) {
  const [found] = await tx
    .select({ pet: s.pets, archivedAt: s.customers.archivedAt })
    .from(s.pets)
    .innerJoin(s.customers, and(eq(s.customers.businessId, businessId), eq(s.customers.id, s.pets.customerId)))
    .where(and(eq(s.pets.businessId, businessId), eq(s.pets.id, id)));
  if (!found) throw invalid(path);
  if (found.pet.status !== "active" || found.archivedAt) throw new Refusal(409, "pet_not_bookable");
  return found.pet;
}

/** How many places a pet takes: two for a large dog, where the salon counts them so. */
const unitsFor = (business: Business, pet: { species: string; size: string }): number =>
  business.largeDogsCountDouble && pet.species === "dog" && (pet.size === "large" || pet.size === "extra_large") ? 2 : 1;

// ── Services: what they take and what they cost for this pet ────────────────

/** Each service is named once. */
function once(serviceIds: string[]): void {
  serviceIds.forEach((id, index) => {
    if (serviceIds.indexOf(id) !== index) throw taken(`serviceIds.${index}`);
  });
}

/**
 * Quotes the services for one pet from the catalog as it is now. A price or
 * a time agreed for this pet comes first. Services in `kept` are already on
 * the appointment and keep what was quoted then.
 */
export async function quote(
  tx: Transaction,
  businessId: string,
  pet: Pick<typeof s.pets.$inferSelect, "id" | "size">,
  serviceIds: string[],
  kept: Quoted[] = [],
  /** Where a service at fault sits in the request. */
  path = (index: number) => `serviceIds.${index}`,
): Promise<Quoted[]> {
  once(serviceIds);
  const fresh = serviceIds.filter((id) => !kept.some((service) => service.serviceId === id));
  const catalog = fresh.length
    ? await tx
        .select()
        .from(s.services)
        .where(and(eq(s.services.businessId, businessId), inArray(s.services.id, fresh)))
    : [];
  serviceIds.forEach((id, index) => {
    if (fresh.includes(id) && !catalog.some((service) => service.id === id)) throw invalid(path(index));
  });
  if (catalog.some((service) => service.retiredAt)) throw new Refusal(409, "service_retired");
  const prices = fresh.length
    ? await tx
        .select()
        .from(s.servicePrices)
        .where(
          and(
            eq(s.servicePrices.businessId, businessId),
            inArray(s.servicePrices.serviceId, fresh),
            eq(s.servicePrices.size, pet.size),
          ),
        )
    : [];
  const agreed = fresh.length
    ? await tx
        .select()
        .from(s.petServicePrices)
        .where(
          and(
            eq(s.petServicePrices.businessId, businessId),
            eq(s.petServicePrices.petId, pet.id),
            inArray(s.petServicePrices.serviceId, fresh),
          ),
        )
    : [];
  return serviceIds.map((id, index) => {
    const earlier = kept.find((service) => service.serviceId === id);
    if (earlier) return earlier;
    const service = catalog.find((entry) => entry.id === id)!;
    const own = agreed.find((entry) => entry.serviceId === id);
    const listed = prices.find((entry) => entry.serviceId === id);
    // A service with no price for this size, and none agreed for this pet, is not offered for it.
    if (own?.priceCents == null && !listed) throw invalid(path(index), "no_price");
    // A time agreed for this pet is split between bath and finish as the service splits its own.
    const minutes = service.bathMinutes + service.finishMinutes;
    const bath =
      own?.durationMinutes == null ? service.bathMinutes : Math.round((own.durationMinutes * service.bathMinutes) / minutes);
    return {
      serviceId: id,
      nameEn: service.nameEn,
      nameEs: service.nameEs,
      bathMinutes: bath,
      finishMinutes: (own?.durationMinutes ?? minutes) - bath,
      quotedFromCents: own?.priceCents ?? listed!.priceFromCents,
      quotedToCents: own?.priceCents ?? listed!.priceToCents,
    };
  });
}

export const storedServices = async (tx: Transaction, businessId: string, appointmentId: string): Promise<Quoted[]> =>
  tx
    .select({
      serviceId: s.appointmentServices.serviceId,
      nameEn: s.appointmentServices.nameEn,
      nameEs: s.appointmentServices.nameEs,
      bathMinutes: s.appointmentServices.bathMinutes,
      finishMinutes: s.appointmentServices.finishMinutes,
      quotedFromCents: s.appointmentServices.quotedFromCents,
      quotedToCents: s.appointmentServices.quotedToCents,
    })
    .from(s.appointmentServices)
    .innerJoin(s.services, inCatalog)
    .where(and(eq(s.appointmentServices.businessId, businessId), eq(s.appointmentServices.appointmentId, appointmentId)))
    .orderBy(...catalogOrder);

// ── Staff: who may take the pet ─────────────────────────────────────────────

/** The members among these who have a shift at the location that weekday and are not away. */
async function working(
  tx: Transaction,
  businessId: string,
  memberIds: string[],
  locationId: string,
  serviceDate: string,
): Promise<{ membershipId: string; startsAt: string; endsAt: string }[]> {
  if (memberIds.length === 0) return [];
  const away = await tx
    .select({ membershipId: s.timeOff.membershipId })
    .from(s.timeOff)
    .where(
      and(
        eq(s.timeOff.businessId, businessId),
        inArray(s.timeOff.membershipId, memberIds),
        lte(s.timeOff.firstDay, serviceDate),
        gte(s.timeOff.lastDay, serviceDate),
      ),
    );
  const shifts = await tx
    .select({ membershipId: s.staffShifts.membershipId, startsAt: s.staffShifts.startsAt, endsAt: s.staffShifts.endsAt })
    .from(s.staffShifts)
    .where(
      and(
        eq(s.staffShifts.businessId, businessId),
        inArray(s.staffShifts.membershipId, memberIds),
        eq(s.staffShifts.locationId, locationId),
        eq(s.staffShifts.weekday, weekdayOf(serviceDate)),
      ),
    )
    .orderBy(asc(s.staffShifts.startsAt));
  return shifts.filter((shift) => !away.some((entry) => entry.membershipId === shift.membershipId));
}

interface Staffing {
  groomerId: string;
  batherId: string | null;
  locationId: string;
  serviceDate: string;
  serviceIds: string[];
  /** The exact drop-off time at the location, HH:MM. It must fall inside one of the groomer's shifts. */
  time?: string;
  /** People the appointment already has, who were checked when they got it. */
  settled?: string[];
}

/**
 * Checks the groomer and the bather, and returns their limits. Their rows
 * are held until the booking is written, so that removing a staff member
 * and booking them cannot pass each other.
 */
async function staffFor(tx: Transaction, businessId: string, want: Staffing): Promise<Map<string, Limits>> {
  if (want.batherId === want.groomerId) throw invalid("batherId");
  const named = [want.groomerId, ...(want.batherId ? [want.batherId] : [])];
  const members = await tx
    .select({
      id: s.memberships.id,
      status: s.memberships.status,
      isGroomer: s.memberships.isGroomer,
      perDay: s.memberships.maxPetsPerDay,
      atOnce: s.memberships.maxPetsAtOnce,
    })
    .from(s.memberships)
    .where(and(eq(s.memberships.businessId, businessId), inArray(s.memberships.id, named)))
    .orderBy(asc(s.memberships.id))
    .for("share");
  const limits = new Map(members.map((member) => [member.id, { perDay: member.perDay, atOnce: member.atOnce }]));
  const settled = want.settled ?? [];
  // Someone invited who has not signed in yet can still be given pets: many groomers never open the app.
  const usable = (id: string) =>
    settled.includes(id) || members.some((member) => member.id === id && member.status !== "removed" && member.isGroomer);
  if (!usable(want.groomerId)) throw invalid("groomerId");
  if (want.batherId && !usable(want.batherId)) throw invalid("batherId");

  const present = await working(tx, businessId, named, want.locationId, want.serviceDate);
  const shiftsOf = (id: string) => present.filter((shift) => shift.membershipId === id);
  if (named.some((id) => !settled.includes(id) && shiftsOf(id).length === 0)) throw new Refusal(409, "outside_shift");
  if (settled.includes(want.groomerId)) return limits;

  const performed = await tx
    .select({ serviceId: s.staffServices.serviceId })
    .from(s.staffServices)
    .where(
      and(
        eq(s.staffServices.businessId, businessId),
        eq(s.staffServices.membershipId, want.groomerId),
        inArray(s.staffServices.serviceId, want.serviceIds),
      ),
    );
  if (performed.length < want.serviceIds.length) throw new Refusal(409, "staff_cannot_perform_service");
  const time = want.time;
  if (time && !shiftsOf(want.groomerId).some((shift) => clock(shift.startsAt) <= time && time < clock(shift.endsAt))) {
    throw new Refusal(409, "outside_shift");
  }
  return limits;
}

// ── Time: when the pet is dropped off ───────────────────────────────────────

const hoursOn = async (tx: Transaction, businessId: string, locationId: string, serviceDate: string): Promise<Hours | undefined> =>
  (
    await tx
      .select()
      .from(s.locationHours)
      .where(
        and(
          eq(s.locationHours.businessId, businessId),
          eq(s.locationHours.locationId, locationId),
          eq(s.locationHours.weekday, weekdayOf(serviceDate)),
        ),
      )
  )[0];

/** The drop-off a booking asks for, as two moments. Equal ends are an exact time. */
async function dropOffTimes(
  tx: Transaction,
  business: Business,
  location: Location,
  serviceDate: string,
  dropOff: DropOff,
): Promise<{ from: Date; to: Date; time?: string }> {
  const now = await nowAt(tx, location.timeZone);
  if (serviceDate < now.day) throw invalid("serviceDate", "past");
  const hours = await hoursOn(tx, business.id, location.id, serviceDate);
  if (!hours) throw invalid("serviceDate", "closed");
  if ("windowId" in dropOff) {
    if (!business.offersDropOffWindows) throw new Refusal(409, "booking_mode_not_offered");
    const [window] = await tx
      .select()
      .from(s.dropOffWindows)
      .where(
        and(
          eq(s.dropOffWindows.businessId, business.id),
          eq(s.dropOffWindows.locationId, location.id),
          eq(s.dropOffWindows.id, dropOff.windowId),
        ),
      );
    if (!window) throw invalid("dropOff.windowId");
    if (!fits(window, hours)) throw invalid("dropOff.windowId", "outside_hours");
    const [from, to] = await instantsAt(tx, location.timeZone, serviceDate, [window.opensAt, window.closesAt]);
    return { from: from!, to: to! };
  }
  if (!business.offersExactTimes) throw new Refusal(409, "booking_mode_not_offered");
  const at = new Date(dropOff.exactTime);
  const [local] = await localTimes(tx, location.timeZone, [at]);
  if (
    at.getTime() % minute !== 0 ||
    local!.day !== serviceDate ||
    local!.time < clock(hours.opensAt) ||
    local!.time >= clock(hours.closesAt)
  ) {
    throw invalid("dropOff.exactTime");
  }
  return { from: at, to: at, time: local!.time };
}

// ── The check itself ────────────────────────────────────────────────────────

/** A pet cannot be in two places: refuses a time that overlaps another of its appointments. */
async function petIsFree(tx: Transaction, businessId: string, petId: string, during: { start: Date; end: Date }, except?: string) {
  const [other] = await tx
    .select({ id: s.appointments.id })
    .from(s.appointments)
    .where(
      and(
        eq(s.appointments.businessId, businessId),
        eq(s.appointments.petId, petId),
        notInArray(s.appointments.status, freed),
        sql`${s.appointments.dropOffFrom} < ${during.end}`,
        sql`${s.appointments.expectedPickupAt} > ${during.start}`,
        except ? ne(s.appointments.id, except) : undefined,
      ),
    )
    .limit(1);
  if (other) throw new Refusal(409, "pet_overlap");
}

interface Context {
  business: Business;
  location: Location;
  petId: string;
  serviceIds: string[];
  /** The appointment being changed. Its own places count as free. */
  except?: string;
  /** The pet's time at the location stays as it is, so the holding places are not checked again. */
  sameStay?: boolean;
}

/**
 * Checks the three limits for an appointment as it would be. When one is
 * full the refusal names it and offers times on the same day that still
 * have room.
 */
async function mustFit(tx: Transaction, candidate: Load, limits: Map<string, Limits>, context: Context): Promise<void> {
  const { business, location, except } = context;
  const span = { start: candidate.from, end: pickupOf(candidate) };
  await petIsFree(tx, business.id, context.petId, span, except);
  const others = (await loadsOn(tx, business.id, candidate.serviceDate, span)).filter((load) => load.id !== except);
  const { left, limit } = room(candidate, others, limits, context.sameStay ? Infinity : location.holdingPlaces);
  if (left >= candidate.units) return;

  const open = await openTimes(tx, business.id, candidate, context);
  const away = (from: string) => Math.abs(new Date(from).getTime() - candidate.from.getTime());
  const alternatives = open
    .flatMap(({ groomer, windows, exactTimes }) => [
      ...windows.map((window) => ({ groomerId: groomer.id, dropOffFrom: window.dropOffFrom, dropOffTo: window.dropOffTo })),
      ...exactTimes.map((time) => ({ groomerId: groomer.id, dropOffFrom: time.exactTime, dropOffTo: time.exactTime })),
    ])
    // The groomer asked for first, then the times nearest the one asked for.
    .sort(
      (a, b) =>
        Number(b.groomerId === candidate.groomerId) - Number(a.groomerId === candidate.groomerId) ||
        away(a.dropOffFrom) - away(b.dropOffFrom),
    )
    .slice(0, 5)
    .map((entry) => ({ serviceDate: candidate.serviceDate, ...entry }));
  const data: CapacityFullData = { limit, alternatives };
  throw new Refusal(409, "capacity_full", { data });
}

/** What the open times of any day depend on: who grooms, how the salon takes drop-offs, and when it is open. */
interface Shop {
  business: Business;
  location: Location;
  groomers: { id: string; name: string }[];
  limits: Map<string, Limits>;
  windows: (typeof s.dropOffWindows.$inferSelect)[];
  hours: Hours[];
  now: { day: string; instant: Date };
}

async function shopOf(tx: Transaction, business: Business, location: Location): Promise<Shop> {
  const everyone = await tx
    .select({
      id: s.memberships.id,
      name: s.memberships.name,
      perDay: s.memberships.maxPetsPerDay,
      atOnce: s.memberships.maxPetsAtOnce,
    })
    .from(s.memberships)
    .where(and(eq(s.memberships.businessId, business.id), ne(s.memberships.status, "removed"), eq(s.memberships.isGroomer, true)))
    .orderBy(asc(s.memberships.name), asc(s.memberships.id));
  return {
    business,
    location,
    groomers: everyone.map(({ id, name }) => ({ id, name })),
    limits: new Map(everyone.map((member) => [member.id, { perDay: member.perDay, atOnce: member.atOnce }])),
    windows: business.offersDropOffWindows
      ? await tx
          .select()
          .from(s.dropOffWindows)
          .where(and(eq(s.dropOffWindows.businessId, business.id), eq(s.dropOffWindows.locationId, location.id)))
          .orderBy(asc(s.dropOffWindows.opensAt), asc(s.dropOffWindows.id))
      : [],
    hours: await tx
      .select()
      .from(s.locationHours)
      .where(and(eq(s.locationHours.businessId, business.id), eq(s.locationHours.locationId, location.id))),
    now: await nowAt(tx, location.timeZone),
  };
}

/** The groomers who perform every one of these services. */
async function performersOf(tx: Transaction, businessId: string, serviceIds: string[]): Promise<Set<string>> {
  const rows = await tx
    .select({ id: s.staffServices.membershipId })
    .from(s.staffServices)
    .where(and(eq(s.staffServices.businessId, businessId), inArray(s.staffServices.serviceId, serviceIds)))
    .groupBy(s.staffServices.membershipId)
    .having(sql`count(*) = ${serviceIds.length}`);
  return new Set(rows.map((row) => row.id));
}

/** One day at a location: who works, the drop-offs it can take, and what is booked. */
interface OpenDay {
  serviceDate: string;
  shifts: { membershipId: string; startsAt: string; endsAt: string }[];
  windows: { id: string; from: Date; to: Date }[];
  /** The exact times of each groomer. */
  exact: Map<string, Date[]>;
  loads: Load[];
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const label = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** @param lasting The longest any of the pets asked about stays, in milliseconds. */
async function openDay(tx: Transaction, shop: Shop, serviceDate: string, lasting: number): Promise<OpenDay> {
  const { business, location } = shop;
  const everyone = shop.groomers.map((member) => member.id);
  const shifts = await working(tx, business.id, everyone, location.id, serviceDate);
  const day: OpenDay = { serviceDate, shifts, windows: [], exact: new Map(), loads: [] };
  const hours = shop.hours.find((entry) => entry.weekday === weekdayOf(serviceDate));
  if (serviceDate < shop.now.day || !hours) return day;

  const windows = shop.windows.filter((window) => fits(window, hours));
  // Exact times: on the hour and the half hour, while the location is open and the groomer is in.
  const slots = new Map<string, string[]>();
  for (const memberId of business.offersExactTimes ? everyone : []) {
    const labels = new Set<string>();
    for (const shift of shifts.filter((entry) => entry.membershipId === memberId)) {
      const first = Math.max(minutesOf(hours.opensAt), minutesOf(shift.startsAt));
      const end = Math.min(minutesOf(hours.closesAt), minutesOf(shift.endsAt));
      for (let at = Math.ceil(first / slotMinutes) * slotMinutes; at < end; at += slotMinutes) labels.add(label(at));
    }
    slots.set(memberId, [...labels].sort());
  }
  const labels = [...new Set([...slots.values()].flat())].sort();
  const moments = await instantsAt(tx, location.timeZone, serviceDate, [
    ...windows.flatMap((window) => [window.opensAt, window.closesAt]),
    ...labels,
  ]);
  if (moments.length === 0) return day;
  day.windows = windows.map((window, index) => ({ id: window.id, from: moments[index * 2]!, to: moments[index * 2 + 1]! }));
  const at = new Map(labels.map((name, index) => [name, moments[windows.length * 2 + index]!]));
  day.exact = new Map([...slots].map(([memberId, names]) => [memberId, names.map((name) => at.get(name)!)]));
  const starts = moments.map((moment) => moment.getTime());
  day.loads = await loadsOn(tx, business.id, serviceDate, {
    start: new Date(Math.min(...starts)),
    end: new Date(Math.max(...starts) + lasting),
  });
  return day;
}

/** A pet that asks for a time, with what decides whether it fits. */
interface Asking {
  load: Load;
  performers: Set<string>;
  /** When the pet is already booked. */
  busy: { from: Date; until: Date }[];
}

const lastingOf = (load: Pick<Load, "bathMinutes" | "finishMinutes">): number => (load.bathMinutes + load.finishMinutes) * minute;

/** From before the first day begins to after a visit on the last one ends, in whatever time zone. */
const around = (first: string, last: string, lasting: number): { start: Date; end: Date } => ({
  start: new Date(Date.parse(`${first}T00:00:00Z`) - dayLong),
  end: new Date(Date.parse(`${last}T00:00:00Z`) + 2 * dayLong + lasting),
});

/** When the pet is somewhere else between two moments. */
const busyTimes = (tx: Transaction, businessId: string, petId: string, during: { start: Date; end: Date }, except?: string) =>
  tx
    .select({ from: s.appointments.dropOffFrom, until: s.appointments.expectedPickupAt })
    .from(s.appointments)
    .where(
      and(
        eq(s.appointments.businessId, businessId),
        eq(s.appointments.petId, petId),
        notInArray(s.appointments.status, freed),
        sql`${s.appointments.dropOffFrom} < ${during.end}`,
        sql`${s.appointments.expectedPickupAt} > ${during.start}`,
        except ? ne(s.appointments.id, except) : undefined,
      ),
    );

/**
 * The drop-off windows and exact times of the day that pass every limit, for
 * each groomer who performs the services and works that day. `others` are the
 * appointments that take a place.
 */
function timesOn(shop: Shop, day: OpenDay, asking: Asking, others: Load[], only?: string): Availability["groomers"] {
  const { load } = asking;
  const works = (id: string) => day.shifts.some((shift) => shift.membershipId === id);
  const groomers = shop.groomers.filter(
    (member) =>
      (only === undefined || member.id === only) && member.id !== load.batherId && asking.performers.has(member.id) && works(member.id),
  );
  const batherWorks = !load.batherId || works(load.batherId);

  /** Places left for the pet at one time with one groomer, or nothing when it does not fit. */
  const placesLeft = (groomerId: string, from: Date, to: Date): number | undefined => {
    if (!batherWorks || to < shop.now.instant) return undefined;
    const candidate: Load = { ...load, serviceDate: day.serviceDate, groomerId, from, to };
    const until = pickupOf(candidate);
    if (asking.busy.some((other) => other.from < until && other.until > from)) return undefined;
    const { left } = room(candidate, others, shop.limits, shop.location.holdingPlaces);
    return left >= load.units ? left : undefined;
  };

  return groomers.map((groomer) => ({
    groomer,
    windows: day.windows.flatMap(({ id, from, to }) => {
      const left = placesLeft(groomer.id, from, to);
      return left === undefined
        ? []
        : [{ windowId: id, dropOffFrom: from.toISOString(), dropOffTo: to.toISOString(), placesLeft: left }];
    }),
    exactTimes: (day.exact.get(groomer.id) ?? []).flatMap((at) => {
      const left = placesLeft(groomer.id, at, at);
      return left === undefined ? [] : [{ exactTime: at.toISOString(), placesLeft: left }];
    }),
  }));
}

/** The open times of one day for one pet. */
async function openTimes(
  tx: Transaction,
  businessId: string,
  load: Load,
  context: Context,
  only?: string,
): Promise<Availability["groomers"]> {
  const shop = await shopOf(tx, context.business, context.location);
  const lasting = lastingOf(load);
  const day = await openDay(tx, shop, load.serviceDate, lasting);
  const asking: Asking = {
    load,
    performers: await performersOf(tx, businessId, context.serviceIds),
    busy: await busyTimes(tx, businessId, context.petId, around(load.serviceDate, load.serviceDate, lasting), context.except),
  };
  return timesOn(shop, day, asking, day.loads.filter((other) => other.id !== context.except), only);
}

export const getAvailability = salonRoute(
  "getAvailability",
  { query: getAvailabilityQuerySchema, lists: ["serviceIds"] },
  async ({ tx, businessId, query }): Promise<Availability> => {
    const business = await businessOf(tx, businessId);
    const location = await openLocation(tx, businessId, query.locationId, "locationId");
    const pet = await bookablePet(tx, businessId, query.petId, "petId");
    const [moving] = query.movingAppointmentId
      ? await tx
          .select({ id: s.appointments.id, units: s.appointments.capacityUnits })
          .from(s.appointments)
          .where(
            and(
              eq(s.appointments.businessId, businessId),
              eq(s.appointments.id, query.movingAppointmentId),
              eq(s.appointments.petId, pet.id),
            ),
          )
      : [];
    if (query.movingAppointmentId && !moving) throw invalid("movingAppointmentId");
    // A move keeps what was booked, so a service that changed or left the catalog since then still has times.
    const kept = moving ? await storedServices(tx, businessId, moving.id) : [];
    const services = await quote(tx, businessId, pet, query.serviceIds, kept);
    const members = [query.groomerId, query.batherId].filter((id): id is string => id !== undefined);
    const known = members.length
      ? await tx
          .select({ id: s.memberships.id })
          .from(s.memberships)
          .where(
            and(
              eq(s.memberships.businessId, businessId),
              inArray(s.memberships.id, members),
              ne(s.memberships.status, "removed"),
              eq(s.memberships.isGroomer, true),
            ),
          )
      : [];
    if (query.groomerId && !known.some((member) => member.id === query.groomerId)) throw invalid("groomerId");
    if (query.batherId && !known.some((member) => member.id === query.batherId)) throw invalid("batherId");
    const asking: Load = {
      id: "",
      locationId: location.id,
      serviceDate: query.serviceDate,
      groomerId: "",
      batherId: query.batherId ?? null,
      units: moving?.units ?? unitsFor(business, pet),
      from: new Date(0),
      to: new Date(0),
      bathMinutes: total(services, "bathMinutes"),
      finishMinutes: total(services, "finishMinutes"),
      leftAt: null,
    };
    return {
      locationId: location.id,
      serviceDate: query.serviceDate,
      petId: pet.id,
      quotedFromCents: total(services, "quotedFromCents"),
      quotedToCents: total(services, "quotedToCents"),
      totalMinutes: asking.bathMinutes + asking.finishMinutes,
      groomers: await openTimes(
        tx,
        businessId,
        asking,
        { business, location, petId: pet.id, serviceIds: query.serviceIds, except: query.movingAppointmentId },
        query.groomerId,
      ),
    };
  },
);

/** How far ahead of the day asked for the server looks, and how many days it answers with. */
const daysLookedAt = 28;
const daysFound = 3;
/** How many times the pets of one day are placed again before the day counts as full. */
const mostLooks = 150;

type OpenDays = z.infer<typeof openDaysSchema>;
type Place = OpenDays["days"][number]["pets"][number];
type Wish = z.infer<typeof findOpenDaysBodySchema>["pets"][number];

/** The next days on which every one of these pets has a place, all at once. */
export const findOpenDays = salonRoute("findOpenDays", { body: findOpenDaysBodySchema }, async ({ tx, businessId, body }): Promise<OpenDays> => {
  const business = await businessOf(tx, businessId);
  const location = await openLocation(tx, businessId, body.locationId, "locationId");
  const shop = await shopOf(tx, business, location);
  const from = body.from < shop.now.day ? shop.now.day : body.from;
  const days = [from];
  while (days.length < daysLookedAt) days.push(dayAfter(days.at(-1)!));

  const pets: (Asking & { wish: Wish; preferredId: string | null; quoted: OpenDays["pets"][number] })[] = [];
  for (const [index, wish] of body.pets.entries()) {
    if (body.pets.findIndex((other) => other.petId === wish.petId) !== index) throw taken(`pets.${index}.petId`);
    if (wish.groomerId && !shop.groomers.some((member) => member.id === wish.groomerId)) throw invalid(`pets.${index}.groomerId`);
    const pet = await bookablePet(tx, businessId, wish.petId, `pets.${index}.petId`);
    const services = await quote(tx, businessId, pet, wish.serviceIds, [], (service) => `pets.${index}.serviceIds.${service}`);
    const load: Load = {
      id: pet.id,
      locationId: location.id,
      serviceDate: from,
      groomerId: "",
      batherId: null,
      units: unitsFor(business, pet),
      from: new Date(0),
      to: new Date(0),
      bathMinutes: total(services, "bathMinutes"),
      finishMinutes: total(services, "finishMinutes"),
      leftAt: null,
    };
    pets.push({
      wish,
      load,
      preferredId: pet.preferredGroomerId,
      performers: await performersOf(tx, businessId, wish.serviceIds),
      busy: await busyTimes(tx, businessId, pet.id, around(from, days.at(-1)!, lastingOf(load))),
      quoted: {
        petId: pet.id,
        quotedFromCents: total(services, "quotedFromCents"),
        quotedToCents: total(services, "quotedToCents"),
        totalMinutes: lastingOf(load) / minute,
      },
    });
  }

  /**
   * A place for each pet, counting the ones that already got theirs. Nothing
   * when one of them is left out.
   *
   * The pet with the fewest ways to come chooses first. When its first choice
   * leaves another pet without a place, it takes its next one, so the answer
   * does not depend on the order the pets are named in.
   */
  const together = async (day: OpenDay): Promise<Place[] | undefined> => {
    // The drop-offs to stay near, as moments of this day.
    const near = await instantsAt(tx, location.timeZone, day.serviceDate, pets.map((pet) => pet.wish.near?.time ?? "00:00"));
    /** Every place open to one pet, the best first. */
    const placesOf = (index: number, placed: Load[]): Place[] => {
      const pet = pets[index]!;
      const rank = (place: Place): [number, number, number] => [
        Number(place.groomer.id !== pet.preferredId),
        Number(pet.wish.near !== undefined && pet.wish.near.isWindow !== (place.windowId !== null)),
        Math.abs(Date.parse(place.dropOffFrom) - near[index]!.getTime()),
      ];
      return timesOn(shop, day, pet, [...day.loads, ...placed], pet.wish.groomerId)
        .flatMap(({ groomer, windows, exactTimes }): Place[] => [
          ...windows.map(({ windowId, dropOffFrom, dropOffTo }) => ({ petId: pet.quoted.petId, groomer, windowId, dropOffFrom, dropOffTo })),
          ...exactTimes.map(({ exactTime }) => ({ petId: pet.quoted.petId, groomer, windowId: null, dropOffFrom: exactTime, dropOffTo: exactTime })),
        ])
        .sort((a, b) => {
          const [one, other] = [rank(a), rank(b)];
          return one[0] - other[0] || one[1] - other[1] || one[2] - other[2];
        });
    };

    const alone = pets.map((_, index) => placesOf(index, []));
    if (alone.some((places) => places.length === 0)) return undefined;
    const order = [...pets.keys()].sort((a, b) => alone[a]!.length - alone[b]!.length);
    const chosen = new Map<number, Place>();
    let looks = mostLooks;
    const place = (step: number, placed: Load[]): boolean => {
      const index = order[step];
      if (index === undefined) return true;
      if (looks-- <= 0) return false;
      return (step === 0 ? alone[index]! : placesOf(index, placed)).some((one) => {
        const load: Load = {
          ...pets[index]!.load,
          serviceDate: day.serviceDate,
          groomerId: one.groomer.id,
          from: new Date(one.dropOffFrom),
          to: new Date(one.dropOffTo),
        };
        if (!place(step + 1, [...placed, load])) return false;
        chosen.set(index, one);
        return true;
      });
    };
    return place(0, []) ? pets.map((_, index) => chosen.get(index)!) : undefined;
  };

  const found: OpenDays["days"] = [];
  let until = from;
  for (const serviceDate of days) {
    until = serviceDate;
    // A weekday the salon is closed has nothing to read.
    if (!shop.hours.some((entry) => entry.weekday === weekdayOf(serviceDate))) continue;
    const day = await openDay(tx, shop, serviceDate, Math.max(...pets.map((pet) => lastingOf(pet.load))));
    const places = await together(day);
    if (places) found.push({ serviceDate, pets: places });
    if (found.length === daysFound) break;
  }
  return { from, until, pets: pets.map((pet) => pet.quoted), days: found };
});

// ── Booking ─────────────────────────────────────────────────────────────────

/** No-shows of a household, counting the households merged into it. */
async function noShows(tx: Transaction, businessId: string, customerId: string): Promise<number> {
  const { rows } = await tx.execute<{ count: number }>(sql`
    select count(*)::int as count from ${s.appointments} a
    where a.business_id = ${businessId} and a.status = 'no_show'
      and a.customer_id in (
        select c.id from ${s.customers} c
        where c.business_id = ${businessId} and (c.id = ${customerId} or c.merged_into_id = ${customerId})
      )
  `);
  return rows[0]!.count;
}

export const createAppointment = salonRoute(
  "createAppointment",
  { body: createAppointmentBodySchema },
  async ({ tx, businessId, caller, body, audit }) => {
    const [existing] = await tx
      .select({ id: s.appointments.id })
      .from(s.appointments)
      .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, body.id)));
    if (existing) throw taken("id");
    await hold(tx, businessId, body.serviceDate, body.petId);

    const business = await businessOf(tx, businessId);
    const location = await openLocation(tx, businessId, body.locationId, "locationId");
    const pet = await bookablePet(tx, businessId, body.petId, "petId");
    const services = await quote(tx, businessId, pet, body.serviceIds);
    const { from, to, time } = await dropOffTimes(tx, business, location, body.serviceDate, body.dropOff);
    const limits = await staffFor(tx, businessId, {
      groomerId: body.groomerId,
      batherId: body.batherId ?? null,
      locationId: location.id,
      serviceDate: body.serviceDate,
      serviceIds: body.serviceIds,
      time,
    });
    // Past the salon's no-show limit, front desk needs a deposit. An owner's own booking is the approval.
    const deposit = body.depositRequiredCents ?? 0;
    if (!caller.isOwner && business.noShowLimit !== null && deposit === 0) {
      if ((await noShows(tx, businessId, pet.customerId)) > business.noShowLimit) throw new Refusal(409, "deposit_required");
    }
    const candidate: Load = {
      id: body.id,
      locationId: location.id,
      serviceDate: body.serviceDate,
      groomerId: body.groomerId,
      batherId: body.batherId ?? null,
      units: unitsFor(business, pet),
      from,
      to,
      bathMinutes: total(services, "bathMinutes"),
      finishMinutes: total(services, "finishMinutes"),
      leftAt: null,
    };
    await mustFit(tx, candidate, limits, { business, location, petId: pet.id, serviceIds: body.serviceIds });

    const [record] = await tx
      .insert(s.appointments)
      .values({
        businessId,
        id: body.id,
        locationId: location.id,
        customerId: pet.customerId,
        petId: pet.id,
        groomerId: body.groomerId,
        batherId: body.batherId ?? null,
        serviceDate: body.serviceDate,
        dropOffFrom: from,
        dropOffTo: to,
        expectedPickupAt: pickupOf(candidate),
        capacityUnits: candidate.units,
        quotedFromCents: total(services, "quotedFromCents"),
        quotedToCents: total(services, "quotedToCents"),
        depositRequiredCents: deposit,
        groupId: body.groupId ?? null,
        createdBy: caller.id,
      })
      .returning();
    await tx.insert(s.appointmentServices).values(services.map((service) => ({ businessId, appointmentId: body.id, ...service })));
    await tx.insert(s.appointmentEvents).values({
      businessId,
      appointmentId: body.id,
      fromStatus: null,
      toStatus: "scheduled",
      actorId: caller.id,
      occurredAt: new Date(),
    });
    if (body.instructions) {
      await tx.insert(s.notes).values({
        businessId,
        petId: pet.id,
        appointmentId: body.id,
        kind: "instructions",
        body: body.instructions.body,
        language: body.instructions.language,
        authorId: caller.id,
        writtenAt: new Date(),
      });
    }
    await audit({
      action: "created",
      entity: "appointment",
      entityId: body.id,
      changes: {
        petId: pet.id,
        serviceDate: body.serviceDate,
        groomerId: body.groomerId,
        batherId: body.batherId ?? null,
        serviceIds: body.serviceIds,
      },
    });
    return shownAppointment(tx, businessId, caller, record!);
  },
);

// ── Changing a booking ──────────────────────────────────────────────────────

export const loadOf = (record: AppointmentRecord, services: Quoted[]): Load => ({
  id: record.id,
  locationId: record.locationId,
  serviceDate: record.serviceDate,
  groomerId: record.groomerId,
  batherId: record.batherId,
  units: record.capacityUnits,
  from: record.dropOffFrom,
  to: record.dropOffTo,
  bathMinutes: total(services, "bathMinutes"),
  finishMinutes: total(services, "finishMinutes"),
  leftAt: null,
});

const sameMoment = (a: Date, b: Date) => a.getTime() === b.getTime();

export const rescheduleAppointment = salonRoute(
  "rescheduleAppointment",
  { ids: ["appointmentId"], body: rescheduleAppointmentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit, change }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    if (before.status !== "scheduled") throw await wrongStatus(tx, businessId, before);
    await hold(tx, businessId, body.serviceDate, before.petId);

    const business = await businessOf(tx, businessId);
    const location = await openLocation(tx, businessId, before.locationId, "locationId");
    await bookablePet(tx, businessId, before.petId, "petId");
    const services = await storedServices(tx, businessId, before.id);
    const serviceIds = services.map((service) => service.serviceId);
    const { from, to, time } = await dropOffTimes(tx, business, location, body.serviceDate, body.dropOff);
    const groomerId = body.groomerId ?? before.groomerId;
    const batherId = body.batherId === undefined ? await stillHere(tx, businessId, before.batherId) : body.batherId;
    // A move is a change of time. New staff at the same time is not one: the customer has nothing new to agree to.
    const moved =
      body.serviceDate !== before.serviceDate || !sameMoment(from, before.dropOffFrom) || !sameMoment(to, before.dropOffTo);
    if (!moved && groomerId === before.groomerId && batherId === before.batherId) {
      return shownAppointment(tx, businessId, caller, before);
    }
    const limits = await staffFor(tx, businessId, {
      groomerId,
      batherId,
      locationId: location.id,
      serviceDate: body.serviceDate,
      serviceIds,
      time,
    });
    const candidate: Load = { ...loadOf(before, services), serviceDate: body.serviceDate, groomerId, batherId, from, to };
    await mustFit(tx, candidate, limits, { business, location, petId: before.petId, serviceIds, except: before.id });

    const [after] = await tx
      .update(s.appointments)
      .set({
        serviceDate: body.serviceDate,
        dropOffFrom: from,
        dropOffTo: to,
        expectedPickupAt: pickupOf(candidate),
        groomerId,
        batherId,
        // The customer agreed to the old time, not to this one.
        ...(moved ? { confirmedAt: null, confirmedBy: null } : {}),
      })
      .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, before.id)))
      .returning();
    if (moved) await queueMessage(tx, businessId, after!, { event: "reschedule", clientChangeId: await change() });
    await audit({
      action: moved ? "rescheduled" : "reassigned",
      entity: "appointment",
      entityId: before.id,
      changes: {
        ...(moved
          ? {
              serviceDate: { from: before.serviceDate, to: body.serviceDate },
              dropOffFrom: { from: before.dropOffFrom, to: from },
              dropOffTo: { from: before.dropOffTo, to },
            }
          : {}),
        ...(groomerId === before.groomerId ? {} : { groomerId: { from: before.groomerId, to: groomerId } }),
        ...(batherId === before.batherId ? {} : { batherId: { from: before.batherId, to: batherId } }),
      },
    });
    return shownAppointment(tx, businessId, caller, after!);
  },
);

/** A member who has not left the salon. */
async function stillHere(tx: Transaction, businessId: string, id: string | null): Promise<string | null> {
  if (!id) return null;
  const [member] = await tx
    .select({ status: s.memberships.status })
    .from(s.memberships)
    .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.id, id)));
  return member?.status === "removed" ? null : id;
}

export const reassignAppointment = salonRoute(
  "reassignAppointment",
  { ids: ["appointmentId"], body: reassignAppointmentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    if (!["scheduled", "checked_in", "in_progress"].includes(before.status)) throw await wrongStatus(tx, businessId, before);
    const batherId = body.batherId === undefined ? before.batherId : body.batherId;
    if (body.groomerId === before.groomerId && batherId === before.batherId) {
      return shownAppointment(tx, businessId, caller, before);
    }
    await hold(tx, businessId, before.serviceDate, before.petId);

    const business = await businessOf(tx, businessId);
    const [location] = await tx
      .select()
      .from(s.locations)
      .where(and(eq(s.locations.businessId, businessId), eq(s.locations.id, before.locationId)));
    const services = await storedServices(tx, businessId, before.id);
    const serviceIds = services.map((service) => service.serviceId);
    const limits = await staffFor(tx, businessId, {
      groomerId: body.groomerId,
      batherId,
      locationId: before.locationId,
      serviceDate: before.serviceDate,
      serviceIds,
      settled: [before.groomerId, ...(before.batherId ? [before.batherId] : [])],
    });
    const candidate: Load = { ...loadOf(before, services), groomerId: body.groomerId, batherId };
    // Someone whose part of the visit stays exactly as it was is not checked again.
    for (const was of parts(loadOf(before, services))) {
      const same = parts(candidate).some((now) => now.person === was.person && now.start === was.start && now.end === was.end);
      if (same) limits.delete(was.person);
    }
    await mustFit(tx, candidate, limits, {
      business,
      location: location!,
      petId: before.petId,
      serviceIds,
      except: before.id,
      sameStay: true,
    });

    const [after] = await tx
      .update(s.appointments)
      .set({ groomerId: body.groomerId, batherId })
      .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, before.id)))
      .returning();
    await audit({
      action: "reassigned",
      entity: "appointment",
      entityId: before.id,
      changes: {
        ...(body.groomerId === before.groomerId ? {} : { groomerId: { from: before.groomerId, to: body.groomerId } }),
        ...(batherId === before.batherId ? {} : { batherId: { from: before.batherId, to: batherId } }),
      },
    });
    return shownAppointment(tx, businessId, caller, after!);
  },
);

export const replaceAppointmentServices = salonRoute(
  "replaceAppointmentServices",
  { ids: ["appointmentId"], body: replaceAppointmentServicesBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    if (before.status !== "scheduled") throw await wrongStatus(tx, businessId, before);
    once(body.serviceIds);
    const kept = await storedServices(tx, businessId, before.id);
    const had = kept.map((service) => service.serviceId);
    if (had.length === body.serviceIds.length && body.serviceIds.every((id) => had.includes(id))) {
      return shownAppointment(tx, businessId, caller, before);
    }
    await hold(tx, businessId, before.serviceDate, before.petId);

    const business = await businessOf(tx, businessId);
    const [location] = await tx
      .select()
      .from(s.locations)
      .where(and(eq(s.locations.businessId, businessId), eq(s.locations.id, before.locationId)));
    const [pet] = await tx.select().from(s.pets).where(and(eq(s.pets.businessId, businessId), eq(s.pets.id, before.petId)));
    const services = await quote(tx, businessId, pet!, body.serviceIds, kept);
    const limits = await staffFor(tx, businessId, {
      groomerId: before.groomerId,
      batherId: before.batherId,
      locationId: before.locationId,
      serviceDate: before.serviceDate,
      serviceIds: body.serviceIds,
    });
    const candidate = loadOf(before, services);
    await mustFit(tx, candidate, limits, {
      business,
      location: location!,
      petId: before.petId,
      serviceIds: body.serviceIds,
      except: before.id,
    });

    const gone = had.filter((id) => !body.serviceIds.includes(id));
    if (gone.length) {
      await tx
        .delete(s.appointmentServices)
        .where(
          and(
            eq(s.appointmentServices.businessId, businessId),
            eq(s.appointmentServices.appointmentId, before.id),
            inArray(s.appointmentServices.serviceId, gone),
          ),
        );
    }
    const added = services.filter((service) => !had.includes(service.serviceId));
    if (added.length) {
      await tx.insert(s.appointmentServices).values(added.map((service) => ({ businessId, appointmentId: before.id, ...service })));
    }
    const [after] = await tx
      .update(s.appointments)
      .set({
        expectedPickupAt: pickupOf(candidate),
        quotedFromCents: total(services, "quotedFromCents"),
        quotedToCents: total(services, "quotedToCents"),
      })
      .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, before.id)))
      .returning();
    await audit({
      action: "services_replaced",
      entity: "appointment",
      entityId: before.id,
      changes: { serviceIds: { from: had, to: body.serviceIds } },
    });
    return shownAppointment(tx, businessId, caller, after!);
  },
);

// ── Confirming, cancelling and no-shows ─────────────────────────────────────

export const confirmAppointment = salonRoute(
  "confirmAppointment",
  { ids: ["appointmentId"] },
  async ({ tx, businessId, caller, ids, audit }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    if (before.status !== "scheduled") throw await wrongStatus(tx, businessId, before);
    if (before.confirmedAt) return shownAppointment(tx, businessId, caller, before);
    const [after] = await tx
      .update(s.appointments)
      .set({ confirmedAt: new Date(), confirmedBy: "staff" })
      .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, before.id)))
      .returning();
    await audit({ action: "confirmed", entity: "appointment", entityId: before.id });
    return shownAppointment(tx, businessId, caller, after!);
  },
);

/** Ends a scheduled appointment without a visit, and withdraws the messages about it that were not sent yet. */
async function release(
  tx: Transaction,
  businessId: string,
  callerId: string,
  before: AppointmentRecord,
  to: "cancelled" | "no_show",
  reason: string | null,
): Promise<AppointmentRecord> {
  await tx.insert(s.appointmentEvents).values({
    businessId,
    appointmentId: before.id,
    fromStatus: before.status,
    toStatus: to,
    actorId: callerId,
    occurredAt: new Date(),
  });
  const [after] = await tx
    .update(s.appointments)
    .set({ status: to, cancellationReason: reason })
    .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, before.id)))
    .returning();
  await withdrawMessages(tx, businessId, before.id);
  return after!;
}

export const cancelAppointment = salonRoute(
  "cancelAppointment",
  { ids: ["appointmentId"], body: cancelAppointmentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    if (before.status !== "scheduled") throw await wrongStatus(tx, businessId, before);
    const after = await release(tx, businessId, caller.id, before, "cancelled", body.reason);
    await audit({ action: "cancelled", entity: "appointment", entityId: before.id, changes: { reason: body.reason } });
    return shownAppointment(tx, businessId, caller, after);
  },
);

export const markNoShow = salonRoute("markNoShow", { ids: ["appointmentId"] }, async ({ tx, businessId, caller, ids, audit }) => {
  const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
  // Nobody is a no-show until their drop-off time has ended and a few minutes have gone by.
  if (before.status !== "scheduled" || (await clockNow(tx)) < noShowFrom(before)) throw await wrongStatus(tx, businessId, before);
  const after = await release(tx, businessId, caller.id, before, "no_show", null);
  await audit({ action: "no_show", entity: "appointment", entityId: before.id });
  return shownAppointment(tx, businessId, caller, after);
});

