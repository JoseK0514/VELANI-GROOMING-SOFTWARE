import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as closureRoutes from "@/app/api/v1/businesses/[businessId]/closure/route";
import {
  accountDeletionPreviewSchema,
  appointmentSchema,
  daySchema,
  memberListSchema,
  meSchema,
  salonClosedSchema,
  salonClosurePreviewSchema,
  sharedDeviceAuthorizedSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase } from "@/server/db/client";
import { type Account, api, enter, join, mailbox, unconfirm } from "./fixtures/app";
import { refusal } from "./fixtures/http";
import { describeRoles, type Person, type Role } from "./fixtures/roles";
import { putOnDay, type Salon, seedSalon } from "./fixtures/salon";

const box = mailbox();
const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const as = (person: { token: string }, method: string, path: string, body?: unknown, key: string | null = null) =>
  api(method, path, { token: person.token, key, ...(body !== undefined ? { body } : {}) });
const me = async (person: { token: string }) => meSchema.parse(await (await as(person, "GET", "/me")).json());
type Member = Account & { memberId: string };
const newSalon = (label = "leaving") => seedSalon(`${label}-${randomUUID().slice(0, 8)}`, "es");
const member = async (salon: Salon, roles: Parameters<typeof join>[3], name: string): Promise<Member> => {
  const account = await enter(box);
  return { ...account, memberId: await join(owner, account, salon.business, roles, name) };
};
/** Leaves these people as the only owners. The seeded owner has no way to sign in. */
const onlyOwners = (salon: Salon) =>
  owner.query("UPDATE memberships SET is_owner = false WHERE business_id = $1 AND id = $2", [salon.business, salon.owner]);
const today = async () => (await owner.query("SELECT (now() AT TIME ZONE 'America/Puerto_Rico')::date::text AS day")).rows[0].day as string;
const give = (salon: Salon, groomer: string) =>
  owner.query("UPDATE appointments SET groomer_id = $2 WHERE business_id = $1", [salon.business, groomer]);
const status = async (salon: Salon) =>
  (await owner.query("SELECT status, cancellation_reason FROM appointments WHERE id = $1", [salon.appointment])).rows[0];
const nameOf = async (salon: Salon) => (await owner.query("SELECT name FROM businesses WHERE id = $1", [salon.business])).rows[0].name as string;
const close = async (person: Account, salon: Salon, name?: string, key: string = randomUUID()) =>
  as(person, "POST", `/businesses/${salon.business}/closure`, { businessName: name ?? (await nameOf(salon)) }, key);
