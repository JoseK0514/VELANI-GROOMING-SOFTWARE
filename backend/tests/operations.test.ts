import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import * as cancelRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/cancel/route";
import * as checkInRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/check-in/route";
import * as paymentRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/payments/route";
import * as pickupRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/pickup/route";
import * as priceRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/price-acceptances/route";
import * as readyRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/ready/route";
import * as appointmentRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/route";
import * as startRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/start/route";
import * as appointmentsRoutes from "@/app/api/v1/businesses/[businessId]/appointments/route";
import * as resolveRoutes from "@/app/api/v1/businesses/[businessId]/changes/[changeId]/resolve/route";
import * as changesRoutes from "@/app/api/v1/businesses/[businessId]/changes/route";
import * as dayMoneyRoutes from "@/app/api/v1/businesses/[businessId]/locations/[locationId]/days/[serviceDate]/money/route";
import * as dayRoutes from "@/app/api/v1/businesses/[businessId]/locations/[locationId]/days/[serviceDate]/route";
import * as bundleRoutes from "@/app/api/v1/businesses/[businessId]/locations/[locationId]/offline-bundle/route";
import * as retryRoutes from "@/app/api/v1/businesses/[businessId]/messages/[messageId]/retry/route";
import * as customerRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/route";
import * as messagesRoutes from "@/app/api/v1/businesses/[businessId]/messages/route";
import * as commissionRoutes from "@/app/api/v1/businesses/[businessId]/reports/commission/route";
import {
  appointmentSchema,
  changePageSchema,
  changeSchema,
  commissionReportSchema,
  customerSchema,
  dayMoneySchema,
  daySchema,
  messagePageSchema,
  messageSchema,
  offlineBundleSchema,
  recordedPaymentSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase } from "@/server/db/client";
import { call, type CallOptions, refusal } from "./fixtures/http";
import { type Attempt, contract, describeRoles, peopleMaker, type Person, type Role } from "./fixtures/roles";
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
/** Runs a statement the way a migration would, past the rules that guard the app's own writes. */
async function quietly(text: string, values: unknown[]) {
  await owner.query("BEGIN");
  try {
    await owner.query("SET LOCAL session_replication_role = replica");
    const result = await owner.query(text, values);
    await owner.query("COMMIT");
    return result;
  } catch (error) {
    await owner.query("ROLLBACK");
    throw error;
  }
}
const audits = async (entity: string, entityId: string) =>
  (await owner.query("SELECT action, changes FROM audit_log WHERE entity = $1 AND entity_id = $2 ORDER BY occurred_at, id", [entity, entityId]))
    .rows;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

// ── Households and visits ───────────────────────────────────────────────────

interface Household {
  customerId: string;
  petId: string;
  contactId: string;
}
/** A household with one small dog and one contact who agreed to messages by email. */
async function household(): Promise<Household> {
  const [customerId, petId, contactId] = [randomUUID(), randomUUID(), randomUUID()];
  await owner.query("INSERT INTO customers (business_id, id, name) VALUES ($1, $2, 'Familia Rivera')", [salon.business, customerId]);
  await owner.query(
    `INSERT INTO customer_contacts (business_id, id, customer_id, name, email, channel, language, is_primary, may_pick_up)
     VALUES ($1, $2, $3, 'Ana Rivera', 'ana@rivera.example', 'email', 'es', true, true)`,
    [salon.business, contactId, customerId],
  );
  await owner.query("INSERT INTO pets (business_id, id, customer_id, name, species, size) VALUES ($1, $2, $3, 'Luna', 'dog', 'small')", [
    salon.business,
    petId,
    customerId,
  ]);
  await quietly(
    `INSERT INTO consents (business_id, customer_id, contact_id, kind, granted, source, recorded_by)
     VALUES ($1, $2, $3, 'appointment_messages', true, 'in_person', $4)`,
    [salon.business, customerId, contactId, salon.owner],
  );
  return { customerId, petId, contactId };
}

let dayNumber = 0;
function nextDay(): string {
  for (;;) {
    const day = new Date(Date.UTC(2027, 8, 6) + dayNumber++ * 86_400_000);
    if (day.getUTCDay() !== 0) return day.toISOString().slice(0, 10);
  }
}
interface Booked extends Household {
  id: string;
  day: string;
}
/** A small dog booked for a bath and haircut with the groomer under test, unless told otherwise. */
async function book(groomerId = people.groomer.memberId): Promise<Booked> {
  const home = await household();
  const day = nextDay();
  const response = await at(appointmentsRoutes.POST, "POST", "/appointments", {
    ...as("owner"),
    body: {
      id: randomUUID(),
      locationId: salon.location,
      petId: home.petId,
      serviceIds: [salon.bath],
      groomerId,
      serviceDate: day,
      dropOff: { exactTime: new Date(`${day}T09:00:00-04:00`).toISOString() },
    },
  });
  return { ...home, day, id: (await ok(response, 201, appointmentSchema)).id };
}
const one = (id: string, rest = "") => ({ path: `/appointments/${id}${rest}`, params: { appointmentId: id } });
const post = (handler: Handler, id: string, rest: string, body: unknown, options: Options = as("owner")) =>
  at(handler, "POST", one(id, rest).path, { ...options, params: one(id).params, body });
const read = async (id: string) =>
  ok(await at(appointmentRoutes.GET, "GET", one(id).path, { ...as("owner"), params: one(id).params }), 200, appointmentSchema);

const bathLine = (amountCents = 4500) => ({ kind: "service", serviceId: salon.bath, amountCents });
const accept = (id: string, lines: unknown[] = [bathLine()]) =>
  post(priceRoutes.POST, id, "/price-acceptances", { id: randomUUID(), lines, acceptedByName: "Ana Rivera", method: "in_person", acceptedAt: ago(0) });
const pickUp = (id: string, options?: Options) =>
  post(pickupRoutes.POST, id, "/pickup", { occurredAt: ago(0), releasedToName: "Ana Rivera", releaseAuthorizedBy: "Ana Rivera" }, options);
