import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import * as cancelRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/cancel/route";
import * as undoRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/check-in/undo/route";
import * as checkInRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/check-in/route";
import * as paymentRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/payments/route";
import * as pickupRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/pickup/route";
import * as priceRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/price-acceptances/route";
import * as readyMessageRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/ready-message/route";
import * as readyRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/ready/route";
import * as returnRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/return-to-grooming/route";
import * as appointmentRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/route";
import * as startRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/start/route";
import * as appointmentsRoutes from "@/app/api/v1/businesses/[businessId]/appointments/route";
import * as petRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/route";
import * as dayRoutes from "@/app/api/v1/businesses/[businessId]/locations/[locationId]/days/[serviceDate]/route";
import {
  appointmentSchema,
  daySchema,
  petSchema,
  priceAcceptanceSchema,
  recordedPaymentSchema,
  statusConflictDataSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase } from "@/server/db/client";
import { call, type CallOptions, refusal } from "./fixtures/http";
import { type Attempt, describeRoles, peopleMaker, type Person, type Role } from "./fixtures/roles";
import { putOnDay, type Salon, seedSalon } from "./fixtures/salon";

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

type Options = CallOptions & { business?: string };
type Handler = Parameters<typeof call>[0];
type Appointment = z.infer<typeof appointmentSchema>;
type Status = Appointment["status"];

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
/** A step refused because of the appointment's status, with the status it found. */
async function outOfTurn(response: Response, status: Status, code = "invalid_transition") {
  const body = await refusal(response, 409, code);
  const data = statusConflictDataSchema.parse(body.data);
  expect(data.currentStatus).toBe(status);
  return data;
}
const audits = async (entityId: string): Promise<string[]> =>
  (
    await owner.query("SELECT action FROM audit_log WHERE entity = 'appointment' AND entity_id = $1 ORDER BY occurred_at, id", [
      entityId,
    ])
  ).rows.map((row) => row.action);
/** What the salon kept of a change, by the key it was sent with. */
const kept = async (key: string) =>
  (await owner.query("SELECT operation, outcome, flag_reason, device_time, request FROM client_changes WHERE id = $1", [key])).rows;
/** Writes rows as the salon's own past would have, without the checks made on a signed-in person. */
async function quietly(statement: string, values: unknown[]) {
  await owner.query("BEGIN");
  try {
    await owner.query("SET LOCAL session_replication_role = replica");
    await owner.query(statement, values);
    await owner.query("COMMIT");
  } catch (error) {
    await owner.query("ROLLBACK");
    throw error;
  }
}

// ── Households and bookings ─────────────────────────────────────────────────

const pr = (day: string, time: string) => new Date(`${day}T${time}:00-04:00`).toISOString();
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
let dayNumber = 0;
function nextDay(): string {
  for (;;) {
    const day = new Date(Date.UTC(2027, 4, 3) + dayNumber++ * 86_400_000);
    if (day.getUTCDay() !== 0) return day.toISOString().slice(0, 10);
  }
}

interface Household {
  customerId: string;
  petId: string;
  contactId: string;
}
/** A household with one small dog and one contact, who gets messages by email unless told otherwise. */
async function household({ consent = true, channel = "email" as string | null, size = "small" } = {}): Promise<Household> {
  const [customerId, petId, contactId] = [randomUUID(), randomUUID(), randomUUID()];
  await owner.query("INSERT INTO customers (business_id, id, name) VALUES ($1, $2, 'Familia Rivera')", [salon.business, customerId]);
  await owner.query(
    `INSERT INTO customer_contacts (business_id, id, customer_id, name, email, channel, language, is_primary, may_pick_up)
     VALUES ($1, $2, $3, 'Ana Rivera', 'ana@rivera.example', $4, 'es', true, true)`,
    [salon.business, contactId, customerId, channel],
  );
  await owner.query("INSERT INTO pets (business_id, id, customer_id, name, species, size) VALUES ($1, $2, $3, 'Luna', 'dog', $4)", [
    salon.business,
    petId,
    customerId,
    size,
  ]);
  if (consent) {
    await quietly(
      `INSERT INTO consents (business_id, customer_id, contact_id, kind, granted, source, recorded_by)
       VALUES ($1, $2, $3, 'appointment_messages', true, 'in_person', $4)`,
      [salon.business, customerId, contactId, salon.owner],
    );
  }
  return { customerId, petId, contactId };
}
/** Another contact of a household: someone who may not pick up, unless told otherwise. */
async function contact(customerId: string, { mayPickUp = false, archived = false } = {}): Promise<string> {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO customer_contacts (business_id, id, customer_id, name, language, may_pick_up, archived_at)
     VALUES ($1, $2, $3, 'Tío Luis', 'es', $4, $5)`,
    [salon.business, id, customerId, mayPickUp, archived ? new Date() : null],
  );
  return id;
}

interface Booked extends Household {
  id: string;
}
/** A small dog that comes in today for a bath and haircut with the groomer under test, quoted at $40 to $50. */
async function book(home?: Household, extra: Record<string, unknown> = {}): Promise<Booked> {
  const family = home ?? (await household());
  const day = nextDay();
  const response = await at(appointmentsRoutes.POST, "POST", "/appointments", {
    ...as("owner"),
    body: {
      id: randomUUID(),
      locationId: salon.location,
      petId: family.petId,
      serviceIds: [salon.bath],
      groomerId: people.groomer.memberId,
      serviceDate: day,
      dropOff: { exactTime: pr(day, "09:00") },
      ...extra,
    },
  });
  const { id } = await ok(response, 201, appointmentSchema);
  await putOnDay(owner, id);
  return { ...family, id };
}

const one = (id: string, rest = "") => ({ path: `/appointments/${id}${rest}`, params: { appointmentId: id } });
const read = async (id: string, options: Options = as("owner")) =>
  ok(await at(appointmentRoutes.GET, "GET", one(id).path, { ...options, params: one(id).params }), 200, appointmentSchema);
const post = (handler: Handler, id: string, rest: string, body: unknown, options: Options = as("owner")) =>
  at(handler, "POST", one(id, rest).path, { ...options, params: one(id).params, body });

const checkIn = (id: string, options?: Options, body: unknown = { occurredAt: ago(0) }) =>
  post(checkInRoutes.POST, id, "/check-in", body, options);
const undo = (id: string, options?: Options, body: unknown = { occurredAt: ago(0), reason: "Wrong pet" }) =>
  post(undoRoutes.POST, id, "/check-in/undo", body, options);
const start = (id: string, options?: Options, extra: Record<string, unknown> = {}) =>
  post(startRoutes.POST, id, "/start", { occurredAt: ago(0), ...extra }, options);
const ready = (id: string, options?: Options, extra: Record<string, unknown> = {}) =>
  post(readyRoutes.POST, id, "/ready", { occurredAt: ago(0), outcome: "complete", notifyCustomer: false, ...extra }, options);
const pickUp = (id: string, options?: Options, extra: Record<string, unknown> = {}) =>
  post(pickupRoutes.POST, id, "/pickup", { occurredAt: ago(0), releasedToName: "Ana Rivera", releaseAuthorizedBy: "Ana Rivera", ...extra }, options);
const tell = (id: string, options?: Options) => post(readyMessageRoutes.POST, id, "/ready-message", {}, options);
const back = (id: string, options?: Options, extra: Record<string, unknown> = {}) =>
  post(returnRoutes.POST, id, "/return-to-grooming", { occurredAt: ago(0), reason: "Missed a paw", notifyCustomer: false, ...extra }, options);
const cancel = (id: string) => post(cancelRoutes.POST, id, "/cancel", { reason: "The customer called" });

const bathLine = (amountCents = 4500) => ({ kind: "service", serviceId: salon.bath, amountCents });
/** A price the customer accepted in person: the bath and haircut at $45, unless told otherwise. */
const price = (lines: unknown[] = [bathLine()], extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  lines,
  acceptedByName: "Ana Rivera",
  method: "in_person",
  acceptedAt: ago(0),
  ...extra,
});
const accept = (id: string, body: unknown = price(), options?: Options) => post(priceRoutes.POST, id, "/price-acceptances", body, options);
const money = (kind: string, amountCents: number, extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  kind,
  amountCents,
  method: "cash",
  receivedAt: ago(0),
  ...extra,
});
const pay = (id: string, body: unknown, options?: Options) => post(paymentRoutes.POST, id, "/payments", body, options);
const paid = async (id: string, body: ReturnType<typeof money>, options?: Options) =>
  ok(await pay(id, body, options), 201, recordedPaymentSchema);

/** An appointment taken through the steps of a visit, as far as asked. */
async function visit(to: Status, home?: Household): Promise<Booked> {
  const booked = await book(home);
  const steps: [Status, () => Promise<Response>][] = [
    ["checked_in", () => checkIn(booked.id)],
    ["in_progress", async () => ((await accept(booked.id)).status === 201 ? start(booked.id) : accept(booked.id))],
    ["ready", () => ready(booked.id)],
    ["completed", () => pickUp(booked.id)],
  ];
  if (to === "cancelled") expect((await cancel(booked.id)).status).toBe(200);
  for (const [status, step] of to === "cancelled" || to === "scheduled" ? [] : steps) {
    expect((await step()).status).toBe(200);
    if (status === to) break;
  }
  expect((await read(booked.id)).status).toBe(to);
  return booked;
}

const messages = async (id: string) => (await read(id)).messages.map(({ event, status }) => ({ event, status }));
const deliver = (id: string, status = "sent") =>
  owner.query("UPDATE message_log SET status = $2, sent_at = now() WHERE appointment_id = $1 AND status = 'queued'", [id, status]);

/** Changes a setting of the salon for one test and puts it back. */
async function withSetting(table: "businesses" | "agreements", column: string, value: unknown, test: () => Promise<void>) {
  const id = table === "businesses" ? salon.business : salon.agreement;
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
  salon = await seedSalon("day", "es");
  other = await seedSalon("elsewhere", "en");
  people = {
    owner: await memberWith("owner", salon.business),
    front_desk: await memberWith("front_desk", salon.business),
    groomer: await memberWith("groomer", salon.business),
  };
  stranger = await signedInPerson();
  outsider = await memberWith("owner", other.business);

  // Open Monday to Saturday, and the groomer under test works every open day.
  for (const weekday of [2, 3, 4, 5, 6]) {
    await owner.query(
      "INSERT INTO location_hours (business_id, location_id, weekday, opens_at, closes_at) VALUES ($1, $2, $3, '08:00', '17:00')",
      [salon.business, salon.location, weekday],
    );
  }
  for (const [member, weekdays] of [
    [people.groomer.memberId, [1, 2, 3, 4, 5, 6]],
    [salon.owner, [2, 3, 4, 5, 6]],
  ] as const) {
    for (const weekday of weekdays) {
      await owner.query(
        `INSERT INTO staff_shifts (business_id, membership_id, location_id, weekday, starts_at, ends_at)
         VALUES ($1, $2, $3, $4, '08:00', '17:00')`,
        [salon.business, member, salon.location, weekday],
      );
    }
  }
  await owner.query("UPDATE memberships SET max_pets_per_day = NULL, max_pets_at_once = NULL WHERE id = $1", [salon.owner]);
  for (const service of [salon.bath, salon.nails]) {
    await owner.query("INSERT INTO staff_services (business_id, membership_id, service_id) VALUES ($1, $2, $3)", [
      salon.business,
      people.groomer.memberId,
      service,
    ]);
  }
  await owner.query("UPDATE memberships SET commission_bps = 4000, max_pets_per_day = NULL, max_pets_at_once = NULL WHERE id = $1", [
    people.groomer.memberId,
  ]);
  await owner.query("UPDATE locations SET holding_places = 500 WHERE id = $1", [salon.location]);
  // A bath and haircut is $40 to $50 for a small dog. A nail trim is $15.
  await owner.query("DELETE FROM service_prices WHERE business_id = $1", [salon.business]);
  await owner.query(
    `INSERT INTO service_prices (business_id, service_id, size, price_from_cents, price_to_cents)
     VALUES ($1, $2, 'small', 4000, 5000), ($1, $3, 'small', 1500, 1500)`,
    [salon.business, salon.bath, salon.nails],
  );
  // The salon asks for no agreement and no document, except in the tests about them.
  await owner.query("UPDATE agreements SET required = false WHERE business_id = $1", [salon.business]);
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

// ── Every role tries every operation ────────────────────────────────────────

const attempts: Attempt[] = [
  {
    operationId: "checkIn",
    handler: checkInRoutes.POST,
    method: "POST",
    request: async () => ({ ...one((await visit("scheduled")).id, "/check-in"), body: { occurredAt: ago(0) } }),
  },
  {
    operationId: "acceptPrice",
    handler: priceRoutes.POST,
    method: "POST",
    request: async () => ({ ...one((await visit("checked_in")).id, "/price-acceptances"), body: price() }),
  },
  {
    operationId: "startGrooming",
    handler: startRoutes.POST,
    method: "POST",
    request: async () => {
      const { id } = await visit("checked_in");
      expect((await accept(id)).status).toBe(201);
      return { ...one(id, "/start"), body: { occurredAt: ago(0) } };
    },
  },
  {
    operationId: "markReady",
    handler: readyRoutes.POST,
    method: "POST",
    request: async () => ({
      ...one((await visit("in_progress")).id, "/ready"),
      body: { occurredAt: ago(0), outcome: "complete", notifyCustomer: true },
    }),
  },
  {
    operationId: "completePickup",
    handler: pickupRoutes.POST,
    method: "POST",
    request: async () => {
      const { id, contactId } = await visit("ready");
      return { ...one(id, "/pickup"), body: { occurredAt: ago(0), releasedToContactId: contactId, releasedToName: "Ana Rivera" } };
    },
  },
  {
    operationId: "sendReadyMessage",
    handler: readyMessageRoutes.POST,
    method: "POST",
    request: async () => ({ ...one((await visit("ready")).id, "/ready-message"), body: {} }),
  },
  {
    operationId: "undoCheckIn",
    handler: undoRoutes.POST,
    method: "POST",
    request: async () => ({ ...one((await visit("checked_in")).id, "/check-in/undo"), body: { occurredAt: ago(0), reason: "Wrong pet" } }),
  },
  {
    operationId: "returnToGrooming",
    handler: returnRoutes.POST,
    method: "POST",
    request: async () => ({
      ...one((await visit("ready")).id, "/return-to-grooming"),
      body: { occurredAt: ago(0), reason: "Missed a paw", notifyCustomer: false },
    }),
  },
  {
    operationId: "recordPayment",
    handler: paymentRoutes.POST,
    method: "POST",
    request: async () => ({ ...one((await visit("scheduled")).id, "/payments"), body: money("deposit", 2000) }),
  },
];
describeRoles(attempts, () => ({ business: salon.business, people, stranger, outsider }));

describe("whose appointment it is", () => {
  it("lets a groomer take the steps of their own assignments only", async () => {
    const theirs = await book();
    const someoneElses = await book(undefined, { groomerId: salon.owner });
    await refusal(await checkIn(someoneElses.id, as("groomer")), 403, "forbidden");
    await refusal(await pay(someoneElses.id, money("payment", 1000), as("groomer")), 403, "forbidden");
    await ok(await checkIn(theirs.id, as("groomer")), 200, appointmentSchema);
    // The bather of a visit is on it too.
    const bathed = await book(undefined, { groomerId: salon.owner, batherId: people.groomer.memberId });
    await ok(await checkIn(bathed.id, as("groomer")), 200, appointmentSchema);
  });

  it("finds no appointment of another salon", async () => {
    for (const send of [checkIn, start, ready, pickUp, tell, undo, back]) {
      await refusal(await send(other.appointment), 404, "not_found");
    }
    await refusal(await accept(other.appointment), 404, "not_found");
    await refusal(await pay(other.appointment, money("payment", 1000)), 404, "not_found");
    await refusal(await checkIn("not-an-id"), 404, "not_found");
  });
});

// ── Arrival ─────────────────────────────────────────────────────────────────

describe("telling two pets apart", () => {
  const photo = async (petId: string, kind: "condition" | "report_card", minutes: number) => {
    const id = randomUUID();
    await quietly(
      `INSERT INTO photos (business_id, id, pet_id, kind, file_key, taken_by, taken_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [salon.business, id, petId, kind, `${salon.business}/photos/${id}`, salon.owner, ago(minutes)],
    );
    return id;
  };

  it("gives each Luna her own household, breed, photo and alerts", async () => {
    const [first, second] = [await book(), await book()];
    await owner.query("UPDATE pets SET breed = 'Poodle' WHERE id = $1", [first.petId]);
    await owner.query("INSERT INTO pet_alerts (business_id, pet_id, code, created_by) VALUES ($1, $2, 'bites', $3)", [
      salon.business,
      second.petId,
      salon.owner,
    ]);
    const face = await photo(first.petId, "condition", 5);
    const [one, two] = [await read(first.id), await read(second.id)];
    expect(one.pet).toMatchObject({ id: first.petId, name: "Luna", breed: "Poodle", photoId: face, alerts: [] });
    expect(one.customer.id).toBe(first.customerId);
    expect(two.pet).toMatchObject({ id: second.petId, name: "Luna", alerts: [{ code: "bites" }] });
    expect(two.pet).not.toHaveProperty("breed");
    expect(two.pet).not.toHaveProperty("photoId");
    expect(two.customer.id).toBe(second.customerId);
  });

  it("prefers the newest photo made for the customer over one of the pet's condition", async () => {
    const booked = await book();
    await photo(booked.petId, "report_card", 60);
    const best = await photo(booked.petId, "report_card", 30);
    await photo(booked.petId, "condition", 1);
    expect((await read(booked.id)).pet.photoId).toBe(best);
  });
});

