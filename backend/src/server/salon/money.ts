import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { acceptPriceBodySchema, type newPriceLineSchema, recordPaymentBodySchema } from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import {
  type AppointmentRecord,
  appointmentFor,
  balanceOf,
  householdContact,
  shownAcceptance,
  shownPayment,
  wrongStatus,
} from "./appointments";
import { loadOf, type Quoted, quote, storedServices } from "./booking";
import { pickupOf } from "./capacity";
import { type Caller, Flagged, invalid, salonRoute, taken } from "./scope";
import { clockNow, noLater } from "./zone";

type NewLine = z.infer<typeof newPriceLineSchema>;

/** The most money one appointment can carry, in cents. Totals stay inside what the database holds. */
const most = 2_000_000_000;

// ── The accepted price ──────────────────────────────────────────────────────

interface Line {
  kind: NewLine["kind"];
  serviceId: string | null;
  surchargeId: string | null;
  labelEn: string;
  labelEs: string;
  amountCents: number;
  reason: string | null;
  /** Outside the catalog rules, so an owner has to stand behind it. */
  outside: boolean;
}

/** A line of the price in force, with the owner who stood behind it. */
type LineInForce = Pick<
  typeof s.priceAcceptanceLines.$inferSelect,
  "kind" | "serviceId" | "surchargeId" | "amountCents" | "reason" | "approvedBy"
>;

/** The line is for the same service, extra charge or reason as this one in force. */
const sameThing = (line: NewLine, held: LineInForce) =>
  line.kind === held.kind &&
  (line.serviceId ?? null) === held.serviceId &&
  (line.surchargeId ?? null) === held.surchargeId &&
  (line.serviceId !== undefined || line.surchargeId !== undefined || line.reason === held.reason);

/**
 * Pairs each line with the same line at the same amount on the price in force.
 * What the customer already accepted stands, whatever the catalog says since.
 */
function carried(lines: NewLine[], inForce: LineInForce[]): (LineInForce | undefined)[] {
  const left = [...inForce];
  return lines.map((line) => {
    const at = left.findIndex((held) => sameThing(line, held) && held.amountCents === line.amountCents);
    return at < 0 ? undefined : left.splice(at, 1)[0];
  });
}

/** What each kind of line must and must not carry. */
function shape(lines: NewLine[]): void {
  lines.forEach((line, index) => {
    const at = (field: string) => `lines.${index}.${field}`;
    if ((line.kind === "service") !== (line.serviceId !== undefined)) {
      throw invalid(at("serviceId"), line.kind === "service" ? "required" : "invalid");
    }
    if ((line.kind === "surcharge") !== (line.surchargeId !== undefined)) {
      throw invalid(at("surchargeId"), line.kind === "surcharge" ? "required" : "invalid");
    }
    if (line.kind !== "service" && line.reason === undefined) throw invalid(at("reason"), "required");
    const amount =
      line.kind === "discount" ? line.amountCents < 0 : line.kind === "adjustment" ? line.amountCents !== 0 : line.amountCents >= 0;
    if (!amount) throw invalid(at("amountCents"));
    // A service or a surcharge is on the price once.
    const id = line.serviceId ?? line.surchargeId;
    if (id !== undefined && lines.findIndex((other) => (other.serviceId ?? other.surchargeId) === id) < index) {
      throw taken(at(line.kind === "service" ? "serviceId" : "surchargeId"));
    }
  });
}

/**
 * Works out each line's label and whether it follows the catalog. A service
 * booked on the appointment is held to the range quoted then. A service
 * added during the visit is held to the catalog as it is now for this pet. A
 * surcharge costs what the catalog says. A discount or an adjustment follows
 * no rule, so it always needs an owner. A line carried over from the price in
 * force was settled when that price was accepted.
 */
