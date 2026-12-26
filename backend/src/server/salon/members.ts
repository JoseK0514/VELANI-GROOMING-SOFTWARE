import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  inviteMemberBodySchema,
  type Language,
  type MemberHasAppointmentsData,
  type memberSchema,
  type memberSummarySchema,
  replaceMemberServicesBodySchema,
  replaceMemberShiftsBodySchema,
  updateMemberBodySchema,
} from "@/contract/schemas";
import { requireSender, sendInvitationEmail } from "@/server/auth/mailer";
import { removePinOf } from "@/server/auth/shared-devices";
import { requireIdentity } from "@/server/auth/sessions";
import { count, limits } from "@/server/auth/throttle";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { openAppointments } from "./closing";
import { clock, difference, invalid, notFound, salonRoute, taken } from "./scope";

type Member = z.infer<typeof memberSchema>;
type MemberSummary = z.infer<typeof memberSummarySchema>;
type Row = typeof s.memberships.$inferSelect;

const fields = [
  "name",
  "isOwner",
  "isFrontDesk",
  "isGroomer",
  "maxPetsPerDay",
  "maxPetsAtOnce",
  "commissionBps",
] as const;

const summary = (row: Row): MemberSummary => ({
  id: row.id,
  name: row.name,
  status: row.status,
  isOwner: row.isOwner,
  isFrontDesk: row.isFrontDesk,
  isGroomer: row.isGroomer,
});

/** Members as the contract shows them in full, each with their shifts and services. */
async function shown(tx: Transaction, businessId: string, rows: Row[]): Promise<Member[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const shifts = await tx
    .select()
    .from(s.staffShifts)
    .where(and(eq(s.staffShifts.businessId, businessId), inArray(s.staffShifts.membershipId, ids)))
    .orderBy(asc(s.staffShifts.weekday), asc(s.staffShifts.startsAt), asc(s.staffShifts.id));
  const services = await tx
    .select()
    .from(s.staffServices)
    .where(and(eq(s.staffServices.businessId, businessId), inArray(s.staffServices.membershipId, ids)))
    .orderBy(asc(s.staffServices.serviceId));
  return rows.map((row) => ({
    ...summary(row),
    email: row.email,
    maxPetsPerDay: row.maxPetsPerDay,
    maxPetsAtOnce: row.maxPetsAtOnce,
    commissionBps: row.commissionBps,
    invitationSentAt: row.invitationSentAt?.toISOString() ?? null,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    removedAt: row.removedAt?.toISOString() ?? null,
    version: row.version,
    shifts: shifts
      .filter((shift) => shift.membershipId === row.id)
      .map((shift) => ({
        id: shift.id,
        locationId: shift.locationId,
        weekday: shift.weekday,
        startsAt: clock(shift.startsAt),
        endsAt: clock(shift.endsAt),
      })),
    serviceIds: services.filter((link) => link.membershipId === row.id).map((link) => link.serviceId),
  }));
}

const one = (businessId: string, id: string) =>
  and(eq(s.memberships.businessId, businessId), eq(s.memberships.id, id));

/** Holds a member's row for the rest of the transaction. */
async function held(tx: Transaction, businessId: string, id: string): Promise<Row> {
  const [row] = await tx.select().from(s.memberships).where(one(businessId, id)).for("no key update");
  if (!row) throw notFound();
  return row;
}

/** A member who can still be changed: anyone not removed. */
async function heldForChange(tx: Transaction, businessId: string, id: string): Promise<Row> {
  const row = await held(tx, businessId, id);
  if (row.status === "removed") throw invalid("memberId", "removed");
  return row;
}

/** A member who can still be changed, for someone who saw them as they are now. */
async function heldAt(tx: Transaction, businessId: string, id: string, version: number): Promise<Row> {
  const row = await heldForChange(tx, businessId, id);
  if (row.version !== version) throw new Refusal(409, "version_conflict");
  return row;
}

