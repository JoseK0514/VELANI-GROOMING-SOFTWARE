import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase, withBusiness, type Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { seedSalon, type Salon } from "./fixtures/salon";

/**
 * The appointment lifecycle, its two corrections, the history behind every
 * step, and what happens when several requests arrive at the same moment.
 * Everything here goes through the API's own restricted database role.
 */
type Status = (typeof s.appointmentStatus.enumValues)[number];
type Staff = { user: string; member: string };

const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
let a: Salon;
let boss: Staff;
let frontDesk: Staff;
let groomer: Staff;
let nextDay = 0;

const as = <T>(who: Staff, work: (tx: Transaction) => Promise<T>) =>
  withBusiness(a.business, work, who.user);

/** The database's own words for a refusal, whether it came mid-transaction or at commit. */
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => "accepted",
    (error) => String(error?.cause?.message ?? error?.message),
  );

/** A new pet with one scheduled appointment on a day no other test uses. */
async function book(): Promise<{ id: string; pet: string }> {
  const id = randomUUID();
  const pet = randomUUID();
  const day = new Date(Date.UTC(2028, 0, 1 + nextDay++));
  const at = (hour: number) => new Date(day.getTime() + hour * 3_600_000);
  await as(boss, async (tx) => {
    await tx.insert(s.pets).values({
      businessId: a.business,
      id: pet,
      customerId: a.customer,
      name: "Luna",
      species: "dog",
      size: "small",
    });
    await tx.insert(s.appointments).values({
      businessId: a.business,
      id,
      locationId: a.location,
      customerId: a.customer,
      petId: pet,
      groomerId: groomer.member,
      serviceDate: day.toISOString().slice(0, 10),
      dropOffFrom: at(12),
      dropOffTo: at(13),
      expectedPickupAt: at(17),
      quotedFromCents: 5000,
      quotedToCents: 6000,
      createdBy: boss.member,
    });
  });
  return { id, pet };
}

const release = {
  outcome: "complete" as const,
  releasedToName: "Marisol Vega",
  releasedAt: new Date("2028-01-01T17:00:00Z"),
};

/** Changes the status and writes its history entry in one transaction, as the API will. */
function move(
  appointment: string,
  from: Status,
  to: Status,
  options: { by?: Staff; reason?: string; entry?: boolean } = {},
) {
  const by = options.by ?? boss;
  return as(by, async (tx) => {
    await tx
      .update(s.appointments)
      .set({ status: to, ...(to === "completed" ? release : {}) })
      .where(eq(s.appointments.id, appointment));
    if (options.entry === false) return;
    await tx.insert(s.appointmentEvents).values({
      businessId: a.business,
      appointmentId: appointment,
      fromStatus: from,
      toStatus: to,
      actorId: by.member,
      occurredAt: new Date(),
      correctionReason: options.reason,
    });
  });
}

const path: Record<Status, Status[]> = {
  scheduled: [],
  checked_in: ["checked_in"],
  in_progress: ["checked_in", "in_progress"],
  ready: ["checked_in", "in_progress", "ready"],
  completed: ["checked_in", "in_progress", "ready", "completed"],
  cancelled: ["cancelled"],
  no_show: ["no_show"],
};

/** A fresh appointment brought to the given status by valid steps. */
async function appointmentIn(status: Status) {
  const booked = await book();
  let current: Status = "scheduled";
  for (const step of path[status]) {
    await move(booked.id, current, step);
    current = step;
  }
  return booked;
}

const statusOf = (appointment: string) =>
  as(boss, async (tx) => {
    const rows = await tx
      .select({ status: s.appointments.status })
      .from(s.appointments)
      .where(eq(s.appointments.id, appointment));
    return rows[0]?.status;
  });

const historyOf = (appointment: string) =>
  as(boss, (tx) =>
    tx
      .select()
      .from(s.appointmentEvents)
      .where(eq(s.appointmentEvents.appointmentId, appointment))
      .orderBy(s.appointmentEvents.recordedAt),
  );