/** Takes a booked visit as far as ready, telling the customer when asked. */
async function makeReady(id: string, lines?: unknown[], notifyCustomer = false) {
  const day = await putOnDay(owner, id);
  for (const send of [
    () => post(checkInRoutes.POST, id, "/check-in", { occurredAt: ago(0) }),
    () => accept(id, lines),
    () => post(startRoutes.POST, id, "/start", { occurredAt: ago(0) }),
    () => post(readyRoutes.POST, id, "/ready", { occurredAt: ago(0), outcome: "complete", notifyCustomer }),
  ]) {
    expect((await send()).status).toBeLessThan(300);
  }
  await putOnDay(owner, id, day);
}
/** A visit the pet went home from, at the price given. */
async function completed(lines?: unknown[], groomerId?: string): Promise<Booked> {
  const booked = await book(groomerId);
  await makeReady(booked.id, lines);
  expect((await pickUp(booked.id)).status).toBe(200);
  return booked;
}
const pay = async (id: string, kind: string, amountCents: number, extra: Record<string, unknown> = {}) =>
  ok(
    await post(paymentRoutes.POST, id, "/payments", { id: randomUUID(), kind, amountCents, method: "cash", receivedAt: ago(0), ...extra }),
    201,
    recordedPaymentSchema,
  );

// ── The six operations ──────────────────────────────────────────────────────

const messages = (query = "", options: Options = as("owner")) => at(messagesRoutes.GET, "GET", `/messages${query}`, options);
const retry = (messageId: string, options: Options = as("owner")) =>
  at(retryRoutes.POST, "POST", `/messages/${messageId}/retry`, { ...options, params: { messageId } });
const bundle = (options: Options = as("owner"), locationId: string = salon.location) =>
  at(bundleRoutes.GET, "GET", `/locations/${locationId}/offline-bundle`, { ...options, params: { locationId } });
const changes = (query = "", options: Options = as("owner")) => at(changesRoutes.GET, "GET", `/changes${query}`, options);
const resolve = (changeId: string, body: unknown = {}, options: Options = as("owner")) =>
  at(resolveRoutes.POST, "POST", `/changes/${changeId}/resolve`, { ...options, params: { changeId }, body });
const commission = (from: string, to: string, options: Options = as("owner"), memberId?: string) =>
  at(commissionRoutes.GET, "GET", `/reports/commission?from=${from}&to=${to}${memberId ? `&memberId=${memberId}` : ""}`, options);

/** A message about a booked appointment that failed to go out. */
async function failedMessage(event = "reminder"): Promise<{ id: string; appointmentId: string }> {
  const booked = await book();
  const id = randomUUID();
  await owner.query(
    `INSERT INTO message_log (business_id, id, customer_id, contact_id, appointment_id, event, channel, language, status, error)
     VALUES ($1, $2, $3, $4, $5, $6, 'email', 'es', 'failed', 'The mailbox is full')`,
    [salon.business, id, booked.customerId, booked.contactId, booked.id, event],
  );
  return { id, appointmentId: booked.id };
}
const messageStatus = async (id: string) => (await owner.query("SELECT status, error FROM message_log WHERE id = $1", [id])).rows[0];

/** A step sent for a visit that was cancelled, which the salon keeps for a person to look at. Gives its key. */
async function flaggedChange(role: Role = "groomer"): Promise<{ key: string; appointmentId: string; occurredAt: string }> {
  const booked = await book();
  expect((await post(cancelRoutes.POST, booked.id, "/cancel", { reason: "The customer called" })).status).toBe(200);
  const key = randomUUID();
  const occurredAt = ago(30);
  await refusal(await post(checkInRoutes.POST, booked.id, "/check-in", { occurredAt }, as(role, { key })), 409, "invalid_transition");
  return { key, appointmentId: booked.id, occurredAt };
}

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.throttle CASCADE');
  salon = await seedSalon("operations", "es");
  other = await seedSalon("elsewhere", "en");
  people = {
    owner: await memberWith("owner", salon.business),
    front_desk: await memberWith("front_desk", salon.business),
    groomer: await memberWith("groomer", salon.business),
  };
  stranger = await signedInPerson();
  outsider = await memberWith("owner", other.business);

  for (const weekday of [2, 3, 4, 5, 6]) {
    await owner.query(
      "INSERT INTO location_hours (business_id, location_id, weekday, opens_at, closes_at) VALUES ($1, $2, $3, '08:00', '17:00')",
      [salon.business, salon.location, weekday],
    );
  }
  for (const member of [people.groomer.memberId, salon.groomer]) {
    await owner.query("DELETE FROM staff_shifts WHERE membership_id = $1", [member]);
    for (const weekday of [1, 2, 3, 4, 5, 6]) {
      await owner.query(
        `INSERT INTO staff_shifts (business_id, membership_id, location_id, weekday, starts_at, ends_at)
         VALUES ($1, $2, $3, $4, '08:00', '17:00')`,
        [salon.business, member, salon.location, weekday],
      );
    }
    await owner.query(
      "INSERT INTO staff_services (business_id, membership_id, service_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [salon.business, member, salon.bath],
    );
  }
  // The groomer under test earns 40%. The salon's other groomer earns 25%.
  await owner.query("UPDATE memberships SET commission_bps = 4000, max_pets_per_day = NULL, max_pets_at_once = NULL WHERE id = $1", [
    people.groomer.memberId,
  ]);
  await owner.query("UPDATE memberships SET commission_bps = 2500, max_pets_per_day = NULL, max_pets_at_once = NULL WHERE id = $1", [
    salon.groomer,
  ]);
  await owner.query("UPDATE locations SET holding_places = 500 WHERE id = $1", [salon.location]);
  await owner.query("DELETE FROM service_prices WHERE business_id = $1", [salon.business]);
  await owner.query(
    "INSERT INTO service_prices (business_id, service_id, size, price_from_cents, price_to_cents) VALUES ($1, $2, 'small', 4000, 5000)",
    [salon.business, salon.bath],
  );
  await owner.query("UPDATE agreements SET required = false WHERE business_id = $1", [salon.business]);
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

const dayMoneyPath = (day: string) => ({
  path: `/locations/${salon.location}/days/${day}/money`,
  params: { locationId: salon.location, serviceDate: day },
});

// ── Every role tries every operation ────────────────────────────────────────

