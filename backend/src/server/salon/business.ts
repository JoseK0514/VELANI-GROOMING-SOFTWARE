import { eq } from "drizzle-orm";
import type { Business } from "@/contract/schemas";
import { updateBusinessBodySchema } from "@/contract/schemas";
import { toBusiness } from "@/server/account/business";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { difference, notFound, salonRoute } from "./scope";

const settings = [
  "name",
  "language",
  "offersDropOffWindows",
  "offersExactTimes",
  "largeDogsCountDouble",
  "commissionAfterDiscounts",
  "tipsGoToGroomer",
  "requiresVaccinationRecord",
  "noShowLimit",
] as const;

export const getBusiness = salonRoute("getBusiness", {}, async ({ tx, businessId }): Promise<Business> => {
  const [row] = await tx.select().from(s.businesses).where(eq(s.businesses.id, businessId));
  if (!row) throw notFound();
  return toBusiness(row);
});

export const updateBusiness = salonRoute(
  "updateBusiness",
  { body: updateBusinessBodySchema },
  async ({ tx, businessId, body, audit }): Promise<Business> => {
    const { version, ...changes } = body;
    const [before] = await tx.select().from(s.businesses).where(eq(s.businesses.id, businessId)).for("no key update");
    if (!before) throw notFound();
    if (before.version !== version) throw new Refusal(409, "version_conflict");
    const wanted = { ...before, ...changes };
    if (!wanted.offersDropOffWindows && !wanted.offersExactTimes) {
      throw new Refusal(422, "validation_failed", {
        fields: [
          { path: "offersDropOffWindows", code: "invalid" },
          { path: "offersExactTimes", code: "invalid" },
        ],
      });
    }
    const changed = difference(before, wanted, settings);
    if (Object.keys(changed).length === 0) return toBusiness(before);
    const [after] = await tx
      .update(s.businesses)
      .set(changes)
      .where(eq(s.businesses.id, businessId))
      .returning();
    await audit({ action: "updated", entity: "business", entityId: businessId, changes: changed });
    return toBusiness(after!);
  },
);
