import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { z } from "zod";
import type { accountDeletionPreviewSchema } from "@/contract/schemas";
import { authPool, authTransaction } from "@/server/auth/auth";
import { holdSession, keepSession } from "@/server/auth/sessions";
import { type Transaction, withBusiness, withUser } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { isId, route } from "@/server/http/route";
import { openAppointments, otherMembers } from "@/server/salon/closing";
import { erasedAfter, loadMe } from "./me";
import { personRoute } from "./person";

/** Leaving a salon, deleting the account and opening a closed salon again (docs/decisions/0018). */

type Preview = z.infer<typeof accountDeletionPreviewSchema>;

export const previewAccountDeletion = personRoute("previewAccountDeletion", {}, async ({ person }): Promise<Preview> => {
  const mine = await withUser(person.userId, (tx) =>
    tx
      .select({ memberId: s.memberships.id, isOwner: s.memberships.isOwner, businessId: s.businesses.id, businessName: s.businesses.name })
      .from(s.memberships)
      .innerJoin(s.businesses, eq(s.businesses.id, s.memberships.businessId))
      // A closed salon asks for nothing: it is erased with or without this person.
      .where(and(eq(s.memberships.userId, person.userId), eq(s.memberships.status, "active"), isNull(s.businesses.closedAt)))
      .orderBy(s.businesses.name),
  );
  const salons: Preview["salons"] = [];
  for (const { memberId, ...salon } of mine) {
    salons.push(
      await withBusiness(salon.businessId, async (tx) => {
        const owners = await tx.$count(
          s.memberships,
          and(eq(s.memberships.businessId, salon.businessId), eq(s.memberships.status, "active"), eq(s.memberships.isOwner, true)),
        );
        return {
          ...salon,
          isOnlyOwner: salon.isOwner && owners === 1,
          otherMembers: await otherMembers(tx, salon.businessId, memberId),
          ...(await openAppointments(tx, salon.businessId, memberId)),
        };
      }),
    );
  }
  return { salons };
});

// ── Deleting the account ────────────────────────────────────────────────────

/** The mark a deletion leaves for 30 days: the random key of its request, which names nobody. */
const markOf = (key: string) => `deleted-account-${key}`;

const deletion = personRoute("deleteAccount", {}, ({ person, key }) =>
  authTransaction(async (client) => {
    await holdSession(client, person);
    const { rows } = await client.query<{ outcome: "gone" | "only_owner" }>("SELECT erase_account($1) AS outcome", [person.userId]);
    if (rows[0]!.outcome === "only_owner") throw new Refusal(409, "only_owner");
    await client.query(`INSERT INTO verification (identifier, value, "expiresAt") VALUES ($1, '', now() + interval '30 days')`, [markOf(key)]);
  }),
);

/**
 * Deletes the account. The token stops with it, so an app that never got the
 * answer and asks again is known by the key of its request alone.
 */
export const deleteAccount = route(async (request: Request, context: Parameters<typeof deletion>[1]) => {
  const answer = await deletion(request, context);
  const key = request.headers.get("idempotency-key") ?? undefined;
  if (answer.status !== 401 || !isId(key)) return answer;
  const { rowCount } = await authPool().query(`SELECT 1 FROM verification WHERE identifier = $1 AND "expiresAt" > now()`, [
    markOf(key.toLowerCase()),
  ]);
  return rowCount ? new Response(null, { status: 204 }) : answer;
});

// ── Leaving one salon ───────────────────────────────────────────────────────

export const leaveSalon = personRoute("leaveSalon", { ids: ["businessId"] }, async ({ person, ids }) => {
  const outcome = await authTransaction(async (client) => {
    await holdSession(client, person);
    const { rows } = await client.query<{ outcome: "left" | "only_owner" | "not_found" }>("SELECT release_member($1, $2) AS outcome", [
      person.userId,
      ids.businessId,
    ]);
    return rows[0]!.outcome;
  });
  if (outcome === "only_owner") throw new Refusal(409, "only_owner");
  if (outcome === "not_found") throw new Refusal(404, "not_found");
  return loadMe(person);
});

// ── Opening a closed salon again ────────────────────────────────────────────

/** The membership of someone who owns the salon now. */
async function ownerOf(tx: Transaction, businessId: string, userId: string): Promise<string> {
  const [owner] = await tx
    .select({ id: s.memberships.id })
    .from(s.memberships)
    .where(
      and(
        eq(s.memberships.businessId, businessId),
        eq(s.memberships.userId, userId),
        eq(s.memberships.status, "active"),
        eq(s.memberships.isOwner, true),
      ),
    );
  if (!owner) throw new Refusal(404, "not_found");
  return owner.id;
}

export const reopenSalon = personRoute("reopenSalon", { ids: ["businessId"] }, async ({ person, ids: { businessId } }) => {
  await withBusiness(
    businessId,
    async (tx) => {
      // Asked twice: first so that nobody else can hold a salon, and again
      // once it is held. A closed salon lets its last owner leave, and one who
      // left while this waited would otherwise open it with no owner at all.
      await ownerOf(tx, businessId, person.userId);
      const [salon] = await tx
        .select({ closedAt: s.businesses.closedAt })
        .from(s.businesses)
        .where(eq(s.businesses.id, businessId))
        .for("update");
      const owner = await ownerOf(tx, businessId, person.userId);
      if (!salon || (salon.closedAt && erasedAfter(salon.closedAt) <= new Date())) throw new Refusal(404, "not_found");
      // Already open: a repeat whose first answer was lost.
      if (!salon.closedAt) return;
      await tx.update(s.businesses).set({ closedAt: null }).where(and(eq(s.businesses.id, businessId), isNotNull(s.businesses.closedAt)));
      await tx.insert(s.auditLog).values({ businessId, actorId: owner, action: "reopened", entity: "business", entityId: businessId });
      await keepSession(tx, person);
    },
    person.userId,
  );
  return loadMe(person);
});