const attempts: Attempt[] = [
  { operationId: "listMessages", handler: messagesRoutes.GET, method: "GET", request: async () => ({ path: "/messages" }) },
  {
    operationId: "retryMessage",
    handler: retryRoutes.POST,
    method: "POST",
    request: async () => {
      const { id } = await failedMessage();
      return { path: `/messages/${id}/retry`, params: { messageId: id } };
    },
  },
  {
    operationId: "getOfflineBundle",
    handler: bundleRoutes.GET,
    method: "GET",
    request: async () => ({ path: `/locations/${salon.location}/offline-bundle`, params: { locationId: salon.location } }),
  },
  { operationId: "listFlaggedChanges", handler: changesRoutes.GET, method: "GET", request: async () => ({ path: "/changes" }) },
  {
    operationId: "resolveChange",
    handler: resolveRoutes.POST,
    method: "POST",
    request: async () => {
      const { key } = await flaggedChange();
      return { path: `/changes/${key}/resolve`, params: { changeId: key }, body: { note: "Called the customer" } };
    },
  },
  {
    operationId: "getCommissionReport",
    handler: commissionRoutes.GET,
    method: "GET",
    request: async () => ({ path: "/reports/commission?from=2027-09-01&to=2027-09-30" }),
  },
  { operationId: "getDayMoney", handler: dayMoneyRoutes.GET, method: "GET", request: async () => dayMoneyPath("2026-03-02") },
];
describeRoles(attempts, () => ({ business: salon.business, people, stranger, outsider }));

it("covers every message, sync and report operation of the contract", () => {
  const expected = [...contract].filter(([, rule]) => ["messages", "sync"].includes(rule.tag)).map(([id]) => id);
  expect(attempts.map((attempt) => attempt.operationId).sort()).toEqual([...expected, "getCommissionReport", "getDayMoney"].sort());
});

// ── Messages ────────────────────────────────────────────────────────────────

describe("the list of messages", () => {
  it("shows each message and what happened to it, newest first, a page at a time", async () => {
    const visits = [await book(), await book(), await book()];
    for (const visit of visits) await makeReady(visit.id, undefined, true);
    const mine = (items: z.infer<typeof messageSchema>[]) => items.filter((item) => visits.some((visit) => visit.id === item.appointmentId));
    const all = await ok(await messages("?limit=100", as("front_desk")), 200, messagePageSchema);
    expect(mine(all.items).map((item) => item.appointmentId)).toEqual([visits[2]!.id, visits[1]!.id, visits[0]!.id]);
    const ready = (await read(visits[2]!.id)).events.find((event) => event.toStatus === "ready")!;
    expect(all.items[0]).toMatchObject({
      customerId: visits[2]!.customerId,
      contactId: visits[2]!.contactId,
      appointmentId: visits[2]!.id,
      appointmentEventId: ready.id,
      changeId: null,
      event: "ready",
      channel: "email",
      language: "es",
      status: "queued",
      error: null,
      sentAt: null,
    });

    const first = await ok(await messages("?limit=2"), 200, messagePageSchema);
    expect(first.items.map((item) => item.id)).toEqual(all.items.slice(0, 2).map((item) => item.id));
    const second = await ok(await messages(`?limit=2&cursor=${first.nextCursor}`), 200, messagePageSchema);
    expect(second.items.map((item) => item.id)).toEqual(all.items.slice(2, 4).map((item) => item.id));
    await field(await messages("?cursor=nonsense"), "cursor");
    await field(await messages("?limit=101"), "limit", "too_long");
  });

  it("narrows to one appointment or one status", async () => {
    const failed = await failedMessage();
    const ofVisit = await ok(await messages(`?appointmentId=${failed.appointmentId}`), 200, messagePageSchema);
    expect(ofVisit.items).toHaveLength(1);
    expect(ofVisit.items[0]).toMatchObject({ id: failed.id, status: "failed", error: "The mailbox is full", event: "reminder" });
    expect(ofVisit.nextCursor).toBeNull();
    const everyFailed = await ok(await messages("?status=failed&limit=100"), 200, messagePageSchema);
    expect(everyFailed.items.map((item) => item.id)).toContain(failed.id);
    expect(everyFailed.items.every((item) => item.status === "failed")).toBe(true);
    await field(await messages("?status=lost"), "status");
    await field(await messages("?appointmentId=not-an-id"), "appointmentId");
  });

  it("shows nothing of another salon", async () => {
    const theirs = await ok(await messages("?limit=100", { token: outsider.token, business: other.business }), 200, messagePageSchema);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM message_log WHERE business_id = $1", [other.business]);
    expect(theirs.items).toHaveLength(rows[0].n);
  });
});

