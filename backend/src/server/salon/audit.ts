import { and, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { type auditEntrySchema, listAuditLogQuerySchema } from "@/contract/schemas";
import * as s from "@/server/db/schema";
import { isId } from "@/server/http/route";
import { invalid, salonRoute } from "./scope";

type AuditEntry = z.infer<typeof auditEntrySchema>;

/** The moment to the microsecond, so that a page boundary never skips or repeats an entry. */
const exact = sql<string>`to_char(${s.auditLog.occurredAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function readCursor(cursor: string): { at: string; id: string } {
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [unknown, unknown];
    if (
      typeof at === "string" &&
      /^(19|20|21)\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(at) &&
      !Number.isNaN(Date.parse(at)) &&
      isId(id as string | undefined)
    ) {
      return { at, id: id as string };
    }
  } catch {
    // Falls through to the refusal.
  }
  throw invalid("cursor");
}

export const listAuditLog = salonRoute(
  "listAuditLog",
  { query: listAuditLogQuerySchema },
  async ({ tx, businessId, query }) => {
    const after = query.cursor ? readCursor(query.cursor) : undefined;
    const rows = await tx
      .select({ entry: s.auditLog, exact })
      .from(s.auditLog)
      .where(
        and(
          eq(s.auditLog.businessId, businessId),
          ...(query.entity ? [eq(s.auditLog.entity, query.entity)] : []),
          ...(query.entityId ? [eq(s.auditLog.entityId, query.entityId)] : []),
          ...(after
            ? [sql`(${s.auditLog.occurredAt}, ${s.auditLog.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`]
            : []),
        ),
      )
      .orderBy(sql`${s.auditLog.occurredAt} desc, ${s.auditLog.id} desc`)
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const items: AuditEntry[] = page.map(({ entry }) => ({
      id: entry.id,
      actorId: entry.actorId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      changes: (entry.changes as Record<string, unknown> | null) ?? null,
      occurredAt: entry.occurredAt.toISOString(),
    }));
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? Buffer.from(JSON.stringify([last.exact, last.entry.id])).toString("base64url")
          : null,
    };
  },
);
