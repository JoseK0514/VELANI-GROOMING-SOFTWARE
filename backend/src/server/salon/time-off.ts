import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { z } from "zod";
import { createTimeOffBodySchema, listTimeOffQuerySchema, type timeOffSchema } from "@/contract/schemas";
import * as s from "@/server/db/schema";
import { invalid, notFound, salonRoute, taken } from "./scope";

type TimeOff = z.infer<typeof timeOffSchema>;

const shown = (row: typeof s.timeOff.$inferSelect): TimeOff => ({
  id: row.id,
  memberId: row.membershipId,
  firstDay: row.firstDay,
  lastDay: row.lastDay,
  note: row.note,
  createdAt: row.createdAt.toISOString(),
});

export const listTimeOff = salonRoute(
  "listTimeOff",
  { query: listTimeOffQuerySchema },
  async ({ tx, businessId, caller, query }) => {
    if (query.to < query.from) throw invalid("to");
    // A groomer sees their own days off, whoever they ask about.
    const memberId = caller.isOffice ? query.memberId : caller.id;
    const rows = await tx
      .select()
      .from(s.timeOff)
      .where(
        and(
          eq(s.timeOff.businessId, businessId),
          lte(s.timeOff.firstDay, query.to),
          gte(s.timeOff.lastDay, query.from),
          ...(memberId ? [eq(s.timeOff.membershipId, memberId)] : []),
        ),
      )
      .orderBy(asc(s.timeOff.firstDay), asc(s.timeOff.id));
    return { items: rows.map(shown) };
  },
);

export const createTimeOff = salonRoute(
  "createTimeOff",
  { body: createTimeOffBodySchema },
  async ({ tx, businessId, body, audit }) => {
    if (body.lastDay < body.firstDay) throw invalid("lastDay");
    const [existing] = await tx
      .select({ id: s.timeOff.id })
      .from(s.timeOff)
      .where(and(eq(s.timeOff.businessId, businessId), eq(s.timeOff.id, body.id)));
    if (existing) throw taken("id");
    const [member] = await tx
      .select({ status: s.memberships.status })
      .from(s.memberships)
      .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.id, body.memberId)));
    if (!member || member.status === "removed") throw invalid("memberId");
    const [row] = await tx
      .insert(s.timeOff)
      .values({
        businessId,
        id: body.id,
        membershipId: body.memberId,
        firstDay: body.firstDay,
        lastDay: body.lastDay,
        note: body.note ?? null,
      })
      .returning();
    await audit({
      action: "created",
      entity: "time_off",
      entityId: body.id,
      changes: { memberId: body.memberId, firstDay: body.firstDay, lastDay: body.lastDay },
    });
    return shown(row!);
  },
);

export const deleteTimeOff = salonRoute(
  "deleteTimeOff",
  { ids: ["timeOffId"] },
  async ({ tx, businessId, ids, audit }) => {
    const [row] = await tx
      .delete(s.timeOff)
      .where(and(eq(s.timeOff.businessId, businessId), eq(s.timeOff.id, ids.timeOffId)))
      .returning();
    if (!row) throw notFound();
    await audit({
      action: "deleted",
      entity: "time_off",
      entityId: row.id,
      changes: { memberId: row.membershipId, firstDay: row.firstDay, lastDay: row.lastDay },
    });
  },
);