describe("the groom card on a visit", () => {
  it("carries the pet's standing preference and when it was written", async () => {
    const booked = await book();
    expect(await read(booked.id)).not.toHaveProperty("groomPreference");
    const change = async (body: Record<string, unknown>) => {
      const { rows } = await owner.query("SELECT version FROM pets WHERE id = $1", [booked.petId]);
      return ok(
        await at(petRoutes.PATCH, "PATCH", `/pets/${booked.petId}`, as("owner", { params: { petId: booked.petId }, body: { version: rows[0].version, ...body } })),
        200,
        petSchema,
      );
    };
    await change({ preferences: "Corte corto, sin perfume", preferencesLanguage: "es" });
    const written = (await read(booked.id, as("groomer"))).groomPreference!;
    expect(written).toMatchObject({ text: "Corte corto, sin perfume", language: "es", translation: null });
    expect(Date.now() - new Date(written.writtenAt).getTime()).toBeLessThan(60_000);
    // Changing something else on the pet does not make the text newer.
    await change({ breed: "Poodle" });
    expect((await read(booked.id)).groomPreference).toEqual(written);
    await change({ preferences: null });
    expect(await read(booked.id)).not.toHaveProperty("groomPreference");
  });

  it("dates a preference that came with the pet from the day the pet was added", async () => {
    const booked = await book();
    await owner.query("UPDATE pets SET preferences = 'Short', preferences_language = 'en', created_at = '2026-01-05T12:00:00Z' WHERE id = $1", [booked.petId]);
    expect((await read(booked.id)).groomPreference?.writtenAt).toBe("2026-01-05T12:00:00.000Z");
  });
});

