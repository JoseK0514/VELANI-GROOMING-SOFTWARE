import { and, eq, ne } from "drizzle-orm";
import type { Business, CreateBusinessBody } from "@/contract/schemas";
import { type Transaction, withBusiness, withUser } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";

const operation = "createBusiness";

/** JSON with its keys in order, because the database stores them in its own. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    part && typeof part === "object" && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => a.localeCompare(b)))
      : part,
  );

function toBusiness(row: typeof s.businesses.$inferSelect): Business {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    language: row.language,
    offersDropOffWindows: row.offersDropOffWindows,
    offersExactTimes: row.offersExactTimes,
    largeDogsCountDouble: row.largeDogsCountDouble,
    commissionAfterDiscounts: row.commissionAfterDiscounts,
    tipsGoToGroomer: row.tipsGoToGroomer,
    requiresVaccinationRecord: row.requiresVaccinationRecord,
    noShowLimit: row.noShowLimit,
    version: row.version,
  };
}

/** What a salon id that already exists means for this request. */
async function answerForExisting(
  tx: Transaction,
  userId: string,
  key: string,
  body: CreateBusinessBody,
): Promise<Business> {
  const [earlier] = await tx
    .select({ request: s.clientChanges.request, response: s.clientChanges.response })
    .from(s.clientChanges)
    .innerJoin(
      s.memberships,
      and(
        eq(s.memberships.businessId, s.clientChanges.businessId),
        eq(s.memberships.id, s.clientChanges.membershipId),
      ),
    )
    .where(
      and(
        eq(s.clientChanges.id, key),
        eq(s.clientChanges.operation, operation),
        eq(s.memberships.userId, userId),
      ),
    );
  // Someone else's salon, or this person's own under another key: the id is taken.
  if (!earlier) throw new Refusal(422, "validation_failed", { fields: [{ path: "id", code: "taken" }] });
  if (canonical(earlier.request) !== canonical(body)) throw new Refusal(409, "idempotency_key_reused");
  return earlier.response as Business;
}

/**
 * Creates a salon, its first location and the caller's owner membership in
 * one transaction, and records the request under its key so that sending it
 * again returns the same salon.
 */
export async function createBusiness(userId: string, key: string, body: CreateBusinessBody): Promise<Business> {
  // A key this person already used for another salon must not create a second one.
  const elsewhere = await withUser(userId, (tx) =>
    tx
      .select({ businessId: s.clientChanges.businessId })
      .from(s.clientChanges)
      .where(
        and(
          eq(s.clientChanges.id, key),
          eq(s.clientChanges.operation, operation),
          ne(s.clientChanges.businessId, body.id),
        ),
      ),
  );
  if (elsewhere.length > 0) throw new Refusal(409, "idempotency_key_reused");
  try {
    return await create(userId, key, body);
  } catch (error) {
    // The same request arrived twice at once and the other one won. Now that
    // it is stored, this one is answered from it.
    if ((error as { cause?: { code?: string } }).cause?.code === "23505") return create(userId, key, body);
    throw error;
  }
}

function create(userId: string, key: string, body: CreateBusinessBody): Promise<Business> {
  return withBusiness(
    body.id,
    async (tx) => {
      const [existing] = await tx.select({ id: s.businesses.id }).from(s.businesses).where(eq(s.businesses.id, body.id));
      if (existing) return answerForExisting(tx, userId, key, body);

      const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId));
      if (!user) throw new Refusal(401, "unauthorized");
      if (user.name === "") {
        throw new Refusal(422, "validation_failed", { fields: [{ path: "me.name", code: "required" }] });
      }

      const b = { businessId: body.id };
      const [row] = await tx
        .insert(s.businesses)
        .values({ id: body.id, name: body.name, language: body.language })
        .returning();
      await tx.insert(s.locations).values({
        ...b,
        id: body.location.id,
        name: body.location.name,
        timeZone: body.location.timeZone,
        holdingPlaces: body.location.holdingPlaces,
        address: body.location.address ?? null,
        phone: body.location.phone ?? null,
      });
      await tx.insert(s.memberships).values({
        ...b,
        id: body.memberId,
        userId,
        email: user.email,
        name: user.name,
        status: "active",
        isOwner: true,
        acceptedAt: new Date(),
      });
      const business = toBusiness(row!);
      await tx.insert(s.clientChanges).values({
        ...b,
        id: key,
        membershipId: body.memberId,
        operation,
        request: body,
        response: business,
        outcome: "applied",
      });
      await tx.insert(s.auditLog).values({
        ...b,
        actorId: body.memberId,
        action: "created",
        entity: "business",
        entityId: body.id,
      });
      return business;
    },
    userId,
  );
}
