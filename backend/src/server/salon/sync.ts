import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  type changeSchema,
  listFlaggedChangesQuerySchema,
  type offlineBundleSchema,
  resolveChangeBodySchema,
} from "@/contract/schemas";
import * as s from "@/server/db/schema";
import { shownRows } from "./appointments";
import { shownContact } from "./customers";
import { groomCards } from "./groom-card";
import { momentCursor, readMomentCursor } from "./paging";
import { notFound, salonRoute } from "./scope";
import { clockNow, dayAfter, nowAt } from "./zone";

type OfflineBundle = z.infer<typeof offlineBundleSchema>;
type Change = z.infer<typeof changeSchema>;

// ── What a device keeps to work without a connection ────────────────────────

export const getOfflineBundle = salonRoute(
  "getOfflineBundle",
  { ids: ["locationId"] },
  async ({ tx, businessId, caller, ids }): Promise<OfflineBundle> => {
    const [location] = await tx
      .select()
      .from(s.locations)
      .where(and(eq(s.locations.businessId, businessId), eq(s.locations.id, ids.locationId)));
    if (!location) throw notFound();
    // Today is the location's own day, not the server's.
    const now = await nowAt(tx, location.timeZone);
    const serviceDates = [now.day, dayAfter(now.day)];
    const records = await tx
      .select()
      .from(s.appointments)
      .where(
        and(
          eq(s.appointments.businessId, businessId),
          eq(s.appointments.locationId, location.id),
          inArray(s.appointments.serviceDate, serviceDates),
          // A groomer takes home their own assignments and nothing else.
          caller.isOffice
            ? undefined
            : or(eq(s.appointments.groomerId, caller.id), eq(s.appointments.batherId, caller.id)),
        ),
      )
      .orderBy(asc(s.appointments.serviceDate), asc(s.appointments.dropOffFrom), asc(s.appointments.id));
    const petIds = [...new Set(records.map((record) => record.petId))];
    const customerIds = [...new Set(records.map((record) => record.customerId))];
    const pets = petIds.length
      ? await tx
          .select()
          .from(s.pets)
          .where(and(eq(s.pets.businessId, businessId), inArray(s.pets.id, petIds)))
          .orderBy(asc(s.pets.name), asc(s.pets.id))
      : [];
    // Everyone a household lists and has not archived, so a pickup recorded offline can name one of them.
    const contacts = customerIds.length
      ? await tx
          .select()
          .from(s.customerContacts)
          .where(
            and(
              eq(s.customerContacts.businessId, businessId),
              inArray(s.customerContacts.customerId, customerIds),
              sql`${s.customerContacts.archivedAt} is null`,
            ),
          )
          .orderBy(desc(s.customerContacts.isPrimary), asc(s.customerContacts.name), asc(s.customerContacts.id))
      : [];
    return {
      locationId: location.id,
      generatedAt: now.instant.toISOString(),
      serviceDates,
      appointments: await shownRows(tx, businessId, caller, records),
      groomCards: await groomCards(tx, businessId, pets),
      households: customerIds.map((customerId) => ({
        customerId,
        contacts: contacts.filter((contact) => contact.customerId === customerId).map(shownContact),
      })),
    };
  },
);

// ── Changes that could not be applied ───────────────────────────────────────

/** The appointment a change was about, read from the address it was sent to. */
const appointmentOf = (request: unknown): string | null =>
  /\/appointments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/|$)/.exec(
    String((request as { path?: unknown } | null)?.path ?? ""),
  )?.[1] ?? null;

const shownChange = (row: typeof s.clientChanges.$inferSelect): Change => ({
  id: row.id,
  memberId: row.membershipId,
  operation: row.operation,
  request: (row.request as { path: string; body: unknown } | null) ?? null,
  appointmentId: appointmentOf(row.request),
  outcome: row.outcome,
  flagReason: row.flagReason,
  deviceTime: row.deviceTime?.toISOString() ?? null,
  receivedAt: row.receivedAt.toISOString(),
  resolvedBy: row.resolvedBy,
  resolvedAt: row.resolvedAt?.toISOString() ?? null,
});

/** The moment to the microsecond, so that a page boundary never skips or repeats a change. */
const exact = sql<string>`to_char(${s.clientChanges.receivedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export const listFlaggedChanges = salonRoute(
  "listFlaggedChanges",
  { query: listFlaggedChangesQuerySchema },
  async ({ tx, businessId, query }) => {
    const after = query.cursor ? readMomentCursor(query.cursor) : undefined;
    const rows = await tx
      .select({ change: s.clientChanges, exact })
      .from(s.clientChanges)
      .where(
        and(
          eq(s.clientChanges.businessId, businessId),
          eq(s.clientChanges.outcome, query.outcome),
          after
            ? sql`(${s.clientChanges.receivedAt}, ${s.clientChanges.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(s.clientChanges.receivedAt), desc(s.clientChanges.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => shownChange(row.change)),
      nextCursor: rows.length > query.limit && last ? momentCursor(last.exact, last.change.id) : null,
    };
  },
);

export const resolveChange = salonRoute(
  "resolveChange",
  { ids: ["changeId"], body: resolveChangeBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const one = and(eq(s.clientChanges.businessId, businessId), eq(s.clientChanges.id, ids.changeId));
    // Held, so that two people resolving the same change are recorded as one.
    const [before] = await tx.select().from(s.clientChanges).where(one).for("update");
    // A change that was applied was never waiting for anyone.
    if (!before || before.outcome === "applied") throw notFound();
    // Whoever dealt with it first stays on the record.
    if (before.outcome === "resolved") return shownChange(before);
    const [after] = await tx
      .update(s.clientChanges)
      .set({ outcome: "resolved", resolvedBy: caller.id, resolvedAt: await clockNow(tx) })
      .where(one)
      .returning();
    await audit({
      action: "change_resolved",
      entity: "change",
      entityId: before.id,
      changes: { operation: before.operation, flagReason: before.flagReason, note: body.note ?? null },
    });
    return shownChange(after!);
  },
);
