import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import * as appointmentRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/route";
import * as cancelRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/cancel/route";
import * as confirmRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/confirm/route";
import * as noShowRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/no-show/route";
import * as reassignRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/reassign/route";
import * as rescheduleRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/reschedule/route";
import * as servicesRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/services/route";
import * as appointmentsRoutes from "@/app/api/v1/businesses/[businessId]/appointments/route";
import * as openDaysRoutes from "@/app/api/v1/businesses/[businessId]/availability/days/route";
import * as availabilityRoutes from "@/app/api/v1/businesses/[businessId]/availability/route";
import * as customerRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/route";
import * as mergeRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/merge/route";
import * as removeRoutes from "@/app/api/v1/businesses/[businessId]/members/[memberId]/remove/route";
import * as dayRoutes from "@/app/api/v1/businesses/[businessId]/locations/[locationId]/days/[serviceDate]/route";
import {
  appointmentRowPageSchema,
  appointmentSchema,
  availabilitySchema,
  capacityFullDataSchema,
  customerSchema,
  daySchema,
  openDaysSchema,
  statusConflictDataSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase } from "@/server/db/client";
import { call, type CallOptions, refusal } from "./fixtures/http";
import { type Attempt, contract, describeRoles, peopleMaker, type Person, type Role } from "./fixtures/roles";
import { type Salon, seedSalon } from "./fixtures/salon";

const sent = vi.hoisted(() => [] as { code: string }[]);
vi.mock("@/server/auth/mailer", () => ({
  requireSender: () => undefined,
  sendSignInCode: vi.fn(async (_to: string, code: string) => {
    sent.push({ code });
  }),
}));

const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const { signedInPerson, memberWith } = peopleMaker(owner, sent);

let salon: Salon;
let other: Salon;
let people: Record<Role, Person>;
let stranger: Omit<Person, "memberId">;
let outsider: Person;
/** An appointment of the groomer under test, for the reads every role may make. */
let theirs: string;

type Options = CallOptions & { business?: string };
type Handler = Parameters<typeof call>[0];
type Appointment = z.infer<typeof appointmentSchema>;

const at = (handler: Handler, method: string, path: string, options: Options = {}) => {
  const business = options.business ?? salon.business;
  return call(handler, method, `/businesses/${business}${path}`, {
    ...options,
    params: { businessId: business, ...options.params },
  });
};
const as = (role: Role, extra: Options = {}): Options => ({ token: people[role].token, ...extra });

async function ok<S extends z.ZodType>(response: Response, status: number, schema: S): Promise<z.infer<S>> {
  if (response.status !== status) expect(await response.json()).toBe(`an answer with status ${status}`);
  return schema.parse(await response.json());
}
async function field(response: Response, path: string, code = "invalid") {
  const body = await refusal(response, 422, "validation_failed");
  expect(body.fields).toEqual([{ path, code }]);
}
/** A refusal because a limit is full, with which limit and the times still open. */
async function full(response: Response, limit: string) {
  const body = await refusal(response, 409, "capacity_full");
  const data = capacityFullDataSchema.parse(body.data);
  expect(data.limit).toBe(limit);
  return data.alternatives;
}
const audits = async (entityId: string): Promise<string[]> =>
  (
    await owner.query("SELECT action FROM audit_log WHERE entity = 'appointment' AND entity_id = $1 ORDER BY occurred_at, id", [
      entityId,
    ])
  ).rows.map((row) => row.action);
/** Changes a status the way no operation of this part can yet, without the checks the database makes on a real change. */
async function force(id: string, status: string) {
  await owner.query("BEGIN");
  await owner.query("SET LOCAL session_replication_role = replica");
  await owner.query("UPDATE appointments SET status = $1 WHERE id = $2", [status, id]);
  await owner.query("COMMIT");
}

// ── The salon's days ────────────────────────────────────────────────────────

/** The location is in Puerto Rico, four hours behind UTC all year. */
const pr = (day: string, time: string) => new Date(`${day}T${time}:00-04:00`).toISOString();
const later = (instant: string, minutes: number) => new Date(new Date(instant).getTime() + minutes * 60_000).toISOString();

/** A new day for each test, so that no test fills another's. The location is closed on Sundays. */
let dayNumber = 0;
function nextDay(): string {
  for (;;) {
    const day = new Date(Date.UTC(2027, 4, 3) + dayNumber++ * 86_400_000);
    if (day.getUTCDay() !== 0) return day.toISOString().slice(0, 10);
  }
}
const sunday = "2027-05-09";

// ── People, pets and bookings ───────────────────────────────────────────────

