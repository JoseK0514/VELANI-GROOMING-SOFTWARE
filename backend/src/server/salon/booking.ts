import { and, asc, desc, eq, gte, inArray, lte, ne, notInArray, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  type availabilitySchema,
  type CapacityFullData,
  cancelAppointmentBodySchema,
  createAppointmentBodySchema,
  type dropOffChoiceSchema,
  getAvailabilityQuerySchema,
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
  catalogOrder,
  freed,
  inCatalog,
  loadsOn,
  shownAppointment,
  wrongStatus,
} from "./appointments";
import { type Limits, type Load, parts, pickupOf, room } from "./capacity";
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

/** A service as it is kept on an appointment: the name, the time and the price quoted. */
interface Quoted {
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

/**
 * Waits for a merge of households to finish and keeps the next one out. A
 * change to an appointment asks for this before it holds the appointment,
 * because a merge holds the same two things in that order.
 */
async function awayFromMerges(tx: Transaction, businessId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtextextended(${`${businessId}:merge`}, 0))`);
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
async function quote(
  tx: Transaction,
  businessId: string,
  pet: Pick<typeof s.pets.$inferSelect, "id" | "size">,
  serviceIds: string[],
  kept: Quoted[] = [],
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
    if (fresh.includes(id) && !catalog.some((service) => service.id === id)) throw invalid(`serviceIds.${index}`);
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
    if (own?.priceCents == null && !listed) throw invalid(`serviceIds.${index}`, "no_price");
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

const storedServices = async (tx: Transaction, businessId: string, appointmentId: string): Promise<Quoted[]> =>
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

/**
 * The drop-off windows and exact times of one day that pass every limit, for
 * each groomer who performs the services and works that day.
 */
async function openTimes(
  tx: Transaction,
  businessId: string,
  asking: Load,
  context: Context,
  only?: string,
): Promise<Availability["groomers"]> {
  const { business, location } = context;
  const serviceDate = asking.serviceDate;
  const everyone = await tx
    .select({
      id: s.memberships.id,
      name: s.memberships.name,
      perDay: s.memberships.maxPetsPerDay,
      atOnce: s.memberships.maxPetsAtOnce,
    })
    .from(s.memberships)
    .where(and(eq(s.memberships.businessId, businessId), ne(s.memberships.status, "removed"), eq(s.memberships.isGroomer, true)))
    .orderBy(asc(s.memberships.name), asc(s.memberships.id));
  const performs = await tx
    .select({ membershipId: s.staffServices.membershipId })
    .from(s.staffServices)
    .where(and(eq(s.staffServices.businessId, businessId), inArray(s.staffServices.serviceId, context.serviceIds)))
    .groupBy(s.staffServices.membershipId)
    .having(sql`count(*) = ${context.serviceIds.length}`);
  const shifts = await working(
    tx,
    businessId,
    everyone.map((member) => member.id),
    location.id,
    serviceDate,
  );
  const groomers = everyone.filter(
    (member) =>
      (only === undefined || member.id === only) &&
      member.id !== asking.batherId &&
      performs.some((entry) => entry.membershipId === member.id) &&
      shifts.some((shift) => shift.membershipId === member.id),
  );
  const limits = new Map(everyone.map((member) => [member.id, { perDay: member.perDay, atOnce: member.atOnce }]));

  const now = await nowAt(tx, location.timeZone);
  const hours = await hoursOn(tx, businessId, location.id, serviceDate);
  const batherWorks = !asking.batherId || shifts.some((shift) => shift.membershipId === asking.batherId);
  if (serviceDate < now.day || !hours || !batherWorks) {
    return groomers.map((member) => ({ groomer: { id: member.id, name: member.name }, windows: [], exactTimes: [] }));
  }

  const windows = business.offersDropOffWindows
    ? await tx
        .select()
        .from(s.dropOffWindows)
        .where(and(eq(s.dropOffWindows.businessId, businessId), eq(s.dropOffWindows.locationId, location.id)))
        .orderBy(asc(s.dropOffWindows.opensAt), asc(s.dropOffWindows.id))
    : [];
  const edges = await instantsAt(
    tx,
    location.timeZone,
    serviceDate,
    windows.flatMap((window) => [window.opensAt, window.closesAt]),
  );
  // Exact times: on the hour and the half hour, while the location is open and the groomer is in.
  const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const label = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const slotsOf = (memberId: string): string[] => {
    if (!business.offersExactTimes) return [];
    const slots = new Set<string>();
    for (const shift of shifts.filter((entry) => entry.membershipId === memberId)) {
      const first = Math.max(minutesOf(hours.opensAt), minutesOf(shift.startsAt));
      const end = Math.min(minutesOf(hours.closesAt), minutesOf(shift.endsAt));
      for (let at = Math.ceil(first / slotMinutes) * slotMinutes; at < end; at += slotMinutes) slots.add(label(at));
    }
    return [...slots].sort();
  };
  const labels = [...new Set(groomers.flatMap((member) => slotsOf(member.id)))].sort();
  const moments = new Map((await instantsAt(tx, location.timeZone, serviceDate, labels)).map((at, index) => [labels[index]!, at]));

  const starts = [...edges, ...moments.values()].map((at) => at.getTime());
  if (starts.length === 0) {
    return groomers.map((member) => ({ groomer: { id: member.id, name: member.name }, windows: [], exactTimes: [] }));
  }
  const lasting = (asking.bathMinutes + asking.finishMinutes) * minute;
  const day = { start: new Date(Math.min(...starts)), end: new Date(Math.max(...starts) + lasting) };
  const others = (await loadsOn(tx, businessId, serviceDate, day)).filter((load) => load.id !== context.except);
  const busy = await tx
    .select({ from: s.appointments.dropOffFrom, until: s.appointments.expectedPickupAt })
    .from(s.appointments)
    .where(
      and(
        eq(s.appointments.businessId, businessId),
        eq(s.appointments.petId, context.petId),
        notInArray(s.appointments.status, freed),
        sql`${s.appointments.dropOffFrom} < ${day.end}`,
        sql`${s.appointments.expectedPickupAt} > ${day.start}`,
        context.except ? ne(s.appointments.id, context.except) : undefined,
      ),
    );

  /** Places left for the pet at one time with one groomer, or nothing when it does not fit. */
  const placesLeft = (groomerId: string, from: Date, to: Date): number | undefined => {
    if (to < now.instant) return undefined;
    const candidate: Load = { ...asking, groomerId, from, to };
    const until = pickupOf(candidate);
    if (busy.some((other) => other.from < until && other.until > from)) return undefined;
    const { left } = room(candidate, others, limits, location.holdingPlaces);
    return left >= asking.units ? left : undefined;
  };

  return groomers.map((member) => ({
    groomer: { id: member.id, name: member.name },
    windows: windows.flatMap((window, index) => {
      const [from, to] = [edges[index * 2]!, edges[index * 2 + 1]!];
      const left = placesLeft(member.id, from, to);
      return left === undefined
        ? []
        : [{ windowId: window.id, dropOffFrom: from.toISOString(), dropOffTo: to.toISOString(), placesLeft: left }];
    }),
    exactTimes: slotsOf(member.id).flatMap((slot) => {
      const at = moments.get(slot)!;
      const left = placesLeft(member.id, at, at);
      return left === undefined ? [] : [{ exactTime: at.toISOString(), placesLeft: left }];
    }),
  }));
}

export const getAvailability = salonRoute(
  "getAvailability",
  { query: getAvailabilityQuerySchema, lists: ["serviceIds"] },
  async ({ tx, businessId, query }): Promise<Availability> => {
    const business = await businessOf(tx, businessId);
    const location = await openLocation(tx, businessId, query.locationId, "locationId");
    const pet = await bookablePet(tx, businessId, query.petId, "petId");
    const services = await quote(tx, businessId, pet, query.serviceIds);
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
    if (query.movingAppointmentId) {
      const [moving] = await tx
        .select({ id: s.appointments.id })
        .from(s.appointments)
        .where(
          and(
            eq(s.appointments.businessId, businessId),
            eq(s.appointments.id, query.movingAppointmentId),
            eq(s.appointments.petId, pet.id),
          ),
        );
      if (!moving) throw invalid("movingAppointmentId");
    }
    const asking: Load = {
      id: "",
      locationId: location.id,
      serviceDate: query.serviceDate,
      groomerId: "",
      batherId: query.batherId ?? null,
      units: unitsFor(business, pet),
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

const loadOf = (record: AppointmentRecord, services: Quoted[]): Load => ({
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

/**
 * Queues the message that tells the customer about a move. It goes to the
 * household's primary contact, when that contact has a channel and has
 * agreed to appointment messages.
 */
async function announceMove(tx: Transaction, businessId: string, record: AppointmentRecord, changeId: string): Promise<void> {
  const [contact] = await tx
    .select()
    .from(s.customerContacts)
    .where(
      and(
        eq(s.customerContacts.businessId, businessId),
        eq(s.customerContacts.customerId, record.customerId),
        eq(s.customerContacts.isPrimary, true),
        sql`${s.customerContacts.archivedAt} is null`,
      ),
    );
  if (!contact?.channel) return;
  const [answer] = await tx
    .select({ granted: s.consents.granted })
    .from(s.consents)
    .where(
      and(
        eq(s.consents.businessId, businessId),
        eq(s.consents.kind, "appointment_messages"),
        eq(s.consents.contactId, contact.id),
      ),
    )
    .orderBy(desc(s.consents.recordedAt), desc(s.consents.id))
    .limit(1);
  if (!answer?.granted) return;
  await tx.insert(s.messageLog).values({
    businessId,
    customerId: record.customerId,
    contactId: contact.id,
    appointmentId: record.id,
    clientChangeId: changeId,
    event: "reschedule",
    channel: contact.channel,
    language: contact.language,
  });
}

export const rescheduleAppointment = salonRoute(
  "rescheduleAppointment",
  { ids: ["appointmentId"], body: rescheduleAppointmentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit, change }) => {
    await awayFromMerges(tx, businessId);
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
    const batherId = body.batherId === undefined ? before.batherId : body.batherId;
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
    if (moved) await announceMove(tx, businessId, after!, await change());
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

export const reassignAppointment = salonRoute(
  "reassignAppointment",
  { ids: ["appointmentId"], body: reassignAppointmentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    await awayFromMerges(tx, businessId);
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
    await awayFromMerges(tx, businessId);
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
  await tx
    .update(s.messageLog)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(s.messageLog.businessId, businessId),
        eq(s.messageLog.appointmentId, before.id),
        eq(s.messageLog.status, "queued"),
      ),
    );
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
  // Nobody is a no-show before their drop-off time has begun.
  if (before.status !== "scheduled" || (await clockNow(tx)) < before.dropOffFrom) throw await wrongStatus(tx, businessId, before);
  const after = await release(tx, businessId, caller.id, before, "no_show", null);
  await audit({ action: "no_show", entity: "appointment", entityId: before.id });
  return shownAppointment(tx, businessId, caller, after);
});

