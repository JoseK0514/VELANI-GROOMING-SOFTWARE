import { and, desc, eq } from "drizzle-orm";
import {
  checkInBodySchema,
  completePickupBodySchema,
  markReadyBodySchema,
  returnToGroomingBodySchema,
  sendReadyMessageBodySchema,
  startGroomingBodySchema,
  undoCheckInBodySchema,
} from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import {
  type AppointmentRecord,
  appointmentFor,
  hasAcceptedPrice,
  householdContact,
  requirementsOf,
  shownAppointment,
  wrongStatus,
} from "./appointments";
import { queueMessage, withdrawMessages } from "./messages";
import { Flagged, invalid, salonRoute } from "./scope";
import { clockNow, localTimes, noLater } from "./zone";

type Status = AppointmentRecord["status"];

/** The statuses of a visit that goes as planned, in order. */
const visit: Status[] = ["scheduled", "checked_in", "in_progress", "ready", "completed"];

/**
 * The refusal for a step taken out of turn. When the visit is already at or
 * past the status the step leads to, the work was done and the step is only
 * refused. Any other step out of turn is also kept for a person to look at:
 * someone did it on a device, and it must not vanish.
 */
async function outOfTurn(
  tx: Transaction,
  businessId: string,
  record: AppointmentRecord,
  leadsTo: Status | null,
  deviceTime: Date,
): Promise<Refusal> {
  const refusal = await wrongStatus(tx, businessId, record);
  const done = leadsTo !== null && visit.includes(record.status) && visit.indexOf(record.status) >= visit.indexOf(leadsTo);
  return done ? refusal : new Flagged(refusal, deviceTime);
}

/** The calendar day of a moment, as a location sees it. */
async function dayAt(tx: Transaction, businessId: string, locationId: string, moment: Date): Promise<string> {
  const [location] = await tx
    .select({ timeZone: s.locations.timeZone })
    .from(s.locations)
    .where(and(eq(s.locations.businessId, businessId), eq(s.locations.id, locationId)));
  return (await localTimes(tx, location!.timeZone, [moment]))[0]!.day;
}

/** Changes the status and writes the history entry the database asks for. Returns the appointment and the entry's id. */
async function move(
  tx: Transaction,
  businessId: string,
  actorId: string,
  before: AppointmentRecord,
  to: Status,
  occurredAt: Date,
  fields: Partial<typeof s.appointments.$inferInsert> = {},
  reasons: { exceptionReason?: string; correctionReason?: string } = {},
): Promise<{ after: AppointmentRecord; eventId: string }> {
  const [event] = await tx
    .insert(s.appointmentEvents)
    .values({ businessId, appointmentId: before.id, fromStatus: before.status, toStatus: to, actorId, occurredAt, ...reasons })
    .returning({ id: s.appointmentEvents.id });
  const [after] = await tx
    .update(s.appointments)
    .set({ ...fields, status: to })
    .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, before.id)))
    .returning();
  return { after: after!, eventId: event!.id };
}

/** The entry that made the pet ready this time, and the message that told the customer, if one was asked for. */
async function readyNotice(tx: Transaction, businessId: string, appointmentId: string) {
  const [became] = await tx
    .select({ id: s.appointmentEvents.id })
    .from(s.appointmentEvents)
    .where(
      and(
        eq(s.appointmentEvents.businessId, businessId),
        eq(s.appointmentEvents.appointmentId, appointmentId),
        eq(s.appointmentEvents.toStatus, "ready"),
      ),
    )
    .orderBy(desc(s.appointmentEvents.recordedAt), desc(s.appointmentEvents.id))
    .limit(1);
  if (!became) return { eventId: undefined, message: undefined };
  const [message] = await tx
    .select({ id: s.messageLog.id, status: s.messageLog.status })
    .from(s.messageLog)
    .where(and(eq(s.messageLog.businessId, businessId), eq(s.messageLog.appointmentEventId, became.id)));
  return { eventId: became.id, message };
}

type Needs = Awaited<ReturnType<typeof requirementsOf>>;
/** What grooming still waits for, the first thing first. */
const waitingFor = (needs: Needs) =>
  !needs.priceAccepted
    ? "price_not_accepted"
    : needs.missingAgreements.length
      ? "agreement_missing"
      : needs.missingDocuments.length
        ? "document_missing"
        : undefined;