async function priced(
  tx: Transaction,
  businessId: string,
  appointment: AppointmentRecord,
  lines: NewLine[],
  held: (LineInForce | undefined)[],
): Promise<{ lines: Line[]; booked: Quoted[]; fresh: Quoted[] }> {
  shape(lines);
  const booked = await storedServices(tx, businessId, appointment.id);
  const added = lines.flatMap((line, index) =>
    line.serviceId !== undefined && !booked.some((service) => service.serviceId === line.serviceId)
      ? [{ id: line.serviceId, index }]
      : [],
  );
  const [pet] = await tx
    .select({ id: s.pets.id, size: s.pets.size })
    .from(s.pets)
    .where(and(eq(s.pets.businessId, businessId), eq(s.pets.id, appointment.petId)));
  const fresh = added.length
    ? await quote(
        tx,
        businessId,
        pet!,
        added.map((service) => service.id),
        [],
        (index) => `lines.${added[index]!.index}.serviceId`,
      )
    : [];
  const surchargeIds = lines.flatMap((line) => (line.surchargeId === undefined ? [] : [line.surchargeId]));
  const surcharges = surchargeIds.length
    ? await tx
        .select()
        .from(s.surcharges)
        .where(and(eq(s.surcharges.businessId, businessId), inArray(s.surcharges.id, surchargeIds)))
    : [];

  const labelled = lines.map((line, index): Line => {
    const base = { kind: line.kind, serviceId: null, surchargeId: null, amountCents: line.amountCents, reason: line.reason ?? null };
    const isSettled = held[index] !== undefined;
    if (line.serviceId !== undefined) {
      const service = [...booked, ...fresh].find((entry) => entry.serviceId === line.serviceId)!;
      return {
        ...base,
        serviceId: line.serviceId,
        labelEn: service.nameEn,
        labelEs: service.nameEs,
        outside: !isSettled && (line.amountCents < service.quotedFromCents || line.amountCents > service.quotedToCents),
      };
    }
    if (line.surchargeId !== undefined) {
      const surcharge = surcharges.find((entry) => entry.id === line.surchargeId);
      if (!surcharge) throw invalid(`lines.${index}.surchargeId`);
      if (surcharge.retiredAt && !isSettled) throw invalid(`lines.${index}.surchargeId`, "retired");
      return {
        ...base,
        surchargeId: line.surchargeId,
        labelEn: surcharge.nameEn,
        labelEs: surcharge.nameEs,
        outside: !isSettled && line.amountCents !== surcharge.amountCents,
      };
    }
    return line.kind === "discount"
      ? { ...base, labelEn: "Discount", labelEs: "Descuento", outside: !isSettled }
      : { ...base, labelEn: "Adjustment", labelEs: "Ajuste", outside: !isSettled };
  });
  return { lines: labelled, booked, fresh };
}

/**
 * The visit is for the services on the price the customer accepted: one added
 * at the counter joins it, and one left out leaves it. The expected pickup
 * follows. The pet is already here, so the limits are not checked again. A
 * price with no service on it changes nothing.
 */
async function followPrice(
  tx: Transaction,
  businessId: string,
  appointment: AppointmentRecord,
  { lines, booked, fresh }: Awaited<ReturnType<typeof priced>>,
): Promise<void> {
  const wanted = lines.flatMap((line) => (line.serviceId === null ? [] : [line.serviceId]));
  const gone = booked.filter((service) => !wanted.includes(service.serviceId));
  if (wanted.length === 0 || (gone.length === 0 && fresh.length === 0)) return;
  if (gone.length) {
    await tx.delete(s.appointmentServices).where(
      and(
        eq(s.appointmentServices.businessId, businessId),
        eq(s.appointmentServices.appointmentId, appointment.id),
        inArray(
          s.appointmentServices.serviceId,
          gone.map((service) => service.serviceId),
        ),
      ),
    );
  }
  if (fresh.length) {
    await tx.insert(s.appointmentServices).values(fresh.map((service) => ({ businessId, appointmentId: appointment.id, ...service })));
  }
  const services = [...booked.filter((service) => wanted.includes(service.serviceId)), ...fresh];
  await tx
    .update(s.appointments)
    .set({
      expectedPickupAt: pickupOf(loadOf(appointment, services)),
      quotedFromCents: services.reduce((sum, service) => sum + service.quotedFromCents, 0),
      quotedToCents: services.reduce((sum, service) => sum + service.quotedToCents, 0),
    })
    .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, appointment.id)));
}

/**
 * Whether a price takes away from what the visit was going to cost, which is
 * an owner's call. Everything on the price in force stays, for as much or
 * more, except an add-on, which anyone may leave out. One that comes back costs
 * what it did. Main services may change for others that cost as much together.
 * A discount stays as it was given. Before there is a price, the main services
 * are held to what was quoted.
 *
 * `accepted` are the lines of every price the customer accepted, oldest first.
 */