describe("checking a pet in", () => {
  it("records the arrival, who recorded it and when it happened", async () => {
    const { id } = await book();
    const before = await read(id);
    const occurredAt = ago(25);
    const after = await ok(await checkIn(id, as("groomer"), { occurredAt }), 200, appointmentSchema);
    expect(after).toMatchObject({ status: "checked_in", version: before.version + 1 });
    expect(after.nextActions).toEqual(["accept_price", "start", "mark_ready"]);
    // Until someone moved it, the appointment had its status since it was booked. Now it has it since the arrival.
    expect(before.statusSince).toBe(before.events[0]!.occurredAt);
    expect(after.statusSince).toBe(occurredAt);
    expect(after.events.at(-1)).toMatchObject({
      fromStatus: "scheduled",
      toStatus: "checked_in",
      actorId: people.groomer.memberId,
      occurredAt,
      exceptionReason: null,
      correctionReason: null,
    });
    // The server's own time is kept beside the device's.
    expect(Date.parse(after.events.at(-1)!.recordedAt)).toBeGreaterThan(Date.parse(occurredAt));
  });

  it("is never held back by a price, an agreement or a document", async () => {
    await withSetting("agreements", "required", true, () =>
      withSetting("businesses", "requires_vaccination_record", true, async () => {
        const after = await ok(await checkIn((await book()).id), 200, appointmentSchema);
        expect(after.requirements.priceAccepted).toBe(false);
        expect(after.requirements.missingAgreements).toHaveLength(1);
        expect(after.requirements.missingDocuments).toEqual(["vaccination_record"]);
      }),
    );
  });

  it("reads a device clock that runs fast as now", async () => {
    const { id } = await book();
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const after = await ok(await checkIn(id, undefined, { occurredAt: tomorrow }), 200, appointmentSchema);
    const event = after.events.at(-1)!;
    expect(Date.parse(event.occurredAt)).toBeLessThanOrEqual(Date.parse(event.recordedAt) + 1000);
    expect(Date.parse(event.occurredAt)).toBeGreaterThan(Date.now() - 60_000);
  });

  it("asks for the time it happened", async () => {
    const { id } = await book();
    await field(await checkIn(id, undefined, {}), "occurredAt", "required");
    await field(await checkIn(id, undefined, { occurredAt: "this morning" }), "occurredAt");
    await refusal(await checkIn(id, as("owner", { key: null })), 422, "validation_failed");
    expect((await read(id)).status).toBe("scheduled");
  });

  it("answers a request sent twice once", async () => {
    const { id } = await book();
    const options = as("owner", { key: randomUUID() });
    const body = { occurredAt: ago(3) };
    const first = await ok(await checkIn(id, options, body), 200, appointmentSchema);
    expect(await ok(await checkIn(id, options, body), 200, appointmentSchema)).toEqual(first);
    expect((await read(id)).events.filter((event) => event.toStatus === "checked_in")).toHaveLength(1);
    await refusal(await checkIn(id, options, { occurredAt: ago(9) }), 409, "idempotency_key_reused");
  });

  it("lets one of two people who check in at once do it, and tells the other who did", async () => {
    const { id } = await book();
    const answers = await Promise.all([checkIn(id, as("owner")), checkIn(id, as("front_desk"))]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    const data = await outOfTurn(answers.find((answer) => answer.status === 409)!, "checked_in");
    expect([people.owner.memberId, people.front_desk.memberId]).toContain(data.changedBy?.id);
    expect(data.changedAt).not.toBeNull();
    expect((await read(id)).events.filter((event) => event.toStatus === "checked_in")).toHaveLength(1);
  });

  it("is refused for a salon whose subscription is suspended", async () => {
    const { id } = await book();
    await withSetting("businesses", "status", "suspended", async () => {
      await refusal(await checkIn(id), 403, "subscription_suspended");
    });
    expect((await read(id)).status).toBe("scheduled");
  });
});

// ── Steps out of turn ───────────────────────────────────────────────────────

describe("a step that is out of turn", () => {
  it("is only refused when the visit is already there or past it", async () => {
    const { id } = await visit("ready");
    for (const send of [checkIn, start, ready]) {
      const key = randomUUID();
      expect((await outOfTurn(await send(id, as("owner", { key })), "ready")).flagged).toBe(false);
      expect(await kept(key)).toEqual([]);
    }
  });

  it("is kept once however many copies of it arrive together", async () => {
    const { id } = await visit("cancelled");
    const options = as("groomer", { key: randomUUID() });
    const body = { occurredAt: ago(5) };
    const answers = await Promise.all([1, 2, 3, 4].map(() => checkIn(id, options, body)));
    const bodies = await Promise.all(answers.map((answer) => refusal(answer, 409, "invalid_transition")));
    for (const problem of bodies) expect(problem).toEqual(bodies[0]);
    expect(bodies[0]!.data).toMatchObject({ currentStatus: "cancelled", flagged: true });
    expect(await kept(options.key!)).toHaveLength(1);
    // The key belongs to that change: nobody else's request and no other step answers to it.
    await refusal(await checkIn(id, as("owner", { key: options.key! }), body), 409, "idempotency_key_reused");
    await refusal(await start(id, options, body), 409, "idempotency_key_reused");
  });

  it("is refused and kept for a person to look at when it cannot follow from where the visit stands", async () => {
    const { id } = await visit("cancelled");
    const key = randomUUID();
    const occurredAt = ago(90);
    const data = await outOfTurn(await checkIn(id, as("groomer", { key }), { occurredAt }), "cancelled");
    expect(data).toMatchObject({ flagged: true, changedBy: { id: people.owner.memberId } });
    const [change] = await kept(key);
    expect(change).toMatchObject({ operation: "checkIn", outcome: "flagged", flag_reason: "invalid_transition" });
    expect(change.device_time.toISOString()).toBe(occurredAt);
    expect(change.request).toEqual({ path: `/api/v1/businesses/${salon.business}/appointments/${id}/check-in`, body: { occurredAt } });
    expect((await read(id)).status).toBe("cancelled");

    // The office sees it on today's list.
    const today = new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10);
    const day = await ok(
      await at(dayRoutes.GET, "GET", `/locations/${salon.location}/days/${today}`, {
        ...as("front_desk"),
        params: { locationId: salon.location, serviceDate: today },
      }),
      200,
      daySchema,
    );
    expect(day.attention).toContainEqual({ kind: "flagged_change", appointmentId: null, messageId: null, changeId: key, appointment: null });
  });

  it("gives the same refusal when the app sends it again, and keeps it once", async () => {
    const { id } = await visit("scheduled");
    const options = as("groomer", { key: randomUUID() });
    const body = { occurredAt: ago(12) };
    const first = await refusal(await start(id, options, body), 409, "invalid_transition");
    expect(await refusal(await start(id, options, body), 409, "invalid_transition")).toEqual(first);
    expect(await kept(options.key!)).toHaveLength(1);
    await refusal(await start(id, options, { occurredAt: ago(1) }), 409, "idempotency_key_reused");
    // Once someone has looked at it, the answer is still the same.
    await owner.query("UPDATE client_changes SET outcome = 'resolved', resolved_by = $2, resolved_at = now() WHERE id = $1", [
      options.key,
      salon.owner,
    ]);
    expect(await refusal(await start(id, options, body), 409, "invalid_transition")).toEqual(first);
  });

  it("keeps each kind of step that came too early or after the visit ended", async () => {
    const early = await visit("scheduled");
    const cancelled = await visit("cancelled");
    const checkedIn = await visit("checked_in");
    const inProgress = await visit("in_progress");
    const tries: [string, () => Promise<Response>, Status][] = [
      [randomUUID(), () => start(early.id, as("owner", { key: tries[0]![0] })), "scheduled"],
      [randomUUID(), () => ready(early.id, as("owner", { key: tries[1]![0] })), "scheduled"],
      [randomUUID(), () => pickUp(early.id, as("owner", { key: tries[2]![0] })), "scheduled"],
      [randomUUID(), () => pickUp(cancelled.id, as("owner", { key: tries[3]![0] })), "cancelled"],
      // Ready straight from check-in is only for a service that could not start.
      [randomUUID(), () => ready(checkedIn.id, as("owner", { key: tries[4]![0] })), "checked_in"],
      [randomUUID(), () => pickUp(inProgress.id, as("owner", { key: tries[5]![0] })), "in_progress"],
    ];
    for (const [key, send, status] of tries) {
      await outOfTurn(await send(), status);
      expect((await kept(key)).map((change) => change.outcome)).toEqual(["flagged"]);
    }
    // None of them moved anything, and the right step still works.
    await ok(await checkIn(early.id), 200, appointmentSchema);
    await ok(await ready(inProgress.id), 200, appointmentSchema);
  });
});

describe("a change that began first and finished last", () => {
  it("takes its place at the end of the history", async () => {
    const { id } = await visit("in_progress");
    // One request to mark the pet ready is held up on its way in, after it has begun.
    const key = randomUUID();
    const name = `${salon.business}:${key}`;
    await owner.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [name]);
    let held: Promise<Response>;
    try {
      held = ready(id, as("groomer", { key }), { notifyCustomer: true });
      await new Promise((resolve) => setTimeout(resolve, 400));
      // Meanwhile the pet is marked ready by someone else and sent back to grooming.
      await ok(await ready(id, as("owner")), 200, appointmentSchema);
      await ok(await back(id, as("owner")), 200, appointmentSchema);
    } finally {
      await owner.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [name]);
    }
    const after = await ok(await held, 200, appointmentSchema);
    expect(after.status).toBe("ready");
    expect(after.events.map((event) => event.toStatus).slice(-3)).toEqual(["ready", "in_progress", "ready"]);
    expect(after.messages).toMatchObject([{ event: "ready", status: "queued", appointmentEventId: after.events.at(-1)!.id }]);
    // So the message that goes with this time the pet became ready is the one withdrawn.
    await ok(await back(id), 200, appointmentSchema);
    expect(await messages(id)).toEqual([{ event: "ready", status: "cancelled" }]);
  });
});

// ── The price ───────────────────────────────────────────────────────────────

/** A service the salon also offers, at one price range for every size. */
async function offer(kind: "main" | "add_on", fromCents: number, toCents: number): Promise<string> {
  const id = randomUUID();
  await owner.query(
    "INSERT INTO services (id, business_id, name_en, name_es, kind, finish_minutes) VALUES ($1, $2, 'Extra service', 'Servicio extra', $3, 10)",
    [id, salon.business, kind],
  );
  await owner.query(
    "INSERT INTO service_prices (business_id, service_id, size, price_from_cents, price_to_cents) SELECT business_id, $1, size, $2, $3 FROM service_prices WHERE service_id = $4",
    [id, fromCents, toCents, salon.bath],
  );
  return id;
}