/** What the audit log keeps of a start without them. */
const exception = (reason: string, needs: Needs) => ({
  reason,
  priceAccepted: needs.priceAccepted,
  missingAgreements: needs.missingAgreements.map((agreement) => agreement.agreementId),
  missingDocuments: needs.missingDocuments,
});

// ── The steps of a visit ────────────────────────────────────────────────────

export const checkIn = salonRoute(
  "checkIn",
  { ids: ["appointmentId"], body: checkInBodySchema, flags: true },
  async ({ tx, businessId, caller, ids, body }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    const at = noLater(body.occurredAt, await clockNow(tx));
    if (before.status !== "scheduled") throw await outOfTurn(tx, businessId, before, "checked_in", at);
    // A pet that comes on another day is booked for that day first, so that the day's places stay true.
    if ((await dayAt(tx, businessId, before.locationId, at)) !== before.serviceDate) throw new Refusal(409, "not_today");
    const { after } = await move(tx, businessId, caller.id, before, "checked_in", at);
    // The customer is at the counter. A reminder or a notice of a new time has nothing left to say.
    await withdrawMessages(tx, businessId, before.id, ["booking", "reminder", "reschedule"]);
    return shownAppointment(tx, businessId, caller, after);
  },
);

export const startGrooming = salonRoute(
  "startGrooming",
  { ids: ["appointmentId"], body: startGroomingBodySchema, flags: true },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    const at = noLater(body.occurredAt, await clockNow(tx));
    if (before.status !== "checked_in") throw await outOfTurn(tx, businessId, before, "in_progress", at);
    const needs = await requirementsOf(tx, businessId, before);
    const missing = waitingFor(needs);
    // Only an owner starts without them, and says why. The reason stays with the status change.
    const reason = missing && caller.isOwner ? body.exceptionReason : undefined;
    if (missing && !reason) throw new Refusal(409, missing);
    const { after } = await move(tx, businessId, caller.id, before, "in_progress", at, {}, reason ? { exceptionReason: reason } : {});
    if (reason) {
      await audit({ action: "started_with_exception", entity: "appointment", entityId: before.id, changes: exception(reason, needs) });
    }
    return shownAppointment(tx, businessId, caller, after);
  },
);

export const markReady = salonRoute(
  "markReady",
  { ids: ["appointmentId"], body: markReadyBodySchema, flags: true },
  async ({ tx, businessId, caller, ids, body }) => {
    const reason = body.outcome === "complete" ? null : body.outcomeReason;
    if (reason === undefined) throw invalid("outcomeReason", "required");
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    const at = noLater(body.occurredAt, await clockNow(tx));
    // Straight from check-in only when the service could not start.
    const inTurn = before.status === "in_progress" || (before.status === "checked_in" && body.outcome === "not_performed");
    if (!inTurn) throw await outOfTurn(tx, businessId, before, "ready", at);
    const { after, eventId } = await move(tx, businessId, caller.id, before, "ready", at, {
      outcome: body.outcome,
      outcomeReason: reason,
    });
    // Ready again: a message that the pet needs more time has nothing left to say.
    await withdrawMessages(tx, businessId, before.id, ["ready_withdrawn"]);
    if (body.notifyCustomer) await queueMessage(tx, businessId, after, { event: "ready", appointmentEventId: eventId });
    return shownAppointment(tx, businessId, caller, after);
  },
);

export const completePickup = salonRoute(
  "completePickup",
  { ids: ["appointmentId"], body: completePickupBodySchema, flags: true },
  async ({ tx, businessId, caller, ids, body }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    const at = noLater(body.occurredAt, await clockNow(tx));
    if (before.status !== "ready") throw await outOfTurn(tx, businessId, before, "completed", at);
    const contact = body.releasedToContactId
      ? await householdContact(tx, businessId, before.customerId, body.releasedToContactId)
      : undefined;
    if (body.releasedToContactId && !contact) throw invalid("releasedToContactId");
    // Anyone the household has not listed to pick up, or no longer lists, needs someone to have said yes.
    const listed = contact !== undefined && contact.archivedAt === null && contact.mayPickUp;
    if (!listed && !body.releaseAuthorizedBy) throw invalid("releaseAuthorizedBy", "required");
    const [groomer] = await tx
      .select({ commissionBps: s.memberships.commissionBps })
      .from(s.memberships)
      .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.id, before.groomerId)));
    // The customer is here, so a message still waiting to go out has nothing left to say.
    // Everything about the visit that was, and never a receipt, which goes out after the pet has left.
    await withdrawMessages(tx, businessId, before.id, ["booking", "reminder", "reschedule", "ready", "ready_withdrawn"]);
    const { after } = await move(tx, businessId, caller.id, before, "completed", at, {
      releasedToContactId: contact?.id ?? null,
      // A contact is released to under the name the household gave.
      releasedToName: contact?.name ?? body.releasedToName,
      releaseAuthorizedBy: body.releaseAuthorizedBy ?? null,
      releasedAt: at,
      commissionBps: groomer?.commissionBps ?? null,
    });
    return shownAppointment(tx, businessId, caller, after);
  },
);