async function takesAway(
  tx: Transaction,
  businessId: string,
  { lines, booked }: Awaited<ReturnType<typeof priced>>,
  accepted: LineInForce[],
  inForce: LineInForce[],
  kept: (LineInForce | undefined)[],
): Promise<boolean> {
  // The last price each service and extra charge was accepted at.
  const agreed = new Map(accepted.map((line) => [line.serviceId ?? line.surchargeId, line.amountCents]));
  const isLowered = (line: Line) => {
    const id = line.serviceId ?? line.surchargeId;
    return id !== null && line.amountCents < (agreed.get(id) ?? 0);
  };
  if (lines.some(isLowered)) return true;

  const ids = [...booked, ...lines, ...inForce].flatMap((entry) => (entry.serviceId === null ? [] : [entry.serviceId]));
  const kinds = ids.length
    ? await tx
        .select({ id: s.services.id, kind: s.services.kind })
        .from(s.services)
        .where(and(eq(s.services.businessId, businessId), inArray(s.services.id, ids)))
    : [];
  const isMain = (id: string | null) => kinds.some((service) => service.id === id && service.kind === "main");
  const mains = (entries: { serviceId: string | null; amountCents: number }[]) =>
    entries.filter((entry) => isMain(entry.serviceId)).reduce((total, entry) => total + entry.amountCents, 0);
  const before = inForce.some((line) => line.serviceId !== null)
    ? inForce
    : booked.map((service) => ({ serviceId: service.serviceId, amountCents: service.quotedFromCents }));
  if (mains(lines) < mains(before)) return true;
  return inForce.some(
    (held) =>
      held.serviceId === null &&
      !kept.includes(held) &&
      !lines.some((line) => held.surchargeId !== null && line.surchargeId === held.surchargeId),
  );
}