const workdays = [1, 2, 3, 4, 5, 6];
async function shifts(memberId: string, days = workdays) {
  for (const weekday of days) {
    await owner.query(
      `INSERT INTO staff_shifts (business_id, membership_id, location_id, weekday, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, '08:00', '17:00')`,
      [salon.business, memberId, salon.location, weekday],
    );
  }
}
const performs = async (memberId: string, services: string[]) => {
  for (const service of services) {
    await owner.query(
      "INSERT INTO staff_services (business_id, membership_id, service_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [salon.business, memberId, service],
    );
  }
};
/** A groomer who was invited and never opened the app, with the two limits the owner set. */
async function staff(perDay: number | null, atOnce: number | null, services?: string[]): Promise<string> {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO memberships (business_id, id, email, name, status, is_groomer, max_pets_per_day, max_pets_at_once, invited_by)
     VALUES ($1, $2, $3, $4, 'invited', true, $5, $6, $7)`,
    [salon.business, id, `${id}@salon.example`, `Groomer ${id.slice(0, 4)}`, perDay, atOnce, salon.owner],
  );
  await shifts(id);
  await performs(id, services ?? [salon.bath, salon.nails]);
  return id;
}
async function pet(size = "small", species = "dog", business = salon.business) {
  const [customerId, petId] = [randomUUID(), randomUUID()];
  await owner.query("INSERT INTO customers (business_id, id, name) VALUES ($1, $2, 'Booking household')", [business, customerId]);
  await owner.query("INSERT INTO pets (business_id, id, customer_id, name, species, size) VALUES ($1, $2, $3, 'Nube', $4, $5)", [
    business,
    petId,
    customerId,
    species,
    size,
  ]);
  return { petId, customerId };
}
/** An appointment whose drop-off time has passed, which nobody came to. */
async function missed(status = "scheduled", customer?: { petId: string; customerId: string }, day = "2026-11-02") {
  const { petId, customerId } = customer ?? (await pet());
  const id = randomUUID();
  await owner.query(
    `INSERT INTO appointments (business_id, id, location_id, customer_id, pet_id, groomer_id, service_date, status,
       drop_off_from, drop_off_to, expected_pickup_at, quoted_from_cents, quoted_to_cents, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, 0, 0, $6)`,
    [salon.business, id, salon.location, customerId, petId, salon.owner, day, status, pr(day, "09:00"), pr(day, "11:00")],
  );
  return id;
}

interface Booking {
  petId?: string;
  groomerId?: string;
  day?: string;
  time?: string;
  [extra: string]: unknown;
}
/** A booking request: a small dog for a bath and haircut at 9:00, unless told otherwise. */
async function booking({ petId, groomerId, day, time, ...extra }: Booking = {}) {
  const serviceDate = day ?? nextDay();
  return {
    id: randomUUID(),
    locationId: salon.location,
    petId: petId ?? (await pet()).petId,
    serviceIds: [salon.bath],
    groomerId: groomerId ?? people.groomer.memberId,
    serviceDate,
    dropOff: { exactTime: pr(serviceDate, time ?? "09:00") },
    ...extra,
  };
}
const create = (body: unknown, options: Options = as("owner")) =>
  at(appointmentsRoutes.POST, "POST", "/appointments", { ...options, body });
const book = async (wanted: Booking = {}, options: Options = as("owner")): Promise<Appointment> =>
  ok(await create(await booking(wanted), options), 201, appointmentSchema);

const one = (id: string, rest = "") => ({ path: `/appointments/${id}${rest}`, params: { appointmentId: id } });
const read = async (id: string, options: Options = as("owner")) =>
  ok(await at(appointmentRoutes.GET, "GET", one(id).path, { ...options, params: one(id).params }), 200, appointmentSchema);
const change = (handler: Handler, method: string, id: string, rest: string, body?: unknown, options: Options = as("owner")) =>
  at(handler, method, one(id, rest).path, { ...options, params: one(id).params, ...(body === undefined ? {} : { body }) });
const move = (id: string, body: unknown, options?: Options) => change(rescheduleRoutes.POST, "POST", id, "/reschedule", body, options);
const reassign = (id: string, body: unknown) => change(reassignRoutes.POST, "POST", id, "/reassign", body);
const services = (id: string, serviceIds: string[]) => change(servicesRoutes.PUT, "PUT", id, "/services", { serviceIds });
const confirm = (id: string) => change(confirmRoutes.POST, "POST", id, "/confirm");
const cancel = (id: string, reason = "The customer called") => change(cancelRoutes.POST, "POST", id, "/cancel", { reason });
const noShow = (id: string) => change(noShowRoutes.POST, "POST", id, "/no-show");

const openTimes = (query: Record<string, string | string[] | undefined>, options: Options = as("owner")) => {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries({ locationId: salon.location, ...query })) {
    for (const entry of value === undefined ? [] : [value].flat()) search.append(name, entry);
  }
  return at(availabilityRoutes.GET, "GET", `/availability?${search}`, options);
};
const findDays = (body: Record<string, unknown>, options: Options = as("owner")) =>
  at(openDaysRoutes.POST, "POST", "/availability/days", { ...options, body: { locationId: salon.location, ...body } });
const daysFor = async (body: Record<string, unknown>, options?: Options) => ok(await findDays(body, options), 200, openDaysSchema);
const dayAt = (serviceDate: string, options: Options = as("owner"), locationId = salon.location) =>
  at(dayRoutes.GET, "GET", `/locations/${locationId}/days/${serviceDate}`, { ...options, params: { locationId, serviceDate } });
const list = async (query: string, options: Options = as("owner")) =>
  ok(await at(appointmentsRoutes.GET, "GET", `/appointments${query}`, options), 200, appointmentRowPageSchema);

/** Changes a setting of the salon for one test and puts it back. */
async function withSetting(table: "businesses" | "locations", column: string, value: unknown, test: () => Promise<void>) {
  const id = table === "businesses" ? salon.business : salon.location;
  const { rows } = await owner.query(`SELECT ${column} AS was FROM ${table} WHERE id = $1`, [id]);
  await owner.query(`UPDATE ${table} SET ${column} = $1 WHERE id = $2`, [value, id]);
  try {
    await test();
  } finally {
    await owner.query(`UPDATE ${table} SET ${column} = $1 WHERE id = $2`, [rows[0].was, id]);
  }
}

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.throttle CASCADE');
  salon = await seedSalon("booking", "es");
  other = await seedSalon("elsewhere", "en");
  people = {
    owner: await memberWith("owner", salon.business),
    front_desk: await memberWith("front_desk", salon.business),
    groomer: await memberWith("groomer", salon.business),
  };
  stranger = await signedInPerson();
  outsider = await memberWith("owner", other.business);

  // Open Monday to Saturday. The seeded owner and the groomer under test work every open day.
  for (const weekday of workdays.slice(1)) {
    await owner.query(
      "INSERT INTO location_hours (business_id, location_id, weekday, opens_at, closes_at) VALUES ($1, $2, $3, '08:00', '17:00')",
      [salon.business, salon.location, weekday],
    );
  }
  await shifts(salon.owner, workdays.slice(1));
  await shifts(people.groomer.memberId);
  await performs(people.groomer.memberId, [salon.bath, salon.nails]);
  // A bath and haircut is priced by size, with none for extra-large dogs. A nail trim is $15 for everyone.
  await owner.query("DELETE FROM service_prices WHERE business_id = $1", [salon.business]);
  for (const [size, from, to] of [
    ["small", 4000, 5000],
    ["medium", 5000, 6500],
    ["large", 7000, 9000],
  ] as const) {
    await owner.query(
      "INSERT INTO service_prices (business_id, service_id, size, price_from_cents, price_to_cents) VALUES ($1, $2, $3, $4, $5)",
      [salon.business, salon.bath, size, from, to],
    );
  }
  for (const size of ["small", "medium", "large", "extra_large"]) {
    await owner.query(
      "INSERT INTO service_prices (business_id, service_id, size, price_from_cents, price_to_cents) VALUES ($1, $2, $3, 1500, 1500)",
      [salon.business, salon.nails, size],
    );
  }
  theirs = (await book()).id;
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

// ── Every role tries every operation ────────────────────────────────────────

const attempts: Attempt[] = [
  {
    operationId: "getAvailability",
    handler: availabilityRoutes.GET,
    method: "GET",
    request: async () => ({
      path: `/availability?locationId=${salon.location}&serviceDate=${nextDay()}&petId=${salon.pet}&serviceIds=${salon.bath}`,
    }),
  },
  {
    operationId: "findOpenDays",
    handler: openDaysRoutes.POST,
    method: "POST",
    request: async () => ({
      path: "/availability/days",
      body: { locationId: salon.location, from: nextDay(), pets: [{ petId: salon.pet, serviceIds: [salon.bath] }] },
    }),
  },
  {
    operationId: "getDay",
    handler: dayRoutes.GET,
    method: "GET",
    request: async () => ({
      path: `/locations/${salon.location}/days/2027-03-01`,
      params: { locationId: salon.location, serviceDate: "2027-03-01" },
    }),
  },
  { operationId: "listAppointments", handler: appointmentsRoutes.GET, method: "GET", request: async () => ({ path: "/appointments" }) },
  {
    operationId: "createAppointment",
    handler: appointmentsRoutes.POST,
    method: "POST",
    request: async () => ({ path: "/appointments", body: await booking() }),
  },
  { operationId: "getAppointment", handler: appointmentRoutes.GET, method: "GET", request: async () => one(theirs) },
  {
    operationId: "rescheduleAppointment",
    handler: rescheduleRoutes.POST,
    method: "POST",
    request: async () => {
      const day = nextDay();
      return { ...one((await book()).id, "/reschedule"), body: { serviceDate: day, dropOff: { exactTime: pr(day, "10:00") } } };
    },
  },
  {
    operationId: "reassignAppointment",
    handler: reassignRoutes.POST,
    method: "POST",
    request: async () => ({ ...one((await book()).id, "/reassign"), body: { groomerId: salon.owner } }),
  },
  {
    operationId: "replaceAppointmentServices",
    handler: servicesRoutes.PUT,
    method: "PUT",
    request: async () => ({ ...one((await book()).id, "/services"), body: { serviceIds: [salon.bath, salon.nails] } }),
  },
  {
    operationId: "confirmAppointment",
    handler: confirmRoutes.POST,
    method: "POST",
    request: async () => one((await book()).id, "/confirm"),
  },
  {
    operationId: "cancelAppointment",
    handler: cancelRoutes.POST,
    method: "POST",
    request: async () => ({ ...one((await book()).id, "/cancel"), body: { reason: "Moved away" } }),
  },
  { operationId: "markNoShow", handler: noShowRoutes.POST, method: "POST", request: async () => one(await missed(), "/no-show") },
];

describe("roles", () => {
  it("covers every booking operation of the contract", () => {
    const expected = [...contract].filter(([, rule]) => rule.tag === "scheduling").map(([id]) => id);
    expect(attempts.map((attempt) => attempt.operationId).sort()).toEqual(expected.sort());
  });

  describeRoles(attempts, () => ({ business: salon.business, people, stranger, outsider }));
});

// ── Booking ─────────────────────────────────────────────────────────────────

describe("booking", () => {
  it("books a pet with the time and the price quoted for its size", async () => {
    const { petId, customerId } = await pet("medium");
    const groupId = randomUUID();
    const body = await booking({
      petId,
      serviceIds: [salon.bath, salon.nails],
      groupId,
      instructions: { body: "Recorte corto en las patas", language: "es" },
    });
    const booked = await ok(await create(body, as("front_desk")), 201, appointmentSchema);
    expect(booked).toMatchObject({
      id: body.id,
      version: 1,
      status: "scheduled",
      serviceDate: body.serviceDate,
      dropOffFrom: body.dropOff.exactTime,
      dropOffTo: body.dropOff.exactTime,
      // 40 minutes of bath and 60 of finish, and 10 for the nails.
      expectedPickupAt: later(body.dropOff.exactTime, 110),
      pet: { id: petId, name: "Nube", size: "medium", alerts: [] },
      customer: { id: customerId },
      groomer: { id: people.groomer.memberId },
      bather: null,
      quotedFromCents: 6500,
      quotedToCents: 8000,
      confirmed: false,
      priceAccepted: false,
      dueCents: 0,
      nextActions: ["cancel", "reschedule", "change_services"],
      groupId,
      depositRequiredCents: 0,
      confirmation: null,
      release: null,
      balance: { chargeCents: 0, paidCents: 0, dueCents: 0, paymentStatus: "unpaid" },
      // The salon's one agreement is required, and this household has not signed it.
      requirements: { priceAccepted: false, missingAgreements: [{ agreementId: salon.agreement }], missingDocuments: [] },
    });
    expect(booked.services.map((service) => [service.serviceId, service.quotedFromCents, service.quotedToCents])).toEqual([
      [salon.bath, 5000, 6500],
      [salon.nails, 1500, 1500],
    ]);
    expect(booked.events).toMatchObject([{ fromStatus: null, toStatus: "scheduled", actorId: people.front_desk.memberId }]);
    expect(booked.notes).toMatchObject([{ kind: "instructions", body: "Recorte corto en las patas", language: "es", petId }]);
    expect(await audits(body.id)).toEqual(["created"]);
    expect(await read(body.id)).toEqual({ ...booked, nextActions: booked.nextActions });
  });

  it("books into a drop-off window, and uses a price and a time agreed for the pet", async () => {
    const { rows } = await owner.query("SELECT id FROM drop_off_windows WHERE location_id = $1", [salon.location]);
    const { petId } = await pet();
    await owner.query(
      "INSERT INTO pet_service_prices (business_id, pet_id, service_id, price_cents, duration_minutes) VALUES ($1, $2, $3, 4200, 50)",
      [salon.business, petId, salon.bath],
    );
    const day = nextDay();
    const booked = await book({ petId, day, dropOff: { windowId: rows[0].id } });
    expect(booked).toMatchObject({
      dropOffFrom: pr(day, "08:00"),
      dropOffTo: pr(day, "09:30"),
      expectedPickupAt: pr(day, "10:20"),
      quotedFromCents: 4200,
      quotedToCents: 4200,
    });
    // The agreed 50 minutes are split as the service splits its own 40 and 60.
    expect(booked.services).toMatchObject([{ bathMinutes: 20, finishMinutes: 30 }]);
  });

  it("refuses a booking that names something the salon does not have", async () => {
    const day = nextDay();
    const send = async (extra: Booking) => create(await booking({ day, ...extra }));
    const first = await booking({ day });
    await ok(await create(first), 201, appointmentSchema);
    await field(await create({ ...(await booking()), id: first.id }), "id", "taken");
    await field(await send({ locationId: other.location }), "locationId");
    await field(await send({ petId: other.pet }), "petId");
    await field(await send({ serviceIds: [salon.bath, salon.bath] }), "serviceIds.1", "taken");
    await field(await send({ serviceIds: [salon.bath, other.nails] }), "serviceIds.1");
    await field(await send({ serviceIds: [] }), "serviceIds", "too_short");
    await field(await send({ groomerId: other.owner }), "groomerId");
    await field(await send({ groomerId: people.front_desk.memberId }), "groomerId");
    await field(await send({ batherId: people.groomer.memberId }), "batherId");
    await field(await send({ batherId: people.front_desk.memberId }), "batherId");
    await field(await send({ dropOff: { windowId: randomUUID() } }), "dropOff.windowId");
    // An extra-large dog has no price for a bath and haircut, and none agreed.
    await field(await send({ petId: (await pet("extra_large")).petId }), "serviceIds.0", "no_price");
  });

  it("refuses a time the salon is not open for", async () => {
    const day = nextDay();
    const send = async (extra: Booking) => create(await booking({ day, ...extra }));
    await field(await send({ day: "2026-12-01" }), "serviceDate", "past");
    await field(await send({ day: sunday }), "serviceDate", "closed");
    await field(await send({ time: "07:30" }), "dropOff.exactTime");
    await field(await send({ time: "17:00" }), "dropOff.exactTime");
    // An exact time is a whole minute.
    await field(await send({ dropOff: { exactTime: `${day}T13:07:33Z` } }), "dropOff.exactTime");
    await field(await send({ serviceIds: Array.from({ length: 21 }, () => randomUUID()) }), "serviceIds", "too_long");
    // A moment that falls on another day at the location.
    await field(await send({ dropOff: { exactTime: `${day}T02:00:00Z` } }), "dropOff.exactTime");
    await field(await send({ dropOff: { exactTime: pr(day, "09:00"), windowId: randomUUID() } }), "dropOff");
    const { rows } = await owner.query("SELECT id FROM drop_off_windows WHERE location_id = $1", [salon.location]);
    await withSetting("businesses", "offers_drop_off_windows", false, async () => {
      await refusal(await send({ dropOff: { windowId: rows[0].id } }), 409, "booking_mode_not_offered");
    });
    await withSetting("businesses", "offers_exact_times", false, async () => {
      await refusal(await send({}), 409, "booking_mode_not_offered");
    });
  });

  it("refuses a pet, a service or a groomer that cannot be booked", async () => {
    const day = nextDay();
    const send = async (extra: Booking) => create(await booking({ day, ...extra }));
    const gone = await pet();
    await owner.query("UPDATE pets SET status = 'deceased' WHERE id = $1", [gone.petId]);
    await refusal(await send({ petId: gone.petId }), 409, "pet_not_bookable");
    const archived = await pet();
    await owner.query("UPDATE customers SET archived_at = now() WHERE id = $1", [archived.customerId]);
    await refusal(await send({ petId: archived.petId }), 409, "pet_not_bookable");

    const retired = randomUUID();
    await owner.query(
      "INSERT INTO services (business_id, id, name_en, name_es, kind, finish_minutes, retired_at) VALUES ($1, $2, 'Dye', 'Tinte', 'add_on', 30, now())",
      [salon.business, retired],
    );
    await refusal(await send({ serviceIds: [salon.bath, retired] }), 409, "service_retired");

    // A groomer who does not do nails, one with no shift that day, one who is away, and one who was removed.
    await refusal(await send({ groomerId: await staff(null, null, [salon.bath]), serviceIds: [salon.bath, salon.nails] }), 409, "staff_cannot_perform_service");
    const partTime = await staff(null, null);
    await owner.query("DELETE FROM staff_shifts WHERE membership_id = $1 AND weekday = $2", [partTime, new Date(`${day}T00:00:00Z`).getUTCDay()]);
    await refusal(await send({ groomerId: partTime }), 409, "outside_shift");
    const away = await staff(null, null);
    await owner.query("INSERT INTO time_off (business_id, membership_id, first_day, last_day) VALUES ($1, $2, $3, $3)", [salon.business, away, day]);
    await refusal(await send({ groomerId: away }), 409, "outside_shift");
    await refusal(await send({ groomerId: people.groomer.memberId, batherId: away }), 409, "outside_shift");
    // Open, but before this groomer's shift begins.
    const afternoons = await staff(null, null);
    await owner.query("UPDATE staff_shifts SET starts_at = '12:00' WHERE membership_id = $1", [afternoons]);
    await refusal(await send({ groomerId: afternoons, time: "11:30" }), 409, "outside_shift");
    await ok(await send({ groomerId: afternoons, time: "12:00" }), 201, appointmentSchema);
    const removed = await staff(null, null);
    await owner.query("UPDATE memberships SET status = 'removed', removed_at = now() WHERE id = $1", [removed]);
    await field(await send({ groomerId: removed }), "groomerId");
  });

  it("does not book a pet twice for the same time", async () => {
    const { petId } = await pet();
    const day = nextDay();
    await book({ petId, day, time: "09:00" });
    await refusal(await create(await booking({ petId, day, time: "10:30", groomerId: salon.owner })), 409, "pet_overlap");
    // Once the first visit is over, the pet can come back the same day.
    await book({ petId, day, time: "10:40", groomerId: salon.owner });
  });

  it("asks front desk for a deposit once a household is past the no-show limit", async () => {
    const household = await pet();
    await missed("no_show", household, "2026-10-05");
    await missed("no_show", household, "2026-10-12");
    await withSetting("businesses", "no_show_limit", 2, async () => {
      // Two no-shows are at the limit, not past it.
      await book({ petId: household.petId }, as("front_desk"));
    });
    await withSetting("businesses", "no_show_limit", 1, async () => {
      await refusal(await create(await booking({ petId: household.petId }), as("front_desk")), 409, "deposit_required");
      await refusal(await create(await booking({ petId: household.petId, depositRequiredCents: 0 }), as("front_desk")), 409, "deposit_required");
      const withDeposit = await book({ petId: household.petId, depositRequiredCents: 2000 }, as("front_desk"));
      expect(withDeposit.depositRequiredCents).toBe(2000);
      // An owner's own booking is the approval.
      expect((await book({ petId: household.petId })).depositRequiredCents).toBe(0);
    });
  });
});

// ── The three limits ────────────────────────────────────────────────────────

describe("capacity", () => {
  it("stops at the groomer's pets per day, and offers the groomers who still have room", async () => {
    const groomer = await staff(3, null);
    const day = nextDay();
    for (const time of ["09:00", "09:30", "10:00"]) await book({ groomerId: groomer, day, time });
    const alternatives = await full(await create(await booking({ groomerId: groomer, day, time: "10:30" })), "groomer_day");
    expect(alternatives.length).toBeGreaterThan(0);
    expect(alternatives.length).toBeLessThanOrEqual(5);
    for (const alternative of alternatives) {
      expect(alternative.serviceDate).toBe(day);
      expect(alternative.groomerId).not.toBe(groomer);
    }
    // The next day is a new count.
    await book({ groomerId: groomer });
  });

  it("stops at the groomer's pets in care at once, and offers that groomer's nearest free time", async () => {
    const groomer = await staff(null, 2);
    const day = nextDay();
    await book({ groomerId: groomer, day });
    await book({ groomerId: groomer, day });
    const alternatives = await full(await create(await booking({ groomerId: groomer, day })), "groomer_at_once");
    // Both pets leave at 10:40, so the next half hour that is free is 11:00.
    expect(alternatives[0]).toEqual({ serviceDate: day, groomerId: groomer, dropOffFrom: pr(day, "11:00"), dropOffTo: pr(day, "11:00") });
    await book({ groomerId: groomer, day, time: "11:00" });
    // A pet that only overlaps one of the two still fits.
    await book({ groomerId: groomer, day, time: "13:00" });
    await book({ groomerId: groomer, day, time: "14:00" });
    await full(await create(await booking({ groomerId: groomer, day, time: "14:30" })), "groomer_at_once");
  });

  it("counts a large dog as two places where the salon says so", async () => {
    const groomer = await staff(null, 2);
    const day = nextDay();
    // Without the setting a large dog takes one place like any other.
    const plain = await book({ groomerId: groomer, petId: (await pet("large")).petId });
    expect((await owner.query("SELECT capacity_units FROM appointments WHERE id = $1", [plain.id])).rows[0].capacity_units).toBe(1);
    await withSetting("businesses", "large_dogs_count_double", true, async () => {
      const large = await book({ groomerId: groomer, day, petId: (await pet("large")).petId });
      expect((await owner.query("SELECT capacity_units FROM appointments WHERE id = $1", [large.id])).rows[0].capacity_units).toBe(2);
      await full(await create(await booking({ groomerId: groomer, day })), "groomer_at_once");
      // A large cat is not a large dog.
      const cat = await book({ groomerId: await staff(null, 2), day, petId: (await pet("large", "cat")).petId });
      expect((await owner.query("SELECT capacity_units FROM appointments WHERE id = $1", [cat.id])).rows[0].capacity_units).toBe(1);
      // A dog that needs two places does not fit where one is left.
      const busy = await staff(null, 2);
      await book({ groomerId: busy, day, time: "13:00" });
      await full(await create(await booking({ groomerId: busy, day, time: "13:00", petId: (await pet("extra_large")).petId, serviceIds: [salon.nails] })), "groomer_at_once");
    });
  });

  it("stops at the location's holding places, whoever the groomer is", async () => {
    const day = nextDay();
    await withSetting("locations", "holding_places", 2, async () => {
      await book({ groomerId: await staff(null, null), day });
      await book({ groomerId: await staff(null, null), day, time: "10:00" });
      const alternatives = await full(await create(await booking({ groomerId: await staff(null, null), day, time: "10:30" })), "location_places");
      // The first pet leaves at 10:40, so 11:00 has a place again.
      expect(alternatives.map((alternative) => alternative.dropOffFrom)).toContain(pr(day, "11:00"));
      await book({ groomerId: await staff(null, null), day, time: "11:00" });
    });
  });

  it("counts the bath against the bather and the rest against the groomer", async () => {
    const [groomer, bather] = [await staff(null, 1), await staff(null, 1)];
    const day = nextDay();
    // 9:00: the bather has the pet until 9:40, then the groomer until 10:40.
    const first = await book({ groomerId: groomer, batherId: bather, day });
    expect(first.bather).toMatchObject({ id: bather });
    // The bather is still bathing the first pet at 9:30.
    await full(await create(await booking({ groomerId: groomer, batherId: bather, day, time: "09:30" })), "groomer_at_once");
    // At 10:00 the bather is free, and the groomer is free again by the time this bath ends.
    await book({ groomerId: groomer, batherId: bather, day, time: "10:00" });
    // Alone, the groomer would have this pet from 9:00, while finishing the first one.
    await full(await create(await booking({ groomerId: groomer, day })), "groomer_at_once");
    // A ten-minute nail trim before the day begins fits.
    await book({ groomerId: groomer, day, time: "08:30", serviceIds: [salon.nails] });
    // A nail trim has no bath, so with a bather named it still counts against the groomer alone.
    await full(await create(await booking({ groomerId: groomer, batherId: bather, day, time: "10:00", serviceIds: [salon.nails] })), "groomer_at_once");

    const { groomers } = await ok(await dayAt(day), 200, daySchema);
    expect(groomers.map((entry) => [entry.groomer.id, entry.bookedPlaces]).sort()).toEqual(
      [
        [groomer, 3],
        [bather, 2],
      ].sort(),
    );
  });

  it("gives the last place to one of several bookings sent at the same moment", async () => {
    const groomer = await staff(null, 1);
    const day = nextDay();
    const requests = await Promise.all(Array.from({ length: 5 }, () => booking({ groomerId: groomer, day })));
    const answers = await Promise.all(requests.map((body) => create(body)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409, 409, 409, 409]);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM appointments WHERE groomer_id = $1", [groomer]);
    expect(rows[0].n).toBe(1);

    // The same race for the day's last place, between two groomers' bookings at one location.
    await withSetting("locations", "holding_places", 1, async () => {
      const next = nextDay();
      const both = await Promise.all([booking({ groomerId: await staff(null, null), day: next }), booking({ groomerId: await staff(null, null), day: next })]);
      const raced = await Promise.all(both.map((body) => create(body)));
      expect(raced.map((answer) => answer.status).sort()).toEqual([201, 409]);
    });
  });

  it("frees the place when an appointment is cancelled or the customer does not come", async () => {
    const groomer = await staff(1, 1);
    const day = nextDay();
    const first = await book({ groomerId: groomer, day });
    await full(await create(await booking({ groomerId: groomer, day, time: "13:00" })), "groomer_day");
    await ok(await cancel(first.id), 200, appointmentSchema);
    await book({ groomerId: groomer, day, time: "13:00" });
  });

  it("frees the place of a pet that was picked up early", async () => {
    const groomer = await staff(null, 1);
    const day = nextDay();
    const first = await book({ groomerId: groomer, day });
    await full(await create(await booking({ groomerId: groomer, day, time: "10:00" })), "groomer_at_once");
    await owner.query("BEGIN");
    await owner.query("SET LOCAL session_replication_role = replica");
    await owner.query(
      "UPDATE appointments SET status = 'completed', outcome = 'complete', released_to_name = 'Iris', released_at = $2 WHERE id = $1",
      [first.id, pr(day, "09:50")],
    );
    await owner.query("COMMIT");
    await book({ groomerId: groomer, day, time: "10:00" });
  });
});

// ── Open times ──────────────────────────────────────────────────────────────

describe("open times", () => {
  it("offers a window only on the days it fits, and keeps a visit booked before the hours changed", async () => {
    const day = nextDay();
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    const { rows } = await owner.query("SELECT id FROM drop_off_windows WHERE location_id = $1", [salon.location]);
    const groomerId = await staff(3, 3);
    const booked = await book({ groomerId, day, dropOff: { windowId: rows[0].id } });
    const hours = (opensAt: string) =>
      owner.query("UPDATE location_hours SET opens_at = $1 WHERE location_id = $2 AND weekday = $3", [opensAt, salon.location, weekday]);
    await hours("09:00");
    try {
      const { petId } = await pet();
      const open = await ok(await openTimes({ serviceDate: day, petId, serviceIds: salon.bath, groomerId }), 200, availabilitySchema);
      expect(open.groomers[0]!.windows).toEqual([]);
      expect(open.groomers[0]!.exactTimes[0]!.exactTime).toBe(pr(day, "09:00"));
      await field(
        await create(await booking({ groomerId, day, petId, dropOff: { windowId: rows[0].id } })),
        "dropOff.windowId",
        "outside_hours",
      );
      // The visit stays where it was booked, on the day and on its own, and can still change hands.
      expect((await read(booked.id)).dropOffFrom).toBe(pr(day, "08:00"));
      const row = (await ok(await dayAt(day), 200, daySchema)).appointments.find((entry) => entry.id === booked.id);
      expect(row).toMatchObject({ status: "scheduled", dropOffFrom: pr(day, "08:00"), dropOffTo: pr(day, "09:30") });
      expect((await reassign(booked.id, { groomerId: await staff(3, 3) })).status).toBe(200);
    } finally {
      await hours("08:00");
    }
  });

  it("lists the windows and the exact times that pass every limit", async () => {
    const groomer = await staff(3, 1);
    const day = nextDay();
    const { petId } = await pet();
    const empty = await ok(await openTimes({ serviceDate: day, petId, serviceIds: salon.bath, groomerId: groomer }, as("front_desk")), 200, availabilitySchema);
    expect(empty).toMatchObject({ locationId: salon.location, serviceDate: day, petId, quotedFromCents: 4000, quotedToCents: 5000, totalMinutes: 100 });
    expect(empty.groomers).toHaveLength(1);
    expect(empty.groomers[0]!.groomer.id).toBe(groomer);
    expect(empty.groomers[0]!.windows).toMatchObject([{ dropOffFrom: pr(day, "08:00"), dropOffTo: pr(day, "09:30"), placesLeft: 1 }]);
    // Every half hour from opening until the last one before closing.
    const times = empty.groomers[0]!.exactTimes.map((time) => time.exactTime);
    expect(times).toHaveLength(18);
    expect([times[0], times.at(-1)]).toEqual([pr(day, "08:00"), pr(day, "16:30")]);

    // With a pet from 10:00 to 11:40, only the times that do not touch it are left.
    const taken = await book({ groomerId: groomer, day, time: "10:00" });
    const around = await ok(await openTimes({ serviceDate: day, petId, serviceIds: salon.bath, groomerId: groomer }), 200, availabilitySchema);
    expect(around.groomers[0]!.windows).toEqual([]);
    expect(around.groomers[0]!.exactTimes.map((time) => time.exactTime)).toEqual([
      pr(day, "08:00"),
      ...["12:00", "12:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30"].map((time) => pr(day, time)),
    ]);
    // Every time listed can be booked, and one that is not listed cannot.
    await full(await create(await booking({ groomerId: groomer, day, time: "08:30", petId })), "groomer_at_once");
    await book({ groomerId: groomer, day, time: "08:00", petId });

    // For the appointment being moved, its own place counts as free.
    const moving = await ok(
      await openTimes({ serviceDate: day, petId: taken.pet.id, serviceIds: salon.bath, groomerId: groomer, movingAppointmentId: taken.id }),
      200,
      availabilitySchema,
    );
    expect(moving.groomers[0]!.exactTimes.map((time) => time.exactTime)).toContain(pr(day, "10:00"));
    // Without that, the pet's own visit hides the times around it, even with another groomer.
    const same = await ok(await openTimes({ serviceDate: day, petId: taken.pet.id, serviceIds: salon.bath, groomerId: salon.owner }), 200, availabilitySchema);
    expect(same.groomers[0]!.exactTimes.map((time) => time.exactTime)).not.toContain(pr(day, "10:00"));
    expect(same.groomers[0]!.exactTimes.map((time) => time.exactTime)).toContain(pr(day, "12:00"));
  });

  it("lists each groomer who does every service and works that day", async () => {
    const day = nextDay();
    const { petId } = await pet("large");
    const [both, bathOnly, dayFull] = [await staff(null, null), await staff(null, null, [salon.bath]), await staff(1, null)];
    await book({ groomerId: dayFull, day });
    const answer = await ok(await openTimes({ serviceDate: day, petId, serviceIds: [salon.bath, salon.nails] }), 200, availabilitySchema);
    expect(answer).toMatchObject({ quotedFromCents: 8500, quotedToCents: 10500, totalMinutes: 110 });
    const listed = new Map(answer.groomers.map((entry) => [entry.groomer.id, entry]));
    expect(listed.has(both)).toBe(true);
    expect(listed.has(bathOnly)).toBe(false);
    expect(listed.has(people.front_desk.memberId)).toBe(false);
    // A groomer with no room that day is listed with nothing open.
    expect(listed.get(dayFull)).toMatchObject({ windows: [], exactTimes: [] });
    // With a bather named, the bather is not offered as the groomer.
    const withBather = await ok(await openTimes({ serviceDate: day, petId, serviceIds: salon.bath, batherId: both }), 200, availabilitySchema);
    expect(withBather.groomers.map((entry) => entry.groomer.id)).not.toContain(both);

    // A closed day and a day already gone have nothing open.
    const closed = await ok(await openTimes({ serviceDate: sunday, petId, serviceIds: salon.bath }), 200, availabilitySchema);
    expect(closed.groomers).toEqual([]);
    const past = await ok(await openTimes({ serviceDate: "2026-11-02", petId, serviceIds: salon.bath, groomerId: both }), 200, availabilitySchema);
    expect(past.groomers).toMatchObject([{ windows: [], exactTimes: [] }]);
    // Only the modes the salon offers are listed.
    await withSetting("businesses", "offers_exact_times", false, async () => {
      const windowsOnly = await ok(await openTimes({ serviceDate: day, petId, serviceIds: salon.bath, groomerId: both }), 200, availabilitySchema);
      expect(windowsOnly.groomers[0]!.exactTimes).toEqual([]);
      expect(windowsOnly.groomers[0]!.windows).toHaveLength(1);
    });
  });

  it("refuses a question it cannot answer", async () => {
    const day = nextDay();
    const { petId } = await pet();
    const ask = { serviceDate: day, petId, serviceIds: salon.bath };
    await field(await openTimes({ ...ask, petId: other.pet }), "petId");
    await field(await openTimes({ ...ask, serviceIds: undefined }), "serviceIds", "required");
    await field(await openTimes({ ...ask, serviceIds: [salon.bath, other.bath] }), "serviceIds.1");
    await field(await openTimes({ ...ask, locationId: other.location }), "locationId");
    await field(await openTimes({ ...ask, groomerId: other.owner }), "groomerId");
    await field(await openTimes({ ...ask, batherId: people.front_desk.memberId }), "batherId");
    await field(await openTimes({ ...ask, movingAppointmentId: other.appointment }), "movingAppointmentId");
    await field(await openTimes({ ...ask, movingAppointmentId: theirs }), "movingAppointmentId");
    await field(await openTimes({ ...ask, serviceIds: Array.from({ length: 21 }, () => randomUUID()) }), "serviceIds", "too_long");
    await field(await openTimes({ ...ask, serviceDate: "next week" }), "serviceDate");
    const gone = await pet();
    await owner.query("UPDATE pets SET status = 'archived' WHERE id = $1", [gone.petId]);
    await refusal(await openTimes({ ...ask, petId: gone.petId }), 409, "pet_not_bookable");
  });
});

// ── The next days with room ─────────────────────────────────────────────────

describe("the next days with room", () => {
  /** The first Monday of a month nobody else in these tests books in. */
  const monday = "2028-03-06";
  const on = (offset: number) => new Date(Date.parse(`${monday}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
  const datesOf = (answer: z.infer<typeof openDaysSchema>) => answer.days.map((day) => day.serviceDate);

  it("leaves out the days the salon is closed, the groomer is off or away, and the groomer is full", async () => {
    // Works Monday to Saturday, one pet a day.
    const groomerId = await staff(1, 1);
    const { petId } = await pet();
    const ask = { from: monday, pets: [{ petId, serviceIds: [salon.bath], groomerId }] };
    expect(datesOf(await daysFor(ask, as("front_desk")))).toEqual([on(0), on(1), on(2)]);

    await book({ groomerId, day: on(0) });
    await owner.query("INSERT INTO time_off (business_id, id, membership_id, first_day, last_day) VALUES ($1, $2, $3, $4, $5)", [
      salon.business,
      randomUUID(),
      groomerId,
      on(1),
      on(3),
    ]);
    // Friday and Saturday. Sunday the salon is closed.
    const answer = await daysFor(ask);
    expect(datesOf(answer)).toEqual([on(4), on(5), on(7)]);
    expect(answer).toMatchObject({ from: monday, until: on(7), pets: [{ petId, quotedFromCents: 4000, quotedToCents: 5000, totalMinutes: 100 }] });
    // Another groomer still has the days this one does not.
    expect(datesOf(await daysFor({ ...ask, pets: [{ petId, serviceIds: [salon.bath] }] }))).toEqual([on(0), on(1), on(2)]);
    // What it answers with can be booked.
    const place = answer.days[0]!.pets[0]!;
    await book({ petId, groomerId, day: on(4), dropOff: place.windowId ? { windowId: place.windowId } : { exactTime: place.dropOffFrom } });
    expect(datesOf(await daysFor(ask))).toEqual([on(5), on(7), on(8)]);
  });

  it("offers the time nearest the last one, in the same way", async () => {
    const groomerId = await staff(null, 1);
    const day = on(9);
    const { petId } = await pet();
    const near = async (time: string, isWindow: boolean) => {
      const answer = await daysFor({ from: day, pets: [{ petId, serviceIds: [salon.bath], groomerId, near: { time, isWindow } }] });
      expect(answer.days[0]!.serviceDate).toBe(day);
      return answer.days[0]!.pets[0]!;
    };
    expect(await near("11:00", false)).toMatchObject({ groomer: { id: groomerId }, windowId: null, dropOffFrom: pr(day, "11:00"), dropOffTo: pr(day, "11:00") });
    expect(await near("08:00", true)).toMatchObject({ dropOffFrom: pr(day, "08:00"), dropOffTo: pr(day, "09:30") });
    expect((await near("08:00", true)).windowId).not.toBeNull();
    // With 11:00 taken by a pet that stays until 12:40, 9:00 and 1:00 are equally near, and the earlier one is offered.
    await book({ groomerId, day, time: "11:00" });
    expect((await near("11:00", false)).dropOffFrom).toBe(pr(day, "09:00"));
    expect((await near("11:30", false)).dropOffFrom).toBe(pr(day, "13:00"));
    // The window is taken, so an exact time stands in for it.
    await book({ groomerId, day, time: "08:00" });
    expect(await near("08:00", true)).toMatchObject({ windowId: null, dropOffFrom: pr(day, "13:00") });
  });

  it("never offers two pets the last place of one groomer", async () => {
    const groomerId = await staff(2, 1);
    const [one, other] = [await pet(), await pet()];
    const both = {
      from: on(14),
      pets: [one, other].map(({ petId }) => ({ petId, serviceIds: [salon.bath], groomerId, near: { time: "09:00", isWindow: false } })),
    };
    const [first] = (await daysFor(both)).days;
    // The groomer takes one pet at a time, so the second comes when the first is done.
    expect(first!.pets.map((place) => place.dropOffFrom)).toEqual([pr(on(14), "09:00"), pr(on(14), "11:00")]);
    // One of the two places of the day is gone: there is room for either pet alone, and not for both.
    await book({ groomerId, day: on(14) });
    expect(datesOf(await daysFor(both))).toEqual([on(15), on(16), on(17)]);
    expect(datesOf(await daysFor({ ...both, pets: both.pets.slice(0, 1) }))[0]).toBe(on(14));
  });

  it("finds a place for every pet in whatever order they are named", async () => {
    const groomerId = await staff(1, null);
    // Somebody else who can take the other pet.
    await staff(null, null);
    const [either, only] = [await pet(), await pet()];
    await owner.query("UPDATE pets SET preferred_groomer_id = $1 WHERE id = $2", [groomerId, either.petId]);
    const near = { time: "09:00", isWindow: false };
    const pets = [
      { petId: either.petId, serviceIds: [salon.bath], near },
      { petId: only.petId, serviceIds: [salon.bath], groomerId, near },
    ];
    // The groomer takes one pet that day. The pet that could go to anybody leaves the place to the other one.
    for (const named of [pets, [...pets].reverse()]) {
      const answer = await daysFor({ from: on(28), pets: named });
      const { days } = answer;
      expect(datesOf(answer)).toEqual([on(28), on(29), on(30)]);
      expect(days[0]!.pets.map((place) => place.petId)).toEqual(named.map((one) => one.petId));
      const placeOf = (petId: string) => days[0]!.pets.find((place) => place.petId === petId)!;
      expect(placeOf(only.petId).groomer.id).toBe(groomerId);
      expect(placeOf(either.petId).groomer.id).not.toBe(groomerId);
    }
  });

  it("moves the first pet to another time when its best one leaves no room for the second", async () => {
    const groomerId = await staff(null, 1);
    const day = on(35);
    // Only the morning is left, from 8:00 to 12:00: two baths of 1 hour 40 minutes, but not with one of them at 9:00.
    for (const time of ["12:00", "14:00", "16:00"]) await book({ groomerId, day, time });
    const pets = [await pet(), await pet()].map(({ petId }) => ({ petId, serviceIds: [salon.bath], groomerId, near: { time: "09:00", isWindow: false } }));
    const [first] = (await daysFor({ from: day, pets })).days;
    expect(first!.serviceDate).toBe(day);
    expect(first!.pets.map((place) => place.dropOffFrom).sort()).toEqual([pr(day, "08:00"), pr(day, "10:00")]);
  });

  it("prefers the pet's own groomer when any will do, and leaves out the days the pet is already booked", async () => {
    const [groomerId, anyone] = [await staff(1, 1), await staff(null, null)];
    const { petId } = await pet();
    await owner.query("UPDATE pets SET preferred_groomer_id = $1 WHERE id = $2", [groomerId, petId]);
    const ask = { from: on(21), pets: [{ petId, serviceIds: [salon.bath] }] };
    expect((await daysFor(ask)).days.map((day) => day.pets[0]!.groomer.id)).toEqual([groomerId, groomerId, groomerId]);
    await book({ groomerId, day: on(21) });
    expect((await daysFor(ask)).days[0]!.pets[0]!.groomer.id).not.toBe(groomerId);
    // A visit from 8:00 that takes the whole day leaves the pet no other time.
    const busy = await book({ petId, groomerId: anyone, day: on(22), time: "08:00" });
    await owner.query("UPDATE appointments SET expected_pickup_at = $1 WHERE id = $2", [pr(on(22), "23:00"), busy.id]);
    expect(datesOf(await daysFor(ask))).toEqual([on(21), on(23), on(24)]);
  });

  it("says how far it looked when nothing is open", async () => {
    const groomerId = await staff(null, null, [salon.nails]);
    const { petId } = await pet();
    // The groomer does not do this service.
    const answer = await daysFor({ from: monday, pets: [{ petId, serviceIds: [salon.bath], groomerId }] });
    expect(answer).toMatchObject({ from: monday, until: on(27), days: [] });
    // A day already gone counts as today.
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Puerto_Rico" });
    expect((await daysFor({ from: "2026-01-05", pets: [{ petId, serviceIds: [salon.bath] }] })).from).toBe(today);
  });

  it("quotes today's catalog and refuses what it cannot offer", async () => {
    const { petId } = await pet("extra_large");
    const ask = (one: Record<string, unknown>) => findDays({ from: monday, pets: [{ petId, serviceIds: [salon.nails], ...one }] });
    await field(await ask({ serviceIds: [salon.nails, salon.bath] }), "pets.0.serviceIds.1", "no_price");
    await field(await ask({ petId: other.pet }), "pets.0.petId");
    await field(await ask({ groomerId: other.owner }), "pets.0.groomerId");
    // The groomer of the last visit can have left since. Asking for them is refused, and nobody finds a date with them.
    const left = await staff(null, null);
    expect((await daysFor({ from: monday, pets: [{ petId, serviceIds: [salon.nails], groomerId: left }] })).days).not.toHaveLength(0);
    await owner.query("UPDATE memberships SET status = 'removed', removed_at = now() WHERE id = $1", [left]);
    await field(await ask({ groomerId: left }), "pets.0.groomerId");
    expect((await daysFor({ from: monday, pets: [{ petId, serviceIds: [salon.nails] }] })).days.flatMap((day) => day.pets.map((one) => one.groomer.id))).not.toContain(left);
    await field(await findDays({ from: monday, pets: [] }), "pets", "too_short");
    await field(await findDays({ from: monday, pets: [1, 2].map(() => ({ petId, serviceIds: [salon.nails] })) }), "pets.1.petId", "taken");
    await field(await findDays({ from: monday, locationId: other.location, pets: [{ petId, serviceIds: [salon.nails] }] }), "locationId");
    await owner.query("UPDATE services SET retired_at = now() WHERE id = $1", [salon.nails]);
    try {
      await refusal(await ask({}), 409, "service_retired");
    } finally {
      await owner.query("UPDATE services SET retired_at = NULL WHERE id = $1", [salon.nails]);
    }
    await owner.query("UPDATE pets SET status = 'archived' WHERE id = $1", [petId]);
    await refusal(await ask({}), 409, "pet_not_bookable");
  });
});