export const sendReadyMessage = salonRoute(
  "sendReadyMessage",
  { ids: ["appointmentId"], body: sendReadyMessageBodySchema },
  async ({ tx, businessId, caller, ids }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    const { eventId, message } = await readyNotice(tx, businessId, before.id);
    if (before.status !== "ready" || !eventId) throw await wrongStatus(tx, businessId, before);
    if (message) throw new Refusal(409, "message_already_sent");
    await queueMessage(tx, businessId, before, { event: "ready", appointmentEventId: eventId });
    return shownAppointment(tx, businessId, caller, before);
  },
);

// ── Corrections ─────────────────────────────────────────────────────────────

export const undoCheckIn = salonRoute(
  "undoCheckIn",
  { ids: ["appointmentId"], body: undoCheckInBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    // Once grooming has begun the check-in stands.
    if (["in_progress", "ready", "completed"].includes(before.status)) {
      throw await wrongStatus(tx, businessId, before, "correction_not_allowed");
    }
    if (before.status !== "checked_in") throw await wrongStatus(tx, businessId, before);
    // So does it once the customer has accepted a price.
    if (await hasAcceptedPrice(tx, businessId, before.id)) {
      throw await wrongStatus(tx, businessId, before, "correction_not_allowed");
    }
    const at = noLater(body.occurredAt, await clockNow(tx));
    const { after } = await move(tx, businessId, caller.id, before, "scheduled", at, {}, { correctionReason: body.reason });
    await audit({ action: "check_in_undone", entity: "appointment", entityId: before.id, changes: { reason: body.reason } });
    return shownAppointment(tx, businessId, caller, after);
  },
);

export const returnToGrooming = salonRoute(
  "returnToGrooming",
  { ids: ["appointmentId"], body: returnToGroomingBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const before = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    if (before.status === "completed") throw await wrongStatus(tx, businessId, before, "correction_not_allowed");
    if (before.status !== "ready") throw await wrongStatus(tx, businessId, before);
    // A pet marked ready because the service could not start was never groomed, so returning it
    // starts the groom, and the groom waits for the same things as any other.
    const [started] = await tx
      .select({ id: s.appointmentEvents.id })
      .from(s.appointmentEvents)
      .where(
        and(
          eq(s.appointmentEvents.businessId, businessId),
          eq(s.appointmentEvents.appointmentId, before.id),
          eq(s.appointmentEvents.toStatus, "in_progress"),
        ),
      )
      .limit(1);
    const needs = started ? undefined : await requirementsOf(tx, businessId, before);
    const missing = needs && waitingFor(needs);
    if (missing && !caller.isOwner) throw new Refusal(409, missing);
    const at = noLater(body.occurredAt, await clockNow(tx));
    const { message } = await readyNotice(tx, businessId, before.id);
    const { after, eventId } = await move(
      tx,
      businessId,
      caller.id,
      before,
      "in_progress",
      at,
      { outcome: null, outcomeReason: null },
      // An owner's reason for the correction is also the reason for starting without them.
      { correctionReason: body.reason, ...(missing ? { exceptionReason: body.reason } : {}) },
    );
    if (missing) {
      await audit({ action: "started_with_exception", entity: "appointment", entityId: before.id, changes: exception(body.reason, needs) });
    }
    // A ready message that never reached the customer is withdrawn, and the customer hears nothing.
    await withdrawMessages(tx, businessId, before.id, ["ready"]);
    // One that did reach them is answered only if staff choose to.
    const told = message?.status === "sent" || message?.status === "delivered";
    if (told && body.notifyCustomer) {
      await queueMessage(tx, businessId, after, { event: "ready_withdrawn", appointmentEventId: eventId });
    }
    await audit({ action: "returned_to_grooming", entity: "appointment", entityId: before.id, changes: { reason: body.reason } });
    return shownAppointment(tx, businessId, caller, after);
  },
);