export const acceptPrice = salonRoute(
  "acceptPrice",
  { ids: ["appointmentId"], body: acceptPriceBodySchema, flags: true },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const appointment = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    const acceptedAt = noLater(body.acceptedAt, await clockNow(tx));
    const [inForce] = await tx
      .select({ id: s.priceAcceptances.id, totalCents: s.priceAcceptances.totalCents })
      .from(s.priceAcceptances)
      .where(and(eq(s.priceAcceptances.businessId, businessId), eq(s.priceAcceptances.appointmentId, appointment.id)))
      .orderBy(desc(s.priceAcceptances.recordedAt), desc(s.priceAcceptances.id))
      .limit(1);
    const accepted = inForce
      ? await tx
          .select({
            acceptanceId: s.priceAcceptanceLines.acceptanceId,
            kind: s.priceAcceptanceLines.kind,
            serviceId: s.priceAcceptanceLines.serviceId,
            surchargeId: s.priceAcceptanceLines.surchargeId,
            amountCents: s.priceAcceptanceLines.amountCents,
            reason: s.priceAcceptanceLines.reason,
            approvedBy: s.priceAcceptanceLines.approvedBy,
          })
          .from(s.priceAcceptanceLines)
          .innerJoin(
            s.priceAcceptances,
            and(
              eq(s.priceAcceptances.businessId, s.priceAcceptanceLines.businessId),
              eq(s.priceAcceptances.id, s.priceAcceptanceLines.acceptanceId),
            ),
          )
          .where(and(eq(s.priceAcceptances.businessId, businessId), eq(s.priceAcceptances.appointmentId, appointment.id)))
          .orderBy(asc(s.priceAcceptances.recordedAt), asc(s.priceAcceptances.id))
      : [];
    const before = accepted.filter((line) => line.acceptanceId === inForce?.id);
    const held = carried(body.lines, before);
    const totalCents = body.lines.reduce((total, line) => total + line.amountCents, 0);
    const inCare = appointment.status === "checked_in" || appointment.status === "in_progress";
    // At the counter an owner can still take money off the price the customer
    // accepted. The work is done, so its lines stand and only a discount, which
    // carries its reason, brings the total down.
    const isWork = (line: { kind: NewLine["kind"] }) => line.kind !== "discount";
    const lowering =
      appointment.status === "ready" &&
      caller.isOwner &&
      inForce !== undefined &&
      body.lines.every((line, index) => !isWork(line) || held[index] !== undefined) &&
      body.lines.filter(isWork).length === before.filter(isWork).length &&
      totalCents < inForce.totalCents;
    // A customer's yes to a price is never let go of quietly, whatever the visit's status.
    if (!inCare && !lowering) {
      throw new Flagged(await wrongStatus(tx, businessId, appointment), acceptedAt);
    }
    const [existing] = await tx
      .select({ id: s.priceAcceptances.id })
      .from(s.priceAcceptances)
      .where(and(eq(s.priceAcceptances.businessId, businessId), eq(s.priceAcceptances.id, body.id)));
    if (existing) throw taken("id");
    if (
      body.acceptedByContactId &&
      !(await householdContact(tx, businessId, appointment.customerId, body.acceptedByContactId))
    ) {
      throw invalid("acceptedByContactId");
    }

    const price = await priced(tx, businessId, appointment, body.lines, held);
    const { lines } = price;
    if (!caller.isOwner && (lines.some((line) => line.outside) || (await takesAway(tx, businessId, price, accepted, before, held)))) {
      throw new Refusal(403, "owner_approval_required");
    }
    const sum = (kinds: NewLine["kind"][]) =>
      lines.filter((line) => kinds.includes(line.kind)).reduce((total, line) => total + line.amountCents, 0);
    const subtotalCents = sum(["service", "surcharge", "adjustment"]);
    const discountCents = -sum(["discount"]);
    if (subtotalCents < 0 || subtotalCents > most || discountCents > subtotalCents) throw invalid("lines");

    const [acceptance] = await tx
      .insert(s.priceAcceptances)
      .values({
        businessId,
        id: body.id,
        appointmentId: appointment.id,
        quotedFromCents: appointment.quotedFromCents,
        quotedToCents: appointment.quotedToCents,
        subtotalCents,
        discountCents,
        totalCents: subtotalCents - discountCents,
        acceptedByContactId: body.acceptedByContactId ?? null,
        acceptedByName: body.acceptedByName,
        method: body.method,
        acceptedAt,
        recordedBy: caller.id,
      })
      .returning();
    const stored = await tx
      .insert(s.priceAcceptanceLines)
      .values(
        lines.map(({ outside, ...line }, position) => ({
          ...line,
          businessId,
          acceptanceId: body.id,
          approvedBy: outside ? caller.id : (held[position]?.approvedBy ?? null),
          position,
        })),
      )
      .returning();
    if (inCare) await followPrice(tx, businessId, appointment, price);
    await audit({
      action: lowering ? "price_lowered" : "price_accepted",
      entity: "appointment",
      entityId: appointment.id,
      changes: {
        acceptanceId: body.id,
        totalCents: subtotalCents - discountCents,
        approvedLines: lines.filter((line) => line.outside).length,
      },
    });
    return shownAcceptance(acceptance!, stored.sort((a, b) => a.position - b.position));
  },
);

// ── Money received and returned ─────────────────────────────────────────────

type PaymentRecord = typeof s.payments.$inferSelect;
type NewPayment = z.infer<typeof recordPaymentBodySchema>;

/** The entry a refund or a reversal answers, checked against what is already recorded. */
function answered(body: NewPayment, entries: PaymentRecord[], caller: Caller): PaymentRecord {
  const entry = entries.find((candidate) => candidate.id === body.answersId);
  if (!entry) throw invalid("answersId");
  const reversed = entries.some((other) => other.kind === "reversal" && other.answersId === entry.id);
  if (body.kind === "reversal") {
    // A reversal takes one whole entry back, once, and is not itself taken back.
    if (entry.kind === "reversal") throw invalid("answersId");
    if (reversed) throw taken("answersId");
    if (body.amountCents !== entry.amountCents) throw invalid("amountCents");
    // Taking back a refund puts money back on the books, which is as much the owner's call as the refund was.
    if (entry.kind === "refund" && !caller.isOwner) throw new Refusal(403, "forbidden");
    return entry;
  }
  // A refund answers money that came in and is still on the books.
  if ((entry.kind !== "payment" && entry.kind !== "deposit") || reversed) throw invalid("answersId");
  const returned = entries
    .filter((other) => other.kind === "refund" && other.answersId === entry.id)
    .filter((refund) => !entries.some((other) => other.kind === "reversal" && other.answersId === refund.id))
    .reduce((total, refund) => total + refund.amountCents, 0);
  if (body.amountCents > entry.amountCents - returned) throw invalid("amountCents");
  return entry;
}