async function addStaff(label: string, roles: Partial<typeof s.memberships.$inferInsert>): Promise<Staff> {
  const staff = { user: randomUUID(), member: randomUUID() };
  // Creating another person's account is not something a salon session can do,
  // so the test prepares it with the owner connection.
  await owner.query("insert into users (id, email, name) values ($1, $2, $3)", [
    staff.user,
    `${label}@lifecycle.example`,
    label,
  ]);
  await as(boss, (tx) =>
    tx.insert(s.memberships).values({
      businessId: a.business,
      id: staff.member,
      userId: staff.user,
      email: `${label}@lifecycle.example`,
      name: label,
      status: "active",
      ...roles,
    }),
  );
  return staff;
}

beforeAll(async () => {
  await owner.connect();
  await owner.query("TRUNCATE businesses, users CASCADE");
  a = await seedSalon("salon-a", "es");
  boss = { user: a.user, member: a.owner };
  frontDesk = await addStaff("front-desk", { isFrontDesk: true });
  groomer = await addStaff("groomer", { isGroomer: true });
});

afterAll(async () => {
  await owner.end();
  await closeDatabase();
});

describe("appointment lifecycle", () => {
  const statuses = s.appointmentStatus.enumValues;
  const allowed = new Set([
    "scheduled>checked_in",
    "scheduled>cancelled",
    "scheduled>no_show",
    "checked_in>in_progress",
    "checked_in>ready",
    "checked_in>scheduled",
    "in_progress>ready",
    "ready>completed",
    "ready>in_progress",
  ]);
  const corrections = new Set(["checked_in>scheduled", "ready>in_progress"]);
  const steps = statuses.flatMap((from) =>
    statuses.filter((to) => to !== from).map((to) => ({ from, to, ok: allowed.has(`${from}>${to}`) })),
  );

  it.each(steps.filter((step) => step.ok))("allows $from to $to", async ({ from, to }) => {
    const booked = await appointmentIn(from);
    const reason = corrections.has(`${from}>${to}`) ? "Tapped the wrong pet" : undefined;
    await move(booked.id, from, to, { reason });
    expect(await statusOf(booked.id)).toBe(to);
  });

  it.each(steps.filter((step) => !step.ok))("refuses $from to $to", async ({ from, to }) => {
    const booked = await appointmentIn(from);
    expect(await refusal(move(booked.id, from, to, { reason: "Trying anyway" }))).toMatch(
      /cannot change status|can only end completed|cannot move from/,
    );
    expect(await statusOf(booked.id)).toBe(from);
  });

  it("refuses to complete an appointment without its outcome and who took the pet", async () => {
    const booked = await appointmentIn("ready");
    const bare = as(boss, (tx) =>
      tx.update(s.appointments).set({ status: "completed" }).where(eq(s.appointments.id, booked.id)),
    );
    expect(await refusal(bare)).toMatch(/appointments_completed_has_release/);
  });
});

