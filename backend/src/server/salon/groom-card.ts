import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import { addNoteBodySchema, type groomCardSchema, listPetNotesQuerySchema } from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { catalogOrder, inCatalog, shownNote, shownPhoto } from "./appointments";
import { momentCursor, readMomentCursor } from "./paging";
import { petFor } from "./pets";
import { visitOf } from "./records";
import { salonRoute, taken } from "./scope";
import { clockNow, noLater } from "./zone";

type GroomCard = z.infer<typeof groomCardSchema>;

/** How many earlier visits the card lists. */
const earlierVisits = 20;

// ── Notes ───────────────────────────────────────────────────────────────────

export const addNote = salonRoute(
  "addNote",
  { ids: ["petId"], body: addNoteBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const pet = await petFor(tx, businessId, caller, ids.petId);
    const [existing] = await tx
      .select({ id: s.notes.id })
      .from(s.notes)
      .where(and(eq(s.notes.businessId, businessId), eq(s.notes.id, body.id)));
    if (existing) throw taken("id");
    const appointmentId = await visitOf(tx, businessId, pet.id, body.appointmentId);
    const [row] = await tx
      .insert(s.notes)
      .values({
        businessId,
        id: body.id,
        petId: pet.id,
        appointmentId,
        kind: body.kind,
        body: body.body,
        language: body.language,
        authorId: caller.id,
        writtenAt: noLater(body.writtenAt, await clockNow(tx)),
      })
      .returning();
    await audit({ action: "note_added", entity: "pet", entityId: pet.id, changes: { noteId: body.id, kind: body.kind } });
    return shownNote(row!);
  },
);

/** The moment to the microsecond, so that a page boundary never skips or repeats a note. */
const exact = sql<string>`to_char(${s.notes.writtenAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export const listPetNotes = salonRoute(
  "listPetNotes",
  { ids: ["petId"], query: listPetNotesQuerySchema },
  async ({ tx, businessId, caller, ids, query }) => {
    const pet = await petFor(tx, businessId, caller, ids.petId);
    const after = query.cursor ? readMomentCursor(query.cursor) : undefined;
    const rows = await tx
      .select({ note: s.notes, exact })
      .from(s.notes)
      .where(
        and(
          eq(s.notes.businessId, businessId),
          eq(s.notes.petId, pet.id),
          query.appointmentId ? eq(s.notes.appointmentId, query.appointmentId) : undefined,
          query.kind ? eq(s.notes.kind, query.kind) : undefined,
          after ? sql`(${s.notes.writtenAt}, ${s.notes.id}) < (${after.at}::timestamptz, ${after.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(s.notes.writtenAt), desc(s.notes.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => shownNote(row.note)),
      nextCursor:
        rows.length > query.limit && last ? momentCursor(last.exact, last.note.id) : null,
    };
  },
);

// ── The groom card ──────────────────────────────────────────────────────────

type PetRow = typeof s.pets.$inferSelect;

/**
 * The groom cards of some pets, read together: a device asks for a day's
 * worth at once. A visit counts once the pet has gone home.
 */
export async function groomCards(tx: Transaction, businessId: string, pets: PetRow[]): Promise<GroomCard[]> {
  if (pets.length === 0) return [];
  const petIds = pets.map((pet) => pet.id);
  const alerts = await tx
    .select()
    .from(s.petAlerts)
    .where(and(eq(s.petAlerts.businessId, businessId), inArray(s.petAlerts.petId, petIds), isNull(s.petAlerts.removedAt)))
    .orderBy(s.petAlerts.createdAt, s.petAlerts.id);
  // The visits each pet went home from, the latest first, and no more than the card shows.
  const nth = sql<number>`row_number() over (
    partition by ${s.appointments.petId}
    order by ${s.appointments.serviceDate} desc, ${s.appointments.releasedAt} desc, ${s.appointments.id} desc)`;
  const ranked = tx.$with("ranked").as(
    tx
      .select({
        id: s.appointments.id,
        petId: s.appointments.petId,
        serviceDate: s.appointments.serviceDate,
        outcome: s.appointments.outcome,
        nth: nth.as("nth"),
      })
      .from(s.appointments)
      .where(
        and(
          eq(s.appointments.businessId, businessId),
          inArray(s.appointments.petId, petIds),
          eq(s.appointments.status, "completed"),
        ),
      ),
  );
  const visits = await tx
    .with(ranked)
    .select()
    .from(ranked)
    .where(sql`${ranked.nth} <= ${earlierVisits + 1}`)
    .orderBy(ranked.petId, ranked.nth);
  const visitIds = visits.map((visit) => visit.id);
  const latestIds = visits.filter((visit) => Number(visit.nth) === 1).map((visit) => visit.id);
  const services = visitIds.length
    ? await tx
        .select({
          appointmentId: s.appointmentServices.appointmentId,
          nameEn: s.appointmentServices.nameEn,
          nameEs: s.appointmentServices.nameEs,
        })
        .from(s.appointmentServices)
        .innerJoin(s.services, inCatalog)
        .where(and(eq(s.appointmentServices.businessId, businessId), inArray(s.appointmentServices.appointmentId, visitIds)))
        .orderBy(...catalogOrder)
    : [];
  const notes = latestIds.length
    ? await tx
        .select()
        .from(s.notes)
        .where(and(eq(s.notes.businessId, businessId), inArray(s.notes.appointmentId, latestIds)))
        .orderBy(s.notes.writtenAt, s.notes.id)
    : [];
  const photos = latestIds.length
    ? await tx
        .select()
        .from(s.photos)
        .where(and(eq(s.photos.businessId, businessId), inArray(s.photos.appointmentId, latestIds)))
        .orderBy(s.photos.takenAt, s.photos.id)
    : [];
  const summary = (visit: (typeof visits)[number]) => ({
    appointmentId: visit.id,
    serviceDate: visit.serviceDate,
    outcome: visit.outcome,
    serviceNames: services
      .filter((service) => service.appointmentId === visit.id)
      .map(({ nameEn, nameEs }) => ({ nameEn, nameEs })),
  });
  return pets.map((pet) => {
    const [latest, ...earlier] = visits.filter((visit) => visit.petId === pet.id);
    return {
      petId: pet.id,
      preferences: pet.preferences,
      preferencesLanguage: pet.preferencesLanguage,
      preferencesTranslation: pet.preferencesTranslation,
      preferredGroomerId: pet.preferredGroomerId,
      usualIntervalWeeks: pet.usualIntervalWeeks,
      alerts: alerts
        .filter((alert) => alert.petId === pet.id)
        .map((alert) => ({
          code: alert.code,
          detail: alert.detail,
          detailLanguage: alert.detailLanguage,
          detailTranslation: alert.detailTranslation,
        })),
      latestVisit: latest
        ? {
            ...summary(latest),
            notes: notes.filter((note) => note.appointmentId === latest.id).map(shownNote),
            photos: photos.filter((photo) => photo.appointmentId === latest.id).map(shownPhoto),
          }
        : null,
      earlierVisits: earlier.map(summary),
    };
  });
}

export const getGroomCard = salonRoute("getGroomCard", { ids: ["petId"] }, async ({ tx, businessId, caller, ids }) => {
  const pet = await petFor(tx, businessId, caller, ids.petId);
  return (await groomCards(tx, businessId, [pet]))[0]!;
});