describe("accepting a price", () => {
  it("stores the price with its labels and totals, beside the range quoted at booking", async () => {
    const { id, contactId } = await visit("checked_in");
    const acceptedAt = ago(4);
    const body = price(
      [bathLine(4800), { kind: "surcharge", surchargeId: salon.matting, amountCents: 1500, reason: "Mats behind both ears" }],
      { acceptedByContactId: contactId, acceptedAt, method: "phone" },
    );
    const stored = await ok(await accept(id, body, as("groomer")), 201, priceAcceptanceSchema);
    expect(stored).toMatchObject({
      id: body.id,
      appointmentId: id,
      quotedFromCents: 4000,
      quotedToCents: 5000,
      subtotalCents: 6300,
      discountCents: 0,
      totalCents: 6300,
      acceptedByContactId: contactId,
      acceptedByName: "Ana Rivera",
      method: "phone",
      acceptedAt,
      recordedBy: people.groomer.memberId,
    });
    expect(stored.lines).toMatchObject([
      { kind: "service", serviceId: salon.bath, labelEn: "Bath and haircut", labelEs: "Baño y recorte", amountCents: 4800, reason: null, approvedBy: null, position: 0 },
      { kind: "surcharge", surchargeId: salon.matting, labelEn: "Matting", labelEs: "Nudos", amountCents: 1500, reason: "Mats behind both ears", approvedBy: null, position: 1 },
    ]);
    const appointment = await read(id);
    expect(appointment.priceAcceptances).toEqual([stored]);
    expect(appointment.requirements.priceAccepted).toBe(true);
    expect(appointment.balance).toMatchObject({ chargeCents: 6300, dueCents: 6300, paymentStatus: "unpaid" });
    expect(await audits(id)).toContain("price_accepted");
  });

  it("needs an owner for anything outside the catalog", async () => {
    const outside: unknown[][] = [
      [bathLine(5100)],
      [bathLine(3900)],
      [bathLine(), { kind: "surcharge", surchargeId: salon.matting, amountCents: 1000, reason: "Only a few" }],
      [bathLine(), { kind: "discount", amountCents: -500, reason: "Regular customer" }],
      [bathLine(), { kind: "adjustment", amountCents: 700, reason: "Extra brushing" }],
    ];
    for (const lines of outside) {
      const { id } = await visit("checked_in");
      for (const role of ["groomer", "front_desk"] as const) {
        await refusal(await accept(id, price(lines), as(role)), 403, "owner_approval_required");
      }
      expect((await read(id)).priceAcceptances).toEqual([]);
      const stored = await ok(await accept(id, price(lines), as("owner")), 201, priceAcceptanceSchema);
      // Only the line outside the rules carries the owner's name.
      expect(stored.lines.map((line) => line.approvedBy)).toEqual(
        lines.length === 1 ? [people.owner.memberId] : [null, people.owner.memberId],
      );
    }
  });

  it("needs an owner to leave out the main service that was booked, and nobody to leave out an add-on", async () => {
    const booked = await book(undefined, { serviceIds: [salon.bath, salon.nails] });
    await ok(await checkIn(booked.id), 200, appointmentSchema);
    const nails = { kind: "service", serviceId: salon.nails, amountCents: 1500 };
    for (const role of ["groomer", "front_desk"] as const) {
      await refusal(await accept(booked.id, price([nails]), as(role)), 403, "owner_approval_required");
    }
    // The customer decided against the nail trim at the counter.
    const without = await ok(await accept(booked.id, price([bathLine()]), as("groomer")), 201, priceAcceptanceSchema);
    expect(without.totalCents).toBe(4500);
    const owners = await ok(await accept(booked.id, price([nails]), as("owner")), 201, priceAcceptanceSchema);
    expect(owners).toMatchObject({ totalCents: 1500, recordedBy: people.owner.memberId });
  });

  it("works out the discount and the total", async () => {
    const { id } = await visit("checked_in");
    const lines = [
      bathLine(5000),
      { kind: "adjustment", amountCents: -300, reason: "Short on time" },
      { kind: "discount", amountCents: -1000, reason: "Regular customer" },
      { kind: "discount", amountCents: -200, reason: "Referral" },
    ];
    const stored = await ok(await accept(id, price(lines)), 201, priceAcceptanceSchema);
    expect(stored).toMatchObject({ subtotalCents: 4700, discountCents: 1200, totalCents: 3500 });
    expect(stored.lines.slice(1).map((line) => [line.labelEn, line.labelEs])).toEqual([
      ["Adjustment", "Ajuste"],
      ["Discount", "Descuento"],
      ["Discount", "Descuento"],
    ]);
    // Never below zero, and never more than the database holds.
    const { id: next } = await visit("checked_in");
    await field(await accept(next, price([bathLine(4000), { kind: "discount", amountCents: -4001, reason: "Too kind" }])), "lines");
    await field(await accept(next, price([{ kind: "adjustment", amountCents: -1, reason: "Nothing else" }])), "lines");
    await field(
      await accept(next, price([bathLine(2_000_000_000), { kind: "adjustment", amountCents: 1, reason: "One cent more" }])),
      "lines",
    );
    await ok(await accept(next, price([bathLine(4000), { kind: "discount", amountCents: -4000, reason: "On the house" }])), 201, priceAcceptanceSchema);
  });

  it("holds a booked service to its quote and an added one to the catalog as it is now", async () => {
    const { id } = await visit("checked_in");
    await owner.query("UPDATE service_prices SET price_from_cents = 9000, price_to_cents = 9900 WHERE service_id = $1", [salon.bath]);
    try {
      // The bath was quoted at $40 to $50 when it was booked, and that still holds.
      const nails = { kind: "service", serviceId: salon.nails, amountCents: 1500 };
      const stored = await ok(await accept(id, price([bathLine(5000), nails]), as("groomer")), 201, priceAcceptanceSchema);
      expect(stored.lines[1]).toMatchObject({ labelEn: "Nail trim", labelEs: "Corte de uñas", approvedBy: null });
      await refusal(await accept(id, price([bathLine(9000)]), as("groomer")), 403, "owner_approval_required");
      await refusal(await accept(id, price([bathLine(), { ...nails, amountCents: 1600 }]), as("groomer")), 403, "owner_approval_required");
    } finally {
      await owner.query("UPDATE service_prices SET price_from_cents = 4000, price_to_cents = 5000 WHERE service_id = $1", [salon.bath]);
    }
  });

  it("does not add a service the salon cannot price or no longer offers", async () => {
    const { id } = await visit("checked_in");
    const service = (serviceId: string) => [bathLine(), { kind: "service", serviceId, amountCents: 1000 }];
    await field(await accept(id, price(service(randomUUID()))), "lines.1.serviceId");
    await field(await accept(id, price(service(other.bath))), "lines.1.serviceId");
    const [unpriced, retired] = [randomUUID(), randomUUID()];
    await owner.query(
      `INSERT INTO services (business_id, id, name_en, name_es, kind, finish_minutes, retired_at)
       VALUES ($1, $2, 'Teeth', 'Dientes', 'add_on', 10, NULL), ($1, $3, 'Dye', 'Tinte', 'add_on', 10, now())`,
      [salon.business, unpriced, retired],
    );
    await field(await accept(id, price(service(unpriced))), "lines.1.serviceId", "no_price");
    await refusal(await accept(id, price(service(retired))), 409, "service_retired");
    const surcharge = (surchargeId: string) => [bathLine(), { kind: "surcharge", surchargeId, amountCents: 1500, reason: "Fleas" }];
    await field(await accept(id, price(surcharge(randomUUID()))), "lines.1.surchargeId");
    await field(await accept(id, price(surcharge(other.matting))), "lines.1.surchargeId");
    await owner.query("UPDATE surcharges SET retired_at = now() WHERE id = $1", [salon.matting]);
    try {
      await field(await accept(id, price(surcharge(salon.matting))), "lines.1.surchargeId", "retired");
    } finally {
      await owner.query("UPDATE surcharges SET retired_at = NULL WHERE id = $1", [salon.matting]);
    }
    expect((await read(id)).priceAcceptances).toEqual([]);
  });

  it("refuses a line that does not say what it is", async () => {
    const { id, customerId } = await visit("checked_in");
    const matting = { kind: "surcharge", surchargeId: salon.matting, amountCents: 1500, reason: "Mats" };
    const bad: [unknown[], string, string?][] = [
      [[{ kind: "service", amountCents: 4500 }], "lines.0.serviceId", "required"],
      [[{ ...bathLine(), surchargeId: salon.matting }], "lines.0.surchargeId"],
      [[{ kind: "surcharge", amountCents: 1500, reason: "Mats" }], "lines.0.surchargeId", "required"],
      [[{ ...matting, serviceId: salon.bath }], "lines.0.serviceId"],
      [[{ ...matting, reason: undefined }], "lines.0.reason", "required"],
      [[{ kind: "discount", amountCents: -500 }], "lines.0.reason", "required"],
      [[{ kind: "discount", amountCents: 500, reason: "Backwards" }], "lines.0.amountCents"],
      [[{ kind: "discount", amountCents: 0, reason: "Nothing" }], "lines.0.amountCents"],
      [[{ kind: "adjustment", amountCents: 0, reason: "Nothing" }], "lines.0.amountCents"],
      [[bathLine(-1)], "lines.0.amountCents"],
      [[bathLine(), bathLine()], "lines.1.serviceId", "taken"],
      [[bathLine(), matting, matting], "lines.2.surchargeId", "taken"],
      [[], "lines", "too_short"],
      [Array.from({ length: 51 }, () => bathLine()), "lines", "too_long"],
    ];
    for (const [lines, path, code] of bad) await field(await accept(id, price(lines)), path, code);
    await field(await accept(id, price(undefined, { acceptedByName: " " })), "acceptedByName", "too_short");
    await field(await accept(id, price(undefined, { method: "telepathy" })), "method");
    // The person who accepted is someone of this household, listed now or before.
    await field(await accept(id, price(undefined, { acceptedByContactId: salon.contact })), "acceptedByContactId");
    const formerly = await contact(customerId, { archived: true });
    const stored = await ok(await accept(id, price(undefined, { acceptedByContactId: formerly })), 201, priceAcceptanceSchema);
    await field(await accept(id, price(undefined, { id: stored.id })), "id", "taken");
  });

  it("replaces the price in force when work is added during the groom", async () => {
    const { id } = await visit("in_progress");
    expect((await read(id)).balance.chargeCents).toBe(4500);
    const more = price([bathLine(), { kind: "service", serviceId: salon.nails, amountCents: 1500 }]);
    await ok(await accept(id, more, as("groomer")), 201, priceAcceptanceSchema);
    const appointment = await read(id);
    expect(appointment.priceAcceptances.map((acceptance) => acceptance.totalCents)).toEqual([4500, 6000]);
    expect(appointment.balance.chargeCents).toBe(6000);
  });

  it("moves the visit's services with the price until the pet is ready", async () => {
    const { id } = await visit("in_progress");
    const before = await read(id);
    const nails = { kind: "service", serviceId: salon.nails, amountCents: 1500 };
    await ok(await accept(id, price([bathLine(), nails]), as("groomer")), 201, priceAcceptanceSchema);
    const added = await read(id);
    expect(added.services.map((service) => service.serviceId).sort()).toEqual([salon.bath, salon.nails].sort());
    expect(added.quotedToCents).toBeGreaterThan(before.quotedToCents);
    expect(Date.parse(added.expectedPickupAt)).toBeGreaterThan(Date.parse(before.expectedPickupAt));
    // An add-on may be left out again by anyone, and the visit is as it was.
    await ok(await accept(id, price(), as("groomer")), 201, priceAcceptanceSchema);
    const removed = await read(id);
    expect(removed.services.map((service) => service.serviceId)).toEqual([salon.bath]);
    expect(removed).toMatchObject({ quotedToCents: before.quotedToCents, expectedPickupAt: before.expectedPickupAt });
    // A booked main service leaves for less than was quoted only with an owner.
    await refusal(await accept(id, price([nails]), as("groomer")), 403, "owner_approval_required");
    expect((await read(id)).services.map((service) => service.serviceId)).toEqual([salon.bath]);
    // A price with no service on it says nothing about the services.
    await ok(await accept(id, price([{ kind: "adjustment", amountCents: 1000, reason: "Visit only" }])), 201, priceAcceptanceSchema);
    expect((await read(id)).services.map((service) => service.serviceId)).toEqual([salon.bath]);
  });

  it("lets anyone swap a main service for one that costs as much", async () => {
    const dearer = randomUUID();
    await owner.query("INSERT INTO services (id, business_id, name_en, name_es, kind, bath_minutes, finish_minutes) SELECT $1, business_id, 'Full groom', 'Grooming completo', kind, bath_minutes, finish_minutes FROM services WHERE id = $2", [dearer, salon.bath]);
    await owner.query("INSERT INTO service_prices (business_id, service_id, size, price_from_cents, price_to_cents) SELECT business_id, $1, size, 4000, 7000 FROM service_prices WHERE service_id = $2", [dearer, salon.bath]);
    const { id } = await visit("checked_in");
    const groom = (amountCents: number) => price([{ kind: "service", serviceId: dearer, amountCents }]);
    const stored = await ok(await accept(id, groom(4000), as("front_desk")), 201, priceAcceptanceSchema);
    expect(stored.lines).toMatchObject([{ serviceId: dearer, approvedBy: null }]);
    expect((await read(id)).services.map((service) => service.serviceId)).toEqual([dearer]);
  });

  it("keeps a discount an owner gave when front desk agrees the price again, and lets nobody else change it", async () => {
    const { id } = await visit("checked_in");
    const discount = { kind: "discount", amountCents: -500, reason: "Tenth visit" };
    await ok(await accept(id, price([bathLine(), discount])), 201, priceAcceptanceSchema);
    const matting = { kind: "surcharge", surchargeId: salon.matting, amountCents: 1500, reason: "Matting" };
    const again = await ok(await accept(id, price([bathLine(), matting, discount]), as("front_desk")), 201, priceAcceptanceSchema);
    expect(again).toMatchObject({ totalCents: 5500, recordedBy: people.front_desk.memberId });
    expect(again.lines[2]).toMatchObject({ kind: "discount", approvedBy: people.owner.memberId });
    for (const other of [
      [{ ...discount, amountCents: -600 }],
      [{ ...discount, reason: "Because" }],
      [discount, discount],
    ]) {
      await refusal(await accept(id, price([bathLine(), ...other]), as("front_desk")), 403, "owner_approval_required");
    }
  });

  it("lets only an owner take away from the price the customer accepted", async () => {
    const nails = { kind: "service", serviceId: salon.nails, amountCents: 1500 };
    const matting = { kind: "surcharge", surchargeId: salon.matting, amountCents: 1500, reason: "Matting" };
    const discount = { kind: "discount", amountCents: -500, reason: "Tenth visit" };
    const tidy = { kind: "service", serviceId: await offer("main", 1000, 1000) };
    const { id } = await visit("checked_in");
    await ok(await accept(id, price([bathLine(4800), nails, matting, discount])), 201, priceAcceptanceSchema);
    for (const role of ["groomer", "front_desk"] as const) {
      for (const lines of [
        [bathLine(4000), nails, matting, discount], // Inside the quoted range, and still less than was accepted.
        [bathLine(4800), nails, discount], // Without the extra charge.
        [bathLine(4000), { ...tidy, amountCents: 1000 }, nails, matting, discount], // Hidden behind another main service.
        [bathLine(4800), nails, matting], // Without the owner's discount, as a screen read before it would send.
      ]) {
        await refusal(await accept(id, price(lines), as(role)), 403, "owner_approval_required");
      }
    }
    // More is fine, and so is leaving out the add-on.
    await ok(await accept(id, price([bathLine(5000), nails, matting, discount]), as("groomer")), 201, priceAcceptanceSchema);
    const without = await ok(await accept(id, price([bathLine(5000), matting, discount]), as("groomer")), 201, priceAcceptanceSchema);
    expect(without.totalCents).toBe(6000);
    await refusal(await accept(id, price([bathLine(4900), matting, discount]), as("front_desk")), 403, "owner_approval_required");
    expect((await read(id)).balance.chargeCents).toBe(6000);
    // Going back from ready opens no way around it.
    await ok(await start(id, undefined, { exceptionReason: "Test" }), 200, appointmentSchema);
    await ok(await ready(id), 200, appointmentSchema);
    await ok(await back(id, as("front_desk")), 200, appointmentSchema);
    await refusal(await accept(id, price([bathLine(4500), matting, discount]), as("front_desk")), 403, "owner_approval_required");
    await ok(await accept(id, price([bathLine(4500)])), 201, priceAcceptanceSchema);
  });

  it("does not let an add-on hide a cheaper main service", async () => {
    const [cheap, costly] = [await offer("main", 1000, 1000), await offer("add_on", 4000, 4000)];
    const swap = [
      { kind: "service", serviceId: cheap, amountCents: 1000 },
      { kind: "service", serviceId: costly, amountCents: 4000 },
    ];
    const { id } = await visit("checked_in");
    // Together they cost more than the bath, before there is a price and after.
    await refusal(await accept(id, price(swap), as("groomer")), 403, "owner_approval_required");
    await ok(await accept(id, price(), as("groomer")), 201, priceAcceptanceSchema);
    await refusal(await accept(id, price(swap), as("groomer")), 403, "owner_approval_required");
    await ok(await accept(id, price(swap)), 201, priceAcceptanceSchema);
  });

  it("does not let an add-on leave and come back for less", async () => {
    const teeth = { kind: "service", serviceId: await offer("add_on", 1500, 3000) };
    const { id } = await visit("checked_in");
    await ok(await accept(id, price([bathLine(), { ...teeth, amountCents: 3000 }]), as("groomer")), 201, priceAcceptanceSchema);
    await ok(await accept(id, price(), as("groomer")), 201, priceAcceptanceSchema);
    await refusal(await accept(id, price([bathLine(), { ...teeth, amountCents: 1500 }]), as("groomer")), 403, "owner_approval_required");
    await ok(await accept(id, price([bathLine(), { ...teeth, amountCents: 3000 }]), as("groomer")), 201, priceAcceptanceSchema);
    expect((await read(id)).services.map((service) => service.kind)).toEqual(["main", "add_on"]);
  });

  it("keeps what was accepted when the price list changes afterwards", async () => {
    const matting = { kind: "surcharge", surchargeId: salon.matting, amountCents: 1500, reason: "Matting" };
    const { id } = await visit("checked_in");
    await ok(await accept(id, price([bathLine(), matting])), 201, priceAcceptanceSchema);
    await ok(await start(id, undefined, { exceptionReason: "Test" }), 200, appointmentSchema);
    await owner.query("UPDATE surcharges SET retired_at = now() WHERE id = $1", [salon.matting]);
    try {
      const more = await ok(await accept(id, price([bathLine(4600), matting]), as("groomer")), 201, priceAcceptanceSchema);
      expect(more.lines.map((line) => line.approvedBy)).toEqual([null, null]);
      await ok(await ready(id), 200, appointmentSchema);
      const lower = [bathLine(4600), matting, { kind: "discount", amountCents: -600, reason: "Waited too long" }];
      const less = await ok(await accept(id, price(lower)), 201, priceAcceptanceSchema);
      expect(less.totalCents).toBe(5500);
    } finally {
      await owner.query("UPDATE surcharges SET retired_at = NULL WHERE id = $1", [salon.matting]);
    }
  });

  it("lets an owner lower it while the pet is ready, with the first price kept", async () => {
    const { id } = await visit("ready");
    expect((await read(id, as("owner"))).nextActions).toContain("lower_price");
    expect((await read(id, as("front_desk"))).nextActions).not.toContain("lower_price");
    const lower = (cents: number) => price([bathLine(), { kind: "discount", amountCents: -cents, reason: "Waited too long" }]);
    await outOfTurn(await accept(id, lower(500), as("front_desk")), "ready");
    // The work is done: only a discount, with its reason, changes the price now. Anything else is kept for review.
    for (const lines of [
      [bathLine(4600)],
      [bathLine(4000)],
      [bathLine(), { kind: "adjustment", amountCents: -500, reason: "Less" }],
      [bathLine(), { kind: "surcharge", surchargeId: salon.matting, amountCents: 1500, reason: "Mats" }],
    ]) {
      const key = randomUUID();
      await outOfTurn(await accept(id, price(lines), as("owner", { key })), "ready");
      expect(await kept(key)).toMatchObject([{ operation: "acceptPrice", outcome: "flagged" }]);
    }
    await ok(await accept(id, lower(500)), 201, priceAcceptanceSchema);
    const after = await read(id);
    expect(after).toMatchObject({ status: "ready", balance: { chargeCents: 4000, dueCents: 4000 } });
    expect(after.priceAcceptances.map((acceptance) => acceptance.totalCents)).toEqual([4500, 4000]);
    expect(after.priceAcceptances[1]!.lines[1]).toMatchObject({ kind: "discount", reason: "Waited too long", approvedBy: people.owner.memberId });
    expect(await audits(id)).toContain("price_lowered");
    // It only goes down: a smaller discount is a higher price.
    await outOfTurn(await accept(id, lower(300)), "ready");
    await outOfTurn(await accept(id, lower(500)), "ready");
    // A pet that became ready without a price has none to lower.
    const { id: unpriced } = await visit("checked_in");
    await ok(await ready(unpriced, undefined, { outcome: "not_performed", outcomeReason: "Too anxious" }), 200, appointmentSchema);
    expect((await read(unpriced)).nextActions).not.toContain("lower_price");
    await outOfTurn(await accept(unpriced), "ready");
  });

  it("is kept for a person to look at whenever it arrives outside the visit", async () => {
    for (const status of ["scheduled", "ready", "completed", "cancelled"] as const) {
      const { id } = await visit(status);
      const role = status === "ready" ? "front_desk" : "owner";
      const had = (await read(id)).priceAcceptances.length;
      const key = randomUUID();
      const acceptedAt = ago(30);
      await outOfTurn(await accept(id, price(undefined, { acceptedAt }), as(role, { key })), status);
      const [change] = await kept(key);
      expect(change).toMatchObject({ operation: "acceptPrice", outcome: "flagged" });
      expect(change.device_time.toISOString()).toBe(acceptedAt);
      expect((await read(id)).priceAcceptances).toHaveLength(had);
    }
  });
});