describe("every status change has its history", () => {
  it("refuses a status change that writes no history entry", async () => {
    const booked = await book();
    expect(await refusal(move(booked.id, "scheduled", "checked_in", { entry: false }))).toMatch(
      /without a history entry/,
    );
    expect(await statusOf(booked.id)).toBe("scheduled");
  });

  it("refuses a history entry that describes a different step", async () => {
    const booked = await book();
    const mismatched = as(boss, async (tx) => {
      await tx.update(s.appointments).set({ status: "checked_in" }).where(eq(s.appointments.id, booked.id));
      await tx.insert(s.appointmentEvents).values({
        businessId: a.business,
        appointmentId: booked.id,
        fromStatus: "scheduled",
        toStatus: "cancelled",
        actorId: boss.member,
        occurredAt: new Date(),
      });
    });
    expect(await refusal(mismatched)).toMatch(/without a history entry/);
  });

  it("records who made each step and when", async () => {
    const booked = await appointmentIn("in_progress");
    const history = await historyOf(booked.id);
    expect(history.map((entry) => `${entry.fromStatus}>${entry.toStatus}`)).toEqual([
      "scheduled>checked_in",
      "checked_in>in_progress",
    ]);
    for (const entry of history) {
      expect(entry.actorId).toBe(boss.member);
      expect(entry.occurredAt).toBeInstanceOf(Date);
      expect(entry.recordedAt).toBeInstanceOf(Date);
    }
  });

  it("refuses a history entry that names a different employee than the one signed in", async () => {
    const booked = await book();
    const forged = as(boss, async (tx) => {
      await tx.update(s.appointments).set({ status: "checked_in" }).where(eq(s.appointments.id, booked.id));
      await tx.insert(s.appointmentEvents).values({
        businessId: a.business,
        appointmentId: booked.id,
        fromStatus: "scheduled",
        toStatus: "checked_in",
        actorId: groomer.member,
        occurredAt: new Date(),
      });
    });
    expect(await refusal(forged)).toMatch(/must name the signed-in employee/);
    expect(await statusOf(booked.id)).toBe("scheduled");
  });

  it.each([
    ["price_acceptances", "recorded_by"],
    ["payments", "recorded_by"],
    ["agreement_signatures", "recorded_by"],
    ["consents", "recorded_by"],
    ["notes", "author_id"],
    ["photos", "taken_by"],
  ])("refuses a row of %s that names a different employee", async (name, column) => {
    const table = sql.identifier(name);
    const forged = as(boss, (tx) =>
      tx.execute(
        sql`insert into ${table}
            select (jsonb_populate_record(null::${table},
                     to_jsonb(t) || jsonb_build_object('id', gen_random_uuid(), ${column}::text, ${groomer.member}::text)
                       -- A stored file belongs to one row, so the copy names a file of its own.
                       || case when to_jsonb(t) ->> 'file_key' is null then '{}'::jsonb
                               else jsonb_build_object('file_key', gen_random_uuid()::text) end)).*
              from ${table} t limit 1`,
      ),
    );
    expect(await refusal(forged)).toMatch(/must name the signed-in employee/);
  });

  it("refuses history written by a member who was removed", async () => {
    const leaver = await addStaff("leaver", { isFrontDesk: true });
    const booked = await book();
    await as(boss, (tx) =>
      tx.update(s.memberships).set({ status: "removed" }).where(eq(s.memberships.id, leaver.member)),
    );
    expect(await refusal(move(booked.id, "scheduled", "checked_in", { by: leaver }))).toMatch(
      /must name the signed-in employee/,
    );
  });
});