describe("trying a failed message again", () => {
  it("puts the same message back in line", async () => {
    const failed = await failedMessage();
    const again = await ok(await retry(failed.id, as("front_desk")), 200, messageSchema);
    expect(again).toMatchObject({ id: failed.id, status: "queued", error: null, appointmentId: failed.appointmentId });
    expect(await messageStatus(failed.id)).toEqual({ status: "queued", error: null });
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM message_log WHERE appointment_id = $1", [failed.appointmentId]);
    expect(rows[0].n).toBe(1);
    expect(await audits("message", failed.id)).toEqual([{ action: "message_retried", changes: { event: "reminder" } }]);
  });

  it("goes to whoever the household's messages go to now", async () => {
    const failed = await failedMessage();
    const { rows } = await owner.query("SELECT customer_id, contact_id FROM message_log WHERE id = $1", [failed.id]);
    // The household now takes its messages by SMS, in English.
    await owner.query("UPDATE customer_contacts SET channel = 'sms', phone = '+17875550100', language = 'en' WHERE id = $1", [rows[0].contact_id]);
    expect(await ok(await retry(failed.id), 200, messageSchema)).toMatchObject({ status: "queued", channel: "sms", language: "en" });
  });

  it.each([
    ["has opted out", "INSERT INTO consents (business_id, customer_id, contact_id, kind, granted, source, recorded_by) VALUES ($1, $2, $3, 'appointment_messages', false, 'in_person', $4)"],
    ["has no channel any more", "UPDATE customer_contacts SET channel = NULL WHERE business_id = $1 AND customer_id = $2 AND id = $3 AND $4::uuid IS NOT NULL"],
    ["was archived", "UPDATE customer_contacts SET archived_at = now() WHERE business_id = $1 AND customer_id = $2 AND id = $3 AND $4::uuid IS NOT NULL"],
  ])("refuses when the customer %s, and leaves the message as it was", async (_what, change) => {
    const failed = await failedMessage();
    const { rows } = await owner.query("SELECT customer_id, contact_id FROM message_log WHERE id = $1", [failed.id]);
    await quietly(change, [salon.business, rows[0].customer_id, rows[0].contact_id, salon.owner]);
    await refusal(await retry(failed.id), 409, "recipient_unavailable");
    expect(await messageStatus(failed.id)).toEqual({ status: "failed", error: "The mailbox is full" });
    expect(await audits("message", failed.id)).toEqual([]);
  });

  it("answers a retry sent twice once, and refuses a second retry", async () => {
    const failed = await failedMessage();
    const options = as("owner", { key: randomUUID() });
    const first = await ok(await retry(failed.id, options), 200, messageSchema);
    expect(await ok(await retry(failed.id, options), 200, messageSchema)).toEqual(first);
    await refusal(await retry(failed.id), 409, "message_already_sent");
    expect(await audits("message", failed.id)).toHaveLength(1);
  });

  it("queues the message once when two people press retry together", async () => {
    const failed = await failedMessage();
    const answers = await Promise.all([retry(failed.id, as("owner")), retry(failed.id, as("front_desk"))]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
  });

  it.each(["queued", "sent", "delivered", "cancelled"])("refuses a message that is %s", async (status) => {
    const failed = await failedMessage();
    await owner.query("UPDATE message_log SET status = $2 WHERE id = $1", [failed.id, status]);
    await refusal(await retry(failed.id), 409, "message_already_sent");
    expect((await messageStatus(failed.id)).status).toBe(status);
  });

  it("finds no message that is not this salon's", async () => {
    await refusal(await retry(randomUUID()), 404, "not_found");
    await refusal(await retry("not-an-id"), 404, "not_found");
    const failed = await failedMessage();
    await refusal(await retry(failed.id, { token: outsider.token, business: other.business }), 404, "not_found");
    expect((await messageStatus(failed.id)).status).toBe("failed");
  });
});

describe("a failed message with nothing left to say", () => {
  it("is withdrawn when the appointment is cancelled, so it cannot be tried again", async () => {
    const failed = await failedMessage();
    expect((await post(cancelRoutes.POST, failed.appointmentId, "/cancel", { reason: "The customer called" })).status).toBe(200);
    expect((await messageStatus(failed.id)).status).toBe("cancelled");
    await refusal(await retry(failed.id), 409, "message_already_sent");
  });

  const statuses = async (appointmentId: string) =>
    Object.fromEntries(
      (await owner.query("SELECT event, status FROM message_log WHERE appointment_id = $1", [appointmentId])).rows.map((row) => [row.event, row.status]),
    );

  it("is withdrawn once the pet is checked in, when it was about getting there", async () => {
    const failed = await failedMessage("reminder");
    await owner.query(
      `INSERT INTO message_log (business_id, customer_id, appointment_id, event, channel, language, status)
       SELECT business_id, customer_id, appointment_id, 'booking', channel, language, 'queued' FROM message_log WHERE id = $1`,
      [failed.id],
    );
    await putOnDay(owner, failed.appointmentId);
    expect((await post(checkInRoutes.POST, failed.appointmentId, "/check-in", { occurredAt: ago(0) })).status).toBe(200);
    expect(await statuses(failed.appointmentId)).toEqual({ reminder: "cancelled", booking: "cancelled" });
    await refusal(await retry(failed.id), 409, "message_already_sent");
  });

  it("is withdrawn when the pet goes home, and a receipt still goes out", async () => {
    const booked = await book();
    await makeReady(booked.id, undefined, true);
    await owner.query("UPDATE message_log SET status = 'failed' WHERE appointment_id = $1 AND event = 'ready'", [booked.id]);
    await owner.query(
      `INSERT INTO message_log (business_id, customer_id, appointment_id, event, channel, language, status)
       SELECT business_id, customer_id, appointment_id, 'receipt', channel, language, 'queued' FROM message_log WHERE appointment_id = $1`,
      [booked.id],
    );
    expect((await pickUp(booked.id)).status).toBe(200);
    expect(await statuses(booked.id)).toEqual({ ready: "cancelled", receipt: "queued" });
  });
});

// ── What a device keeps ─────────────────────────────────────────────────────

describe("the offline bundle", () => {
  /** Moves a booked appointment to a day counted from today at the location. */
  async function move(id: string, daysFromToday: number) {
    await quietly(
      `UPDATE appointments a SET
         service_date = l.today + $2::int,
         drop_off_from = a.drop_off_from + make_interval(days => l.today + $2::int - a.service_date),
         drop_off_to = a.drop_off_to + make_interval(days => l.today + $2::int - a.service_date),
         expected_pickup_at = a.expected_pickup_at + make_interval(days => l.today + $2::int - a.service_date)
       FROM (SELECT (now() AT TIME ZONE time_zone)::date AS today FROM locations WHERE id = $3) l
       WHERE a.id = $1`,
      [id, daysFromToday, salon.location],
    );
  }
  const today = async () =>
    (await owner.query("SELECT (now() AT TIME ZONE time_zone)::date::text AS day FROM locations WHERE id = $1", [salon.location])).rows[0]
      .day as string;

  it("holds today and tomorrow at the location, with each pet's card and each household's contacts", async () => {
    const [now, tomorrow, later, theirs] = [await book(), await book(), await book(), await book(salon.groomer)];
    await move(now.id, 0);
    await move(tomorrow.id, 1);
    await move(later.id, 2);
    await move(theirs.id, 0);
    // Someone the household no longer lists, and an alert the groomer must see without a connection.
    await owner.query(
      `INSERT INTO customer_contacts (business_id, customer_id, name, language, may_pick_up, archived_at)
       VALUES ($1, $2, 'Tío Luis', 'es', true, now())`,
      [salon.business, now.customerId],
    );
    await owner.query("INSERT INTO pet_alerts (business_id, pet_id, code, created_by) VALUES ($1, $2, 'bites', $3)", [
      salon.business,
      now.petId,
      salon.owner,
    ]);

    const kept = await ok(await bundle(as("front_desk")), 200, offlineBundleSchema);
    const day = await today();
    expect(kept.locationId).toBe(salon.location);
    expect(kept.serviceDates[0]).toBe(day);
    expect(Date.parse(kept.serviceDates[1]!) - Date.parse(day)).toBe(86_400_000);
    expect(Math.abs(Date.parse(kept.generatedAt) - Date.now())).toBeLessThan(60_000);

    const ids = kept.appointments.map((row) => row.id);
    expect(ids).toEqual(expect.arrayContaining([now.id, tomorrow.id, theirs.id]));
    expect(ids).not.toContain(later.id);
    expect(ids.indexOf(now.id)).toBeLessThan(ids.indexOf(tomorrow.id));
    expect(kept.appointments.every((row) => kept.serviceDates.includes(row.serviceDate))).toBe(true);

    // One card for each pet and one household for each customer, no more.
    expect(kept.groomCards.map((card) => card.petId).sort()).toEqual([...new Set(kept.appointments.map((row) => row.pet.id))].sort());
    expect(kept.groomCards.find((card) => card.petId === now.petId)!.alerts).toEqual([
      { code: "bites", detail: null, detailLanguage: null, detailTranslation: null },
    ]);
    expect(kept.households.map((home) => home.customerId).sort()).toEqual(
      [...new Set(kept.appointments.map((row) => row.customer.id))].sort(),
    );
    const home = kept.households.find((entry) => entry.customerId === now.customerId)!;
    expect(home.contacts.map((contact) => contact.name)).toEqual(["Ana Rivera"]);
    expect(home.contacts[0]).toMatchObject({ id: now.contactId, mayPickUp: true, isPrimary: true });

    // Each pet's card holds that pet's own visits, the latest first.
    const [luna, sol] = [await completed(), await completed()];
    const lunaAgain = await book();
    const solAgain = await book();
    await quietly("UPDATE appointments SET pet_id = $2, customer_id = $3 WHERE id = $1", [lunaAgain.id, luna.petId, luna.customerId]);
    await quietly("UPDATE appointments SET pet_id = $2, customer_id = $3 WHERE id = $1", [solAgain.id, sol.petId, sol.customerId]);
    const earlier = await completed();
    await quietly("UPDATE appointments SET pet_id = $2, customer_id = $3 WHERE id = $1", [earlier.id, luna.petId, luna.customerId]);
    await move(lunaAgain.id, 0);
    await move(solAgain.id, 1);
    const cards = (await ok(await bundle(), 200, offlineBundleSchema)).groomCards;
    const lunaCard = cards.find((card) => card.petId === luna.petId)!;
    expect(lunaCard.latestVisit).toMatchObject({ appointmentId: earlier.id, outcome: "complete" });
    expect(lunaCard.earlierVisits.map((visit) => visit.appointmentId)).toEqual([luna.id]);
    const solCard = cards.find((card) => card.petId === sol.petId)!;
    expect(solCard.latestVisit).toMatchObject({ appointmentId: sol.id });
    expect(solCard.earlierVisits).toEqual([]);

    // A groomer takes home their own assignments and nothing else.
    const mine = await ok(await bundle(as("groomer")), 200, offlineBundleSchema);
    const mineIds = mine.appointments.map((row) => row.id);
    expect(mineIds).toEqual(expect.arrayContaining([now.id, tomorrow.id]));
    expect(mineIds).not.toContain(theirs.id);
    expect(mine.groomCards.map((card) => card.petId)).not.toContain(theirs.petId);
    expect(mine.households.map((entry) => entry.customerId)).not.toContain(theirs.customerId);
    // Nothing in it is a document or the text of an agreement.
    expect(Object.keys(kept).sort()).toEqual(["appointments", "generatedAt", "groomCards", "households", "locationId", "serviceDates"]);
  });

  it("is empty for a location with nothing booked, and unknown for one that is not this salon's", async () => {
    const empty = await ok(await bundle({ token: outsider.token, business: other.business }, other.location), 200, offlineBundleSchema);
    expect(empty).toMatchObject({ appointments: [], groomCards: [], households: [] });
    await refusal(await bundle(as("owner"), other.location), 404, "not_found");
    await refusal(await bundle(as("owner"), randomUUID()), 404, "not_found");
    await refusal(await bundle(as("owner"), "not-an-id"), 404, "not_found");
  });
});

// ── Changes that could not be applied ───────────────────────────────────────

describe("changes kept for a person to look at", () => {
  it("are listed newest first with what was sent, by whom and about which appointment", async () => {
    const older = await flaggedChange("groomer");
    const newer = await flaggedChange("front_desk");
    const listed = await ok(await changes("?limit=100", as("front_desk")), 200, changePageSchema);
    const keys = listed.items.map((item) => item.id);
    expect(keys.indexOf(newer.key)).toBeLessThan(keys.indexOf(older.key));
    expect(keys.indexOf(newer.key)).toBeGreaterThanOrEqual(0);
    const change = listed.items.find((item) => item.id === older.key)!;
    expect(change).toMatchObject({
      memberId: people.groomer.memberId,
      operation: "checkIn",
      appointmentId: older.appointmentId,
      outcome: "flagged",
      flagReason: "invalid_transition",
      deviceTime: older.occurredAt,
      resolvedBy: null,
      resolvedAt: null,
      request: {
        path: `/api/v1/businesses/${salon.business}/appointments/${older.appointmentId}/check-in`,
        body: { occurredAt: older.occurredAt },
      },
    });
    // Changes that were applied are not listed, under either heading.
    expect(listed.items.every((item) => item.outcome === "flagged")).toBe(true);
    const first = await ok(await changes("?limit=1"), 200, changePageSchema);
    expect(first.items.map((item) => item.id)).toEqual([newer.key]);
    const second = await ok(await changes(`?limit=1&cursor=${first.nextCursor}`), 200, changePageSchema);
    expect(second.items.map((item) => item.id)).toEqual([older.key]);
    await field(await changes("?outcome=applied"), "outcome");
    await field(await changes("?cursor=nonsense"), "cursor");
  });

  it("leave the list once someone has dealt with them, and the note is kept", async () => {
    const flagged = await flaggedChange();
    const day = (await owner.query("SELECT (now() AT TIME ZONE time_zone)::date::text AS day FROM locations WHERE id = $1", [salon.location]))
      .rows[0].day;
    const attention = async () =>
      (
        await ok(
          await at(dayRoutes.GET, "GET", `/locations/${salon.location}/days/${day}`, {
            ...as("owner"),
            params: { locationId: salon.location, serviceDate: day },
          }),
          200,
          daySchema,
        )
      ).attention.filter((item) => item.changeId === flagged.key);
    expect(await attention()).toHaveLength(1);

    const resolved = await ok(await resolve(flagged.key, { note: "Luna came on Friday instead" }, as("front_desk")), 200, changeSchema);
    expect(resolved).toMatchObject({ id: flagged.key, outcome: "resolved", resolvedBy: people.front_desk.memberId });
    expect(Math.abs(Date.parse(resolved.resolvedAt!) - Date.now())).toBeLessThan(60_000);
    expect(await audits("change", flagged.key)).toEqual([
      { action: "change_resolved", changes: { operation: "checkIn", flagReason: "invalid_transition", note: "Luna came on Friday instead" } },
    ]);

    expect(await attention()).toEqual([]);
    const waiting = await ok(await changes("?limit=100"), 200, changePageSchema);
    expect(waiting.items.map((item) => item.id)).not.toContain(flagged.key);
    const done = await ok(await changes("?outcome=resolved&limit=100"), 200, changePageSchema);
    expect(done.items.find((item) => item.id === flagged.key)).toEqual(resolved);
    // Resolving applies nothing: the appointment is as it was.
    expect((await read(flagged.appointmentId)).status).toBe("cancelled");
  });

  it("keep whoever dealt with them first", async () => {
    const flagged = await flaggedChange();
    const first = await ok(await resolve(flagged.key, {}, as("front_desk")), 200, changeSchema);
    expect(await ok(await resolve(flagged.key, { note: "Me too" }, as("owner")), 200, changeSchema)).toEqual(first);
    expect(await audits("change", flagged.key)).toHaveLength(1);
    expect((await audits("change", flagged.key))[0].changes.note).toBeNull();

    const together = await flaggedChange();
    const answers = await Promise.all([resolve(together.key, {}, as("owner")), resolve(together.key, {}, as("front_desk"))]);
    const bodies = await Promise.all(answers.map((answer) => ok(answer, 200, changeSchema)));
    expect(bodies[0]).toEqual(bodies[1]);
    expect(await audits("change", together.key)).toHaveLength(1);
  });

  it("still refuse the step the same way when the app sends it again", async () => {
    const flagged = await flaggedChange("groomer");
    await ok(await resolve(flagged.key), 200, changeSchema);
    const again = await refusal(
      await post(checkInRoutes.POST, flagged.appointmentId, "/check-in", { occurredAt: flagged.occurredAt }, as("groomer", { key: flagged.key })),
      409,
      "invalid_transition",
    );
    expect(again.data).toMatchObject({ flagged: true });
    const { rows } = await owner.query("SELECT outcome FROM client_changes WHERE id = $1", [flagged.key]);
    expect(rows).toEqual([{ outcome: "resolved" }]);
  });

  it("are not found when the change was applied, is unknown or is another salon's", async () => {
    const booked = await book();
    await putOnDay(owner, booked.id);
    const key = randomUUID();
    expect((await post(checkInRoutes.POST, booked.id, "/check-in", { occurredAt: ago(0) }, as("owner", { key }))).status).toBe(200);
    await refusal(await resolve(key), 404, "not_found");
    await refusal(await resolve(randomUUID()), 404, "not_found");
    await refusal(await resolve("not-an-id"), 404, "not_found");
    const flagged = await flaggedChange();
    await refusal(await resolve(flagged.key, {}, { token: outsider.token, business: other.business }), 404, "not_found");
    await field(await resolve(flagged.key, { note: " " }), "note", "too_short");
    const theirs = await ok(await changes("?limit=100", { token: outsider.token, business: other.business }), 200, changePageSchema);
    expect(theirs.items).toEqual([]);
  });
});

// ── What the household owes ─────────────────────────────────────────────────

describe("what a household owes", () => {
  const customer = async (customerId: string, role: Role = "owner") =>
    ok(await at(customerRoutes.GET, "GET", `/customers/${customerId}`, { ...as(role), params: { customerId } }), 200, customerSchema);

  it("lists finished visits with money still owed, to the office only", async () => {
    const visit = await completed();
    expect((await customer(visit.customerId)).unpaidVisits).toEqual([
      { appointmentId: visit.id, serviceDate: visit.day, petName: "Luna", dueCents: 4500 },
    ]);
    await pay(visit.id, "payment", 2000);
    expect((await customer(visit.customerId, "front_desk")).unpaidVisits).toMatchObject([{ dueCents: 2500 }]);
    expect((await customer(visit.customerId, "groomer")).unpaidVisits).toBeNull();
    await pay(visit.id, "payment", 2500);
    expect((await customer(visit.customerId)).unpaidVisits).toEqual([]);
    // A visit that is still open is not a debt yet.
    const open = await book();
    await makeReady(open.id);
    expect((await customer(open.customerId)).unpaidVisits).toEqual([]);
  });
});

// ── The day's money ─────────────────────────────────────────────────────────

describe("the day's money", () => {
  const read = async (day: string, role: Role = "owner") => {
    const { path, params } = dayMoneyPath(day);
    return ok(await at(dayMoneyRoutes.GET, "GET", path, { ...as(role), params }), 200, dayMoneySchema);
  };
  const local = (day: string, time: string) => new Date(`${day}T${time}:00-04:00`).toISOString();

  it("adds up what came in and went back that day by way of paying", async () => {
    const day = "2026-04-07";
    const first = await completed();
    const second = await completed();
    const during = (time: string, extra: Record<string, unknown> = {}) => ({ receivedAt: local(day, time), ...extra });
    await pay(first.id, "payment", 4500, during("00:00"));
    await pay(first.id, "tip", 700, during("10:00", { tipForId: people.groomer.memberId }));
    await pay(second.id, "deposit", 2000, during("11:00", { method: "ath_movil" }));
    const wrong = await pay(second.id, "payment", 2500, during("12:00", { method: "card" }));
    await pay(second.id, "reversal", 2500, during("12:05", { method: "card", answersId: wrong.payment.id }));
    await pay(first.id, "refund", 1000, during("23:59"));
    // The next day at the location, though the day before in no time zone that matters here.
    await pay(second.id, "payment", 1000, { receivedAt: local("2026-04-08", "00:00") });
    const report = await read(day, "front_desk");
    expect(report).toEqual({
      locationId: salon.location,
      serviceDate: day,
      methods: expect.any(Array),
      paymentCents: 6500,
      tipCents: 700,
      refundCents: 1000,
      netCents: 6200,
    });
    expect([...report.methods].sort((a, b) => a.method.localeCompare(b.method))).toEqual([
      { method: "ath_movil", paymentCents: 2000, tipCents: 0, refundCents: 0, netCents: 2000 },
      { method: "cash", paymentCents: 4500, tipCents: 700, refundCents: 1000, netCents: 4200 },
    ]);
    expect(await read("2026-04-08")).toMatchObject({ paymentCents: 1000, netCents: 1000 });
  });

  it("is empty on a quiet day, and is not found for another salon's location", async () => {
    expect(await read("2025-01-06")).toMatchObject({ methods: [], netCents: 0 });
    const path = `/locations/${other.location}/days/2025-01-06/money`;
    await refusal(await at(dayMoneyRoutes.GET, "GET", path, { ...as("owner"), params: { locationId: other.location, serviceDate: "2025-01-06" } }), 404, "not_found");
  });
});

// ── Commission ──────────────────────────────────────────────────────────────

describe("the commission report", () => {
  const line = (report: z.infer<typeof commissionReportSchema>, memberId: string) => report.items.find((item) => item.groomer.id === memberId);

  it("adds up each groomer's completed work at the rate they had when the pet went home", async () => {
    const first = await completed();
    const second = await completed([bathLine(4333)]);
    const theirs = await completed([bathLine(5000)], salon.groomer);
    // Booked or half done is not completed work.
    const open = await book();
    await makeReady(open.id);
    // A raise afterwards does not rewrite what was already earned.
    await owner.query("UPDATE memberships SET commission_bps = 9000 WHERE id = $1", [people.groomer.memberId]);
    try {
      const report = await ok(await commission(first.day, open.day), 200, commissionReportSchema);
      expect(report).toMatchObject({ from: first.day, to: open.day });
      expect(line(report, people.groomer.memberId)).toEqual({
        groomer: { id: people.groomer.memberId, name: expect.any(String) },
        completedAppointments: 2,
        chargeCents: 8833,
        // 40% of $45.00 is $18.00. 40% of $43.33 is $17.332, which is $17.33.
        commissionCents: 1800 + 1733,
        tipCents: 0,
      });
      expect(line(report, salon.groomer)).toMatchObject({ completedAppointments: 1, chargeCents: 5000, commissionCents: 1250 });
      // The range is by service date, both ends included.
      const oneDay = await ok(await commission(second.day, second.day), 200, commissionReportSchema);
      expect(line(oneDay, people.groomer.memberId)).toMatchObject({ completedAppointments: 1, chargeCents: 4333, commissionCents: 1733 });
      expect(line(oneDay, salon.groomer)).toMatchObject({ completedAppointments: 0, chargeCents: 0, commissionCents: 0, tipCents: 0 });
      expect(theirs.day > second.day).toBe(true);
    } finally {
      await owner.query("UPDATE memberships SET commission_bps = 4000 WHERE id = $1", [people.groomer.memberId]);
    }
  });

  it("adds up a very large price at a full rate without failing", async () => {
    await owner.query("UPDATE memberships SET commission_bps = 10000 WHERE id = $1", [people.groomer.memberId]);
    await owner.query("UPDATE service_prices SET price_to_cents = 900000 WHERE business_id = $1", [salon.business]);
    try {
      const visit = await completed([bathLine(250_000)]);
      const report = await ok(await commission(visit.day, visit.day), 200, commissionReportSchema);
      expect(line(report, people.groomer.memberId)).toMatchObject({ chargeCents: 250_000, commissionCents: 250_000 });
      expect(await ok(await commission(visit.day, visit.day, as("groomer")), 200, commissionReportSchema)).toMatchObject({
        items: [{ commissionCents: 250_000 }],
      });
    } finally {
      await owner.query("UPDATE memberships SET commission_bps = 4000 WHERE id = $1", [people.groomer.memberId]);
      await owner.query("UPDATE service_prices SET price_to_cents = 5000 WHERE business_id = $1", [salon.business]);
    }
  });

  it("shows someone who is front desk and groomer their own line only", async () => {
    const visit = await completed();
    await owner.query("UPDATE memberships SET is_groomer = true WHERE id = $1", [people.front_desk.memberId]);
    try {
      const report = await ok(await commission(visit.day, visit.day, as("front_desk")), 200, commissionReportSchema);
      expect(report.items.map((item) => item.groomer.id)).toEqual([people.front_desk.memberId]);
      await refusal(await commission(visit.day, visit.day, as("front_desk"), people.groomer.memberId), 403, "forbidden");
    } finally {
      await owner.query("UPDATE memberships SET is_groomer = false WHERE id = $1", [people.front_desk.memberId]);
    }
  });

  it("counts the price before or after discounts, as the salon has set", async () => {
    const visit = await completed([bathLine(4500), { kind: "discount", amountCents: -500, labelEn: "Loyal customer", labelEs: "Cliente fiel", reason: "Tenth visit" }]);
    expect((await read(visit.id)).balance.chargeCents).toBe(4000);
    const after = await ok(await commission(visit.day, visit.day), 200, commissionReportSchema);
    expect(line(after, people.groomer.memberId)).toMatchObject({ chargeCents: 4000, commissionCents: 1600 });
    await owner.query("UPDATE businesses SET commission_after_discounts = false WHERE id = $1", [salon.business]);
    try {
      const before = await ok(await commission(visit.day, visit.day), 200, commissionReportSchema);
      expect(line(before, people.groomer.memberId)).toMatchObject({ chargeCents: 4000, commissionCents: 1800 });
    } finally {
      await owner.query("UPDATE businesses SET commission_after_discounts = true WHERE id = $1", [salon.business]);
    }
  });

  it("uses the price the customer accepted last, and pays nothing to a groomer without a rate", async () => {
    const booked = await book();
    await putOnDay(owner, booked.id);
    expect((await post(checkInRoutes.POST, booked.id, "/check-in", { occurredAt: ago(0) })).status).toBe(200);
    expect((await accept(booked.id, [bathLine(4000)])).status).toBe(201);
    expect((await accept(booked.id, [bathLine(5000)])).status).toBe(201);
    expect((await post(startRoutes.POST, booked.id, "/start", { occurredAt: ago(0) })).status).toBe(200);
    expect((await post(readyRoutes.POST, booked.id, "/ready", { occurredAt: ago(0), outcome: "complete", notifyCustomer: false })).status).toBe(200);
    expect((await pickUp(booked.id)).status).toBe(200);
    await putOnDay(owner, booked.id, booked.day);
    const report = await ok(await commission(booked.day, booked.day), 200, commissionReportSchema);
    expect(line(report, people.groomer.memberId)).toMatchObject({ completedAppointments: 1, chargeCents: 5000, commissionCents: 2000 });

    await owner.query("UPDATE memberships SET commission_bps = NULL WHERE id = $1", [salon.groomer]);
    try {
      const unpaid = await completed(undefined, salon.groomer);
      const theirs = await ok(await commission(unpaid.day, unpaid.day), 200, commissionReportSchema);
      expect(line(theirs, salon.groomer)).toMatchObject({ completedAppointments: 1, chargeCents: 4500, commissionCents: 0 });
    } finally {
      await owner.query("UPDATE memberships SET commission_bps = 2500 WHERE id = $1", [salon.groomer]);
    }
  });

  it("gives each tip to the person it names, and takes a reversed tip back", async () => {
    const visit = await completed();
    await pay(visit.id, "payment", 4500);
    await pay(visit.id, "tip", 700, { tipForId: people.groomer.memberId });
    const mistaken = await pay(visit.id, "tip", 300, { tipForId: people.groomer.memberId });
    await pay(visit.id, "tip", 200, { tipForId: people.front_desk.memberId });
    await pay(visit.id, "reversal", 300, { answersId: mistaken.payment.id, note: "Entered twice" });
    const report = await ok(await commission(visit.day, visit.day), 200, commissionReportSchema);
    expect(line(report, people.groomer.memberId)).toMatchObject({ completedAppointments: 1, commissionCents: 1800, tipCents: 700 });
    // Someone who does not groom still has a line when a tip names them.
    expect(line(report, people.front_desk.memberId)).toMatchObject({ completedAppointments: 0, chargeCents: 0, commissionCents: 0, tipCents: 200 });
  });

  it("shows a groomer their own line and nobody else's", async () => {
    const mine = await completed();
    const theirs = await completed([bathLine(5000)], salon.groomer);
    await pay(theirs.id, "tip", 900, { tipForId: salon.groomer });
    const report = await ok(await commission(mine.day, theirs.day, as("groomer")), 200, commissionReportSchema);
    expect(report.items).toEqual([
      { groomer: { id: people.groomer.memberId, name: expect.any(String) }, completedAppointments: 1, chargeCents: 4500, commissionCents: 1800, tipCents: 0 },
    ]);
    expect(await ok(await commission(mine.day, theirs.day, as("groomer"), people.groomer.memberId), 200, commissionReportSchema)).toEqual(report);
    await refusal(await commission(mine.day, theirs.day, as("groomer"), salon.groomer), 403, "forbidden");
    // With nothing in the range the line is still there, at zero.
    const quiet = await ok(await commission("2026-01-01", "2026-01-31", as("groomer")), 200, commissionReportSchema);
    expect(quiet.items).toEqual([
      { groomer: { id: people.groomer.memberId, name: expect.any(String) }, completedAppointments: 0, chargeCents: 0, commissionCents: 0, tipCents: 0 },
    ]);
  });

  it("lets the owner ask for one person, and lists everyone who grooms otherwise", async () => {
    const visit = await completed();
    const onlyOne = await ok(await commission(visit.day, visit.day, as("owner"), salon.groomer), 200, commissionReportSchema);
    expect(onlyOne.items).toEqual([
      { groomer: { id: salon.groomer, name: expect.any(String) }, completedAppointments: 0, chargeCents: 0, commissionCents: 0, tipCents: 0 },
    ]);
    const everyone = await ok(await commission(visit.day, visit.day), 200, commissionReportSchema);
    const { rows } = await owner.query(
      "SELECT id FROM memberships WHERE business_id = $1 AND is_groomer AND status <> 'removed' ORDER BY name, id",
      [salon.business],
    );
    expect(everyone.items.map((item) => item.groomer.id)).toEqual(rows.map((row) => row.id));
    // Someone removed with nothing in the range has no line. With work in it, they keep theirs.
    const leaver = randomUUID();
    await owner.query(
      `INSERT INTO memberships (business_id, id, invited_by, email, name, status, is_groomer)
       VALUES ($1, $2, $3, 'gone@operations.example', 'Aaron', 'removed', true)`,
      [salon.business, leaver, salon.owner],
    );
    expect((await ok(await commission(visit.day, visit.day), 200, commissionReportSchema)).items.map((item) => item.groomer.id)).not.toContain(leaver);
    await quietly("UPDATE appointments SET groomer_id = $2 WHERE id = $1", [visit.id, leaver]);
    const kept = await ok(await commission(visit.day, visit.day), 200, commissionReportSchema);
    expect(kept.items[0]).toMatchObject({ groomer: { id: leaver, name: "Aaron" }, completedAppointments: 1, chargeCents: 4500, commissionCents: 1800 });
    await field(await commission(visit.day, visit.day, as("owner"), randomUUID()), "memberId");
    await field(await commission(visit.day, visit.day, as("owner"), other.groomer), "memberId");
  });

  it("checks the dates", async () => {
    await field(await commission("2027-09-10", "2027-09-09"), "to");
    await field(await commission("2027-01-01", "2028-01-02"), "to", "too_long");
    await ok(await commission("2027-01-01", "2028-01-01"), 200, commissionReportSchema);
    await field(await commission("2027-02-30", "2027-03-01"), "from");
    await field(await at(commissionRoutes.GET, "GET", "/reports/commission?from=2027-09-01", as("owner")), "to", "required");
  });

  it("counts nothing of another salon", async () => {
    const visit = await completed();
    const theirs = await ok(
      await commission(visit.day, visit.day, { token: outsider.token, business: other.business }),
      200,
      commissionReportSchema,
    );
    expect(theirs.items.every((item) => item.completedAppointments === 0 && item.tipCents === 0)).toBe(true);
    expect(theirs.items.map((item) => item.groomer.id)).not.toContain(people.groomer.memberId);
  });
});