/** Raises the member's version, because their shifts or services changed. The database does the counting. */
async function touched(tx: Transaction, businessId: string, id: string): Promise<Row> {
  const [row] = await tx.update(s.memberships).set({ updatedAt: sql`now()` }).where(one(businessId, id)).returning();
  return row!;
}

/**
 * Makes changes to who owns the salon wait for one another, so that two
 * owners cannot both step down at the same moment and leave none.
 */
async function oneAtATime(tx: Transaction, businessId: string): Promise<void> {
  await tx.select({ id: s.businesses.id }).from(s.businesses).where(eq(s.businesses.id, businessId)).for("no key update");
}

/** Refuses a change that would leave the salon without an active owner. Call `oneAtATime` first. */
async function keepAnOwner(tx: Transaction, businessId: string, leaving: Row, path: string): Promise<void> {
  if (!(leaving.isOwner && leaving.status === "active")) return;
  const others = await tx
    .select({ id: s.memberships.id })
    .from(s.memberships)
    .where(
      and(
        eq(s.memberships.businessId, businessId),
        eq(s.memberships.isOwner, true),
        eq(s.memberships.status, "active"),
        ne(s.memberships.id, leaving.id),
      ),
    );
  if (others.length === 0) throw invalid(path, "last_owner");
}

export const listMembers = salonRoute("listMembers", {}, async ({ tx, businessId, caller }) => {
  const rows = await tx
    .select()
    .from(s.memberships)
    .where(eq(s.memberships.businessId, businessId))
    .orderBy(asc(s.memberships.name), asc(s.memberships.id));
  // A groomer sees who their coworkers are, and the details of no one but themselves.
  const full = await shown(tx, businessId, caller.isOffice ? rows : rows.filter((row) => row.id === caller.id));
  const byId = new Map(full.map((member) => [member.id, member]));
  return { items: rows.map((row) => byId.get(row.id) ?? summary(row)) };
});

export const getMember = salonRoute("getMember", { ids: ["memberId"] }, async ({ tx, businessId, caller, ids }) => {
  if (!caller.isOffice && ids.memberId !== caller.id) throw new Refusal(403, "forbidden");
  const [row] = await tx.select().from(s.memberships).where(one(businessId, ids.memberId));
  if (!row) throw notFound();
  return (await shown(tx, businessId, [row]))[0];
});

export const inviteMember = salonRoute(
  "inviteMember",
  { body: inviteMemberBodySchema },
  async ({ tx, businessId, person, caller, body, audit }) => {
    if (!(body.isOwner || body.isFrontDesk || body.isGroomer)) throw invalid("roles", "required");
    if (body.isOwner) requireIdentity(person.session);
    const email = body.email.toLowerCase();
    const [sameId] = await tx.select({ id: s.memberships.id }).from(s.memberships).where(one(businessId, body.id));
    if (sameId) throw taken("id");
    const [sameEmail] = await tx
      .select({ id: s.memberships.id })
      .from(s.memberships)
      .where(
        and(
          eq(s.memberships.businessId, businessId),
          sql`lower(${s.memberships.email}) = ${email}`,
          ne(s.memberships.status, "removed"),
        ),
      );
    if (sameEmail) throw taken("email");
    const [row] = await tx
      .insert(s.memberships)
      .values({
        businessId,
        id: body.id,
        email,
        name: body.name,
        status: "invited",
        invitedBy: caller.id,
        isOwner: body.isOwner,
        isFrontDesk: body.isFrontDesk,
        isGroomer: body.isGroomer,
        maxPetsPerDay: body.maxPetsPerDay ?? null,
        maxPetsAtOnce: body.maxPetsAtOnce ?? null,
        commissionBps: body.commissionBps ?? null,
      })
      .returning();
    await audit({
      action: "invited",
      entity: "member",
      entityId: body.id,
      changes: { isOwner: body.isOwner, isFrontDesk: body.isFrontDesk, isGroomer: body.isGroomer },
    });
    return (await shown(tx, businessId, [row!]))[0];
  },
);