// ── Grooming ────────────────────────────────────────────────────────────────

describe("starting the groom", () => {
  it("starts once the price is accepted", async () => {
    const { id } = await visit("checked_in");
    await ok(await accept(id), 201, priceAcceptanceSchema);
    const after = await ok(await start(id, as("groomer"), { exceptionReason: "Not needed" }), 200, appointmentSchema);
    expect(after).toMatchObject({ status: "in_progress", nextActions: ["accept_price", "mark_ready"] });
    // Nothing was missing, so there was no exception to record.
    expect(after.events.at(-1)).toMatchObject({ fromStatus: "checked_in", toStatus: "in_progress", exceptionReason: null });
    expect(await audits(id)).not.toContain("started_with_exception");
  });

  it("waits for the price, then the agreements, then the documents", async () => {
    await withSetting("agreements", "required", true, () =>
      withSetting("businesses", "requires_vaccination_record", true, async () => {
        const home = await household();
        const { id } = await visit("checked_in", home);
        await refusal(await start(id, as("groomer")), 409, "price_not_accepted");
        await ok(await accept(id), 201, priceAcceptanceSchema);
        await refusal(await start(id, as("groomer")), 409, "agreement_missing");
        await quietly(
          `INSERT INTO agreement_signatures (business_id, agreement_version_id, customer_id, signed_name, language, method, signed_at, recorded_by)
           VALUES ($1, $2, $3, 'Ana Rivera', 'es', 'paper', now(), $4)`,
          [salon.business, salon.agreementVersion, home.customerId, salon.owner],
        );
        await refusal(await start(id, as("groomer")), 409, "document_missing");
        await quietly(
          `INSERT INTO documents (business_id, pet_id, kind, label, file_key, status, expires_on, uploaded_by)
           VALUES ($1, $2, 'vaccination_record', 'Rabies', 'k', 'accepted', '2031-01-01', $3)`,
          [salon.business, home.petId, salon.owner],
        );
        await ok(await start(id, as("groomer")), 200, appointmentSchema);
      }),
    );
  });

  it("lets only an owner start without them, with a reason that stays in the history", async () => {
    const { id } = await visit("checked_in");
    const reason = "The customer will sign at pickup";
    await refusal(await start(id, as("groomer"), { exceptionReason: reason }), 409, "price_not_accepted");
    await refusal(await start(id, as("front_desk"), { exceptionReason: reason }), 409, "price_not_accepted");
    await refusal(await start(id, as("owner")), 409, "price_not_accepted");
    await field(await start(id, as("owner"), { exceptionReason: "  " }), "exceptionReason", "too_short");
    const after = await ok(await start(id, as("owner"), { exceptionReason: reason }), 200, appointmentSchema);
    expect(after.events.at(-1)).toMatchObject({ toStatus: "in_progress", exceptionReason: reason, actorId: people.owner.memberId });
    expect(await audits(id)).toContain("started_with_exception");
    // The price is still owed an answer, and can be accepted while the groom goes on.
    expect(after.requirements.priceAccepted).toBe(false);
    await ok(await accept(id), 201, priceAcceptanceSchema);
  });
});