// ── Moving and changing a booking ───────────────────────────────────────────

describe("moving an appointment", () => {
  it("moves it, takes the confirmation back and tells the customer once for each move", async () => {
    const groomer = await staff(null, null);
    // Coco's household has a primary contact who agreed to appointment messages.
    const booked = await book({ petId: salon.pet, groomerId: groomer });
    expect(booked).toMatchObject({ quotedFromCents: 5000, quotedToCents: 5000, messages: [] });
    await ok(await confirm(booked.id), 200, appointmentSchema);

    const { rows } = await owner.query("SELECT id FROM drop_off_windows WHERE location_id = $1", [salon.location]);
    const day = nextDay();
    const moved = await ok(await move(booked.id, { serviceDate: day, dropOff: { windowId: rows[0].id } }, as("front_desk")), 200, appointmentSchema);
    expect(moved).toMatchObject({
      serviceDate: day,
      dropOffFrom: pr(day, "08:00"),
      dropOffTo: pr(day, "09:30"),
      expectedPickupAt: pr(day, "11:10"),
      confirmed: false,
      confirmation: null,
      groomer: { id: groomer },
    });
    expect(moved.messages).toMatchObject([{ event: "reschedule", status: "queued", appointmentEventId: null }]);

    const again = { serviceDate: day, dropOff: { exactTime: pr(day, "13:00") }, groomerId: salon.owner, batherId: groomer };
    const second = await ok(await move(booked.id, again), 200, appointmentSchema);
    expect(second).toMatchObject({ dropOffFrom: pr(day, "13:00"), groomer: { id: salon.owner }, bather: { id: groomer } });
    expect(second.messages).toHaveLength(2);
    // Asking for where it already is changes nothing and sends nothing.
    const same = await ok(await move(booked.id, { serviceDate: day, dropOff: again.dropOff }), 200, appointmentSchema);
    expect(same).toMatchObject({ version: second.version, bather: { id: groomer } });
    expect(same.messages).toHaveLength(2);
    expect(await ok(await move(booked.id, { ...again, batherId: null }), 200, appointmentSchema)).toMatchObject({ bather: null });
    expect(await audits(booked.id)).toEqual(["created", "confirmed", "rescheduled", "rescheduled", "reassigned"]);
  });

  it("keeps the confirmation and sends nothing when only the staff change", async () => {
    const [first, second] = [await staff(null, null), await staff(null, null)];
    const day = nextDay();
    const booked = await book({ petId: salon.pet, groomerId: first, day });
    await ok(await confirm(booked.id), 200, appointmentSchema);
    const body = { serviceDate: day, dropOff: { exactTime: pr(day, "09:00") }, groomerId: second };
    const same = await ok(await move(booked.id, body), 200, appointmentSchema);
    expect(same).toMatchObject({ confirmed: true, groomer: { id: second }, messages: [] });
    expect(await audits(booked.id)).toEqual(["created", "confirmed", "reassigned"]);
  });

  it("does not move the appointment of a pet that can no longer be booked", async () => {
    const household = await pet();
    const booked = await book({ petId: household.petId });
    await owner.query("UPDATE pets SET status = 'deceased' WHERE id = $1", [household.petId]);
    const day = nextDay();
    await refusal(await move(booked.id, { serviceDate: day, dropOff: { exactTime: pr(day, "09:00") } }), 409, "pet_not_bookable");
    // It can still be cancelled.
    await ok(await cancel(booked.id), 200, appointmentSchema);
  });

  it("sends nothing to a household that has not agreed to messages", async () => {
    const booked = await book();
    const day = nextDay();
    const moved = await ok(await move(booked.id, { serviceDate: day, dropOff: { exactTime: pr(day, "09:00") } }), 200, appointmentSchema);
    expect(moved.messages).toEqual([]);
    // Coco's contact takes the consent back, and the next move is not announced.
    const coco = await book({ petId: salon.pet });
    const answer = async (granted: boolean, seconds: number) => {
      await owner.query("BEGIN");
      await owner.query("SET LOCAL session_replication_role = replica");
      await owner.query(
        `INSERT INTO consents (business_id, customer_id, contact_id, kind, granted, source, recorded_by, recorded_at)
         VALUES ($1, $2, $3, 'appointment_messages', $4, 'phone', $5, now() + make_interval(secs => $6))`,
        [salon.business, salon.customer, salon.contact, granted, salon.owner, seconds],
      );
      await owner.query("COMMIT");
    };
    await answer(false, 1);
    try {
      const next = nextDay();
      const moved = await ok(await move(coco.id, { serviceDate: next, dropOff: { exactTime: pr(next, "09:00") } }), 200, appointmentSchema);
      expect(moved.messages).toEqual([]);
    } finally {
      await answer(true, 2);
    }
  });

  it("checks the limits at the new time, with its own place counted as free", async () => {
    const groomer = await staff(1, 1);
    const day = nextDay();
    const fixed = await book({ groomerId: groomer, day });
    const elsewhere = await book({ groomerId: groomer });
    await full(await move(elsewhere.id, { serviceDate: day, dropOff: { exactTime: pr(day, "13:00") } }), "groomer_day");
    // Later the same day, and into the time it already overlaps.
    expect(await ok(await move(fixed.id, { serviceDate: day, dropOff: { exactTime: pr(day, "09:30") } }), 200, appointmentSchema)).toMatchObject({
      dropOffFrom: pr(day, "09:30"),
      expectedPickupAt: pr(day, "11:10"),
    });
    await field(await move(fixed.id, { serviceDate: sunday, dropOff: { exactTime: pr(sunday, "09:00") } }), "serviceDate", "closed");
    await field(await move(fixed.id, { serviceDate: day, dropOff: { exactTime: pr(day, "09:30") }, groomerId: other.owner }), "groomerId");
    await refusal(await move(randomUUID(), { serviceDate: day, dropOff: { exactTime: pr(day, "09:30") } }), 404, "not_found");
    await refusal(await move(other.appointment, { serviceDate: day, dropOff: { exactTime: pr(day, "09:30") } }), 404, "not_found");
  });

  it("offers times for the visit as it was booked, after its service left the catalog or changed", async () => {
    await withSetting("businesses", "large_dogs_count_double", true, async () => {
      const [groomer, other2] = [await staff(null, 2), await staff(null, 2)];
      const day = nextDay();
      const service = randomUUID();
      await owner.query("INSERT INTO services (business_id, id, name_en, name_es, kind, bath_minutes, finish_minutes) VALUES ($1, $2, 'Spa', 'Spa', 'main', 30, 30)", [salon.business, service]);
      await owner.query("INSERT INTO service_prices (business_id, service_id, size, price_from_cents, price_to_cents) VALUES ($1, $2, 'small', 3000, 3500)", [salon.business, service]);
      for (const one of [groomer, other2]) await performs(one, [service]);
      const { petId } = await pet("small");
      const booked = await book({ petId, groomerId: groomer, day, serviceIds: [service] });
      expect(booked).toMatchObject({ quotedFromCents: 3000, quotedToCents: 3500 });

      // The service takes longer now and is no longer sold, and the pet is written down as large, with no price for it.
      await owner.query("UPDATE services SET finish_minutes = 200, retired_at = now() WHERE id = $1", [service]);
      await owner.query("UPDATE pets SET size = 'large' WHERE id = $1", [petId]);
      // One small pet beside it: room for one more place, and not for two.
      await book({ groomerId: other2, day, time: "13:00" });

      const ask = { serviceDate: day, petId, serviceIds: service };
      await refusal(await openTimes(ask), 409, "service_retired");
      const open = await ok(await openTimes({ ...ask, movingAppointmentId: booked.id }), 200, availabilitySchema);
      expect(open).toMatchObject({ quotedFromCents: 3000, quotedToCents: 3500, totalMinutes: 60 });
      const beside = open.groomers.find((entry) => entry.groomer.id === other2)!;
      expect(beside.exactTimes.map((time) => time.exactTime)).toContain(pr(day, "13:00"));
      // What is offered is what the move takes.
      await ok(await move(booked.id, { serviceDate: day, dropOff: { exactTime: pr(day, "13:00") }, groomerId: other2 }), 200, appointmentSchema);
    });
  });
  it("moves only an appointment that is still scheduled, and says who changed it", async () => {
    const booked = await book();
    await ok(await cancel(booked.id), 200, appointmentSchema);
    const day = nextDay();
    const body = await refusal(await move(booked.id, { serviceDate: day, dropOff: { exactTime: pr(day, "09:00") } }), 409, "invalid_transition");
    expect(statusConflictDataSchema.parse(body.data)).toMatchObject({
      currentStatus: "cancelled",
      changedBy: { id: people.owner.memberId, name: "Test owner" },
    });
  });
});