export const recordPayment = salonRoute(
  "recordPayment",
  { ids: ["appointmentId"], body: recordPaymentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    // Held, so that two entries for one appointment are checked one after the other.
    const appointment = await appointmentFor(tx, businessId, caller, ids.appointmentId, true);
    if (body.kind === "refund" && !caller.isOwner) throw new Refusal(403, "forbidden");
    if ((body.kind === "tip") !== (body.tipForId !== undefined)) {
      throw invalid("tipForId", body.kind === "tip" ? "required" : "invalid");
    }
    const answers = body.kind === "refund" || body.kind === "reversal";
    if (body.kind === "reversal" && body.answersId === undefined) throw invalid("answersId", "required");
    if (!answers && body.answersId !== undefined) throw invalid("answersId");

    const entries = await tx
      .select()
      .from(s.payments)
      .where(and(eq(s.payments.businessId, businessId), eq(s.payments.appointmentId, appointment.id)))
      .orderBy(asc(s.payments.recordedAt), asc(s.payments.id));
    const [existing] = await tx
      .select({ id: s.payments.id })
      .from(s.payments)
      .where(and(eq(s.payments.businessId, businessId), eq(s.payments.id, body.id)));
    if (existing) throw taken("id");
    if (body.tipForId !== undefined) {
      const [member] = await tx
        .select({ status: s.memberships.status })
        .from(s.memberships)
        .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.id, body.tipForId)));
      if (!member || member.status === "removed") throw invalid("tipForId");
    }
    const entry = body.answersId === undefined ? undefined : answered(body, entries, caller);

    const prices = await tx
      .select({ totalCents: s.priceAcceptances.totalCents, recordedAt: s.priceAcceptances.recordedAt })
      .from(s.priceAcceptances)
      .where(and(eq(s.priceAcceptances.businessId, businessId), eq(s.priceAcceptances.appointmentId, appointment.id)))
      .orderBy(asc(s.priceAcceptances.recordedAt), asc(s.priceAcceptances.id));
    const before = balanceOf(prices, entries);
    // Once there is a price, no more comes in than is owed on it. Anything extra is a tip or change.
    if ((body.kind === "payment" || body.kind === "deposit") && prices.length > 0 && body.amountCents > before.dueCents) {
      throw invalid("amountCents", "above_owed");
    }
    // No more goes back than came in.
    if (body.kind === "refund" && body.amountCents > before.paidCents - before.refundedCents) throw invalid("amountCents");
    // Nor is money taken off the books once it was returned to the customer: the refund is taken back first.
    if (
      body.kind === "reversal" &&
      (entry!.kind === "payment" || entry!.kind === "deposit") &&
      before.paidCents - body.amountCents < before.refundedCents
    ) {
      throw invalid("answersId", "refunded");
    }
    // The money on one appointment stays within what the totals can hold.
    if (!answers && before.paidCents + before.tipCents + body.amountCents > most) throw invalid("amountCents");

    const [payment] = await tx
      .insert(s.payments)
      .values({
        businessId,
        id: body.id,
        appointmentId: appointment.id,
        kind: body.kind,
        amountCents: body.amountCents,
        method: body.method,
        reference: body.reference ?? null,
        tipForId: body.tipForId ?? null,
        answersId: body.answersId ?? null,
        note: body.note ?? null,
        recordedBy: caller.id,
        receivedAt: noLater(body.receivedAt, await clockNow(tx)),
      })
      .returning();
    if (answers) {
      await audit({
        action: body.kind === "refund" ? "refund_recorded" : "payment_reversed",
        entity: "appointment",
        entityId: appointment.id,
        changes: { paymentId: body.id, amountCents: body.amountCents, answersId: body.answersId ?? null },
      });
    }
    return { payment: shownPayment(payment!), balance: balanceOf(prices, [...entries, payment!]) };
  },
);