describe("status corrections", () => {
  it("lets the owner undo an accidental check-in, with a reason, and keeps the original entry", async () => {
    const booked = await appointmentIn("checked_in");
    await move(booked.id, "checked_in", "scheduled", { reason: "Checked in the wrong Luna" });

    expect(await statusOf(booked.id)).toBe("scheduled");
    const history = await historyOf(booked.id);
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ fromStatus: "scheduled", toStatus: "checked_in", correctionReason: null });
    expect(history[1]).toMatchObject({
      fromStatus: "checked_in",
      toStatus: "scheduled",
      actorId: boss.member,
      correctionReason: "Checked in the wrong Luna",
    });
    expect(history[1]?.recordedAt).toBeInstanceOf(Date);
  });

  it("lets front desk make a correction", async () => {
    const booked = await appointmentIn("checked_in");
    await move(booked.id, "checked_in", "scheduled", { by: frontDesk, reason: "Wrong pet" });
    expect(await statusOf(booked.id)).toBe("scheduled");
  });

  it.each([
    ["checked_in", "scheduled"],
    ["ready", "in_progress"],
  ] as const)("refuses a groomer who corrects %s to %s", async (from, to) => {
    const booked = await appointmentIn(from);
    expect(await refusal(move(booked.id, from, to, { by: groomer, reason: "My mistake" }))).toMatch(
      /only an owner or front desk can correct a status/,
    );
    expect(await statusOf(booked.id)).toBe(from);
  });

  it("lets a groomer make the ordinary forward steps", async () => {
    const booked = await book();
    await move(booked.id, "scheduled", "checked_in", { by: groomer });
    await move(booked.id, "checked_in", "in_progress", { by: groomer });
    await move(booked.id, "in_progress", "ready", { by: groomer });
    expect(await statusOf(booked.id)).toBe("ready");
  });

  it.each([undefined, "", "   "])("refuses a correction whose reason is %j", async (reason) => {
    const booked = await appointmentIn("checked_in");
    expect(await refusal(move(booked.id, "checked_in", "scheduled", { reason }))).toMatch(
      /appointment_events_correction/,
    );
    expect(await statusOf(booked.id)).toBe("checked_in");
  });

  it("refuses a correction reason on an ordinary forward step", async () => {
    const booked = await book();
    expect(await refusal(move(booked.id, "scheduled", "checked_in", { reason: "Not a correction" }))).toMatch(
      /appointment_events_correction/,
    );
  });

  it("refuses to undo a check-in once a price has been accepted", async () => {
    const booked = await appointmentIn("checked_in");
    await as(boss, (tx) =>
      tx.insert(s.priceAcceptances).values({
        businessId: a.business,
        appointmentId: booked.id,
        quotedFromCents: 5000,
        quotedToCents: 6000,
        subtotalCents: 5500,
        totalCents: 5500,
        acceptedByName: "Marisol Vega",
        method: "in_person",
        acceptedAt: new Date(),
        recordedBy: boss.member,
      }),
    );
    expect(await refusal(move(booked.id, "checked_in", "scheduled", { reason: "Wrong pet" }))).toMatch(
      /has an accepted price/,
    );
    expect(await statusOf(booked.id)).toBe("checked_in");
  });

  it("refuses to undo a check-in once grooming has begun", async () => {
    const booked = await appointmentIn("in_progress");
    expect(await refusal(move(booked.id, "in_progress", "scheduled", { reason: "Wrong pet" }))).toMatch(
      /can only end completed/,
    );
  });

  it("returns a ready pet to grooming, then on to ready and completed", async () => {
    const booked = await appointmentIn("ready");
    await move(booked.id, "ready", "in_progress", { reason: "Owner asked for a shorter cut" });
    await move(booked.id, "in_progress", "ready");
    await move(booked.id, "ready", "completed");

    const history = await historyOf(booked.id);
    expect(history.map((entry) => entry.toStatus)).toEqual([
      "checked_in",
      "in_progress",
      "ready",
      "in_progress",
      "ready",
      "completed",
    ]);
    expect(history[3]?.correctionReason).toBe("Owner asked for a shorter cut");
  });

  it("cannot reopen a completed appointment, even with a reason", async () => {
    const booked = await appointmentIn("completed");
    expect(await refusal(move(booked.id, "completed", "ready", { reason: "Forgot nails" }))).toMatch(
      /cannot change status/,
    );
  });

  it("cannot change or remove a correction afterwards", async () => {
    const denied = /permission denied/;
    expect(await refusal(as(boss, (tx) => tx.execute(sql`update appointment_events set correction_reason = null`)))).toMatch(denied);
    expect(await refusal(as(boss, (tx) => tx.execute(sql`delete from appointment_events`)))).toMatch(denied);
  });
});

describe("messages after a correction", () => {
  const message = (appointment: string, event: "ready" | "ready_withdrawn" | "booking", entry?: string) => ({
    businessId: a.business,
    customerId: a.customer,
    contactId: a.contact,
    appointmentId: appointment,
    appointmentEventId: entry,
    event,
    channel: "whatsapp" as const,
    language: "es" as const,
  });
  const entryId = async (appointment: string, index: number) => (await historyOf(appointment))[index]?.id;
  const send = (values: ReturnType<typeof message>) => as(boss, (tx) => tx.insert(s.messageLog).values(values));

  it("refuses a ready message that names no status change", async () => {
    const booked = await appointmentIn("ready");
    expect(await refusal(send(message(booked.id, "ready")))).toMatch(/message_log_ready_names_its_event/);
  });

  it("sends one ready message per time the pet became ready, never two", async () => {
    const booked = await appointmentIn("ready");
    const firstReady = await entryId(booked.id, 2);
    await send(message(booked.id, "ready", firstReady));
    expect(await refusal(send(message(booked.id, "ready", firstReady)))).toMatch(
      /message_log_once_per_status_change_key/,
    );

    // The pet goes back to grooming. The customer was already told it was ready.
    await move(booked.id, "ready", "in_progress", { reason: "Missed a mat" });
    const correction = await entryId(booked.id, 3);
    const told = await as(boss, (tx) =>
      tx
        .select({ status: s.messageLog.status })
        .from(s.messageLog)
        .where(and(eq(s.messageLog.appointmentId, booked.id), eq(s.messageLog.event, "ready"))),
    );
    expect(told).toHaveLength(1);
    await send(message(booked.id, "ready_withdrawn", correction));
    expect(await refusal(send(message(booked.id, "ready_withdrawn", correction)))).toMatch(
      /message_log_once_per_status_change_key/,
    );

    // Ready again: one new message is allowed, and only one.
    await move(booked.id, "in_progress", "ready");
    const secondReady = await entryId(booked.id, 4);
    await send(message(booked.id, "ready", secondReady));
    expect(await refusal(send(message(booked.id, "ready", secondReady)))).toMatch(
      /message_log_once_per_status_change_key/,
    );
  });

  it("cancels a ready message that was queued and never sent", async () => {
    const booked = await appointmentIn("ready");
    const ready = await entryId(booked.id, 2);
    await send(message(booked.id, "ready", ready));
    await move(booked.id, "ready", "in_progress", { reason: "Not dry yet" });
    await as(boss, (tx) =>
      tx
        .update(s.messageLog)
        .set({ status: "cancelled" })
        .where(and(eq(s.messageLog.appointmentEventId, ready ?? ""), eq(s.messageLog.status, "queued"))),
    );
    const rows = await as(boss, (tx) =>
      tx.select({ status: s.messageLog.status }).from(s.messageLog).where(eq(s.messageLog.appointmentId, booked.id)),
    );
    expect(rows).toEqual([{ status: "cancelled" }]);
  });

  it("still sends every other message at most once per appointment", async () => {
    const booked = await book();
    await send(message(booked.id, "booking"));
    expect(await refusal(send(message(booked.id, "booking")))).toMatch(/message_log_once_key/);
  });
});