describe("giving an appointment to someone else", () => {
  it("changes the groomer and the bather, checking each of them", async () => {
    const [first, second, bather] = [await staff(null, null), await staff(null, 1), await staff(null, null)];
    const day = nextDay();
    const booked = await book({ groomerId: first, day });
    const given = await ok(await reassign(booked.id, { groomerId: second }), 200, appointmentSchema);
    expect(given).toMatchObject({ groomer: { id: second }, bather: null, version: booked.version + 1 });
    expect(await ok(await reassign(booked.id, { groomerId: second, batherId: bather }), 200, appointmentSchema)).toMatchObject({ bather: { id: bather } });
    // Left out, the bather stays. Null removes the bather.
    expect(await ok(await reassign(booked.id, { groomerId: first }), 200, appointmentSchema)).toMatchObject({ groomer: { id: first }, bather: { id: bather } });
    expect(await ok(await reassign(booked.id, { groomerId: first, batherId: null }), 200, appointmentSchema)).toMatchObject({ bather: null });
    // The same people again change nothing.
    const same = await ok(await reassign(booked.id, { groomerId: first }), 200, appointmentSchema);
    expect(await audits(booked.id)).toEqual(["created", "reassigned", "reassigned", "reassigned", "reassigned"]);
    expect(same.version).toBe(booked.version + 4);

    await book({ groomerId: second, day });
    await full(await reassign(booked.id, { groomerId: second }), "groomer_at_once");
    await refusal(await reassign(booked.id, { groomerId: await staff(null, null, []) }), 409, "staff_cannot_perform_service");
    await field(await reassign(booked.id, { groomerId: people.front_desk.memberId }), "groomerId");
    await field(await reassign(booked.id, { groomerId: first, batherId: first }), "batherId");
    await refusal(await reassign(other.appointment, { groomerId: first }), 404, "not_found");
  });

  it("does not check again someone whose part of the visit stays the same", async () => {
    const [groomer, bather, another] = [await staff(null, null), await staff(null, null), await staff(null, null)];
    const day = nextDay();
    const booked = await book({ groomerId: groomer, batherId: bather, day, serviceIds: [salon.bath, salon.nails] });
    await book({ groomerId: groomer, day });
    // Since then the groomer stopped doing nails and lost that day's shift, and the owner lowered every limit below what is booked.
    await owner.query("DELETE FROM staff_services WHERE membership_id = $1 AND service_id = $2", [groomer, salon.nails]);
    await owner.query("DELETE FROM staff_shifts WHERE membership_id = $1", [groomer]);
    await owner.query("UPDATE memberships SET max_pets_per_day = 1, max_pets_at_once = 1 WHERE id = $1", [groomer]);
    await withSetting("locations", "holding_places", 1, async () => {
      // Another bather takes the bath. The groomer's part is the same, so nothing about the groomer is asked again.
      expect(await ok(await reassign(booked.id, { groomerId: groomer, batherId: another }), 200, appointmentSchema)).toMatchObject({
        groomer: { id: groomer },
        bather: { id: another },
      });
    });
    // Without a bather the groomer would carry the bath too, which is more than before.
    await full(await reassign(booked.id, { groomerId: groomer, batherId: null }), "groomer_day");
  });

  it("is allowed until the pet is ready", async () => {
    const [first, second] = [await staff(null, null), await staff(null, null)];
    const booked = await book({ groomerId: first });
    await force(booked.id, "in_progress");
    expect(await ok(await reassign(booked.id, { groomerId: second }), 200, appointmentSchema)).toMatchObject({ status: "in_progress", groomer: { id: second } });
    await force(booked.id, "ready");
    const body = await refusal(await reassign(booked.id, { groomerId: first }), 409, "invalid_transition");
    expect(statusConflictDataSchema.parse(body.data).currentStatus).toBe("ready");
  });
});

