import { and, asc, eq, inArray, isNull, ne, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { z } from "zod";
import {
  addPetAlertBodySchema,
  createPetBodySchema,
  type documentSchema,
  type petAlertSchema,
  type petSchema,
  type petServicePriceSchema,
  type petSummarySchema,
  replacePetServicePricesBodySchema,
  type requiredDocumentSchema,
  updatePetBodySchema,
} from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { canonical } from "@/server/http/route";
import { type Caller, difference, invalid, notFound, salonRoute, taken } from "./scope";

type Pet = z.infer<typeof petSchema>;
type PetRow = typeof s.pets.$inferSelect;
type PetSummary = z.infer<typeof petSummarySchema>;
type NewPet = z.infer<typeof createPetBodySchema>;
type PetAlert = z.infer<typeof petAlertSchema>;
type AlertRow = typeof s.petAlerts.$inferSelect;
type PetServicePrice = z.infer<typeof petServicePriceSchema>;
type Document = z.infer<typeof documentSchema>;
type RequiredDocument = z.infer<typeof requiredDocumentSchema>;

// ── What a groomer may see ──────────────────────────────────────────────────

/**
 * Whether a pet is on one of this person's assignments: an appointment where
 * they are the groomer or the bather. Someone who is only a groomer sees
 * those pets and their households, and nothing else of the salon's customers.
 */
export const onAssignments = (businessId: string, memberId: string, petId: AnyPgColumn | string): SQL =>
  sql`exists (
    select 1 from ${s.appointments}
    where ${s.appointments.businessId} = ${businessId}
      and ${s.appointments.petId} = ${petId}
      and (${s.appointments.groomerId} = ${memberId} or ${s.appointments.batherId} = ${memberId})
  )`;

const onePet = (businessId: string, id: string) => and(eq(s.pets.businessId, businessId), eq(s.pets.id, id));

/** The pet, for someone allowed to see it. With `hold`, kept for the rest of the transaction. */
export async function petFor(
  tx: Transaction,
  businessId: string,
  caller: Caller,
  petId: string,
  hold = false,
): Promise<PetRow> {
  const query = tx.select().from(s.pets).where(onePet(businessId, petId));
  const [pet] = await (hold ? query.for("no key update") : query);
  if (!pet) throw notFound();
  if (!caller.isOffice) {
    const { rows } = await tx.execute(sql`select ${onAssignments(businessId, caller.id, petId)} as mine`);
    if (rows[0]?.mine !== true) throw new Refusal(403, "forbidden");
  }
  return pet;
}

// ── Shapes ──────────────────────────────────────────────────────────────────

const shownPet = (row: PetRow): Pet => ({
  id: row.id,
  customerId: row.customerId,
  name: row.name,
  species: row.species,
  size: row.size,
  breed: row.breed,
  coatType: row.coatType,
  weightGrams: row.weightGrams,
  birthDate: row.birthDate,
  birthDateIsApproximate: row.birthDateIsApproximate,
  status: row.status,
  preferences: row.preferences,
  preferencesLanguage: row.preferencesLanguage,
  preferencesTranslation: row.preferencesTranslation,
  preferredGroomerId: row.preferredGroomerId,
  usualIntervalWeeks: row.usualIntervalWeeks,
  version: row.version,
});

const shownAlert = (row: AlertRow): PetAlert => ({
  id: row.id,
  petId: row.petId,
  code: row.code,
  detail: row.detail,
  detailLanguage: row.detailLanguage,
  detailTranslation: row.detailTranslation,
  createdBy: row.createdBy,
  createdAt: row.createdAt.toISOString(),
  removedBy: row.removedBy,
  removedAt: row.removedAt?.toISOString() ?? null,
});

const activeAlerts = (businessId: string, petIds: string[]) =>
  and(eq(s.petAlerts.businessId, businessId), inArray(s.petAlerts.petId, petIds), isNull(s.petAlerts.removedAt));

/**
 * The pets of some households as lists show them, by household. Someone who
 * is only a groomer gets the pets on their own assignments.
 */
export async function petSummaries(
  tx: Transaction,
  businessId: string,
  caller: Caller,
  customerIds: string[],
): Promise<Map<string, PetSummary[]>> {
  const found = new Map<string, PetSummary[]>(customerIds.map((id) => [id, []]));
  if (customerIds.length === 0) return found;
  const pets = await tx
    .select()
    .from(s.pets)
    .where(
      and(
        eq(s.pets.businessId, businessId),
        inArray(s.pets.customerId, customerIds),
        caller.isOffice ? undefined : onAssignments(businessId, caller.id, s.pets.id),
      ),
    )
    .orderBy(asc(s.pets.name), asc(s.pets.id));
  if (pets.length === 0) return found;
  const alerts = await tx
    .select({ petId: s.petAlerts.petId, code: s.petAlerts.code })
    .from(s.petAlerts)
    .where(
      activeAlerts(
        businessId,
        pets.map((pet) => pet.id),
      ),
    )
    .orderBy(asc(s.petAlerts.createdAt), asc(s.petAlerts.id));
  for (const pet of pets) {
    found.get(pet.customerId)!.push({
      id: pet.id,
      name: pet.name,
      species: pet.species,
      size: pet.size,
      status: pet.status,
      alertCodes: [...new Set(alerts.filter((alert) => alert.petId === pet.id).map((alert) => alert.code))],
    });
  }
  return found;
}

// ── Creating ────────────────────────────────────────────────────────────────

/** A preferred groomer is someone of this salon who grooms and has not been removed. */
async function checkPreferredGroomer(tx: Transaction, businessId: string, id: string, path: string): Promise<void> {
  const [member] = await tx
    .select({ id: s.memberships.id })
    .from(s.memberships)
    .where(
      and(
        eq(s.memberships.businessId, businessId),
        eq(s.memberships.id, id),
        eq(s.memberships.isGroomer, true),
        ne(s.memberships.status, "removed"),
      ),
    );
  if (!member) throw invalid(path);
}

/**
 * Adds pets to a household. `path` says where each pet sits in the request,
 * so a refusal names the right field.
 */
export async function addPets(
  tx: Transaction,
  businessId: string,
  customerId: string,
  pets: NewPet[],
  path: (index: number) => string,
): Promise<PetRow[]> {
  if (pets.length === 0) return [];
  const ids = pets.map((pet) => pet.id);
  const existing = await tx
    .select({ id: s.pets.id })
    .from(s.pets)
    .where(and(eq(s.pets.businessId, businessId), inArray(s.pets.id, ids)));
  for (const [index, pet] of pets.entries()) {
    if (ids.indexOf(pet.id) !== index || existing.some((row) => row.id === pet.id)) throw taken(`${path(index)}id`);
    if (pet.preferences !== undefined && pet.preferencesLanguage === undefined) {
      throw invalid(`${path(index)}preferencesLanguage`, "required");
    }
    if (pet.preferredGroomerId) {
      await checkPreferredGroomer(tx, businessId, pet.preferredGroomerId, `${path(index)}preferredGroomerId`);
    }
  }
  return tx
    .insert(s.pets)
    .values(
      pets.map((pet) => ({
        businessId,
        customerId,
        id: pet.id,
        name: pet.name,
        species: pet.species,
        size: pet.size,
        breed: pet.breed ?? null,
        coatType: pet.coatType ?? null,
        weightGrams: pet.weightGrams ?? null,
        birthDate: pet.birthDate ?? null,
        birthDateIsApproximate: pet.birthDateIsApproximate,
        preferences: pet.preferences ?? null,
        // A language without a text says nothing, so it is not kept.
        preferencesLanguage: pet.preferences === undefined ? null : (pet.preferencesLanguage ?? null),
        preferredGroomerId: pet.preferredGroomerId ?? null,
        usualIntervalWeeks: pet.usualIntervalWeeks ?? null,
      })),
    )
    .returning();
}

/** The household a change is about to touch. A merged household takes no more changes. */
export async function openCustomer(tx: Transaction, businessId: string, customerId: string) {
  const [customer] = await tx
    .select()
    .from(s.customers)
    .where(and(eq(s.customers.businessId, businessId), eq(s.customers.id, customerId)))
    .for("no key update");
  if (!customer) throw notFound();
  if (customer.mergedIntoId) throw invalid("customerId", "merged");
  return customer;
}

export const createPet = salonRoute(
  "createPet",
  { ids: ["customerId"], body: createPetBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    await openCustomer(tx, businessId, ids.customerId);
    const [row] = await addPets(tx, businessId, ids.customerId, [body], () => "");
    await audit({ action: "created", entity: "pet", entityId: body.id });
    return shownPet(row!);
  },
);

// ── Reading ─────────────────────────────────────────────────────────────────

async function servicePricesOf(tx: Transaction, businessId: string, petId: string): Promise<PetServicePrice[]> {
  return tx
    .select({
      serviceId: s.petServicePrices.serviceId,
      priceCents: s.petServicePrices.priceCents,
      durationMinutes: s.petServicePrices.durationMinutes,
    })
    .from(s.petServicePrices)
    .innerJoin(
      s.services,
      and(eq(s.services.businessId, s.petServicePrices.businessId), eq(s.services.id, s.petServicePrices.serviceId)),
    )
    .where(and(eq(s.petServicePrices.businessId, businessId), eq(s.petServicePrices.petId, petId)))
    .orderBy(asc(s.services.position), asc(s.services.createdAt), asc(s.services.id));
}

/** The better of two states toward starting a groom: accepted first, nothing last. */
const stateRank: Document["state"][] = ["accepted", "submitted", "expired", "rejected", "missing"];

/** A document as it is shown. An accepted one past its last day counts as expired. */
export const shownDocument = (row: typeof s.documents.$inferSelect, today: string): Document => ({
  id: row.id,
  petId: row.petId,
  kind: row.kind,
  label: row.label,
  state: row.status === "accepted" && row.expiresOn !== null && row.expiresOn < today ? "expired" : row.status,
  expiresOn: row.expiresOn,
  rejectionReason: row.rejectionReason,
  uploadedBy: row.uploadedBy,
  reviewedBy: row.reviewedBy,
  reviewedAt: row.reviewedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  version: row.version,
});

/** The salon's own day: today at its first location. */
export async function salonToday(tx: Transaction, businessId: string): Promise<string> {
  const { rows } = await tx.execute<{ today: string }>(sql`
    select (now() at time zone coalesce((
      select ${s.locations.timeZone} from ${s.locations}
      where ${s.locations.businessId} = ${businessId} and ${s.locations.archivedAt} is null
      order by ${s.locations.createdAt}, ${s.locations.id} limit 1
    ), 'UTC'))::date::text as today
  `);
  return rows[0]!.today;
}

/**
 * A pet's documents, and where it stands on each kind the salon requires. An
 * accepted document past its last day counts as expired. The day is the
 * salon's own: today at its first location.
 */
export async function documentsOf(tx: Transaction, businessId: string, petId: string) {
  const today = await salonToday(tx, businessId);
  const [salon] = await tx
    .select({ requiresVaccination: s.businesses.requiresVaccinationRecord })
    .from(s.businesses)
    .where(eq(s.businesses.id, businessId));
  const requiresVaccination = salon?.requiresVaccination ?? false;
  const stored = await tx
    .select()
    .from(s.documents)
    .where(and(eq(s.documents.businessId, businessId), eq(s.documents.petId, petId)))
    .orderBy(asc(s.documents.createdAt), asc(s.documents.id));
  const documents = stored.map((row) => shownDocument(row, today));
  const required: RequiredDocument[] = (requiresVaccination ? (["vaccination_record"] as const) : []).map((kind) => ({
    kind,
    state: documents
      .filter((document) => document.kind === kind)
      .reduce<Document["state"]>(
        (best, document) => (stateRank.indexOf(document.state) < stateRank.indexOf(best) ? document.state : best),
        "missing",
      ),
  }));
  return { documents, requiredDocuments: required };
}

export const getPet = salonRoute("getPet", { ids: ["petId"] }, async ({ tx, businessId, caller, ids }) => {
  const pet = await petFor(tx, businessId, caller, ids.petId);
  const alerts = await tx
    .select()
    .from(s.petAlerts)
    .where(activeAlerts(businessId, [pet.id]))
    .orderBy(asc(s.petAlerts.createdAt), asc(s.petAlerts.id));
  return {
    pet: shownPet(pet),
    alerts: alerts.map(shownAlert),
    servicePrices: await servicePricesOf(tx, businessId, pet.id),
    ...(await documentsOf(tx, businessId, pet.id)),
  };
});

// ── Changing ────────────────────────────────────────────────────────────────

const petFields = [
  "name",
  "species",
  "size",
  "breed",
  "coatType",
  "weightGrams",
  "birthDate",
  "birthDateIsApproximate",
  "status",
  "preferences",
  "preferencesLanguage",
  "preferredGroomerId",
  "usualIntervalWeeks",
] as const;

export const updatePet = salonRoute(
  "updatePet",
  { ids: ["petId"], body: updatePetBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const { version, ...changes } = body;
    const before = await petFor(tx, businessId, caller, ids.petId, true);
    if (before.version !== version) throw new Refusal(409, "version_conflict");

    const set: Partial<typeof s.pets.$inferInsert> = { ...changes };
    const text = "preferences" in changes ? changes.preferences : before.preferences;
    if (text === null || text === undefined) {
      // No text: no language and no translation either.
      set.preferencesLanguage = null;
      set.preferencesTranslation = null;
    } else if (text !== before.preferences) {
      // A new text says which language it is in, and waits for its translation.
      if (!changes.preferencesLanguage) throw invalid("preferencesLanguage", "required");
      set.preferencesTranslation = null;
    } else if (changes.preferencesLanguage && changes.preferencesLanguage !== before.preferencesLanguage) {
      set.preferencesTranslation = null;
    }
    if (changes.preferredGroomerId && changes.preferredGroomerId !== before.preferredGroomerId) {
      await checkPreferredGroomer(tx, businessId, changes.preferredGroomerId, "preferredGroomerId");
    }

    const changed = difference(before, { ...before, ...set }, petFields);
    if (Object.keys(changed).length === 0) return shownPet(before);
    const [after] = await tx.update(s.pets).set(set).where(onePet(businessId, before.id)).returning();
    await audit({ action: "updated", entity: "pet", entityId: before.id, changes: changed });
    return shownPet(after!);
  },
);

// ── Alerts ──────────────────────────────────────────────────────────────────

export const addPetAlert = salonRoute(
  "addPetAlert",
  { ids: ["petId"], body: addPetAlertBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    // Holding the pet makes two people adding the same alert take turns.
    const pet = await petFor(tx, businessId, caller, ids.petId, true);
    if (body.code === "other" && body.detail === undefined) throw invalid("detail", "required");
    if (body.detail !== undefined && body.detailLanguage === undefined) throw invalid("detailLanguage", "required");
    const [existing] = await tx
      .select({ id: s.petAlerts.id })
      .from(s.petAlerts)
      .where(and(eq(s.petAlerts.businessId, businessId), eq(s.petAlerts.id, body.id)));
    if (existing) throw taken("id");
    if (body.code !== "other") {
      // Each alert of the fixed list shows once. `other` can say several things.
      const [same] = await tx
        .select({ id: s.petAlerts.id })
        .from(s.petAlerts)
        .where(and(activeAlerts(businessId, [pet.id]), eq(s.petAlerts.code, body.code)));
      if (same) throw taken("code");
    }
    const [row] = await tx
      .insert(s.petAlerts)
      .values({
        businessId,
        id: body.id,
        petId: pet.id,
        code: body.code,
        detail: body.detail ?? null,
        detailLanguage: body.detail === undefined ? null : (body.detailLanguage ?? null),
        createdBy: caller.id,
      })
      .returning();
    await audit({ action: "alert_added", entity: "pet", entityId: pet.id, changes: { code: body.code } });
    return shownAlert(row!);
  },
);

export const removePetAlert = salonRoute(
  "removePetAlert",
  { ids: ["petId", "alertId"] },
  async ({ tx, businessId, caller, ids, audit }) => {
    const pet = await petFor(tx, businessId, caller, ids.petId, true);
    const mine = and(
      eq(s.petAlerts.businessId, businessId),
      eq(s.petAlerts.id, ids.alertId),
      eq(s.petAlerts.petId, pet.id),
    );
    const [alert] = await tx.select().from(s.petAlerts).where(mine);
    if (!alert) throw notFound();
    if (alert.removedAt) return shownAlert(alert);
    const [after] = await tx
      .update(s.petAlerts)
      .set({ removedBy: caller.id, removedAt: new Date() })
      .where(mine)
      .returning();
    await audit({ action: "alert_removed", entity: "pet", entityId: pet.id, changes: { code: alert.code } });
    return shownAlert(after!);
  },
);

// ── Prices agreed for one pet ───────────────────────────────────────────────

export const replacePetServicePrices = salonRoute(
  "replacePetServicePrices",
  { ids: ["petId"], body: replacePetServicePricesBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const pet = await petFor(tx, businessId, caller, ids.petId, true);
    const wanted = body.prices;
    const serviceIds = wanted.map((price) => price.serviceId);
    const known =
      serviceIds.length === 0
        ? []
        : await tx
            .select({ id: s.services.id })
            .from(s.services)
            .where(and(eq(s.services.businessId, businessId), inArray(s.services.id, serviceIds)));
    for (const [index, price] of wanted.entries()) {
      if (serviceIds.indexOf(price.serviceId) !== index) throw taken(`prices.${index}.serviceId`);
      if (!known.some((service) => service.id === price.serviceId)) throw invalid(`prices.${index}.serviceId`);
      if (price.priceCents === null && price.durationMinutes === null) {
        throw invalid(`prices.${index}.priceCents`, "required");
      }
    }
    const before = await servicePricesOf(tx, businessId, pet.id);
    const byService = (prices: PetServicePrice[]) =>
      canonical([...prices].sort((a, b) => a.serviceId.localeCompare(b.serviceId)));
    if (byService(before) === byService(wanted)) return { items: before };

    await tx
      .delete(s.petServicePrices)
      .where(and(eq(s.petServicePrices.businessId, businessId), eq(s.petServicePrices.petId, pet.id)));
    if (wanted.length > 0) {
      await tx.insert(s.petServicePrices).values(wanted.map((price) => ({ businessId, petId: pet.id, ...price })));
    }
    const after = await servicePricesOf(tx, businessId, pet.id);
    await audit({
      action: "service_prices_replaced",
      entity: "pet",
      entityId: pet.id,
      changes: { prices: { from: before, to: after } },
    });
    return { items: after };
  },
);