/** Every place in the database where a text appears. */
async function found(text: string): Promise<string[]> {
  const { rows: tables } = await owner.query(
    "SELECT table_schema || '.' || quote_ident(table_name) AS name FROM information_schema.tables WHERE table_schema IN ('public', 'sign_in') AND table_type = 'BASE TABLE'",
  );
  const places = [];
  for (const { name } of tables) {
    const { rowCount } = await owner.query(`SELECT 1 FROM ${name} t WHERE to_jsonb(t)::text ILIKE '%' || $1 || '%' LIMIT 1`, [text]);
    if (rowCount) places.push(name as string);
  }
  return places;
}

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.shared_device CASCADE');
});
beforeEach(async () => {
  box.mail.length = 0;
  await owner.query("TRUNCATE sign_in.throttle");
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

// ── Leaving a salon ─────────────────────────────────────────────────────────

describe("leaveSalon", () => {
  const leave = (person: Account, salon: Salon) => as(person, "POST", `/me/memberships/${salon.business}/leave`);

  it("takes the person out of that salon only, at once, with their PIN", async () => {
    const [salon, other] = [await newSalon(), await newSalon()];
    const ana = await member(salon, { groomer: true }, "Ana");
    await join(owner, ana, other.business, { groomer: true }, "Ana");
    await as(ana, "PUT", `/businesses/${salon.business}/my-pin`, { pin: "2580" });
    const left = meSchema.parse(await (await leave(ana, salon)).json());
    expect(left.memberships.map((one) => one.businessId)).toEqual([other.business]);
    await refusal(await as(ana, "GET", `/businesses/${salon.business}`), 403, "forbidden");
    expect((await as(ana, "GET", `/businesses/${other.business}`)).status).toBe(200);
    expect((await owner.query("SELECT 1 FROM sign_in.staff_pin WHERE member_id = $1", [ana.memberId])).rowCount).toBe(0);
    const { rows } = await owner.query("SELECT actor_id, action FROM audit_log WHERE entity_id = $1", [ana.memberId]);
    expect(rows).toEqual([{ actor_id: ana.memberId, action: "left" }]);
    // Again, after a lost answer.
    expect(meSchema.parse(await (await leave(ana, salon)).json())).toEqual(left);
    await refusal(await leave(ana, await newSalon()), 404, "not_found");
  });

  it("is refused to the last owner and allowed once there is another", async () => {
    const salon = await newSalon();
    await onlyOwners(salon);
    const rosa = await member(salon, { owner: true }, "Rosa");
    const ana = await member(salon, { groomer: true }, "Ana");
    await refusal(await leave(rosa, salon), 409, "only_owner");
    expect((await me(rosa)).memberships).toHaveLength(1);
    await owner.query("UPDATE memberships SET is_owner = true WHERE id = $1", [ana.memberId]);
    expect((await leave(rosa, salon)).status).toBe(200);
  });

  it("leaves the salon an owner when two leave at the same moment", async () => {
    for (let i = 0; i < 5; i++) {
      const salon = await newSalon();
      await onlyOwners(salon);
      const [a, b] = [await member(salon, { owner: true }, "A"), await member(salon, { owner: true }, "B")];
      const answers = await Promise.all([leave(a, salon), i % 2 ? as(b, "POST", "/me/deletion", undefined, randomUUID()) : leave(b, salon)]);
      expect(answers.map((answer) => answer.status).filter((code) => code === 409)).toHaveLength(1);
      const { rows } = await owner.query("SELECT 1 FROM memberships WHERE business_id = $1 AND is_owner AND status = 'active'", [salon.business]);
      expect(rows).toHaveLength(1);
    }
  });
});

describe("an appointment whose groomer left", () => {
  it("stays, and asks the office for another groomer on its day and on today", async () => {
    const salon = await newSalon();
    const desk = await member(salon, { frontDesk: true }, "Desk");
    const [ana, luis] = [await member(salon, { groomer: true }, "Ana"), await member(salon, { groomer: true }, "Luis")];
    await give(salon, ana.memberId);
    const later = (await owner.query("SELECT service_date::text AS day FROM appointments WHERE id = $1", [salon.appointment])).rows[0].day as string;
    const attention = async (person: Account, day: string) =>
      daySchema.parse(await (await as(person, "GET", `/businesses/${salon.business}/locations/${salon.location}/days/${day}`)).json()).attention.filter(
        (item) => item.kind === "groomer_left",
      );
    expect(await attention(desk, await today())).toEqual([]);

    expect((await as(ana, "POST", `/me/memberships/${salon.business}/leave`)).status).toBe(200);
    expect(await status(salon)).toMatchObject({ status: "scheduled" });
    for (const day of [await today(), later]) {
      expect(await attention(desk, day)).toEqual([
        {
          kind: "groomer_left",
          appointmentId: salon.appointment,
          messageId: null,
          changeId: null,
          appointment: expect.objectContaining({ serviceDate: later, groomer: { id: ana.memberId, name: "Ana" } }),
        },
      ]);
    }
    expect(await attention(luis, await today())).toEqual([]);

    // Luis takes it, and nothing is left to do.
    await owner.query("INSERT INTO staff_shifts (business_id, id, membership_id, location_id, weekday, starts_at, ends_at) VALUES ($1, $2, $3, $4, extract(dow FROM $5::date)::int, '00:00', '23:59')", [salon.business, randomUUID(), luis.memberId, salon.location, later]);
    await owner.query("INSERT INTO staff_services (business_id, membership_id, service_id) VALUES ($1, $2, $3)", [salon.business, luis.memberId, salon.bath]);
    const reassigned = await as(desk, "POST", `/businesses/${salon.business}/appointments/${salon.appointment}/reassign`, { groomerId: luis.memberId }, randomUUID());
    expect(appointmentSchema.parse(await reassigned.json()).groomer.id).toBe(luis.memberId);
    expect(await attention(desk, await today())).toEqual([]);
  });

  it("still keeps an owner from removing someone who has appointments", async () => {
    const salon = await newSalon();
    const [rosa, ana] = [await member(salon, { owner: true }, "Rosa"), await member(salon, { groomer: true }, "Ana")];
    await give(salon, ana.memberId);
    await refusal(await as(rosa, "POST", `/businesses/${salon.business}/members/${ana.memberId}/remove`, undefined, randomUUID()), 409, "member_has_appointments");
    await expect(owner.query("UPDATE memberships SET status = 'removed', removed_at = now() WHERE id = $1", [ana.memberId])).rejects.toThrow(/open appointments/);
  });
});

// ── Deleting the account ────────────────────────────────────────────────────

describe("deleteAccount", () => {
  const erase = (person: { token: string }, key: string = randomUUID()) => as(person, "POST", "/me/deletion", undefined, key);
  const preview = async (person: Account) => accountDeletionPreviewSchema.parse(await (await as(person, "GET", "/me/deletion")).json()).salons;

  it("shows what has to be settled first", async () => {
    const salon = await newSalon();
    await onlyOwners(salon);
    const rosa = await member(salon, { owner: true, groomer: true }, "Rosa");
    await give(salon, rosa.memberId);
    expect(await preview(rosa)).toEqual([
      {
        businessId: salon.business,
        businessName: await nameOf(salon),
        isOwner: true,
        isOnlyOwner: true,
        otherMembers: 1,
        openAppointments: 1,
        nextServiceDate: "2027-03-01",
      },
    ]);
    await refusal(await erase(rosa), 409, "only_owner");
    expect((await me(rosa)).memberships).toHaveLength(1);
    await member(salon, { owner: true }, "Second");
    expect(await preview(rosa)).toMatchObject([{ isOnlyOwner: false, otherMembers: 2 }]);
  });

  it("erases who the person is everywhere, and keeps the salon's record under the salon's own name", async () => {
    const salon = await newSalon();
    const rosa = await member(salon, { owner: true }, "Rosa");
    // Invited, accepted, renamed: the ways an email gets into the salon's records.
    const ana = await enter(box);
    const invitation = { id: randomUUID(), email: ana.email, name: "Ana del salón", isOwner: true, isFrontDesk: false, isGroomer: true };
    expect((await as(rosa, "POST", `/businesses/${salon.business}/members`, invitation, randomUUID())).status).toBe(201);
    expect((await as(ana, "POST", `/me/invitations/${salon.business}/accept`)).status).toBe(200);
    await as(ana, "PATCH", "/me", { version: (await me(ana)).version, name: "Nombre Privado" }, randomUUID());
    const waiting = { ...invitation, id: randomUUID(), email: `${randomUUID()}@waiting.example`, isOwner: false };
    expect((await as(ana, "POST", `/businesses/${salon.business}/members`, waiting, randomUUID())).status).toBe(201);
    await as(ana, "PUT", "/me/password", { newPassword: "caminata azul 42" });
    await as(ana, "POST", "/me/recovery-code");
    await as(ana, "PUT", `/businesses/${salon.business}/my-pin`, { pin: "2580" });
    await as(ana, "POST", "/me/identity-codes");
    await as(ana, "POST", "/me/email-codes", { email: `${randomUUID()}@next.example` });
    expect((await found(ana.email)).length).toBeGreaterThan(3);

    const key = randomUUID();
    expect((await erase(ana, key)).status).toBe(204);
    expect(await found(ana.email)).toEqual([]);
    expect(await found("Nombre Privado")).toEqual([]);
    for (const table of ["session", "account", "staff_pin"]) {
      const { rows } = await owner.query(`SELECT to_jsonb(t)::text AS row FROM sign_in.${table} t`);
      expect(rows.map((row) => row.row).join()).not.toContain(ana.me.id);
    }
    expect((await found(ana.me.id)).filter((place) => !place.includes("throttle"))).toEqual([]);

    const team = memberListSchema.parse(await (await as(rosa, "GET", `/businesses/${salon.business}/members`)).json()).items;
    expect(team.find((one) => one.id === invitation.id)).toMatchObject({ name: "Ana del salón", status: "removed", email: `deleted-${invitation.id}@pombop.invalid` });
    // The invitation she sent is still open, from an owner who is there.
    const { rows } = await owner.query("SELECT status, invited_by FROM memberships WHERE id = $1", [waiting.id]);
    expect(rows[0].status).toBe("invited");
    expect(rows[0].invited_by).not.toBe(invitation.id);

    // The answer was lost: the token is gone and the key still knows.
    expect((await erase(ana, key)).status).toBe(204);
    await refusal(await erase(ana), 401, "unauthorized");
    await refusal(await as(ana, "GET", "/me"), 401, "unauthorized");
  });

  it("makes a new person of someone who signs up again", async () => {
    const salon = await newSalon();
    const ana = await member(salon, { groomer: true }, "Ana");
    await as(ana, "PUT", "/me/password", { newPassword: "caminata azul 42" });
    expect((await erase(ana)).status).toBe(204);
    await refusal(await api("POST", "/auth/password-sessions", { key: null, body: { email: ana.email, password: "caminata azul 42" } }), 401, "invalid_credentials");
    const again = await enter(box, ana.email);
    expect(again.me).toMatchObject({ name: "", memberships: [], invitations: [], closedSalons: [] });
    expect(again.me.id).not.toBe(ana.me.id);
    await refusal(await as(again, "GET", `/businesses/${salon.business}`), 403, "forbidden");
  });

  it("does not stop one salon short when another still needs an owner", async () => {
    const [fine, stuck] = [await newSalon(), await newSalon()];
    await onlyOwners(stuck);
    const rosa = await enter(box);
    await join(owner, rosa, fine.business, { groomer: true }, "Rosa");
    await join(owner, rosa, stuck.business, { owner: true }, "Rosa");
    await refusal(await erase(rosa), 409, "only_owner");
    expect((await me(rosa)).memberships).toHaveLength(2);
    // Closing it settles it, in the same place.
    expect((await close(rosa, stuck)).status).toBe(200);
    expect(await preview(rosa)).toMatchObject([{ businessId: fine.business }]);
    expect((await erase(rosa)).status).toBe(204);
  });
});

// ── Closing a salon ─────────────────────────────────────────────────────────

describe("closeSalon", () => {
  let salon: Salon;
  let rosa: Member;
  beforeEach(async () => {
    salon = await newSalon("Peluquería Ñandú");
    await onlyOwners(salon);
    rosa = await member(salon, { owner: true }, "Rosa");
  });

  it("shows what it would end", async () => {
    const preview = salonClosurePreviewSchema.parse(await (await as(rosa, "GET", `/businesses/${salon.business}/closure`)).json());
    expect(preview).toEqual({ openAppointments: 1, nextServiceDate: "2027-03-01", balanceDueCents: 0, clients: 1, pets: 1, otherMembers: 1 });
  });

  it("shuts everyone out, cancels what was booked with its history, and tells no client", async () => {
    const ana = await member(salon, { groomer: true }, "Ana");
    await owner.query("UPDATE message_log SET status = 'queued' WHERE business_id = $1", [salon.business]);
    const device = sharedDeviceAuthorizedSchema.parse(
      await (await as(rosa, "POST", `/businesses/${salon.business}/shared-devices`, { id: randomUUID(), name: "Counter", device: { kind: "ipad", name: "iPad" } })).json(),
    );
    box.mail.length = 0;
    const key = randomUUID();
    const name = `  ${(await nameOf(salon)).toUpperCase()} `;
    const first = await close(rosa, salon, name, key);
    const closed = salonClosedSchema.parse(await first.json());
    expect((Date.parse(closed.erasedAfter) - Date.parse(closed.closedAt)) / 86_400_000).toBe(30);

    expect(await status(salon)).toEqual({ status: "cancelled", cancellation_reason: "El salón cerró" });
    const { rows: history } = await owner.query("SELECT to_status, actor_id FROM appointment_events WHERE appointment_id = $1 ORDER BY recorded_at DESC LIMIT 1", [salon.appointment]);
    expect(history).toEqual([{ to_status: "cancelled", actor_id: rosa.memberId }]);
    expect((await owner.query("SELECT status FROM message_log WHERE business_id = $1", [salon.business])).rows.map((row) => row.status)).toEqual(["cancelled"]);
    expect(box.mail).toEqual([]);

    for (const person of [rosa, ana]) {
      await refusal(await as(person, "GET", `/businesses/${salon.business}`), 403, "salon_closed");
      expect((await me(person)).memberships).toEqual([]);
    }
    await refusal(await as(ana, "PUT", `/businesses/${salon.business}/my-pin`, { pin: "2580" }), 403, "salon_closed");
    await refusal(await api("GET", "/shared-device", { headers: { "x-pombop-device": device.deviceToken } }), 401, "device_not_authorized");
    expect((await me(rosa)).closedSalons).toEqual([{ businessId: salon.business, businessName: await nameOf(salon), erasedAfter: closed.erasedAfter }]);
    expect((await me(ana)).closedSalons).toEqual([]);

    // Again with the same key, as after a lost answer. Even when the ten minutes are over.
    await unconfirm(owner, rosa.token);
    expect(salonClosedSchema.parse(await (await close(rosa, salon, name, key)).json())).toEqual(closed);
    await refusal(await close(rosa, salon), 403, "salon_closed");
  });

  it("needs the salon's own name", async () => {
    const refused = await refusal(await close(rosa, salon, "Otro salón"), 422, "validation_failed");
    expect(refused.fields).toEqual([{ path: "businessName", code: "invalid" }]);
    expect(await status(salon)).toMatchObject({ status: "scheduled" });
  });

  it("waits while a pet is in the salon", async () => {
    await putOnDay(owner, salon.appointment);
    const desk = await member(salon, { frontDesk: true }, "Desk");
    expect((await as(desk, "POST", `/businesses/${salon.business}/appointments/${salon.appointment}/check-in`, { occurredAt: new Date().toISOString() }, randomUUID())).status).toBe(200);
    const refused = await refusal(await close(rosa, salon), 409, "invalid_transition");
    expect(refused.data).toMatchObject({ currentStatus: "checked_in", changedBy: { name: "Desk" } });
    expect((await me(rosa)).memberships).toHaveLength(1);
  });

  it("does not pass a change that is on its way", async () => {
    const day = { id: randomUUID(), memberId: salon.groomer, firstDay: "2027-07-01", lastDay: "2027-07-01" };
    const [closing, booking] = await Promise.all([close(rosa, salon), as(rosa, "POST", `/businesses/${salon.business}/time-off`, day, randomUUID())]);
    expect(closing.status).toBe(200);
    const stored = (await owner.query("SELECT 1 FROM time_off WHERE id = $1", [day.id])).rowCount;
    expect([booking.status, stored]).toEqual(booking.status === 201 ? [201, 1] : [403, 0]);
  });

  it("can be undone by an owner for thirty days", async () => {
    const ana = await member(salon, { groomer: true }, "Ana");
    await close(rosa, salon);
    const reopen = (person: Account) => as(person, "POST", `/me/closed-salons/${salon.business}/reopen`);
    await refusal(await reopen(ana), 404, "not_found");
    const back = meSchema.parse(await (await reopen(rosa)).json());
    expect([back.memberships.map((one) => one.businessId), back.closedSalons]).toEqual([[salon.business], []]);
    expect((await me(ana)).memberships).toHaveLength(1);
    expect(await status(salon)).toMatchObject({ status: "cancelled" });
    expect((await reopen(rosa)).status).toBe(200);
    const { rows } = await owner.query("SELECT action FROM audit_log WHERE entity = 'business' AND business_id = $1 ORDER BY occurred_at", [salon.business]);
    expect(rows.map((row) => row.action)).toEqual(["closed", "reopened"]);

    await close(rosa, salon);
    await owner.query("UPDATE businesses SET closed_at = now() - interval '30 days' WHERE id = $1", [salon.business]);
    await refusal(await reopen(rosa), 404, "not_found");
    expect((await me(rosa)).closedSalons).toEqual([]);
  });

  it("never opens without an owner when the last one leaves at the same moment", async () => {
    for (let run = 0; run < 12; run++) {
      const [place, gone] = [await newSalon("both"), await enter(box)];
      await join(owner, gone, place.business, { owner: true }, "Rosa");
      await onlyOwners(place);
      await owner.query("UPDATE businesses SET closed_at = now() WHERE id = $1", [place.business]);
      const [left, opened] = await Promise.all([
        as(gone, "POST", `/me/memberships/${place.business}/leave`),
        as(gone, "POST", `/me/closed-salons/${place.business}/reopen`),
      ]);
      const { rows } = await owner.query(
        "SELECT closed_at IS NULL AS open, (SELECT count(*)::int FROM memberships WHERE business_id = b.id AND is_owner AND status = 'active') AS owners FROM businesses b WHERE id = $1",
        [place.business],
      );
      // Whoever came first: the salon stays closed, or the last owner stays.
      expect([left.status, opened.status, rows[0]]).toEqual(
        opened.status === 200 ? [409, 200, { open: true, owners: 1 }] : [200, 404, { open: false, owners: 0 }],
      );
    }
  });

  it("hides its invitations until it opens again", async () => {
    const guest = await enter(box);
    await as(rosa, "POST", `/businesses/${salon.business}/members`, { id: randomUUID(), email: guest.email, name: "Guest", isOwner: false, isFrontDesk: false, isGroomer: true }, randomUUID());
    expect((await me(guest)).invitations).toHaveLength(1);
    await close(rosa, salon);
    expect((await me(guest)).invitations).toEqual([]);
    await refusal(await as(guest, "POST", `/me/invitations/${salon.business}/accept`), 404, "not_found");
    await as(rosa, "POST", `/me/closed-salons/${salon.business}/reopen`);
    expect((await me(guest)).invitations).toHaveLength(1);
  });
});

describe("closeSalon by role", () => {
  let salon: Salon;
  let people: Record<Role, Person>;
  let stranger: Account;
  let outsider: Account;
  beforeAll(async () => {
    salon = await newSalon();
    const person = async (roles: Parameters<typeof join>[3]): Promise<Person> => {
      const { token, me: who, email, memberId } = await member(salon, roles, "Role");
      return { token, userId: who.id, email, memberId };
    };
    people = { owner: await person({ owner: true }), front_desk: await person({ frontDesk: true }), groomer: await person({ groomer: true }) };
    stranger = await enter(box);
    outsider = await member(await newSalon(), { owner: true }, "Outsider");
  });
  describeRoles(
    [
      {
        operationId: "closeSalon",
        handler: closureRoutes.POST,
        method: "POST",
        request: async () => ({ path: "/closure", body: { businessName: await nameOf(salon) } }),
      },
    ],
    () => ({ business: salon.business, people, stranger, outsider }),
  );
});