describe("changing the services", () => {
  it("keeps the quote of a service that stays and quotes a new one from the catalog as it is now", async () => {
    const groomer = await staff(null, 1);
    const day = nextDay();
    const booked = await book({ groomerId: groomer, day });
    expect(booked).toMatchObject({ quotedFromCents: 4000, quotedToCents: 5000 });
    await owner.query("UPDATE service_prices SET price_from_cents = 9000, price_to_cents = 9900 WHERE service_id = $1 AND size = 'small'", [salon.bath]);
    try {
      const more = await ok(await services(booked.id, [salon.nails, salon.bath]), 200, appointmentSchema);
      expect(more).toMatchObject({ quotedFromCents: 5500, quotedToCents: 6500, expectedPickupAt: later(booked.dropOffFrom, 110), version: 2 });
      expect(more.serviceNames).toHaveLength(2);
      // A list as long as the one it has, with one service twice, is not "no change".
      await field(await services(booked.id, [salon.bath, salon.bath]), "serviceIds.1", "taken");
      // The same list in another order changes nothing.
      expect((await ok(await services(booked.id, [salon.bath, salon.nails]), 200, appointmentSchema)).version).toBe(2);
      const less = await ok(await services(booked.id, [salon.nails]), 200, appointmentSchema);
      expect(less).toMatchObject({ quotedFromCents: 1500, quotedToCents: 1500, expectedPickupAt: later(booked.dropOffFrom, 10) });
      // Taken off and put back, the bath is quoted at today's price.
      expect(await ok(await services(booked.id, [salon.bath]), 200, appointmentSchema)).toMatchObject({ quotedFromCents: 9000, quotedToCents: 9900 });
      expect(await audits(booked.id)).toEqual(["created", "services_replaced", "services_replaced", "services_replaced"]);
    } finally {
      await owner.query("UPDATE service_prices SET price_from_cents = 4000, price_to_cents = 5000 WHERE service_id = $1 AND size = 'small'", [salon.bath]);
    }

    // A longer visit is checked against the limits again.
    await book({ groomerId: groomer, day, time: "10:45" });
    await full(await services(booked.id, [salon.bath, salon.nails]), "groomer_at_once");
    await field(await services(booked.id, [salon.bath, salon.bath]), "serviceIds.1", "taken");
    await field(await services(booked.id, [other.bath]), "serviceIds.0");
    await field(await services(booked.id, []), "serviceIds", "too_short");
    const extra = randomUUID();
    await owner.query("INSERT INTO services (business_id, id, name_en, name_es, kind, finish_minutes) VALUES ($1, $2, 'Dye', 'Tinte', 'add_on', 5)", [salon.business, extra]);
    await owner.query("INSERT INTO service_prices (business_id, service_id, size, price_from_cents, price_to_cents) VALUES ($1, $2, 'small', 1000, 1000)", [salon.business, extra]);
    await refusal(await services(booked.id, [salon.bath, extra]), 409, "staff_cannot_perform_service");
    await owner.query("UPDATE services SET retired_at = now() WHERE id = $1", [extra]);
    await refusal(await services(booked.id, [salon.bath, extra]), 409, "service_retired");
    await ok(await cancel(booked.id), 200, appointmentSchema);
    await refusal(await services(booked.id, [salon.nails]), 409, "invalid_transition");
  });
});