describe("marking a pet ready", () => {
  it("records how the service went", async () => {
    const done = await visit("in_progress");
    const complete = await ok(await ready(done.id, as("groomer"), { outcomeReason: "Not needed" }), 200, appointmentSchema);
    expect(complete).toMatchObject({ status: "ready", outcome: "complete", outcomeReason: null, nextActions: ["pick_up"] });

    const cut = await visit("in_progress");
    await field(await ready(cut.id, undefined, { outcome: "partial" }), "outcomeReason", "required");
    await field(await ready(cut.id, undefined, { outcome: "sideways" }), "outcome");
    await field(await ready(cut.id, undefined, { notifyCustomer: undefined }), "notifyCustomer", "required");
    const partial = await ok(await ready(cut.id, undefined, { outcome: "partial", outcomeReason: "Would not allow the dryer" }), 200, appointmentSchema);
    expect(partial).toMatchObject({ outcome: "partial", outcomeReason: "Would not allow the dryer" });
  });

  it("goes straight from check-in only when the service could not start", async () => {
    const { id } = await visit("checked_in");
    await outOfTurn(await ready(id), "checked_in");
    await field(await ready(id, undefined, { outcome: "not_performed" }), "outcomeReason", "required");
    const after = await ok(await ready(id, undefined, { outcome: "not_performed", outcomeReason: "Too anxious today" }), 200, appointmentSchema);
    expect(after).toMatchObject({ status: "ready", outcome: "not_performed" });
    expect(after.events.at(-1)).toMatchObject({ fromStatus: "checked_in", toStatus: "ready" });
  });

  it("tells the customer only when staff choose to, and only someone who agreed to messages", async () => {
    const quiet = await visit("in_progress");
    await ok(await ready(quiet.id), 200, appointmentSchema);
    expect(await messages(quiet.id)).toEqual([]);

    const told = await visit("in_progress");
    const after = await ok(await ready(told.id, as("groomer"), { notifyCustomer: true }), 200, appointmentSchema);
    expect(after.messages).toMatchObject([{ event: "ready", status: "queued", appointmentEventId: after.events.at(-1)!.id }]);
    const { rows } = await owner.query("SELECT contact_id, channel, language FROM message_log WHERE appointment_id = $1", [told.id]);
    expect(rows).toEqual([{ contact_id: told.contactId, channel: "email", language: "es" }]);

    for (const home of [await household({ consent: false }), await household({ channel: null })]) {
      const { id } = await visit("in_progress", home);
      await ok(await ready(id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
      expect(await messages(id)).toEqual([]);
    }
  });
});

// ── Going home ──────────────────────────────────────────────────────────────

describe("picking a pet up", () => {
  it("completes the appointment and records who took the pet", async () => {
    const { id, contactId } = await visit("ready");
    const occurredAt = ago(2);
    // A listed contact is released to under the name the household gave, whatever the app typed.
    const body = { occurredAt, releasedToContactId: contactId, releasedToName: "A. R.", releaseAuthorizedBy: undefined };
    const after = await ok(await pickUp(id, as("groomer"), body), 200, appointmentSchema);
    expect(after).toMatchObject({
      status: "completed",
      nextActions: [],
      release: { releasedToContactId: contactId, releasedToName: "Ana Rivera", releaseAuthorizedBy: null, releasedAt: occurredAt },
    });
    // It completes with the balance still due, and the groomer's rate is copied for the commission report.
    expect(after.balance).toMatchObject({ dueCents: 4500, paymentStatus: "unpaid" });
    const { rows } = await owner.query("SELECT commission_bps FROM appointments WHERE id = $1", [id]);
    expect(rows[0].commission_bps).toBe(4000);
  });

  it("asks who said yes when the pet goes to someone not listed to pick up", async () => {
    const { id, customerId } = await visit("ready");
    const unlisted = { releaseAuthorizedBy: undefined };
    await field(await pickUp(id, undefined, { ...unlisted, releasedToName: "A neighbor" }), "releaseAuthorizedBy", "required");
    const uncle = await contact(customerId);
    await field(await pickUp(id, undefined, { ...unlisted, releasedToContactId: uncle }), "releaseAuthorizedBy", "required");
    // Someone the household listed once and removed since is not listed.
    const formerly = await contact(customerId, { mayPickUp: true, archived: true });
    await field(await pickUp(id, undefined, { ...unlisted, releasedToContactId: formerly }), "releaseAuthorizedBy", "required");
    await field(await pickUp(id, undefined, { releasedToContactId: salon.contact }), "releasedToContactId");
    await field(await pickUp(id, undefined, { releasedToName: undefined }), "releasedToName", "required");
    expect((await read(id)).status).toBe("ready");
    const after = await ok(
      await pickUp(id, undefined, { releasedToContactId: uncle, releasedToName: "Tío Luis", releaseAuthorizedBy: "Ana Rivera, by phone" }),
      200,
      appointmentSchema,
    );
    expect(after.release).toMatchObject({ releasedToContactId: uncle, releasedToName: "Tío Luis", releaseAuthorizedBy: "Ana Rivera, by phone" });
  });

  it("withdraws a ready message that had not gone out yet", async () => {
    const { id } = await visit("in_progress");
    await ok(await ready(id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
    await ok(await pickUp(id), 200, appointmentSchema);
    expect(await messages(id)).toEqual([{ event: "ready", status: "cancelled" }]);
    const failed = await visit("in_progress");
    await ok(await ready(failed.id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
    await deliver(failed.id, "failed");
    await ok(await pickUp(failed.id), 200, appointmentSchema);
    expect(await messages(failed.id)).toEqual([{ event: "ready", status: "cancelled" }]);
    // One that already went out stays as it is.
    const next = await visit("in_progress");
    await ok(await ready(next.id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
    await deliver(next.id);
    await ok(await pickUp(next.id), 200, appointmentSchema);
    expect(await messages(next.id)).toEqual([{ event: "ready", status: "sent" }]);
  });

  it("is final", async () => {
    const { id } = await visit("completed");
    for (const send of [checkIn, start, ready, pickUp, tell]) await outOfTurn(await send(id), "completed");
    await outOfTurn(await undo(id), "completed", "correction_not_allowed");
    await outOfTurn(await back(id), "completed", "correction_not_allowed");
    await outOfTurn(await cancel(id), "completed");
    expect((await read(id)).status).toBe("completed");
    // Money can still be recorded: the balance was due when the pet left.
    expect((await paid(id, money("payment", 4500))).balance).toMatchObject({ dueCents: 0, paymentStatus: "paid" });
  });
});

describe("telling the customer later", () => {
  it("sends the ready message once for each time the pet became ready", async () => {
    const { id } = await visit("ready");
    const after = await ok(await tell(id, as("groomer")), 200, appointmentSchema);
    expect(after.messages).toMatchObject([
      { event: "ready", status: "queued", appointmentEventId: after.events.filter((event) => event.toStatus === "ready").at(-1)!.id },
    ]);
    await refusal(await tell(id), 409, "message_already_sent");
    await deliver(id, "failed");
    await refusal(await tell(id), 409, "message_already_sent");

    const told = await visit("in_progress");
    await ok(await ready(told.id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
    await refusal(await tell(told.id), 409, "message_already_sent");
    expect(await messages(told.id)).toHaveLength(1);
  });

  it("is only for a pet that is ready", async () => {
    for (const status of ["scheduled", "checked_in", "in_progress"] as const) {
      const key = randomUUID();
      await outOfTurn(await tell((await visit(status)).id, as("owner", { key })), status);
      expect(await kept(key)).toEqual([]);
    }
  });

  it("queues nothing for a household that has not agreed to messages", async () => {
    const { id } = await visit("ready", await household({ consent: false }));
    expect((await ok(await tell(id), 200, appointmentSchema)).messages).toEqual([]);
  });
});

// ── Corrections ─────────────────────────────────────────────────────────────

describe("checking in on another day", () => {
  it("is refused, and is not offered, until the appointment is moved to today", async () => {
    const { id } = await book();
    expect((await read(id)).nextActions).toContain("check_in");
    for (const day of ["2027-02-10", "2026-02-10"]) {
      await putOnDay(owner, id, day);
      const seen = await read(id);
      expect(seen.serviceDate).toBe(day);
      expect(seen.nextActions).not.toContain("check_in");
      const key = randomUUID();
      await refusal(await checkIn(id, as("groomer", { key })), 409, "not_today");
      expect(await kept(key)).toEqual([]);
      expect((await read(id)).status).toBe("scheduled");
    }
  });

  it("counts the day it happened, for a check-in that was sent later", async () => {
    const { id } = await book();
    const { rows } = await owner.query("SELECT ((now() AT TIME ZONE time_zone)::date - 1)::text AS day FROM locations WHERE id = $1", [salon.location]);
    await putOnDay(owner, id, rows[0].day);
    await refusal(await checkIn(id), 409, "not_today");
    await ok(await checkIn(id, undefined, { occurredAt: pr(rows[0].day, "09:10") }), 200, appointmentSchema);
  });
});

describe("undoing a check-in", () => {
  it("returns the appointment to scheduled and keeps the whole history", async () => {
    const { id } = await visit("checked_in");
    const occurredAt = ago(1);
    const after = await ok(await undo(id, as("front_desk"), { occurredAt, reason: "Checked in the wrong Luna" }), 200, appointmentSchema);
    expect(after.status).toBe("scheduled");
    expect(after.nextActions).toContain("check_in");
    expect(after.events.map((event) => [event.fromStatus, event.toStatus, event.correctionReason])).toEqual([
      [null, "scheduled", null],
      ["scheduled", "checked_in", null],
      ["checked_in", "scheduled", "Checked in the wrong Luna"],
    ]);
    expect(after.events.at(-1)).toMatchObject({ actorId: people.front_desk.memberId, occurredAt });
    expect(after.statusSince).toBe(occurredAt);
    expect(await audits(id)).toContain("check_in_undone");
    await ok(await checkIn(id), 200, appointmentSchema);
  });

  it("asks for the reason", async () => {
    const { id } = await visit("checked_in");
    await field(await undo(id, undefined, { occurredAt: ago(0) }), "reason", "required");
    await field(await undo(id, undefined, { occurredAt: ago(0), reason: " " }), "reason", "too_short");
    expect((await read(id)).status).toBe("checked_in");
  });

  it("is not allowed once a price is accepted or the groom has begun", async () => {
    const accepted = await visit("checked_in");
    await ok(await accept(accepted.id), 201, priceAcceptanceSchema);
    await outOfTurn(await undo(accepted.id), "checked_in", "correction_not_allowed");
    // An owner who started without a price cannot undo the check-in either.
    const excepted = await visit("checked_in");
    await ok(await start(excepted.id, as("owner"), { exceptionReason: "In a hurry" }), 200, appointmentSchema);
    await outOfTurn(await undo(excepted.id), "in_progress", "correction_not_allowed");
    await outOfTurn(await undo((await visit("ready")).id), "ready", "correction_not_allowed");
    const key = randomUUID();
    await outOfTurn(await undo((await visit("scheduled")).id, as("owner", { key })), "scheduled");
    await outOfTurn(await undo((await visit("cancelled")).id), "cancelled");
    expect(await kept(key)).toEqual([]);
  });
});

describe("returning a ready pet to grooming", () => {
  it("moves it back with a reason, and clears how the service went", async () => {
    const { id } = await visit("in_progress");
    await ok(await ready(id, undefined, { outcome: "partial", outcomeReason: "Ran out of time" }), 200, appointmentSchema);
    // Offered to the people who may do it.
    expect((await read(id, as("front_desk"))).nextActions).toEqual(["pick_up", "return_to_grooming"]);
    expect((await read(id, as("groomer"))).nextActions).toEqual(["pick_up"]);
    const after = await ok(await back(id, as("front_desk"), { reason: "The owner asked for shorter ears" }), 200, appointmentSchema);
    expect(after).toMatchObject({ status: "in_progress", outcome: null, outcomeReason: null, messages: [] });
    expect(after.events.at(-1)).toMatchObject({
      fromStatus: "ready",
      toStatus: "in_progress",
      correctionReason: "The owner asked for shorter ears",
      actorId: people.front_desk.memberId,
    });
    expect(await audits(id)).toContain("returned_to_grooming");
    await field(await back((await visit("ready")).id, undefined, { reason: undefined }), "reason", "required");
  });

  it("starts a groom that never started, so it waits for what a start waits for", async () => {
    const { id } = await visit("checked_in");
    await ok(await ready(id, as("groomer"), { outcome: "not_performed", outcomeReason: "Too anxious" }), 200, appointmentSchema);
    await refusal(await back(id, as("front_desk")), 409, "price_not_accepted");
    expect((await read(id)).status).toBe("ready");
    // An owner's reason for the correction is also the reason for starting without a price.
    const after = await ok(await back(id, as("owner"), { reason: "Calmer now, the owner agreed by phone" }), 200, appointmentSchema);
    expect(after.events.at(-1)).toMatchObject({
      fromStatus: "ready",
      toStatus: "in_progress",
      correctionReason: "Calmer now, the owner agreed by phone",
      exceptionReason: "Calmer now, the owner agreed by phone",
    });
    expect(await audits(id)).toEqual(expect.arrayContaining(["started_with_exception", "returned_to_grooming"]));

    // With the price accepted there is nothing to make an exception for.
    const priced = await visit("checked_in");
    await ok(await accept(priced.id), 201, priceAcceptanceSchema);
    await ok(await ready(priced.id, undefined, { outcome: "not_performed", outcomeReason: "Too anxious" }), 200, appointmentSchema);
    const plain = await ok(await back(priced.id, as("front_desk")), 200, appointmentSchema);
    expect(plain.events.at(-1)).toMatchObject({ toStatus: "in_progress", exceptionReason: null });
    expect(await audits(priced.id)).not.toContain("started_with_exception");
    // A groom that did start is returned without asking again, whatever went missing since.
    const started = await visit("ready");
    await withSetting("agreements", "required", true, async () => {
      await ok(await back(started.id, as("front_desk")), 200, appointmentSchema);
    });
  });

  it("withdraws a ready message that never reached the customer, and says nothing", async () => {
    for (const fate of ["queued", "failed"] as const) {
      const { id } = await visit("in_progress");
      await ok(await ready(id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
      if (fate === "failed") await deliver(id, "failed");
      await ok(await back(id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
      expect(await messages(id)).toEqual([{ event: "ready", status: "cancelled" }]);
    }
  });

  it("tells a customer who was already told only when staff choose to", async () => {
    for (const notifyCustomer of [false, true]) {
      const { id } = await visit("in_progress");
      await ok(await ready(id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
      await deliver(id, notifyCustomer ? "delivered" : "sent");
      const after = await ok(await back(id, undefined, { notifyCustomer }), 200, appointmentSchema);
      expect(after.messages.map((message) => message.event)).toEqual(notifyCustomer ? ["ready", "ready_withdrawn"] : ["ready"]);
      if (notifyCustomer) {
        expect(after.messages[1]).toMatchObject({ status: "queued", appointmentEventId: after.events.at(-1)!.id });
      }
      // Ready again, the customer can be told again, once.
      const again = await ok(await ready(id, undefined, { notifyCustomer: true }), 200, appointmentSchema);
      expect(again.messages.filter((message) => message.event === "ready")).toHaveLength(2);
      // And a message that the pet needs more time, still waiting to go out, has nothing left to say.
      expect(again.messages.filter((message) => message.event === "ready_withdrawn").map((message) => message.status)).toEqual(
        notifyCustomer ? ["cancelled"] : [],
      );
      await refusal(await tell(id), 409, "message_already_sent");
    }
  });

  it("is only for a pet that is ready", async () => {
    await outOfTurn(await back((await visit("in_progress")).id), "in_progress");
    await outOfTurn(await back((await visit("checked_in")).id), "checked_in");
  });
});

// ── Money ───────────────────────────────────────────────────────────────────

describe("recording money", () => {
  it("adds an entry and says where the appointment stands", async () => {
    const { id } = await visit("ready");
    const receivedAt = ago(6);
    const body = money("payment", 2000, { method: "ath_movil", reference: "ATH-7781", note: "Paid half", receivedAt });
    const first = await paid(id, body, as("groomer"));
    expect(first.payment).toMatchObject({
      id: body.id,
      appointmentId: id,
      kind: "payment",
      amountCents: 2000,
      method: "ath_movil",
      reference: "ATH-7781",
      note: "Paid half",
      tipForId: null,
      answersId: null,
      recordedBy: people.groomer.memberId,
      receivedAt,
    });
    expect(first.balance).toEqual({ chargeCents: 4500, paidCents: 2000, tipCents: 0, refundedCents: 0, dueCents: 2500, paymentStatus: "partially_paid" });
    const second = await paid(id, money("payment", 2500));
    expect(second.balance).toMatchObject({ paidCents: 4500, dueCents: 0, paymentStatus: "paid" });
    expect((await read(id)).payments.map((payment) => payment.id)).toEqual([first.payment.id, second.payment.id]);
    expect((await read(id)).balance).toEqual(second.balance);
  });

  it("takes a deposit before the visit, and money for a visit that never happened", async () => {
    const early = await visit("scheduled");
    expect((await paid(early.id, money("deposit", 2000), as("front_desk"))).balance).toMatchObject({ paidCents: 2000, chargeCents: 0 });
    const cancelled = await visit("cancelled");
    expect((await paid(cancelled.id, money("payment", 1500))).balance.paidCents).toBe(1500);
  });

  it("keeps a tip apart from the price and gives it to a staff member", async () => {
    const { id } = await visit("ready");
    await field(await pay(id, money("tip", 500)), "tipForId", "required");
    await field(await pay(id, money("payment", 500, { tipForId: people.groomer.memberId })), "tipForId");
    await field(await pay(id, money("tip", 500, { tipForId: randomUUID() })), "tipForId");
    await field(await pay(id, money("tip", 500, { tipForId: other.owner })), "tipForId");
    const gone = randomUUID();
    await owner.query(
      `INSERT INTO memberships (business_id, id, email, name, status, is_groomer, invited_by, removed_at)
       VALUES ($1, $2, 'gone@salon.example', 'Gone', 'removed', true, $3, now())`,
      [salon.business, gone, salon.owner],
    );
    await field(await pay(id, money("tip", 500, { tipForId: gone })), "tipForId");
    const tip = await paid(id, money("tip", 500, { tipForId: people.groomer.memberId }));
    expect(tip.payment.tipForId).toBe(people.groomer.memberId);
    expect(tip.balance).toMatchObject({ tipCents: 500, paidCents: 0, dueCents: 4500, paymentStatus: "unpaid" });
  });

  it("takes no more than is owed once there is a price", async () => {
    const { id } = await visit("ready");
    await field(await pay(id, money("payment", 4501)), "amountCents", "above_owed");
    await paid(id, money("payment", 3000));
    await field(await pay(id, money("deposit", 1501)), "amountCents", "above_owed");
    // What the customer leaves on top is a tip.
    await paid(id, money("tip", 5000, { tipForId: people.groomer.memberId }));
    expect((await paid(id, money("payment", 1500))).balance).toMatchObject({ dueCents: 0, paymentStatus: "paid" });
    await field(await pay(id, money("payment", 1)), "amountCents", "above_owed");
    // Before a price is accepted there is nothing to measure a deposit against.
    const { id: booked } = await book();
    await paid(booked, money("deposit", 9000));
  });

  it("corrects a mistake with a reversal of the whole entry, once", async () => {
    const { id } = await visit("ready");
    const wrong = await paid(id, money("payment", 3400));
    await field(await pay(id, money("reversal", 3400)), "answersId", "required");
    await field(await pay(id, money("reversal", 3400, { answersId: randomUUID() })), "answersId");
    await field(await pay(id, money("reversal", 3000, { answersId: wrong.payment.id })), "amountCents");
    await field(await pay(id, money("payment", 100, { answersId: wrong.payment.id })), "answersId");
    const elsewhere = await visit("ready");
    await field(await pay(elsewhere.id, money("reversal", 3400, { answersId: wrong.payment.id })), "answersId");

    const reversal = await paid(id, money("reversal", 3400, { answersId: wrong.payment.id }), as("groomer"));
    expect(reversal.payment.answersId).toBe(wrong.payment.id);
    expect(reversal.balance).toMatchObject({ paidCents: 0, dueCents: 4500, paymentStatus: "unpaid" });
    await field(await pay(id, money("reversal", 3400, { answersId: wrong.payment.id })), "answersId", "taken");
    await field(await pay(id, money("reversal", 3400, { answersId: reversal.payment.id })), "answersId");
    expect(await audits(id)).toContain("payment_reversed");
    // Nothing was changed or removed: both entries are there.
    expect((await read(id)).payments.map((payment) => payment.kind)).toEqual(["payment", "reversal"]);
  });

  it("lets only an owner return money, and never more than came in", async () => {
    const { id } = await visit("ready");
    const deposit = await paid(id, money("deposit", 2000));
    const rest = await paid(id, money("payment", 2500));
    const tip = await paid(id, money("tip", 500, { tipForId: people.groomer.memberId }));
    for (const role of ["front_desk", "groomer"] as const) {
      await refusal(await pay(id, money("refund", 1000), as(role)), 403, "forbidden");
    }
    await field(await pay(id, money("refund", 4501)), "amountCents");
    await field(await pay(id, money("refund", 500, { answersId: tip.payment.id })), "answersId");
    await field(await pay(id, money("refund", 2001, { answersId: deposit.payment.id })), "amountCents");
    const part = await paid(id, money("refund", 1500, { answersId: deposit.payment.id, note: "Did not do the nails" }));
    expect(part.balance).toMatchObject({ paidCents: 4500, refundedCents: 1500, dueCents: 0, paymentStatus: "partially_refunded" });
    // What is left of the deposit is $5, and what is left on the books is $30.
    await field(await pay(id, money("refund", 501, { answersId: deposit.payment.id })), "amountCents");
    await field(await pay(id, money("refund", 3001)), "amountCents");
    const all = await paid(id, money("refund", 3000));
    expect(all.balance).toMatchObject({ refundedCents: 4500, dueCents: 0, paymentStatus: "refunded" });
    // The list says the same as the visit.
    expect((await read(id)).dueCents).toBe(0);
    expect(await audits(id)).toContain("refund_recorded");

    // Taking a refund back is the owner's call too. Then the money can be returned again.
    const reversal = money("reversal", 3000, { answersId: all.payment.id });
    await refusal(await pay(id, reversal, as("front_desk")), 403, "forbidden");
    expect((await paid(id, reversal)).balance).toMatchObject({ refundedCents: 1500, paymentStatus: "partially_refunded" });
    // A payment that was reversed has nothing left to return.
    await paid(id, money("reversal", 2500, { answersId: rest.payment.id }));
    await field(await pay(id, money("refund", 100, { answersId: rest.payment.id })), "answersId");
  });

  it("does not make a customer owe again what was returned", async () => {
    const { id } = await visit("ready");
    const half = await paid(id, money("payment", 3000));
    // $15 is still to pay, and stays $15 when $10 goes back.
    const refund = await paid(id, money("refund", 1000, { answersId: half.payment.id }));
    expect(refund.balance).toMatchObject({ paidCents: 3000, refundedCents: 1000, dueCents: 1500 });
    const undone = await paid(id, money("reversal", 1000, { answersId: refund.payment.id }));
    expect(undone.balance).toMatchObject({ refundedCents: 0, dueCents: 1500 });
  });

  it("does not make a customer owe again when an owner lowers the price after a refund", async () => {
    const { id } = await visit("ready");
    const { payment } = await paid(id, money("payment", 4500));
    await paid(id, money("refund", 1500, { answersId: payment.id }));
    await ok(await accept(id, price([bathLine(), { kind: "discount", amountCents: -500, reason: "Uneven cut" }])), 201, priceAcceptanceSchema);
    expect((await read(id)).balance).toMatchObject({ chargeCents: 4000, paidCents: 4500, refundedCents: 1500, dueCents: 0 });
    expect((await read(id)).dueCents).toBe(0);
  });

  it("adds only the difference when the price goes up after a refund", async () => {
    const { id } = await visit("ready");
    const { payment } = await paid(id, money("payment", 4500));
    await paid(id, money("refund", 1500, { answersId: payment.id }));
    await ok(await back(id), 200, appointmentSchema);
    await ok(await accept(id, price(), as("front_desk")), 201, priceAcceptanceSchema);
    expect((await read(id)).balance.dueCents).toBe(0);
    await ok(await accept(id, price([bathLine(5000)]), as("front_desk")), 201, priceAcceptanceSchema);
    expect((await read(id)).balance.dueCents).toBe(500);
  });

  it("charges the whole price after a deposit was returned before it was accepted", async () => {
    const { id } = await visit("checked_in");
    const deposit = await paid(id, money("deposit", 2000));
    await paid(id, money("refund", 2000, { answersId: deposit.payment.id }));
    expect((await accept(id)).status).toBe(201);
    const { balance } = await read(id);
    expect(balance.chargeCents).toBeGreaterThan(0);
    expect(balance).toMatchObject({ paidCents: 2000, refundedCents: 2000, dueCents: balance.chargeCents });
  });

  it("refuses a card number beside a payment", async () => {
    const { id } = await visit("ready");
    for (const text of ["4111111111111111", "4111 1111 1111 1111", "card 4111-1111-1111-1"]) {
      await field(await pay(id, money("payment", 100, { reference: text })), "reference");
      await field(await pay(id, money("payment", 100, { note: text })), "note");
    }
    expect((await paid(id, money("payment", 100, { reference: "123456789012", note: "Card ending 1111" }))).payment.reference).toBe("123456789012");
  });

  it("does not take a payment off the books while money returned from it is on them", async () => {
    const { id } = await visit("ready");
    const payment = await paid(id, money("payment", 4500));
    const refund = await paid(id, money("refund", 4500, { answersId: payment.payment.id }));
    const reversal = () => money("reversal", 4500, { answersId: payment.payment.id });
    for (const role of ["front_desk", "groomer", "owner"] as const) {
      await field(await pay(id, reversal(), as(role)), "answersId", "refunded");
    }
    // The refund is taken back first. Then the payment can be.
    await paid(id, money("reversal", 4500, { answersId: refund.payment.id }));
    expect((await paid(id, reversal(), as("front_desk"))).balance).toMatchObject({ paidCents: 0, refundedCents: 0, paymentStatus: "unpaid" });

    // The same holds for a refund that names no entry.
    const next = await visit("ready");
    const first = await paid(next.id, money("payment", 4500));
    await paid(next.id, money("refund", 3000));
    await field(await pay(next.id, money("reversal", 4500, { answersId: first.payment.id }), as("groomer")), "answersId", "refunded");
    expect((await read(next.id)).balance).toMatchObject({ paidCents: 4500, refundedCents: 3000 });
  });

  it("checks what it is told", async () => {
    const { id } = await visit("ready");
    // The money on one appointment stays within what the totals can hold.
    const full = await visit("ready");
    await quietly(
      `INSERT INTO payments (business_id, appointment_id, kind, amount_cents, method, received_at, recorded_by)
       VALUES ($1, $2, 'payment', 2000000000, 'cash', now(), $3)`,
      [salon.business, full.id, salon.owner],
    );
    await field(await pay(full.id, money("payment", 1)), "amountCents", "above_owed");
    await field(await pay(full.id, money("tip", 1, { tipForId: people.groomer.memberId })), "amountCents");
    await field(await pay(id, money("payment", 0)), "amountCents", "too_short");
    await field(await pay(id, money("payment", 10.5)), "amountCents");
    await field(await pay(id, money("gift", 100)), "kind");
    await field(await pay(id, money("payment", 100, { method: "crypto" })), "method");
    await field(await pay(id, money("payment", 100, { receivedAt: undefined })), "receivedAt", "required");
    const first = await paid(id, money("payment", 100, { receivedAt: new Date(Date.now() + 3_600_000).toISOString() }));
    expect(Date.parse(first.payment.receivedAt)).toBeLessThanOrEqual(Date.parse(first.payment.recordedAt) + 1000);
    await field(await pay(id, money("payment", 100, { id: first.payment.id })), "id", "taken");
  });

  it("answers a request sent twice once", async () => {
    const { id } = await visit("ready");
    const options = as("owner", { key: randomUUID() });
    const body = money("payment", 4500);
    const first = await paid(id, body, options);
    expect(await paid(id, body, options)).toEqual(first);
    expect((await read(id)).payments).toHaveLength(1);
  });

  it("checks two entries for the same money one after the other", async () => {
    const { id } = await visit("ready");
    await paid(id, money("payment", 4500));
    const refunds = await Promise.all([pay(id, money("refund", 3000)), pay(id, money("refund", 3000))]);
    expect(refunds.map((answer) => answer.status).sort()).toEqual([201, 422]);
    expect((await read(id)).balance).toMatchObject({ paidCents: 4500, refundedCents: 3000 });
    const next = await visit("ready");
    const wrong = await paid(next.id, money("payment", 900));
    const reversals = await Promise.all(
      [0, 1].map(() => pay(next.id, money("reversal", 900, { answersId: wrong.payment.id }))),
    );
    expect(reversals.map((answer) => answer.status).sort()).toEqual([201, 422]);
    expect((await read(next.id)).balance.paidCents).toBe(0);
  });
});

// ── A whole visit ───────────────────────────────────────────────────────────

describe("a visit from the door to the door", () => {
  it("goes through every step, with one history entry for each", async () => {
    const home = await household();
    const { id } = await book(home);
    await ok(await checkIn(id, as("front_desk")), 200, appointmentSchema);
    await ok(await accept(id, price([bathLine(4800)], { acceptedByContactId: home.contactId }), as("front_desk")), 201, priceAcceptanceSchema);
    await ok(await start(id, as("groomer")), 200, appointmentSchema);
    await ok(await ready(id, as("groomer"), { notifyCustomer: true }), 200, appointmentSchema);
    await paid(id, money("payment", 4800, { method: "ath_movil" }), as("front_desk"));
    await paid(id, money("tip", 600, { tipForId: people.groomer.memberId }), as("front_desk"));
    const done = await ok(
      await pickUp(id, as("front_desk"), { releasedToContactId: home.contactId, releaseAuthorizedBy: undefined }),
      200,
      appointmentSchema,
    );
    expect(done.events.map((event) => event.toStatus)).toEqual(["scheduled", "checked_in", "in_progress", "ready", "completed"]);
    expect(done.events.map((event) => event.actorId)).toEqual([
      people.owner.memberId,
      people.front_desk.memberId,
      people.groomer.memberId,
      people.groomer.memberId,
      people.front_desk.memberId,
    ]);
    expect(done.balance).toEqual({ chargeCents: 4800, paidCents: 4800, tipCents: 600, refundedCents: 0, dueCents: 0, paymentStatus: "paid" });
    expect(done).toMatchObject({ status: "completed", outcome: "complete", priceAccepted: true, dueCents: 0 });
  });
});
