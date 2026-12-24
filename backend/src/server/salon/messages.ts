import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { listMessagesQuerySchema, type messageSchema } from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { momentCursor, readMomentCursor } from "./paging";
import { notFound, salonRoute } from "./scope";

type Message = z.infer<typeof messageSchema>;
type MessageEvent = (typeof s.messageEvent.enumValues)[number];

/** What a message announces, and the record that makes it the only one for that. */
type About =
  | { event: "reschedule"; clientChangeId: string }
  | { event: "ready" | "ready_withdrawn"; appointmentEventId: string };

/**
 * Who a message to a household goes to right now: its primary contact, when
 * that contact has a channel and has agreed to appointment messages. Nobody
 * otherwise. Asked when a message is queued and again when one is retried,
 * and whatever sends messages asks once more before each one goes out,
 * because a customer can opt out while a message waits.
 */
export async function recipient(tx: Transaction, businessId: string, customerId: string) {
  const [contact] = await tx
    .select()
    .from(s.customerContacts)
    .where(
      and(
        eq(s.customerContacts.businessId, businessId),
        eq(s.customerContacts.customerId, customerId),
        eq(s.customerContacts.isPrimary, true),
        sql`${s.customerContacts.archivedAt} is null`,
      ),
    );
  if (!contact?.channel) return undefined;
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
  return answer?.granted ? { id: contact.id, channel: contact.channel, language: contact.language } : undefined;
}

/**
 * Queues one message about an appointment, to whoever the household's
 * messages go to. Otherwise nothing is queued. Says which happened.
 */
export async function queueMessage(
  tx: Transaction,
  businessId: string,
  appointment: { id: string; customerId: string },
  about: About,
): Promise<boolean> {
  const to = await recipient(tx, businessId, appointment.customerId);
  if (!to) return false;
  await tx.insert(s.messageLog).values({
    businessId,
    customerId: appointment.customerId,
    contactId: to.id,
    appointmentId: appointment.id,
    channel: to.channel,
    language: to.language,
    ...about,
  });
  return true;
}

/**
 * Withdraws the messages about an appointment that have not gone out: the
 * ones still waiting and the ones that failed. A failed message that stays
 * failed can be tried again, so one that has nothing left to say must not
 * stay failed. Without `events`, every message about the appointment.
 */
export const withdrawMessages = (tx: Transaction, businessId: string, appointmentId: string, events?: MessageEvent[]) =>
  tx
    .update(s.messageLog)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(s.messageLog.businessId, businessId),
        eq(s.messageLog.appointmentId, appointmentId),
        events ? inArray(s.messageLog.event, events) : undefined,
        inArray(s.messageLog.status, ["queued", "failed"]),
      ),
    );

// ── What happened to each message ───────────────────────────────────────────

const shownMessage = (row: typeof s.messageLog.$inferSelect): Message => ({
  id: row.id,
  customerId: row.customerId,
  contactId: row.contactId,
  appointmentId: row.appointmentId,
  appointmentEventId: row.appointmentEventId,
  changeId: row.clientChangeId,
  event: row.event,
  channel: row.channel,
  language: row.language,
  status: row.status,
  error: row.error,
  createdAt: row.createdAt.toISOString(),
  sentAt: row.sentAt?.toISOString() ?? null,
});

/** The moment to the microsecond, so that a page boundary never skips or repeats a message. */
const exact = sql<string>`to_char(${s.messageLog.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export const listMessages = salonRoute("listMessages", { query: listMessagesQuerySchema }, async ({ tx, businessId, query }) => {
  const after = query.cursor ? readMomentCursor(query.cursor) : undefined;
  const rows = await tx
    .select({ message: s.messageLog, exact })
    .from(s.messageLog)
    .where(
      and(
        eq(s.messageLog.businessId, businessId),
        query.status ? eq(s.messageLog.status, query.status) : undefined,
        query.appointmentId ? eq(s.messageLog.appointmentId, query.appointmentId) : undefined,
        after ? sql`(${s.messageLog.createdAt}, ${s.messageLog.id}) < (${after.at}::timestamptz, ${after.id}::uuid)` : undefined,
      ),
    )
    .orderBy(desc(s.messageLog.createdAt), desc(s.messageLog.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => shownMessage(row.message)),
    nextCursor: rows.length > query.limit && last ? momentCursor(last.exact, last.message.id) : null,
  };
});

export const retryMessage = salonRoute("retryMessage", { ids: ["messageId"] }, async ({ tx, businessId, ids, audit }) => {
  const one = and(eq(s.messageLog.businessId, businessId), eq(s.messageLog.id, ids.messageId));
  // Held, so that two people pressing retry queue the message once.
  const [before] = await tx.select().from(s.messageLog).where(one).for("update");
  if (!before) throw notFound();
  // A message that went out, is waiting to, or was withdrawn is not sent again.
  if (before.status !== "failed") throw new Refusal(409, "message_already_sent");
  // The customer may have opted out, changed how they are reached, or left the household's list since it failed.
  const to = await recipient(tx, businessId, before.customerId);
  if (!to) throw new Refusal(409, "recipient_unavailable");
  // The same row goes back in line, so the status change it announces still has one message.
  const [after] = await tx
    .update(s.messageLog)
    .set({ status: "queued", error: null, contactId: to.id, channel: to.channel, language: to.language })
    .where(one)
    .returning();
  await audit({ action: "message_retried", entity: "message", entityId: before.id, changes: { event: before.event } });
  return shownMessage(after!);
});