// ── Confirming, cancelling and no-shows ─────────────────────────────────────

describe("confirming, cancelling and no-shows", () => {
  it("marks an appointment as confirmed by staff, once", async () => {
    const booked = await book();
    const confirmed = await ok(await confirm(booked.id), 200, appointmentSchema);
    expect(confirmed).toMatchObject({ confirmed: true, confirmation: { confirmedBy: "staff" }, version: 2 });
    expect(await ok(await confirm(booked.id), 200, appointmentSchema)).toEqual(confirmed);
    expect(await audits(booked.id)).toEqual(["created", "confirmed"]);
    await refusal(await confirm(other.appointment), 404, "not_found");
  });

  it("cancels a scheduled appointment for good, and withdraws a message not sent yet", async () => {
    const booked = await book({ petId: salon.pet });
    const day = nextDay();
    await ok(await move(booked.id, { serviceDate: day, dropOff: { exactTime: pr(day, "09:00") } }), 200, appointmentSchema);
    const cancelled = await ok(await cancel(booked.id, "  Se mudaron  "), 200, appointmentSchema);
    expect(cancelled).toMatchObject({ status: "cancelled", cancellationReason: "Se mudaron", nextActions: [] });
    expect(cancelled.events.map((event) => [event.fromStatus, event.toStatus])).toEqual([
      [null, "scheduled"],
      ["scheduled", "cancelled"],
    ]);
    expect(cancelled.messages.map((message) => message.status)).toEqual(["cancelled"]);
    const body = await refusal(await cancel(booked.id), 409, "invalid_transition");
    expect(statusConflictDataSchema.parse(body.data)).toMatchObject({ currentStatus: "cancelled", changedBy: { id: people.owner.memberId } });
    await refusal(await confirm(booked.id), 409, "invalid_transition");
    await field(await change(cancelRoutes.POST, "POST", booked.id, "/cancel", { reason: " " }), "reason", "too_short");
    // Once the pet is checked in, the visit can only end completed.
    const arrived = await book();
    await force(arrived.id, "checked_in");
    expect((await read(arrived.id)).nextActions).toEqual(["accept_price", "start", "mark_ready"]);
    await refusal(await cancel(arrived.id), 409, "invalid_transition");
    await refusal(await noShow(arrived.id), 409, "invalid_transition");
  });

  it("records a no-show only once the drop-off time has passed, and counts it for the household", async () => {
    const future = await book();
    expect(future.nextActions).not.toContain("mark_no_show");
    await refusal(await noShow(future.id), 409, "invalid_transition");
    // A few minutes late is not a no-show: staff wait until 15 minutes after the drop-off time ends.
    const late = async (minutes: number) => {
      const { id } = await book();
      await owner.query(
        `UPDATE appointments SET drop_off_from = now() - make_interval(mins => $2), drop_off_to = now() - make_interval(mins => $2),
           expected_pickup_at = now() + interval '2 hours' WHERE id = $1`,
        [id, minutes],
      );
      return id;
    };
    const justLate = await late(10);
    expect((await read(justLate)).nextActions).not.toContain("mark_no_show");
    await refusal(await noShow(justLate), 409, "invalid_transition");
    const tooLate = await late(20);
    expect((await read(tooLate)).nextActions).toContain("mark_no_show");
    await ok(await noShow(tooLate), 200, appointmentSchema);

    const household = await pet();
    const id = await missed("scheduled", household);
    expect((await read(id)).nextActions).toEqual(["cancel", "mark_no_show", "reschedule", "change_services"]);
    const marked = await ok(await noShow(id), 200, appointmentSchema);
    expect(marked).toMatchObject({ status: "no_show", nextActions: [] });
    expect(marked.events.at(-1)).toMatchObject({ fromStatus: "scheduled", toStatus: "no_show", actorId: people.owner.memberId });
    await refusal(await noShow(id), 409, "invalid_transition");
    const { path, params } = { path: `/customers/${household.customerId}`, params: { customerId: household.customerId } };
    expect((await ok(await at(customerRoutes.GET, "GET", path, as("owner", { params })), 200, customerSchema)).noShowCount).toBe(1);
    expect(await audits(id)).toEqual(["no_show"]);
  });
});

