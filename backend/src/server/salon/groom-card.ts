import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import { addNoteBodySchema, type groomCardSchema, listPetNotesQuerySchema } from "@/contract/schemas";
import * as s from "@/server/db/schema";
import { isId } from "@/server/http/route";
import { catalogOrder, inCatalog, shownNote, shownPhoto } from "./appointments";
import { petFor } from "./pets";
import { visitOf } from "./records";
import { invalid, salonRoute, taken } from "./scope";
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

export const listPetNotes = salonRoute(
  "listPetNotes",
  { ids: ["petId"], query: listPetNotesQuerySchema },
  async ({ tx, businessId, caller, ids, query }) => {
    const pet = await petFor(tx, businessId, caller, ids.petId);
    const after = query.cursor ? readCursor(query.cursor) : undefined;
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
        rows.length > query.limit && last
          ? Buffer.from(JSON.stringify([last.exact, last.note.id])).toString("base64url")
          : null,
    };
  },
);

// ── The groom card ──────────────────────────────────────────────────────────

export const getGroomCard = salonRoute("getGroomCard", { ids: ["petId"] }, async ({ tx, businessId, caller, ids }) => {
  const pet = await petFor(tx, businessId, caller, ids.petId);
  const alerts = await tx
    .select()
    .from(s.petAlerts)
    .where(and(eq(s.petAlerts.businessId, businessId), eq(s.petAlerts.petId, pet.id), isNull(s.petAlerts.removedAt)))
    .orderBy(s.petAlerts.createdAt, s.petAlerts.id);
  // The visits the pet went home from, the latest first.
  const visits = await tx
    .select({ id: s.appointments.id, serviceDate: s.appointments.serviceDate })
    .from(s.appointments)
    .where(
      and(
        eq(s.appointments.businessId, businessId),
        eq(s.appointments.petId, pet.id),
        eq(s.appointments.status, "completed"),
      ),
    )
    .orderBy(desc(s.appointments.serviceDate), desc(s.appointments.releasedAt), desc(s.appointments.id))
    .limit(earlierVisits + 1);
  const services = visits.length
    ? await tx
        .select({
          appointmentId: s.appointmentServices.appointmentId,
          nameEn: s.appointmentServices.nameEn,
          nameEs: s.appointmentServices.nameEs,
        })
        .from(s.appointmentServices)
        .innerJoin(s.services, inCatalog)
        .where(
          and(
            eq(s.appointmentServices.businessId, businessId),
            inArray(
              s.appointmentServices.appointmentId,
              visits.map((visit) => visit.id),
            ),
          ),
        )
        .orderBy(...catalogOrder)
    : [];
  const summary = (visit: (typeof visits)[number]) => ({
    appointmentId: visit.id,
    serviceDate: visit.serviceDate,
    serviceNames: services
      .filter((service) => service.appointmentId === visit.id)
      .map(({ nameEn, nameEs }) => ({ nameEn, nameEs })),
  });
  const [latest, ...earlier] = visits;
  const card: GroomCard = {
    petId: pet.id,
    preferences: pet.preferences,
    preferencesLanguage: pet.preferencesLanguage,
    preferencesTranslation: pet.preferencesTranslation,
    preferredGroomerId: pet.preferredGroomerId,
    usualIntervalWeeks: pet.usualIntervalWeeks,
    alerts: alerts.map((alert) => ({
      code: alert.code,
      detail: alert.detail,
      detailLanguage: alert.detailLanguage,
      detailTranslation: alert.detailTranslation,
    })),
    latestVisit: latest
      ? {
          ...summary(latest),
          notes: (
            await tx
              .select()
              .from(s.notes)
              .where(and(eq(s.notes.businessId, businessId), eq(s.notes.appointmentId, latest.id)))
              .orderBy(s.notes.writtenAt, s.notes.id)
          ).map(shownNote),
          photos: (
            await tx
              .select()
              .from(s.photos)
              .where(and(eq(s.photos.businessId, businessId), eq(s.photos.appointmentId, latest.id)))
              .orderBy(s.photos.takenAt, s.photos.id)
          ).map(shownPhoto),
        }
      : null,
    earlierVisits: earlier.map(summary),
  };
  return card;
});