/**
 * Emails an invitation. It is apart from `inviteMember` so that an invitation
 * never depends on the mail service, and so that sending can be tried again.
 */
export const sendInvitation = salonRoute(
  "sendInvitation",
  { ids: ["memberId"] },
  async ({ tx, businessId, person, caller, ids, audit }) => {
    const [member] = await tx.select().from(s.memberships).where(one(businessId, ids.memberId));
    if (!member) throw notFound();
    if (member.status !== "invited") throw invalid("memberId", member.status === "removed" ? "removed" : "joined");
    if (member.isOwner) requireIdentity(person.session);
    requireSender();
    // The caller's own row is the only one this can read. Its email is the one they proved by signing in.
    const [sender] = await tx.select({ id: s.users.id, email: s.users.email }).from(s.users);
    const [salon] = await tx.select({ name: s.businesses.name }).from(s.businesses).where(eq(s.businesses.id, businessId));
    const [named] = await tx.select({ name: s.memberships.name }).from(s.memberships).where(one(businessId, caller.id));
    const { rows } = await tx.execute<{ language: Language | null }>(sql`select invited_language(${member.id}) as language`);
    await count("invitation:sender", sender!.id, limits.invitationsPerSender);
    await count("invitation:email", member.email, limits.invitationsPerEmail);
    // No row is held while the mail service answers.
    await sendInvitationEmail(member.email, {
      salon: salon!.name,
      owner: { name: named!.name, email: sender!.email },
      language: rows[0]?.language ?? null,
    });
    const [after] = await tx
      .update(s.memberships)
      // The app names the same owner as the email.
      .set({ invitationSentAt: sql`now()`, invitedBy: caller.id })
      .where(and(one(businessId, member.id), eq(s.memberships.status, "invited")))
      .returning();
    await audit({ action: "invitation_sent", entity: "member", entityId: member.id });
    if (after) return (await shown(tx, businessId, [after]))[0];
    // They answered the invitation while the email was on its way.
    return (await shown(tx, businessId, await tx.select().from(s.memberships).where(one(businessId, member.id))))[0];
  },
);

export const updateMember = salonRoute(
  "updateMember",
  { ids: ["memberId"], body: updateMemberBodySchema },
  async ({ tx, businessId, person, ids, body, audit }) => {
    const { version, ...changes } = body;
    await oneAtATime(tx, businessId);
    const before = await heldAt(tx, businessId, ids.memberId, version);
    const wanted = { ...before, ...changes };
    if (wanted.isOwner !== before.isOwner) requireIdentity(person.session);
    if (!(wanted.isOwner || wanted.isFrontDesk || wanted.isGroomer)) throw invalid("roles", "required");
    if (!wanted.isOwner) await keepAnOwner(tx, businessId, before, "isOwner");
    const changed = difference(before, wanted, fields);
    if (Object.keys(changed).length === 0) return (await shown(tx, businessId, [before]))[0];
    const [after] = await tx.update(s.memberships).set(changes).where(one(businessId, ids.memberId)).returning();
    await audit({ action: "updated", entity: "member", entityId: ids.memberId, changes: changed });
    return (await shown(tx, businessId, [after!]))[0];
  },
);

export const removeMember = salonRoute(
  "removeMember",
  { ids: ["memberId"] },
  async ({ tx, businessId, person, ids, audit }) => {
    await oneAtATime(tx, businessId);
    const before = await held(tx, businessId, ids.memberId);
    if (before.status === "removed") return (await shown(tx, businessId, [before]))[0];
    if (before.isOwner) requireIdentity(person.session);
    await keepAnOwner(tx, businessId, before, "memberId");

    // The same count the database makes before it lets a member go, read here
    // so that the answer can say how many appointments and from which day.
    const open = await openAppointments(tx, businessId, before.id);
    if (open.openAppointments > 0 && open.nextServiceDate) {
      const data: MemberHasAppointmentsData = { openAppointments: open.openAppointments, nextServiceDate: open.nextServiceDate };
      throw new Refusal(409, "member_has_appointments", { data });
    }

    const [after] = await tx
      .update(s.memberships)
      .set({ status: "removed", removedAt: sql`now()` })
      .where(one(businessId, ids.memberId))
      .returning();
    await audit({
      action: "removed",
      entity: "member",
      entityId: ids.memberId,
      changes: { status: { from: before.status, to: "removed" } },
    });
    await removePinOf(businessId, ids.memberId);
    return (await shown(tx, businessId, [after!]))[0];
  },
);