describe("messages after an appointment is moved", () => {
  /** The stored request that moved the appointment, as the API keeps one for every change. */
  async function moved(): Promise<string> {
    const change = randomUUID();
    await as(boss, (tx) =>
      tx.insert(s.clientChanges).values({
        businessId: a.business,
        id: change,
        membershipId: boss.member,
        operation: "rescheduleAppointment",
        outcome: "applied",
      }),
    );
    return change;
  }
  const send = (appointment: string, event: "reschedule" | "booking", change?: string) =>
    as(boss, (tx) =>
      tx.insert(s.messageLog).values({
        businessId: a.business,
        customerId: a.customer,
        contactId: a.contact,
        appointmentId: appointment,
        clientChangeId: change,
        event,
        channel: "whatsapp",
        language: "es",
      }),
    );

  it("refuses a reschedule message that names no move", async () => {
    const booked = await book();
    expect(await refusal(send(booked.id, "reschedule"))).toMatch(/message_log_reschedule_names_its_change/);
  });

  it("refuses any other message that names a move", async () => {
    const booked = await book();
    expect(await refusal(send(booked.id, "booking", await moved()))).toMatch(
      /message_log_reschedule_names_its_change/,
    );
  });

  it("sends one message for each move, never two for the same move", async () => {
    const booked = await book();
    const first = await moved();
    await send(booked.id, "reschedule", first);
    expect(await refusal(send(booked.id, "reschedule", first))).toMatch(/message_log_once_per_move_key/);

    // Moved a second time: the customer hears about this move too.
    const second = await moved();
    await send(booked.id, "reschedule", second);
    const sent = await as(boss, (tx) =>
      tx
        .select({ change: s.messageLog.clientChangeId })
        .from(s.messageLog)
        .where(and(eq(s.messageLog.appointmentId, booked.id), eq(s.messageLog.event, "reschedule"))),
    );
    expect(sent.map((row) => row.change).sort()).toEqual([first, second].sort());
  });
});

