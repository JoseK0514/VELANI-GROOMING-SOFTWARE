import { and, desc, eq, sql } from "drizzle-orm";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";

/** What a message announces, and the record that makes it the only one for that. */
type About =
  | { event: "reschedule"; clientChangeId: string }
  | { event: "ready" | "ready_withdrawn"; appointmentEventId: string };

/**
 * Queues one message about an appointment. It goes to the household's
 * primary contact, when that contact has a channel and has agreed to
 * appointment messages. Otherwise nothing is queued. Says which happened.
 */
export async function queueMessage(
  tx: Transaction,
  businessId: string,
  appointment: { id: string; customerId: string },
  about: About,
): Promise<boolean> {
  const [contact] = await tx
    .select()
    .from(s.customerContacts)
    .where(
      and(
        eq(s.customerContacts.businessId, businessId),
        eq(s.customerContacts.customerId, appointment.customerId),
        eq(s.customerContacts.isPrimary, true),
        sql`${s.customerContacts.archivedAt} is null`,
      ),
    );
  if (!contact?.channel) return false;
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
  if (!answer?.granted) return false;
  await tx.insert(s.messageLog).values({
    businessId,
    customerId: appointment.customerId,
    contactId: contact.id,
    appointmentId: appointment.id,
    channel: contact.channel,
    language: contact.language,
    ...about,
  });
  return true;
}