export const replaceMemberShifts = salonRoute(
  "replaceMemberShifts",
  { ids: ["memberId"], body: replaceMemberShiftsBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const member = await heldAt(tx, businessId, ids.memberId, body.version);
    const seen = new Set<string>();
    body.shifts.forEach((shift, index) => {
      if (shift.endsAt <= shift.startsAt) throw invalid(`shifts.${index}.endsAt`);
      if (seen.has(shift.id)) throw taken(`shifts.${index}.id`);
      seen.add(shift.id);
    });
    if (body.shifts.length > 0) {
      const locations = await tx
        .select({ id: s.locations.id })
        .from(s.locations)
        .where(
          and(eq(s.locations.businessId, businessId), inArray(s.locations.id, body.shifts.map((shift) => shift.locationId))),
        );
      const known = new Set(locations.map((location) => location.id));
      const unknown = body.shifts.findIndex((shift) => !known.has(shift.locationId));
      if (unknown >= 0) throw invalid(`shifts.${unknown}.locationId`);
      // An id that already names another person's shift stays theirs.
      const elsewhere = await tx
        .select({ id: s.staffShifts.id, membershipId: s.staffShifts.membershipId })
        .from(s.staffShifts)
        .where(and(eq(s.staffShifts.businessId, businessId), inArray(s.staffShifts.id, [...seen])));
      const other = elsewhere.find((shift) => shift.membershipId !== member.id);
      if (other) throw taken(`shifts.${body.shifts.findIndex((shift) => shift.id === other.id)}.id`);
    }
    await tx
      .delete(s.staffShifts)
      .where(and(eq(s.staffShifts.businessId, businessId), eq(s.staffShifts.membershipId, member.id)));
    if (body.shifts.length > 0) {
      await tx.insert(s.staffShifts).values(body.shifts.map((shift) => ({ businessId, membershipId: member.id, ...shift })));
    }
    await audit({
      action: "shifts_replaced",
      entity: "member",
      entityId: member.id,
      changes: {
        shifts: body.shifts.map(({ locationId, weekday, startsAt, endsAt }) => ({ locationId, weekday, startsAt, endsAt })),
      },
    });
    return (await shown(tx, businessId, [await touched(tx, businessId, member.id)]))[0];
  },
);

export const replaceMemberServices = salonRoute(
  "replaceMemberServices",
  { ids: ["memberId"], body: replaceMemberServicesBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const member = await heldAt(tx, businessId, ids.memberId, body.version);
    const wanted = [...new Set(body.serviceIds)];
    if (wanted.length > 0) {
      const services = await tx
        .select({ id: s.services.id })
        .from(s.services)
        .where(and(eq(s.services.businessId, businessId), inArray(s.services.id, wanted)));
      const known = new Set(services.map((service) => service.id));
      const unknown = body.serviceIds.findIndex((id) => !known.has(id));
      if (unknown >= 0) throw invalid(`serviceIds.${unknown}`);
    }
    await tx
      .delete(s.staffServices)
      .where(and(eq(s.staffServices.businessId, businessId), eq(s.staffServices.membershipId, member.id)));
    if (wanted.length > 0) {
      await tx
        .insert(s.staffServices)
        .values(wanted.map((serviceId) => ({ businessId, membershipId: member.id, serviceId })));
    }
    await audit({
      action: "services_replaced",
      entity: "member",
      entityId: member.id,
      changes: { serviceIds: wanted },
    });
    return (await shown(tx, businessId, [await touched(tx, businessId, member.id)]))[0];
  },
);