describe("removing staff", () => {
  const remove = (who: Staff) =>
    as(boss, (tx) => tx.update(s.memberships).set({ status: "removed" }).where(eq(s.memberships.id, who.member)));
  const change = (appointment: string, values: Partial<typeof s.appointments.$inferInsert>) =>
    as(boss, (tx) => tx.update(s.appointments).set(values).where(eq(s.appointments.id, appointment)));
  const statusOfMember = (who: Staff) =>
    as(boss, async (tx) => {
      const rows = await tx.select({ status: s.memberships.status }).from(s.memberships).where(eq(s.memberships.id, who.member));
      return rows[0]?.status;
    });

  it("refuses while the groomer still has an appointment ahead, and allows it once reassigned", async () => {
    const leaver = await addStaff("leaving-groomer", { isGroomer: true });
    const booked = await book();
    await change(booked.id, { groomerId: leaver.member });
    expect(await refusal(remove(leaver))).toMatch(/has 1 open appointments and cannot be removed/);
    expect(await statusOfMember(leaver)).toBe("active");

    await change(booked.id, { groomerId: groomer.member });
    await remove(leaver);
    expect(await statusOfMember(leaver)).toBe("removed");
  });

  it("counts appointments where the person is the bather", async () => {
    const leaver = await addStaff("leaving-bather", { isGroomer: true });
    const booked = await book();
    await change(booked.id, { batherId: leaver.member });
    expect(await refusal(remove(leaver))).toMatch(/has 1 open appointments and cannot be removed/);
  });

  it("counts a pet that is in the salon today", async () => {
    const leaver = await addStaff("leaving-mid-groom", { isGroomer: true });
    const booked = await appointmentIn("in_progress");
    await change(booked.id, { groomerId: leaver.member });
    expect(await refusal(remove(leaver))).toMatch(/has 1 open appointments and cannot be removed/);
  });

  it("ignores appointments that are cancelled or in the past", async () => {
    const leaver = await addStaff("leaving-clear", { isGroomer: true });
    const cancelled = await appointmentIn("cancelled");
    await change(cancelled.id, { groomerId: leaver.member });
    const old = await book();
    await change(old.id, { groomerId: leaver.member, serviceDate: "2020-03-02" });
    await remove(leaver);
    expect(await statusOfMember(leaver)).toBe("removed");
  });
});

describe("requests that arrive at the same moment", () => {
  const settle = async (work: Promise<unknown>[]) => {
    const results = await Promise.allSettled(work);
    return results.filter((result) => result.status === "fulfilled").length;
  };

  it("books a pet once when ten overlapping bookings arrive together", async () => {
    const booked = await book();
    const [first] = await as(boss, (tx) =>
      tx.select().from(s.appointments).where(eq(s.appointments.id, booked.id)),
    );
    if (!first) throw new Error("appointment not found");
    await move(booked.id, "scheduled", "cancelled");

    const attempts = Array.from({ length: 10 }, () =>
      as(boss, (tx) =>
        tx.insert(s.appointments).values({ ...first, id: randomUUID(), status: "scheduled", version: 1 }),
      ),
    );
    expect(await settle(attempts)).toBe(1);
  });

  it("stores a change once when the same change is sent ten times together", async () => {
    const change = randomUUID();
    const attempts = Array.from({ length: 10 }, () =>
      as(boss, (tx) =>
        tx.insert(s.clientChanges).values({
          businessId: a.business,
          id: change,
          membershipId: boss.member,
          operation: "appointment.check_in",
          outcome: "applied",
        }),
      ),
    );
    expect(await settle(attempts)).toBe(1);
    const stored = await as(boss, (tx) => tx.select().from(s.clientChanges).where(eq(s.clientChanges.id, change)));
    expect(stored).toHaveLength(1);
  });

  it("applies one edit when two people edit the same version together", async () => {
    const booked = await book();
    const edit = (breed: string) =>
      as(boss, async (tx) => {
        const result = await tx
          .update(s.pets)
          .set({ breed })
          .where(and(eq(s.pets.id, booked.pet), eq(s.pets.version, 1)));
        return result.rowCount;
      });
    const applied = await Promise.all([edit("Poodle"), edit("Maltese"), edit("Yorkie"), edit("Shih Tzu")]);
    expect(applied.filter((count) => count === 1)).toHaveLength(1);
    expect(applied.filter((count) => count === 0)).toHaveLength(3);
  });

  it("checks a pet in once when two phones tap at the same moment", async () => {
    const booked = await book();
    const tap = (by: Staff) =>
      as(by, async (tx) => {
        const result = await tx
          .update(s.appointments)
          .set({ status: "checked_in" })
          .where(and(eq(s.appointments.id, booked.id), eq(s.appointments.status, "scheduled")));
        if (result.rowCount !== 1) throw new Error("already checked in");
        await tx.insert(s.appointmentEvents).values({
          businessId: a.business,
          appointmentId: booked.id,
          fromStatus: "scheduled",
          toStatus: "checked_in",
          actorId: by.member,
          occurredAt: new Date(),
        });
      });
    expect(await settle([tap(boss), tap(frontDesk), tap(groomer)])).toBe(1);
    expect(await historyOf(booked.id)).toHaveLength(1);
  });
});
