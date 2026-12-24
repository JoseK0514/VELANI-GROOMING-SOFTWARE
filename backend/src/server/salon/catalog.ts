import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  type agreementSchema,
  agreementVersionInputSchema,
  createAgreementBodySchema,
  createServiceBodySchema,
  createSurchargeBodySchema,
  type servicePriceSchema,
  type serviceSchema,
  type surchargeSchema,
  updateAgreementBodySchema,
  updateServiceBodySchema,
  updateSurchargeBodySchema,
} from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { canonical } from "@/server/http/route";
import { difference, invalid, notFound, salonRoute, taken } from "./scope";

type Service = z.infer<typeof serviceSchema>;
type ServiceRow = typeof s.services.$inferSelect;
type Price = z.infer<typeof servicePriceSchema>;
type Surcharge = z.infer<typeof surchargeSchema>;
type SurchargeRow = typeof s.surcharges.$inferSelect;
type Agreement = z.infer<typeof agreementSchema>;
type AgreementRow = typeof s.agreements.$inferSelect;

/** A yes or no in an address arrives as the text `true` or `false`. */
const includeRetiredQuery = z.object({
  includeRetired: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

/** Retiring and bringing back, as the one field the row keeps. */
const retirement = (retired: boolean | undefined, before: { retiredAt: Date | null }) =>
  retired === undefined || retired === (before.retiredAt !== null) ? {} : { retiredAt: retired ? new Date() : null };

// ── Services ────────────────────────────────────────────────────────────────

const serviceFields = ["nameEn", "nameEs", "kind", "bathMinutes", "finishMinutes", "position", "retiredAt"] as const;
const sizeOrder = s.petSize.enumValues;
const bySize = (prices: Price[]): Price[] =>
  [...prices].sort((a, b) => sizeOrder.indexOf(a.size) - sizeOrder.indexOf(b.size));

async function pricesOf(tx: Transaction, businessId: string, serviceIds: string[]) {
  if (serviceIds.length === 0) return [];
  return tx
    .select()
    .from(s.servicePrices)
    .where(and(eq(s.servicePrices.businessId, businessId), inArray(s.servicePrices.serviceId, serviceIds)))
    .orderBy(asc(s.servicePrices.size));
}

async function shownServices(tx: Transaction, businessId: string, rows: ServiceRow[]): Promise<Service[]> {
  const prices = await pricesOf(
    tx,
    businessId,
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({
    id: row.id,
    nameEn: row.nameEn,
    nameEs: row.nameEs,
    kind: row.kind,
    bathMinutes: row.bathMinutes,
    finishMinutes: row.finishMinutes,
    position: row.position,
    retiredAt: row.retiredAt?.toISOString() ?? null,
    version: row.version,
    prices: prices
      .filter((price) => price.serviceId === row.id)
      .map(({ size, priceFromCents, priceToCents }) => ({ size, priceFromCents, priceToCents })),
  }));
}

const oneService = (businessId: string, id: string) => and(eq(s.services.businessId, businessId), eq(s.services.id, id));

/** One price for each size, and no range that ends below where it starts. */
function checkPrices(prices: Price[]): void {
  prices.forEach((price, index) => {
    if (prices.findIndex((other) => other.size === price.size) !== index) throw taken(`prices.${index}.size`);
    if (price.priceToCents < price.priceFromCents) throw invalid(`prices.${index}.priceToCents`);
  });
}

/** A service takes some time: the bath, the finish, or both. */
function checkDuration(service: { bathMinutes: number; finishMinutes: number }): void {
  if (service.bathMinutes + service.finishMinutes > 0) return;
  throw new Refusal(422, "validation_failed", {
    fields: [
      { path: "bathMinutes", code: "invalid" },
      { path: "finishMinutes", code: "invalid" },
    ],
  });
}

export const listServices = salonRoute("listServices", { query: includeRetiredQuery }, async ({ tx, businessId, query }) => {
  const rows = await tx
    .select()
    .from(s.services)
    .where(and(eq(s.services.businessId, businessId), query.includeRetired ? undefined : isNull(s.services.retiredAt)))
    .orderBy(asc(s.services.position), asc(s.services.createdAt), asc(s.services.id));
  return { items: await shownServices(tx, businessId, rows) };
});

export const createService = salonRoute(
  "createService",
  { body: createServiceBodySchema },
  async ({ tx, businessId, body, audit }) => {
    const [existing] = await tx.select({ id: s.services.id }).from(s.services).where(oneService(businessId, body.id));
    if (existing) throw taken("id");
    checkDuration(body);
    checkPrices(body.prices);
    const { prices, position, ...fields } = body;
    const [last] = await tx
      .select({ position: sql<number | null>`max(${s.services.position})` })
      .from(s.services)
      .where(eq(s.services.businessId, businessId));
    const [row] = await tx
      .insert(s.services)
      .values({
        businessId,
        ...fields,
        // Without a position the service goes to the end of the salon's list.
        position: position ?? Math.min(1000, (last?.position ?? -1) + 1),
      })
      .returning();
    if (prices.length > 0) {
      await tx.insert(s.servicePrices).values(prices.map((price) => ({ businessId, serviceId: body.id, ...price })));
    }
    await audit({ action: "created", entity: "service", entityId: body.id });
    return (await shownServices(tx, businessId, [row!]))[0];
  },
);

export const updateService = salonRoute(
  "updateService",
  { ids: ["serviceId"], body: updateServiceBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const { version, retired, prices, ...changes } = body;
    const [before] = await tx.select().from(s.services).where(oneService(businessId, ids.serviceId)).for("no key update");
    if (!before) throw notFound();
    if (before.version !== version) throw new Refusal(409, "version_conflict");
    const set = { ...changes, ...retirement(retired, before) };
    const wanted = { ...before, ...set };
    checkDuration(wanted);
    const changed = difference(before, wanted, serviceFields);

    if (prices) {
      checkPrices(prices);
      const current = (await pricesOf(tx, businessId, [before.id])).map(
        ({ size, priceFromCents, priceToCents }): Price => ({ size, priceFromCents, priceToCents }),
      );
      const next = bySize(prices);
      if (canonical(current) !== canonical(next)) {
        changed.prices = { from: current, to: next };
        await tx
          .delete(s.servicePrices)
          .where(and(eq(s.servicePrices.businessId, businessId), eq(s.servicePrices.serviceId, before.id)));
        if (next.length > 0) {
          await tx.insert(s.servicePrices).values(next.map((price) => ({ businessId, serviceId: before.id, ...price })));
        }
      }
    }
    if (Object.keys(changed).length === 0) return (await shownServices(tx, businessId, [before]))[0];

    // New prices alone still raise the service's version, so two people
    // editing the same price list cannot overwrite each other.
    const [after] = await tx
      .update(s.services)
      .set(Object.keys(set).length > 0 ? set : { position: before.position })
      .where(oneService(businessId, before.id))
      .returning();
    await audit({ action: "updated", entity: "service", entityId: before.id, changes: changed });
    return (await shownServices(tx, businessId, [after!]))[0];
  },
);

// ── Extra charges ───────────────────────────────────────────────────────────

const surchargeFields = ["nameEn", "nameEs", "amountCents", "retiredAt"] as const;
const oneSurcharge = (businessId: string, id: string) =>
  and(eq(s.surcharges.businessId, businessId), eq(s.surcharges.id, id));

const shownSurcharge = (row: SurchargeRow): Surcharge => ({
  id: row.id,
  nameEn: row.nameEn,
  nameEs: row.nameEs,
  amountCents: row.amountCents,
  retiredAt: row.retiredAt?.toISOString() ?? null,
  version: row.version,
});

export const listSurcharges = salonRoute(
  "listSurcharges",
  { query: includeRetiredQuery },
  async ({ tx, businessId, query }) => {
    const rows = await tx
      .select()
      .from(s.surcharges)
      .where(
        and(eq(s.surcharges.businessId, businessId), query.includeRetired ? undefined : isNull(s.surcharges.retiredAt)),
      )
      .orderBy(asc(s.surcharges.createdAt), asc(s.surcharges.id));
    return { items: rows.map(shownSurcharge) };
  },
);

export const createSurcharge = salonRoute(
  "createSurcharge",
  { body: createSurchargeBodySchema },
  async ({ tx, businessId, body, audit }) => {
    const [existing] = await tx
      .select({ id: s.surcharges.id })
      .from(s.surcharges)
      .where(oneSurcharge(businessId, body.id));
    if (existing) throw taken("id");
    const [row] = await tx
      .insert(s.surcharges)
      .values({ businessId, ...body })
      .returning();
    await audit({ action: "created", entity: "surcharge", entityId: body.id });
    return shownSurcharge(row!);
  },
);

export const updateSurcharge = salonRoute(
  "updateSurcharge",
  { ids: ["surchargeId"], body: updateSurchargeBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const { version, retired, ...changes } = body;
    const [before] = await tx
      .select()
      .from(s.surcharges)
      .where(oneSurcharge(businessId, ids.surchargeId))
      .for("no key update");
    if (!before) throw notFound();
    if (before.version !== version) throw new Refusal(409, "version_conflict");
    const set = { ...changes, ...retirement(retired, before) };
    const changed = difference(before, { ...before, ...set }, surchargeFields);
    if (Object.keys(changed).length === 0) return shownSurcharge(before);
    const [after] = await tx.update(s.surcharges).set(set).where(oneSurcharge(businessId, before.id)).returning();
    await audit({ action: "updated", entity: "surcharge", entityId: before.id, changes: changed });
    return shownSurcharge(after!);
  },
);

// ── Agreements ──────────────────────────────────────────────────────────────

const agreementFields = ["nameEn", "nameEs", "required", "retiredAt"] as const;
const oneAgreement = (businessId: string, id: string) =>
  and(eq(s.agreements.businessId, businessId), eq(s.agreements.id, id));

/** The agreements with the text in force: the version with the highest number. */
async function shownAgreements(tx: Transaction, businessId: string, rows: AgreementRow[]): Promise<Agreement[]> {
  if (rows.length === 0) return [];
  const versions = await tx
    .select()
    .from(s.agreementVersions)
    .where(
      and(
        eq(s.agreementVersions.businessId, businessId),
        inArray(
          s.agreementVersions.agreementId,
          rows.map((row) => row.id),
        ),
      ),
    )
    .orderBy(desc(s.agreementVersions.number));
  return rows.map((row) => {
    const current = versions.find((version) => version.agreementId === row.id)!;
    return {
      id: row.id,
      kind: row.kind,
      nameEn: row.nameEn,
      nameEs: row.nameEs,
      required: row.required,
      retiredAt: row.retiredAt?.toISOString() ?? null,
      version: row.version,
      currentVersion: {
        id: current.id,
        number: current.number,
        textEn: current.textEn,
        textEs: current.textEs,
        publishedAt: current.publishedAt.toISOString(),
      },
    };
  });
}

async function freeVersionId(tx: Transaction, businessId: string, id: string, path: string): Promise<void> {
  const [existing] = await tx
    .select({ id: s.agreementVersions.id })
    .from(s.agreementVersions)
    .where(and(eq(s.agreementVersions.businessId, businessId), eq(s.agreementVersions.id, id)));
  if (existing) throw taken(path);
}

export const listAgreements = salonRoute("listAgreements", {}, async ({ tx, businessId }) => {
  const rows = await tx
    .select()
    .from(s.agreements)
    .where(eq(s.agreements.businessId, businessId))
    .orderBy(asc(s.agreements.createdAt), asc(s.agreements.id));
  return { items: await shownAgreements(tx, businessId, rows) };
});

export const createAgreement = salonRoute(
  "createAgreement",
  { body: createAgreementBodySchema },
  async ({ tx, businessId, caller, body, audit }) => {
    const [existing] = await tx
      .select({ id: s.agreements.id })
      .from(s.agreements)
      .where(oneAgreement(businessId, body.id));
    if (existing) throw taken("id");
    await freeVersionId(tx, businessId, body.firstVersion.id, "firstVersion.id");
    const { firstVersion, ...fields } = body;
    const [row] = await tx
      .insert(s.agreements)
      .values({ businessId, ...fields })
      .returning();
    await tx.insert(s.agreementVersions).values({
      businessId,
      id: firstVersion.id,
      agreementId: body.id,
      number: 1,
      textEn: firstVersion.textEn,
      textEs: firstVersion.textEs,
      publishedBy: caller.id,
    });
    await audit({ action: "created", entity: "agreement", entityId: body.id });
    return (await shownAgreements(tx, businessId, [row!]))[0];
  },
);

export const updateAgreement = salonRoute(
  "updateAgreement",
  { ids: ["agreementId"], body: updateAgreementBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const { version, retired, ...changes } = body;
    const [before] = await tx
      .select()
      .from(s.agreements)
      .where(oneAgreement(businessId, ids.agreementId))
      .for("no key update");
    if (!before) throw notFound();
    if (before.version !== version) throw new Refusal(409, "version_conflict");
    const set = { ...changes, ...retirement(retired, before) };
    const changed = difference(before, { ...before, ...set }, agreementFields);
    if (Object.keys(changed).length === 0) return (await shownAgreements(tx, businessId, [before]))[0];
    const [after] = await tx.update(s.agreements).set(set).where(oneAgreement(businessId, before.id)).returning();
    await audit({ action: "updated", entity: "agreement", entityId: before.id, changes: changed });
    return (await shownAgreements(tx, businessId, [after!]))[0];
  },
);

export const publishAgreementVersion = salonRoute(
  "publishAgreementVersion",
  { ids: ["agreementId"], body: agreementVersionInputSchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    // Holding the agreement makes two texts published at once take numbers in turn.
    const [agreement] = await tx
      .select()
      .from(s.agreements)
      .where(oneAgreement(businessId, ids.agreementId))
      .for("no key update");
    if (!agreement) throw notFound();
    await freeVersionId(tx, businessId, body.id, "id");
    const [latest] = await tx
      .select({ number: s.agreementVersions.number })
      .from(s.agreementVersions)
      .where(and(eq(s.agreementVersions.businessId, businessId), eq(s.agreementVersions.agreementId, agreement.id)))
      .orderBy(desc(s.agreementVersions.number))
      .limit(1);
    const number = (latest?.number ?? 0) + 1;
    if (number > 32767) throw invalid("agreementId", "too_long");
    await tx.insert(s.agreementVersions).values({
      businessId,
      id: body.id,
      agreementId: agreement.id,
      number,
      textEn: body.textEn,
      textEs: body.textEs,
      publishedBy: caller.id,
    });
    // The agreement shows a new text, so its own version moves too.
    const [after] = await tx
      .update(s.agreements)
      .set({ required: agreement.required })
      .where(oneAgreement(businessId, agreement.id))
      .returning();
    await audit({
      action: "version_published",
      entity: "agreement",
      entityId: agreement.id,
      changes: { number: { from: number - 1, to: number } },
    });
    return (await shownAgreements(tx, businessId, [after!]))[0];
  },
);