// ── The same change sent twice, and two people changing things at once ──────

describe("repeated and simultaneous changes", () => {
  it("books once when the same booking is sent twice", async () => {
    const body = await booking();
    const key = randomUUID();
    const first = await ok(await create(body, as("owner", { key })), 201, appointmentSchema);
    const again = await ok(await create(body, as("owner", { key })), 201, appointmentSchema);
    expect(again).toEqual(first);
    await refusal(await create({ ...body, serviceIds: [salon.nails] }, as("owner", { key })), 409, "idempotency_key_reused");
    expect(await audits(body.id)).toEqual(["created"]);
    // Both copies at the same moment.
    const [other, otherKey] = [await booking(), randomUUID()];
    const answers = await Promise.all([create(other, as("owner", { key: otherKey })), create(other, as("owner", { key: otherKey }))]);
    expect(answers.map((answer) => answer.status)).toEqual([201, 201]);
    expect(await audits(other.id)).toEqual(["created"]);
  });

  it("tells the customer once when the same move is sent twice", async () => {
    const booked = await book({ petId: salon.pet });
    const day = nextDay();
    const [body, key] = [{ serviceDate: day, dropOff: { exactTime: pr(day, "11:00") } }, randomUUID()];
    const first = await ok(await move(booked.id, body, as("owner", { key })), 200, appointmentSchema);
    const again = await ok(await move(booked.id, body, as("owner", { key })), 200, appointmentSchema);
    expect(again).toEqual(first);
    expect((await read(booked.id)).messages).toHaveLength(1);
    // A move that is refused leaves no message and no change behind.
    const { rows: before } = await owner.query("SELECT count(*)::int AS n FROM client_changes WHERE business_id = $1", [salon.business]);
    await field(await move(booked.id, { serviceDate: sunday, dropOff: { exactTime: pr(sunday, "09:00") } }), "serviceDate", "closed");
    const { rows: after } = await owner.query("SELECT count(*)::int AS n FROM client_changes WHERE business_id = $1", [salon.business]);
    expect(after[0].n).toBe(before[0].n);
    expect((await read(booked.id)).messages).toHaveLength(1);
  });

  it("never leaves an appointment with a groomer who was removed at the same moment", async () => {
    const remove = (memberId: string) =>
      at(removeRoutes.POST, "POST", `/members/${memberId}/remove`, as("owner", { params: { memberId } }));
    for (let round = 0; round < 4; round++) {
      const groomer = await staff(null, null);
      const body = await booking({ groomerId: groomer });
      const [booked, removed] = await Promise.all([create(body), remove(groomer)]);
      const { rows } = await owner.query("SELECT status FROM memberships WHERE id = $1", [groomer]);
      if (booked.status === 201) {
        await refusal(removed, 409, "member_has_appointments");
        expect(rows[0].status).toBe("invited");
      } else {
        await field(booked, "groomerId");
        expect(removed.status).toBe(200);
        expect(rows[0].status).toBe("removed");
      }
    }
  });

  it("holds the same locks however the salon's id is spelled in the address", async () => {
    const shouting = { ...as("owner"), business: salon.business.toUpperCase() };
    const groomer = await staff(null, 1);
    const day = nextDay();
    const requests = await Promise.all(Array.from({ length: 6 }, () => booking({ groomerId: groomer, day })));
    const answers = await Promise.all(requests.map((body, index) => create(body, index % 2 ? shouting : as("owner"))));
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    // The same pet at overlapping times: one booking, and the other is told why.
    const { petId } = await pet();
    const next = nextDay();
    const pair = await Promise.all([
      create(await booking({ petId, day: next, groomerId: await staff(null, null) }), shouting),
      create(await booking({ petId, day: next, groomerId: await staff(null, null), time: "09:30" })),
    ]);
    expect(pair.map((answer) => answer.status).sort()).toEqual([201, 409]);
    await refusal(pair.find((answer) => answer.status === 409)!, 409, "pet_overlap");
  });

  it("changes an appointment while its household is being merged, without either failing", async () => {
    const merge = (from: string, into: string) =>
      at(mergeRoutes.POST, "POST", `/customers/${from}/merge`, as("owner", { params: { customerId: from }, body: { intoCustomerId: into } }));
    const [first, second] = [await staff(null, null), await staff(null, null)];
    for (const step of ["move", "reassign", "services", "move"] as const) {
      const [from, into] = [await pet(), await pet()];
      const booked = await book({ petId: from.petId, groomerId: first });
      const day = nextDay();
      const changed =
        step === "move"
          ? move(booked.id, { serviceDate: day, dropOff: { exactTime: pr(day, "10:00") } })
          : step === "reassign"
            ? reassign(booked.id, { groomerId: second })
            : services(booked.id, [salon.bath, salon.nails]);
      const answers = await Promise.all([changed, merge(from.customerId, into.customerId)]);
      expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
      expect((await read(booked.id)).customer.id).toBe(into.customerId);
    }
  });

  it("counts a visit that runs past midnight against the next day's bookings", async () => {
    // A location open around the clock on two days in a row, with one holding place.
    let late = nextDay();
    while (new Date(`${late}T00:00:00Z`).getUTCDay() === 6) late = nextDay();
    const next = nextDay();
    const days = [late, next].map((day) => new Date(`${day}T00:00:00Z`).getUTCDay());
    const [nightOwl, earlyBird] = [await staff(null, null), await staff(null, null)];
    await owner.query("BEGIN");
    try {
      await owner.query("UPDATE location_hours SET opens_at = '00:00', closes_at = '23:59' WHERE location_id = $1 AND weekday = ANY($2)", [salon.location, days]);
      await owner.query("UPDATE staff_shifts SET starts_at = '00:00', ends_at = '23:59' WHERE membership_id = ANY($1)", [[nightOwl, earlyBird]]);
      await owner.query("UPDATE locations SET holding_places = 1 WHERE id = $1", [salon.location]);
      await owner.query("COMMIT");
      const answers = await Promise.all([
        create(await booking({ groomerId: nightOwl, day: late, time: "23:30" })),
        create(await booking({ groomerId: earlyBird, day: next, time: "00:30" })),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    } finally {
      await owner.query("UPDATE location_hours SET opens_at = '08:00', closes_at = '17:00' WHERE location_id = $1", [salon.location]);
      await owner.query("UPDATE locations SET holding_places = 6 WHERE id = $1", [salon.location]);
    }
  });

  it("moves two appointments into each other's day without waiting on each other forever", async () => {
    const groomer = await staff(null, 1);
    const [dayA, dayB] = [nextDay(), nextDay()];
    const [a, b] = [await book({ groomerId: groomer, day: dayA }), await book({ groomerId: groomer, day: dayB })];
    const answers = await Promise.all([
      move(a.id, { serviceDate: dayB, dropOff: { exactTime: pr(dayB, "13:00") } }),
      move(b.id, { serviceDate: dayA, dropOff: { exactTime: pr(dayA, "13:00") } }),
    ]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
  });

  it("keeps another salon's appointments out of reach", async () => {
    const mine = await book();
    const theirs = { token: outsider.token, business: other.business };
    await refusal(await at(appointmentRoutes.GET, "GET", one(mine.id).path, { ...theirs, params: one(mine.id).params }), 404, "not_found");
    await refusal(await cancel(other.appointment), 404, "not_found");
    await refusal(await noShow(other.appointment), 404, "not_found");
    await refusal(await services(other.appointment, [salon.bath]), 404, "not_found");
    // Another salon cannot book this salon's pet, groomer or location, even with its own ids around them.
    const body = { ...(await booking()), id: randomUUID() };
    await field(await at(appointmentsRoutes.POST, "POST", "/appointments", { ...theirs, body }), "locationId");
    expect((await read(mine.id)).status).toBe("scheduled");
  });
});

// ── Reading ─────────────────────────────────────────────────────────────────

describe("reading appointments", () => {
  it("lists in drop-off order, one page after another, by day, pet, household, groomer and status", async () => {
    const household = await pet();
    const groomer = await staff(null, null);
    const days = [nextDay(), nextDay(), nextDay()];
    const booked = [
      await book({ petId: household.petId, groomerId: groomer, day: days[1], time: "10:00" }),
      await book({ petId: household.petId, groomerId: groomer, day: days[0], time: "14:00" }),
      await book({ petId: household.petId, groomerId: people.groomer.memberId, batherId: groomer, day: days[2] }),
    ];
    await ok(await cancel(booked[0]!.id), 200, appointmentSchema);
    const inOrder = [booked[1]!.id, booked[0]!.id, booked[2]!.id];
    const ids = async (query: string, options?: Options) => (await list(query, options)).items.map((item) => item.id);

    const first = await list(`?petId=${household.petId}&limit=2`);
    expect(first.items.map((item) => item.id)).toEqual(inOrder.slice(0, 2));
    expect(first.items[1]).toMatchObject({ status: "cancelled", pet: { id: household.petId }, customer: { id: household.customerId } });
    const second = await list(`?petId=${household.petId}&limit=2&cursor=${first.nextCursor}`);
    expect([second.items.map((item) => item.id), second.nextCursor]).toEqual([inOrder.slice(2), null]);

    expect(await ids(`?customerId=${household.customerId}`)).toEqual(inOrder);
    expect(await ids(`?customerId=${household.customerId}&from=${days[1]}`)).toEqual(inOrder.slice(1));
    expect(await ids(`?customerId=${household.customerId}&to=${days[1]}`)).toEqual(inOrder.slice(0, 2));
    expect(await ids(`?customerId=${household.customerId}&from=${days[1]}&to=${days[1]}`)).toEqual([booked[0]!.id]);
    expect(await ids(`?customerId=${household.customerId}&status=cancelled`)).toEqual([booked[0]!.id]);
    expect(await ids(`?customerId=${household.customerId}&status=cancelled&status=scheduled`)).toEqual(inOrder);
    // As groomer or as bather.
    expect(await ids(`?groomerId=${groomer}`)).toEqual(inOrder);
    expect(await ids(`?groomerId=${people.groomer.memberId}&customerId=${household.customerId}`)).toEqual([booked[2]!.id]);
    expect(await ids(`?locationId=${salon.location}&petId=${household.petId}`)).toEqual(inOrder);
    expect(await ids(`?locationId=${randomUUID()}&petId=${household.petId}`)).toEqual([]);
    // A groomer receives only their own assignments, whatever they ask for.
    expect(await ids(`?customerId=${household.customerId}`, as("groomer"))).toEqual([booked[2]!.id]);
    expect(await ids(`?groomerId=${groomer}`, as("groomer"))).toEqual([booked[2]!.id]);
    // Another salon's appointments are never listed.
    expect(await ids(`?petId=${household.petId}`, { token: outsider.token, business: other.business })).toEqual([]);

    const bad = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const year0 = bad(["0000-01-01T00:00:00Z", randomUUID()]);
    for (const cursor of ["nonsense", bad(["2027-05-03T13:00:00.000Z"]), bad(["yesterday", randomUUID()]), bad([5, 5]), year0]) {
      await field(await at(appointmentsRoutes.GET, "GET", `/appointments?cursor=${cursor}`, as("owner")), "cursor");
    }
    await field(await at(appointmentsRoutes.GET, "GET", "/appointments?status=late", as("owner")), "status.0");
    await field(await at(appointmentsRoutes.GET, "GET", "/appointments?from=soon", as("owner")), "from");
  });

  it("shows a groomer their own appointments in full, and no one else's", async () => {
    const mine = await book({ batherId: people.groomer.memberId, groomerId: await staff(null, null) });
    const notMine = await book({ groomerId: await staff(null, null) });
    const seen = await read(mine.id, as("groomer"));
    // A groomer is offered only the steps a groomer may take, and nothing before the day of the visit.
    expect(seen).toMatchObject({ id: mine.id, nextActions: [] });
    await refusal(await at(appointmentRoutes.GET, "GET", one(notMine.id).path, as("groomer", { params: one(notMine.id).params })), 403, "forbidden");
    await refusal(await at(appointmentRoutes.GET, "GET", one(other.appointment).path, as("owner", { params: one(other.appointment).params })), 404, "not_found");
    await refusal(await at(appointmentRoutes.GET, "GET", "/appointments/nope", as("owner", { params: { appointmentId: "nope" } })), 404, "not_found");
  });

  it("shows the seeded appointment with its price, its payment and what it still needs", async () => {
    await owner.query("UPDATE businesses SET requires_vaccination_record = true WHERE id = $1", [salon.business]);
    try {
      const seen = await read(salon.appointment);
      expect(seen).toMatchObject({
        priceAccepted: true,
        dueCents: 0,
        balance: { chargeCents: 6000, paidCents: 6000, dueCents: 0, paymentStatus: "paid" },
        pet: { name: "Coco", alerts: [{ code: "nervous" }] },
      });
      expect(seen.priceAcceptances).toMatchObject([{ totalCents: 6000, acceptedByName: "Marisol Vega" }]);
      expect(seen.priceAcceptances[0]!.lines.length).toBeGreaterThan(1);
      expect(seen.contacts.map((contact) => contact.id)).toContain(salon.contact);
      expect(seen.payments.length).toBeGreaterThan(0);
      // Coco's household signed the agreement in force. Its vaccination record was submitted and not accepted yet.
      expect(seen.signatures).toMatchObject([{ agreementId: salon.agreement, signedName: "Marisol Vega" }]);
      expect(seen.requirements).toEqual({ priceAccepted: true, missingAgreements: [], missingDocuments: ["vaccination_record"] });
    } finally {
      await owner.query("UPDATE businesses SET requires_vaccination_record = false WHERE id = $1", [salon.business]);
    }
  });
});

describe("one day at a location", () => {
  it("shows who is coming, how full the day is and what needs attention", async () => {
    const [first, second] = [await staff(4, 2), people.groomer.memberId];
    const day = nextDay();
    const a = await book({ groomerId: first, day, time: "09:00" });
    const b = await book({ groomerId: first, day, time: "09:30" });
    const c = await book({ groomerId: second, day, time: "14:00" });
    await ok(await confirm(b.id), 200, appointmentSchema);
    const cancelled = await book({ groomerId: first, day, time: "15:00" });
    await ok(await cancel(cancelled.id), 200, appointmentSchema);
    await force(a.id, "checked_in");

    const seen = await ok(await dayAt(day, as("front_desk")), 200, daySchema);
    expect(seen).toMatchObject({ locationId: salon.location, serviceDate: day });
    expect(seen.appointments.map((row) => row.id)).toEqual([a.id, b.id, c.id, cancelled.id]);
    // Each row says when its latest status change happened: the booking, or for the last one the cancellation.
    for (const row of seen.appointments) {
      const { events } = await read(row.id);
      expect(events).toHaveLength(row.id === cancelled.id ? 2 : 1);
      expect(row.statusSince).toBe(events.at(-1)!.occurredAt);
    }
    // Two pets overlap in the morning. One of them is in the salon now.
    expect(seen.occupancy).toEqual({ holdingPlaces: 6, plannedPeakPlaces: 2, occupiedPlaces: 1 });
    expect(seen.groomers).toHaveLength(2);
    expect(seen.groomers.find((entry) => entry.groomer.id === first)).toMatchObject({ bookedPlaces: 2, maxPetsPerDay: 4, inCarePlaces: 1, maxPetsAtOnce: 2 });
    expect(seen.groomers.find((entry) => entry.groomer.id === second)).toMatchObject({ bookedPlaces: 1, maxPetsPerDay: null, inCarePlaces: 0 });
    expect(seen.attention).toEqual([{ kind: "unconfirmed_appointment", appointmentId: c.id, messageId: null, changeId: null, appointment: null }]);

    // A groomer receives their own rows, their own count and the items about their own assignments.
    const own = await ok(await dayAt(day, as("groomer")), 200, daySchema);
    expect(own.appointments.map((row) => row.id)).toEqual([c.id]);
    expect(own.groomers.map((entry) => entry.groomer.id)).toEqual([second]);
    expect(own.attention.map((item) => item.appointmentId)).toEqual([c.id]);
    expect(own.occupancy).toEqual(seen.occupancy);
  });

  it("points at a failed message and at a pet still in the salon after closing", async () => {
    const day = "2026-11-03";
    const stayed = await missed("ready", undefined, day);
    await missed("cancelled", undefined, day);
    await owner.query(
      `INSERT INTO message_log (business_id, customer_id, appointment_id, event, channel, language, status)
       SELECT business_id, customer_id, id, 'booking', 'sms', 'es', 'failed' FROM appointments WHERE id = $1`,
      [stayed],
    );
    const seen = await ok(await dayAt(day), 200, daySchema);
    // These two were put in the table with no history. Each has had its status since it was created.
    expect(seen.appointments.every((row) => Date.parse(row.statusSince) <= Date.now())).toBe(true);
    expect(seen.attention.map((item) => [item.kind, item.appointmentId, item.messageId !== null])).toEqual([
      ["failed_message", stayed, true],
      ["pet_on_site_after_closing", stayed, false],
    ]);
    expect(seen.occupancy.occupiedPlaces).toBe(1);
  });

  it("answers not found for a location or a day that does not exist", async () => {
    const day = nextDay();
    await refusal(await dayAt(day, as("owner"), other.location), 404, "not_found");
    await refusal(await dayAt(day, as("owner"), randomUUID()), 404, "not_found");
    await refusal(await dayAt("2027-02-30"), 404, "not_found");
    await refusal(await dayAt("tomorrow"), 404, "not_found");
    expect(await ok(await dayAt(day), 200, daySchema)).toMatchObject({ appointments: [], groomers: [], attention: [] });
  });
});
