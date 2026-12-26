import { and, asc, desc, eq, gt, gte, inArray, lte, notInArray, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { operationRule } from "@/contract/paths/all";
import {
  type appointmentRowSchema,
  type appointmentSchema,
  type balanceSchema,
  type daySchema,
  instantSchema,
  listAppointmentsQuerySchema,
  type nextActionSchema,
  type StatusConflictData,
} from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { checked, isId } from "@/server/http/route";
import { bookedPlaces, type Load, parts, peakPlaces } from "./capacity";
import { shownContact } from "./customers";
import { documentsOf } from "./pets";
import { type Caller, invalid, notFound, Overtaken, salonRoute } from "./scope";
import { clockNow, instantsAt, nowAt, weekdayOf } from "./zone";

export type AppointmentRecord = typeof s.appointments.$inferSelect;
type AppointmentRow = z.infer<typeof appointmentRowSchema>;
type Appointment = z.infer<typeof appointmentSchema>;
type Balance = z.infer<typeof balanceSchema>;
type Day = z.infer<typeof daySchema>;
type NextAction = z.infer<typeof nextActionSchema>;
type Status = AppointmentRecord["status"];
type PaymentRecord = typeof s.payments.$inferSelect;

/** Statuses that take no place: the customer cancelled or never came. */
export const freed: Status[] = ["cancelled", "no_show"];
/** The pet is in the salon. */
export const onSite: Status[] = ["checked_in", "in_progress", "ready"];

const oneAppointment = (businessId: string, id: string) =>
  and(eq(s.appointments.businessId, businessId), eq(s.appointments.id, id));

/** How long after the drop-off time ends staff wait before a customer who has not come is a no-show. */
const noShowGraceMs = 15 * 60_000;
/** A customer can be marked as a no-show from this moment on. */
export const noShowFrom = (record: Pick<AppointmentRecord, "dropOffTo">): Date =>
  new Date(record.dropOffTo.getTime() + noShowGraceMs);

/** An appointment is on this person's assignments. */
const assignedTo = (memberId: string) =>
  or(eq(s.appointments.groomerId, memberId), eq(s.appointments.batherId, memberId));

// ── Money ───────────────────────────────────────────────────────────────────

/** A price the customer accepted, and when that was recorded. */
export interface Accepted {
  totalCents: number;
  recordedAt: Date;
}

/**
 * Where an appointment stands on money. A reversal takes its amount back
 * from the entry it answers; a refund is money returned to the customer.
 *
 * A refund does not make the customer owe again. Only money returned before
 * the first price was accepted, such as a deposit given back, still has to be
 * paid: that price was agreed on afterwards. A later price adds or takes away
 * its difference and nothing else.
 *
 * `prices` are the ones accepted for the appointment, the first one first.
 */
export function balanceOf(prices: Accepted[], entries: PaymentRecord[]): Balance {
  const chargeCents = prices.at(-1)?.totalCents ?? 0;
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  let [paid, tips, refunded, returnedBefore] = [0, 0, 0, 0];
  for (const entry of entries) {
    const counted = entry.kind === "reversal" ? byId.get(entry.answersId ?? "") : entry;
    const kind = counted?.kind;
    const amount = entry.kind === "reversal" ? -entry.amountCents : entry.amountCents;
    if (kind === "payment" || kind === "deposit") paid += amount;
    else if (kind === "tip") tips += amount;
    else if (kind === "refund") {
      refunded += amount;
      if (prices[0] && counted!.recordedAt < prices[0].recordedAt) returnedBefore += amount;
    }
  }
  [paid, tips, refunded] = [Math.max(0, paid), Math.max(0, tips), Math.max(0, refunded)];
  const kept = Math.max(0, paid - refunded);
  return {
    chargeCents,
    paidCents: paid,
    tipCents: tips,
    refundedCents: refunded,
    dueCents: Math.max(0, chargeCents - Math.max(0, paid - returnedBefore)),
    paymentStatus:
      refunded > 0
        ? kept === 0
          ? "refunded"
          : "partially_refunded"
        : paid === 0
          ? "unpaid"
          : chargeCents > 0 && paid >= chargeCents
            ? "paid"
            : "partially_paid",
  };
}

/** What is owed on each of these appointments. */
export async function balancesOf(tx: Transaction, businessId: string, ids: string[]): Promise<Map<string, Balance>> {
  const accepted = await tx
    .select()
    .from(s.priceAcceptances)
    .where(and(eq(s.priceAcceptances.businessId, businessId), among(s.priceAcceptances.appointmentId, ids)))
    .orderBy(asc(s.priceAcceptances.recordedAt), asc(s.priceAcceptances.id));
  const payments = await tx
    .select()
    .from(s.payments)
    .where(and(eq(s.payments.businessId, businessId), among(s.payments.appointmentId, ids)));
  return new Map(
    ids.map((id) => [
      id,
      balanceOf(
        accepted.filter((acceptance) => acceptance.appointmentId === id),
        payments.filter((payment) => payment.appointmentId === id),
      ),
    ]),
  );
}

// ── What can be done next ───────────────────────────────────────────────────

/** Each step, the operation that performs it, and the statuses it starts from. */
const steps: [NextAction, string, Status[]][] = [
  ["check_in", "checkIn", ["scheduled"]],
  ["accept_price", "acceptPrice", ["checked_in", "in_progress"]],
  ["start", "startGrooming", ["checked_in"]],
  // Straight from check-in when the service could not start.
  ["mark_ready", "markReady", ["checked_in", "in_progress"]],
  ["pick_up", "completePickup", ["ready"]],
  ["cancel", "cancelAppointment", ["scheduled"]],
  ["mark_no_show", "markNoShow", ["scheduled"]],
  ["reschedule", "rescheduleAppointment", ["scheduled"]],
  ["change_services", "replaceAppointmentServices", ["scheduled"]],
  ["return_to_grooming", "returnToGrooming", ["ready"]],
  ["lower_price", "acceptPrice", ["ready"]],
];

/** What the steps depend on besides the status: the moment, the day at the location and an accepted price. */
interface Moment {
  now: Date;
  today: string;
  priceAccepted: boolean;
}

function nextActions(record: AppointmentRecord, caller: Caller, { now, today, priceAccepted }: Moment): NextAction[] {
  const roles = [
    ...(caller.isOwner ? (["owner"] as const) : []),
    ...(caller.isFrontDesk ? (["front_desk"] as const) : []),
    ...(caller.isGroomer ? (["groomer"] as const) : []),
  ];
  return steps
    .filter(([action, operation, from]) => {
      if (!from.includes(record.status)) return false;
      // A pet arrives on the day it is booked for. On any other day the appointment is moved first.
      if (action === "check_in" && record.serviceDate !== today) return false;
      if (action === "mark_no_show" && now < noShowFrom(record)) return false;
      // Once the pet is ready the price only goes down, and only an owner lowers it.
      if (action === "lower_price" && !(caller.isOwner && priceAccepted)) return false;
      return operationRule(operation).roles.some((role) => roles.includes(role));
    })
    .map(([action]) => action);
}

/** The refusal for a step the appointment's status does not allow, with who changed it last. */
export async function wrongStatus(
  tx: Transaction,
  businessId: string,
  record: AppointmentRecord,
  code: "invalid_transition" | "correction_not_allowed" = "invalid_transition",
): Promise<Refusal> {
  const [last] = await tx
    .select({ actorId: s.appointmentEvents.actorId, name: s.memberships.name, at: s.appointmentEvents.occurredAt })
    .from(s.appointmentEvents)
    .innerJoin(
      s.memberships,
      and(eq(s.memberships.businessId, businessId), eq(s.memberships.id, s.appointmentEvents.actorId)),
    )
    .where(and(eq(s.appointmentEvents.businessId, businessId), eq(s.appointmentEvents.appointmentId, record.id)))
    .orderBy(desc(s.appointmentEvents.recordedAt), desc(s.appointmentEvents.id))
    .limit(1);
  const data: StatusConflictData = {
    currentStatus: record.status,
    changedBy: last ? { id: last.actorId, name: last.name } : null,
    changedAt: last?.at.toISOString() ?? null,
    flagged: false,
  };
  return new Refusal(409, code, { data });
}

// ── Rows ────────────────────────────────────────────────────────────────────

const none = sql`false`;
const among = (column: Parameters<typeof inArray>[0], ids: string[]): SQL => (ids.length ? inArray(column, ids) : none);

/** An appointment's services are listed as the catalog lists them: the main service first, then the add-ons. */
export const inCatalog = and(
  eq(s.services.businessId, s.appointmentServices.businessId),
  eq(s.services.id, s.appointmentServices.serviceId),
);
export const catalogOrder = [
  desc(sql`${s.services.kind} = 'main'`),
  asc(s.services.position),
  asc(s.appointmentServices.nameEn),
  asc(s.appointmentServices.id),
];

/** What every list and the full view share, read once for all the appointments asked for. */
async function related(tx: Transaction, businessId: string, records: AppointmentRecord[]) {
  const ids = records.map((record) => record.id);
  const petIds = [...new Set(records.map((record) => record.petId))];
  const staffIds = [...new Set(records.flatMap((record) => [record.groomerId, ...(record.batherId ? [record.batherId] : [])]))];
  const pets = await tx
    .select({ id: s.pets.id, name: s.pets.name, species: s.pets.species, size: s.pets.size, breed: s.pets.breed })
    .from(s.pets)
    .where(and(eq(s.pets.businessId, businessId), among(s.pets.id, petIds)));
  const alerts = await tx
    .select()
    .from(s.petAlerts)
    .where(and(eq(s.petAlerts.businessId, businessId), among(s.petAlerts.petId, petIds), sql`${s.petAlerts.removedAt} is null`))
    .orderBy(asc(s.petAlerts.createdAt), asc(s.petAlerts.id));
  // One photo to know each pet by: made for the customer before one of its condition, and the newest of those.
  const faces = await tx
    .selectDistinctOn([s.photos.petId], { petId: s.photos.petId, id: s.photos.id })
    .from(s.photos)
    .where(and(eq(s.photos.businessId, businessId), among(s.photos.petId, petIds)))
    .orderBy(s.photos.petId, desc(sql`${s.photos.kind} = 'report_card'`), desc(s.photos.takenAt), desc(s.photos.id));
  const customers = await tx
    .select({ id: s.customers.id, name: s.customers.name })
    .from(s.customers)
    .where(and(eq(s.customers.businessId, businessId), among(s.customers.id, [...new Set(records.map((record) => record.customerId))])));
  const staff = await tx
    .select({ id: s.memberships.id, name: s.memberships.name })
    .from(s.memberships)
    .where(and(eq(s.memberships.businessId, businessId), among(s.memberships.id, staffIds)));
  const services = (
    await tx
      .select({ service: s.appointmentServices, kind: s.services.kind })
      .from(s.appointmentServices)
      .innerJoin(s.services, inCatalog)
      .where(and(eq(s.appointmentServices.businessId, businessId), among(s.appointmentServices.appointmentId, ids)))
      .orderBy(...catalogOrder)
  ).map(({ service, kind }) => ({ ...service, kind }));
  const acceptances = await tx
    .select()
    .from(s.priceAcceptances)
    .where(and(eq(s.priceAcceptances.businessId, businessId), among(s.priceAcceptances.appointmentId, ids)))
    .orderBy(asc(s.priceAcceptances.recordedAt), asc(s.priceAcceptances.id));
  const payments = await tx
    .select()
    .from(s.payments)
    .where(and(eq(s.payments.businessId, businessId), among(s.payments.appointmentId, ids)))
    .orderBy(asc(s.payments.recordedAt), asc(s.payments.id));
  // The latest history entry of each appointment says when it reached the status it has now.
  const latest = await tx
    .selectDistinctOn([s.appointmentEvents.appointmentId], {
      appointmentId: s.appointmentEvents.appointmentId,
      at: s.appointmentEvents.occurredAt,
    })
    .from(s.appointmentEvents)
    .where(and(eq(s.appointmentEvents.businessId, businessId), among(s.appointmentEvents.appointmentId, ids)))
    .orderBy(s.appointmentEvents.appointmentId, desc(s.appointmentEvents.recordedAt), desc(s.appointmentEvents.id));
  const today = await tx
    .select({ locationId: s.locations.id, day: sql<string>`to_char(now() at time zone ${s.locations.timeZone}, 'YYYY-MM-DD')` })
    .from(s.locations)
    .where(and(eq(s.locations.businessId, businessId), among(s.locations.id, [...new Set(records.map((record) => record.locationId))])));
  return { pets, faces, alerts, customers, staff, services, acceptances, payments, latest, today, now: await clockNow(tx) };
}

type Related = Awaited<ReturnType<typeof related>>;

function shownRow(record: AppointmentRecord, caller: Caller, all: Related): AppointmentRow {
  const { breed, ...pet } = all.pets.find((entry) => entry.id === record.petId)!;
  const face = all.faces.find((photo) => photo.petId === record.petId);
  const name = (id: string) => ({ id, name: all.staff.find((member) => member.id === id)!.name });
  const acceptances = all.acceptances.filter((acceptance) => acceptance.appointmentId === record.id);
  const balance = balanceOf(
    acceptances,
    all.payments.filter((payment) => payment.appointmentId === record.id),
  );
  return {
    id: record.id,
    version: record.version,
    status: record.status,
    // Every booking writes a history entry. A record without one has had its status since it was created.
    statusSince: (all.latest.find((event) => event.appointmentId === record.id)?.at ?? record.createdAt).toISOString(),
    locationId: record.locationId,
    serviceDate: record.serviceDate,
    dropOffFrom: record.dropOffFrom.toISOString(),
    dropOffTo: record.dropOffTo.toISOString(),
    expectedPickupAt: record.expectedPickupAt.toISOString(),
    pet: {
      ...pet,
      ...(breed ? { breed } : {}),
      ...(face ? { photoId: face.id } : {}),
      alerts: all.alerts
        .filter((alert) => alert.petId === pet.id)
        .map((alert) => ({
          code: alert.code,
          detail: alert.detail,
          detailLanguage: alert.detailLanguage,
          detailTranslation: alert.detailTranslation,
        })),
    },
    customer: all.customers.find((customer) => customer.id === record.customerId)!,
    groomer: name(record.groomerId),
    bather: record.batherId ? name(record.batherId) : null,
    serviceNames: all.services
      .filter((service) => service.appointmentId === record.id)
      .map((service) => ({ nameEn: service.nameEn, nameEs: service.nameEs })),
    quotedFromCents: record.quotedFromCents,
    quotedToCents: record.quotedToCents,
    confirmed: record.confirmedAt !== null,
    priceAccepted: acceptances.length > 0,
    dueCents: balance.dueCents,
    nextActions: nextActions(record, caller, {
      now: all.now,
      today: all.today.find((entry) => entry.locationId === record.locationId)!.day,
      priceAccepted: acceptances.length > 0,
    }),
  };
}

export async function shownRows(
  tx: Transaction,
  businessId: string,
  caller: Caller,
  records: AppointmentRecord[],
): Promise<AppointmentRow[]> {
  const all = await related(tx, businessId, records);
  return records.map((record) => shownRow(record, caller, all));
}

// ── What grooming waits for ─────────────────────────────────────────────────

/** The customer has accepted a price for this appointment at least once. */
export async function hasAcceptedPrice(tx: Transaction, businessId: string, appointmentId: string): Promise<boolean> {
  const [accepted] = await tx
    .select({ id: s.priceAcceptances.id })
    .from(s.priceAcceptances)
    .where(and(eq(s.priceAcceptances.businessId, businessId), eq(s.priceAcceptances.appointmentId, appointmentId)))
    .limit(1);
  return accepted !== undefined;
}

/**
 * What must be in place before grooming starts: an accepted price, the
 * required agreements signed and the required documents on file.
 */
export async function requirementsOf(
  tx: Transaction,
  businessId: string,
  record: AppointmentRecord,
  priceAccepted?: boolean,
): Promise<Appointment["requirements"]> {
  priceAccepted ??= await hasAcceptedPrice(tx, businessId, record.id);
  // A required agreement is missing until this household signs the text now in force.
  const { rows: unsigned } = await tx.execute<{ id: string; name_en: string; name_es: string }>(sql`
    select a.id, a.name_en, a.name_es
    from ${s.agreements} a
    where a.business_id = ${businessId} and a.required and a.retired_at is null
      and not exists (
        select 1 from ${s.agreementSignatures} g
        where g.business_id = a.business_id
          and g.agreement_version_id = (
            select v.id from ${s.agreementVersions} v
            where v.business_id = a.business_id and v.agreement_id = a.id
            order by v.number desc limit 1
          )
          and (g.pet_id is null or g.pet_id = ${record.petId})
          and g.customer_id in (
            select c.id from ${s.customers} c
            where c.business_id = a.business_id and (c.id = ${record.customerId} or c.merged_into_id = ${record.customerId})
          )
      )
    order by a.created_at, a.id
  `);
  const { requiredDocuments } = await documentsOf(tx, businessId, record.petId);
  return {
    priceAccepted,
    missingAgreements: unsigned.map((agreement) => ({
      agreementId: agreement.id,
      nameEn: agreement.name_en,
      nameEs: agreement.name_es,
    })),
    missingDocuments: requiredDocuments.filter((required) => required.state !== "accepted").map((required) => required.kind),
  };
}

// ── Records as they are shown ───────────────────────────────────────────────

export const shownSignature = (
  signature: typeof s.agreementSignatures.$inferSelect,
  agreementId: string,
  versionNumber: number,
): Appointment["signatures"][number] => ({
  id: signature.id,
  agreementId,
  agreementVersionId: signature.agreementVersionId,
  versionNumber,
  customerId: signature.customerId,
  contactId: signature.contactId,
  petId: signature.petId,
  appointmentId: signature.appointmentId,
  signedName: signature.signedName,
  language: signature.language,
  method: signature.method,
  hasFile: signature.fileKey !== null,
  signedAt: signature.signedAt.toISOString(),
  recordedBy: signature.recordedBy,
  recordedAt: signature.recordedAt.toISOString(),
});

export const shownNote = (note: typeof s.notes.$inferSelect): Appointment["notes"][number] => ({
  id: note.id,
  petId: note.petId,
  appointmentId: note.appointmentId,
  kind: note.kind,
  body: note.body,
  language: note.language,
  translation: note.translation,
  authorId: note.authorId,
  writtenAt: note.writtenAt.toISOString(),
  recordedAt: note.recordedAt.toISOString(),
});

export const shownPhoto = (photo: typeof s.photos.$inferSelect): Appointment["photos"][number] => ({
  id: photo.id,
  petId: photo.petId,
  appointmentId: photo.appointmentId,
  kind: photo.kind,
  takenBy: photo.takenBy,
  takenAt: photo.takenAt.toISOString(),
  recordedAt: photo.recordedAt.toISOString(),
});

// ── Money as it is shown ────────────────────────────────────────────────────

export const shownAcceptance = (
  acceptance: typeof s.priceAcceptances.$inferSelect,
  lines: (typeof s.priceAcceptanceLines.$inferSelect)[],
): Appointment["priceAcceptances"][number] => ({
  id: acceptance.id,
  appointmentId: acceptance.appointmentId,
  quotedFromCents: acceptance.quotedFromCents,
  quotedToCents: acceptance.quotedToCents,
  subtotalCents: acceptance.subtotalCents,
  discountCents: acceptance.discountCents,
  totalCents: acceptance.totalCents,
  acceptedByContactId: acceptance.acceptedByContactId,
  acceptedByName: acceptance.acceptedByName,
  method: acceptance.method,
  acceptedAt: acceptance.acceptedAt.toISOString(),
  recordedBy: acceptance.recordedBy,
  recordedAt: acceptance.recordedAt.toISOString(),
  lines: lines
    .filter((line) => line.acceptanceId === acceptance.id)
    .map((line) => ({
      id: line.id,
      kind: line.kind,
      serviceId: line.serviceId,
      surchargeId: line.surchargeId,
      labelEn: line.labelEn,
      labelEs: line.labelEs,
      amountCents: line.amountCents,
      reason: line.reason,
      approvedBy: line.approvedBy,
      position: line.position,
    })),
});

export const shownPayment = (payment: PaymentRecord): Appointment["payments"][number] => ({
  id: payment.id,
  appointmentId: payment.appointmentId,
  kind: payment.kind,
  amountCents: payment.amountCents,
  method: payment.method,
  reference: payment.reference,
  tipForId: payment.tipForId,
  answersId: payment.answersId,
  note: payment.note,
  recordedBy: payment.recordedBy,
  receivedAt: payment.receivedAt.toISOString(),
  recordedAt: payment.recordedAt.toISOString(),
});

/** How the pet likes to be groomed, and when that text took its present form. */
async function groomPreferenceOf(tx: Transaction, businessId: string, petId: string): Promise<Appointment["groomPreference"]> {
  const [pet] = await tx.select().from(s.pets).where(and(eq(s.pets.businessId, businessId), eq(s.pets.id, petId)));
  if (!pet?.preferences || !pet.preferencesLanguage) return undefined;
  // The history of the pet says when the text changed. A text it never changed came with the pet.
  const [written] = await tx
    .select({ at: s.auditLog.occurredAt })
    .from(s.auditLog)
    .where(
      and(
        eq(s.auditLog.businessId, businessId),
        eq(s.auditLog.entity, "pet"),
        eq(s.auditLog.entityId, petId),
        sql`${s.auditLog.changes} ? 'preferences'`,
      ),
    )
    .orderBy(desc(s.auditLog.occurredAt), desc(s.auditLog.id))
    .limit(1);
  return {
    text: pet.preferences,
    language: pet.preferencesLanguage,
    translation: pet.preferencesTranslation,
    writtenAt: (written?.at ?? pet.createdAt).toISOString(),
  };
}

// ── One appointment in full ─────────────────────────────────────────────────

export async function shownAppointment(
  tx: Transaction,
  businessId: string,
  caller: Caller,
  record: AppointmentRecord,
): Promise<Appointment> {
  const all = await related(tx, businessId, [record]);
  const contacts = await tx
    .select()
    .from(s.customerContacts)
    .where(
      and(
        eq(s.customerContacts.businessId, businessId),
        eq(s.customerContacts.customerId, record.customerId),
        sql`${s.customerContacts.archivedAt} is null`,
      ),
    )
    .orderBy(desc(s.customerContacts.isPrimary), asc(s.customerContacts.name), asc(s.customerContacts.id));
  const events = await tx
    .select()
    .from(s.appointmentEvents)
    .where(and(eq(s.appointmentEvents.businessId, businessId), eq(s.appointmentEvents.appointmentId, record.id)))
    .orderBy(asc(s.appointmentEvents.recordedAt), asc(s.appointmentEvents.id));
  const messages = await tx
    .select()
    .from(s.messageLog)
    .where(and(eq(s.messageLog.businessId, businessId), eq(s.messageLog.appointmentId, record.id)))
    .orderBy(asc(s.messageLog.createdAt), asc(s.messageLog.id));
  const lines = await tx
    .select()
    .from(s.priceAcceptanceLines)
    .where(
      and(
        eq(s.priceAcceptanceLines.businessId, businessId),
        among(
          s.priceAcceptanceLines.acceptanceId,
          all.acceptances.map((acceptance) => acceptance.id),
        ),
      ),
    )
    .orderBy(asc(s.priceAcceptanceLines.position), asc(s.priceAcceptanceLines.id));
  const signatures = await tx
    .select({
      signature: s.agreementSignatures,
      agreementId: s.agreementVersions.agreementId,
      number: s.agreementVersions.number,
    })
    .from(s.agreementSignatures)
    .innerJoin(
      s.agreementVersions,
      and(
        eq(s.agreementVersions.businessId, businessId),
        eq(s.agreementVersions.id, s.agreementSignatures.agreementVersionId),
      ),
    )
    .where(and(eq(s.agreementSignatures.businessId, businessId), eq(s.agreementSignatures.appointmentId, record.id)))
    .orderBy(asc(s.agreementSignatures.recordedAt), asc(s.agreementSignatures.id));
  const notes = await tx.select().from(s.notes).where(and(eq(s.notes.businessId, businessId), eq(s.notes.appointmentId, record.id))).orderBy(asc(s.notes.writtenAt), asc(s.notes.id));
  const photos = await tx.select().from(s.photos).where(and(eq(s.photos.businessId, businessId), eq(s.photos.appointmentId, record.id))).orderBy(asc(s.photos.takenAt), asc(s.photos.id));

  const groomPreference = await groomPreferenceOf(tx, businessId, record.petId);
  const requirements = await requirementsOf(tx, businessId, record, all.acceptances.length > 0);
  const row = shownRow(record, caller, all);
  const iso = (value: Date | null) => value?.toISOString() ?? null;

  return {
    ...row,
    groupId: record.groupId,
    depositRequiredCents: record.depositRequiredCents,
    ...(groomPreference ? { groomPreference } : {}),
    contacts: contacts.map(shownContact),
    services: all.services.map((service) => ({
      serviceId: service.serviceId,
      kind: service.kind,
      nameEn: service.nameEn,
      nameEs: service.nameEs,
      bathMinutes: service.bathMinutes,
      finishMinutes: service.finishMinutes,
      quotedFromCents: service.quotedFromCents,
      quotedToCents: service.quotedToCents,
    })),
    confirmation:
      record.confirmedAt && record.confirmedBy
        ? { confirmedAt: record.confirmedAt.toISOString(), confirmedBy: record.confirmedBy }
        : null,
    outcome: record.outcome,
    outcomeReason: record.outcomeReason,
    cancellationReason: record.cancellationReason,
    release:
      record.releasedAt && record.releasedToName !== null
        ? {
            releasedToContactId: record.releasedToContactId,
            releasedToName: record.releasedToName,
            releaseAuthorizedBy: record.releaseAuthorizedBy,
            releasedAt: record.releasedAt.toISOString(),
          }
        : null,
    events: events.map((event) => ({
      id: event.id,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      actorId: event.actorId,
      occurredAt: event.occurredAt.toISOString(),
      recordedAt: event.recordedAt.toISOString(),
      exceptionReason: event.exceptionReason,
      correctionReason: event.correctionReason,
    })),
    messages: messages.map((message) => ({
      id: message.id,
      event: message.event,
      status: message.status,
      appointmentEventId: message.appointmentEventId,
      createdAt: message.createdAt.toISOString(),
      sentAt: iso(message.sentAt),
    })),
    priceAcceptances: all.acceptances.map((acceptance) => shownAcceptance(acceptance, lines)),
    signatures: signatures.map(({ signature, agreementId, number }) => shownSignature(signature, agreementId, number)),
    notes: notes.map(shownNote),
    photos: photos.map(shownPhoto),
    payments: all.payments.map(shownPayment),
    balance: balanceOf(all.acceptances, all.payments),
    requirements,
  };
}

/**
 * Waits for a merge of households to finish and keeps the next one out. A
 * change to an appointment asks for this before it holds the appointment,
 * because a merge holds the same two things in that order.
 */
export async function awayFromMerges(tx: Transaction, businessId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtextextended(${`${businessId}:merge`}, 0))`);
}

/** A contact of the appointment's household, listed or archived. */
export async function householdContact(tx: Transaction, businessId: string, customerId: string, contactId: string) {
  const [contact] = await tx
    .select()
    .from(s.customerContacts)
    .where(
      and(
        eq(s.customerContacts.businessId, businessId),
        eq(s.customerContacts.customerId, customerId),
        eq(s.customerContacts.id, contactId),
      ),
    );
  return contact;
}

/**
 * One appointment, or the refusal that fits: unknown, or not on a groomer's
 * assignments. With `hold`, nobody else changes it until this change ends.
 */
export async function appointmentFor(
  tx: Transaction,
  businessId: string,
  caller: Caller,
  id: string,
  hold = false,
): Promise<AppointmentRecord> {
  if (hold) await awayFromMerges(tx, businessId);
  const query = tx.select().from(s.appointments).where(oneAppointment(businessId, id));
  const [record] = await (hold ? query.for("no key update") : query);
  if (!record) throw notFound();
  if (hold) {
    // The history and the prices of an appointment are read in the order their changes began.
    const { rows } = await tx.execute<{ overtaken: boolean }>(sql`
      select (
        exists (
          select 1 from ${s.appointmentEvents} e
          where e.business_id = ${businessId} and e.appointment_id = ${id} and e.recorded_at >= transaction_timestamp()
        ) or exists (
          select 1 from ${s.priceAcceptances} p
          where p.business_id = ${businessId} and p.appointment_id = ${id} and p.recorded_at >= transaction_timestamp()
        )
      ) as overtaken
    `);
    if (rows[0]!.overtaken) throw new Overtaken();
  }
  if (!caller.isOffice && record.groomerId !== caller.id && record.batherId !== caller.id) {
    throw new Refusal(403, "forbidden");
  }
  return record;
}

export const getAppointment = salonRoute("getAppointment", { ids: ["appointmentId"] }, async ({ tx, businessId, caller, ids }) =>
  shownAppointment(tx, businessId, caller, await appointmentFor(tx, businessId, caller, ids.appointmentId)),
);

// ── Lists ───────────────────────────────────────────────────────────────────

/** The place in the list where a page ended: the drop-off time and the id. */
function readCursor(cursor: string): { at: Date; id: string } {
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [unknown, unknown];
    const time = checked(at, instantSchema);
    if (typeof id === "string" && isId(id)) return { at: new Date(time), id: id.toLowerCase() };
  } catch {
    // Falls through: whatever was wrong with it, it is not a cursor of this list.
  }
  throw invalid("cursor");
}

export const listAppointments = salonRoute(
  "listAppointments",
  { query: listAppointmentsQuerySchema, lists: ["status"] },
  async ({ tx, businessId, caller, query }) => {
    const after = query.cursor === undefined ? undefined : readCursor(query.cursor);
    const records = await tx
      .select()
      .from(s.appointments)
      .where(
        and(
          eq(s.appointments.businessId, businessId),
          caller.isOffice ? undefined : assignedTo(caller.id),
          query.from ? gte(s.appointments.serviceDate, query.from) : undefined,
          query.to ? lte(s.appointments.serviceDate, query.to) : undefined,
          query.locationId ? eq(s.appointments.locationId, query.locationId) : undefined,
          query.groomerId ? assignedTo(query.groomerId) : undefined,
          query.petId ? eq(s.appointments.petId, query.petId) : undefined,
          query.customerId ? eq(s.appointments.customerId, query.customerId) : undefined,
          query.status ? inArray(s.appointments.status, query.status) : undefined,
          after
            ? or(
                gt(s.appointments.dropOffFrom, after.at),
                and(eq(s.appointments.dropOffFrom, after.at), gt(s.appointments.id, after.id)),
              )
            : undefined,
        ),
      )
      .orderBy(asc(s.appointments.dropOffFrom), asc(s.appointments.id))
      .limit(query.limit + 1);
    const page = records.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await shownRows(tx, businessId, caller, page),
      nextCursor:
        records.length > query.limit && last
          ? Buffer.from(JSON.stringify([last.dropOffFrom.toISOString(), last.id])).toString("base64url")
          : null,
    };
  },
);

// ── Loads: appointments as they count against the limits ────────────────────

/**
 * The minutes of an appointment's services. The names are written out because
 * a column of the outer query has to be told apart from one of the inner.
 */
const minutes = (column: "bath_minutes" | "finish_minutes") => sql<number>`coalesce((
  select sum(x.${sql.raw(column)}) from appointment_services x
  where x.business_id = appointments.business_id and x.appointment_id = appointments.id
), 0)::int`;

/** Every appointment of the salon that holds a place on a day or during a stretch of time. */
export async function loadsOn(
  tx: Transaction,
  businessId: string,
  serviceDate: string,
  during?: { start: Date; end: Date },
): Promise<(Load & { status: Status })[]> {
  const rows = await tx
    .select({
      record: s.appointments,
      bathMinutes: minutes("bath_minutes"),
      finishMinutes: minutes("finish_minutes"),
    })
    .from(s.appointments)
    .where(
      and(
        eq(s.appointments.businessId, businessId),
        notInArray(s.appointments.status, freed),
        or(
          eq(s.appointments.serviceDate, serviceDate),
          during
            ? and(sql`${s.appointments.dropOffFrom} < ${during.end}`, sql`${s.appointments.expectedPickupAt} > ${during.start}`)
            : undefined,
        ),
      ),
    );
  return rows.map(({ record, bathMinutes, finishMinutes }) => ({
    id: record.id,
    locationId: record.locationId,
    serviceDate: record.serviceDate,
    groomerId: record.groomerId,
    batherId: record.batherId,
    units: record.capacityUnits,
    from: record.dropOffFrom,
    to: record.dropOffTo,
    bathMinutes,
    finishMinutes,
    leftAt: record.releasedAt,
    status: record.status,
  }));
}

// ── One day at a location ───────────────────────────────────────────────────

export const getDay = salonRoute(
  "getDay",
  { ids: ["locationId"], days: ["serviceDate"] },
  async ({ tx, businessId, caller, ids }): Promise<Day> => {
    const [location] = await tx
      .select()
      .from(s.locations)
      .where(and(eq(s.locations.businessId, businessId), eq(s.locations.id, ids.locationId)));
    if (!location) throw notFound();
    const serviceDate = ids.serviceDate;
    const records = await tx
      .select()
      .from(s.appointments)
      .where(
        and(
          eq(s.appointments.businessId, businessId),
          eq(s.appointments.locationId, location.id),
          eq(s.appointments.serviceDate, serviceDate),
          caller.isOffice ? undefined : assignedTo(caller.id),
        ),
      )
      .orderBy(asc(s.appointments.dropOffFrom), asc(s.appointments.id));

    // The limits count every appointment of the day, whoever is asking.
    const loads = await loadsOn(tx, businessId, serviceDate);
    const here = loads.filter((load) => load.locationId === location.id);
    const people = [...new Set(here.flatMap((load) => parts(load).map((part) => part.person)))].filter(
      (person) => caller.isOffice || person === caller.id,
    );
    const staff = await tx
      .select({
        id: s.memberships.id,
        name: s.memberships.name,
        maxPetsPerDay: s.memberships.maxPetsPerDay,
        maxPetsAtOnce: s.memberships.maxPetsAtOnce,
      })
      .from(s.memberships)
      .where(and(eq(s.memberships.businessId, businessId), among(s.memberships.id, people)))
      .orderBy(asc(s.memberships.name), asc(s.memberships.id));
    const units = (some: typeof loads) => some.reduce((sum, load) => sum + load.units, 0);

    // What needs a person to look at it.
    const now = await nowAt(tx, location.timeZone);
    const visible = records.map((record) => record.id);
    const failed = await tx
      .select({ id: s.messageLog.id, appointmentId: s.messageLog.appointmentId })
      .from(s.messageLog)
      .where(
        and(
          eq(s.messageLog.businessId, businessId),
          eq(s.messageLog.status, "failed"),
          among(s.messageLog.appointmentId, visible),
        ),
      )
      .orderBy(asc(s.messageLog.createdAt), asc(s.messageLog.id));
    // Changes made offline that could not be applied belong to no one day, so they show on today's.
    const flagged =
      caller.isOffice && serviceDate === now.day
        ? await tx
            .select({ id: s.clientChanges.id })
            .from(s.clientChanges)
            .where(and(eq(s.clientChanges.businessId, businessId), eq(s.clientChanges.outcome, "flagged")))
            .orderBy(asc(s.clientChanges.receivedAt), asc(s.clientChanges.id))
            .limit(100)
        : [];
    // Someone who left still has appointments. The ones of later days show on today's too, or nobody would look in time.
    const left = tx
      .select({ id: s.memberships.id })
      .from(s.memberships)
      .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.status, "removed")));
    const orphaned =
      caller.isOffice && serviceDate >= now.day
        ? await tx
            .select()
            .from(s.appointments)
            .where(
              and(
                eq(s.appointments.businessId, businessId),
                eq(s.appointments.locationId, location.id),
                serviceDate === now.day ? gte(s.appointments.serviceDate, serviceDate) : eq(s.appointments.serviceDate, serviceDate),
                inArray(s.appointments.status, ["scheduled", "checked_in", "in_progress"]),
                or(inArray(s.appointments.groomerId, left), inArray(s.appointments.batherId, left)),
              ),
            )
            .orderBy(asc(s.appointments.dropOffFrom), asc(s.appointments.id))
            .limit(100)
        : [];
    const [hours] = await tx
      .select({ closesAt: s.locationHours.closesAt })
      .from(s.locationHours)
      .where(
        and(
          eq(s.locationHours.businessId, businessId),
          eq(s.locationHours.locationId, location.id),
          eq(s.locationHours.weekday, weekdayOf(serviceDate)),
        ),
      );
    const [closing] = hours ? await instantsAt(tx, location.timeZone, serviceDate, [hours.closesAt]) : [];
    const item = (kind: Day["attention"][number]["kind"], appointmentId: string | null) => ({
      kind,
      appointmentId,
      messageId: null,
      changeId: null,
      appointment: null,
    });

    return {
      locationId: location.id,
      serviceDate,
      appointments: await shownRows(tx, businessId, caller, records),
      occupancy: {
        holdingPlaces: location.holdingPlaces,
        plannedPeakPlaces: peakPlaces(here),
        occupiedPlaces: units(here.filter((load) => onSite.includes(load.status))),
      },
      groomers: staff.map((member) => ({
        groomer: { id: member.id, name: member.name },
        bookedPlaces: bookedPlaces(loads, member.id, serviceDate),
        maxPetsPerDay: member.maxPetsPerDay,
        inCarePlaces: units(
          loads.filter(
            (load) =>
              (load.status === "checked_in" || load.status === "in_progress") &&
              parts(load).some((part) => part.person === member.id),
          ),
        ),
        maxPetsAtOnce: member.maxPetsAtOnce,
      })),
      attention: [
        ...records
          .filter((record) => record.status === "scheduled" && record.confirmedAt === null)
          .map((record) => item("unconfirmed_appointment", record.id)),
        ...failed.map((message) => ({ ...item("failed_message", message.appointmentId), messageId: message.id })),
        ...flagged.map((change) => ({ ...item("flagged_change", null), changeId: change.id })),
        ...records
          .filter((record) => closing && now.instant > closing && onSite.includes(record.status))
          .map((record) => item("pet_on_site_after_closing", record.id)),
        ...(await shownRows(tx, businessId, caller, orphaned)).map((row) => ({ ...item("groomer_left", row.id), appointment: row })),
      ],
    };
  },
);
