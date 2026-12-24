import { and, eq, isNull, sql } from "drizzle-orm";
import type { Language, Me } from "@/contract/schemas";
import { type Transaction, withUser } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";

/** The invitations a salon sent to the signed-in person's own email. */
const waitingFor = (email: string) =>
  and(
    isNull(s.memberships.userId),
    eq(s.memberships.status, "invited"),
    sql`lower(${s.memberships.email}) = ${email.toLowerCase()}`,
  );

/**
 * Makes sure a person who has just proved they own `email` has a user row.
 * A new person takes the name a salon gave them on an invitation, if any.
 */
export async function ensureUser(userId: string, email: string, language: Language): Promise<void> {
  await withUser(userId, async (tx) => {
    const created = await tx
      .insert(s.users)
      .values({ id: userId, email, name: "", language })
      .onConflictDoNothing({ target: s.users.id })
      .returning({ id: s.users.id });
    if (created.length === 0) return;
    const [invitation] = await tx
      .select({ name: s.memberships.name })
      .from(s.memberships)
      .where(waitingFor(email))
      .orderBy(s.memberships.createdAt)
      .limit(1);
    if (invitation) await tx.update(s.users).set({ name: invitation.name }).where(eq(s.users.id, userId));
  });
}

async function readMe(tx: Transaction, userId: string): Promise<Me> {
  const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId));
  if (!user) throw new Refusal(401, "unauthorized");
  // Invitations sent to this email become memberships the moment it is seen.
  await tx
    .update(s.memberships)
    .set({ userId, status: "active", acceptedAt: sql`now()` })
    .where(waitingFor(user.email));
  const memberships = await tx
    .select({
      businessId: s.memberships.businessId,
      businessName: s.businesses.name,
      memberId: s.memberships.id,
      status: s.memberships.status,
      isOwner: s.memberships.isOwner,
      isFrontDesk: s.memberships.isFrontDesk,
      isGroomer: s.memberships.isGroomer,
    })
    .from(s.memberships)
    .innerJoin(s.businesses, eq(s.businesses.id, s.memberships.businessId))
    .where(and(eq(s.memberships.userId, userId), eq(s.memberships.status, "active")))
    .orderBy(s.businesses.name);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    language: user.language,
    version: user.version,
    memberships,
  };
}

/** The signed-in person and the salons they work in. */
export function loadMe(userId: string): Promise<Me> {
  return withUser(userId, (tx) => readMe(tx, userId));
}

/**
 * Changes the person's name or language. Sending the same change again after
 * it was applied answers with the person as they are, so a retry is safe.
 */
export function updateMe(
  userId: string,
  change: { version: number; name?: string | undefined; language?: Language | undefined },
): Promise<Me> {
  return withUser(userId, async (tx) => {
    const { version, ...fields } = change;
    const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    const [current] = await tx.select().from(s.users).where(eq(s.users.id, userId));
    if (!current) throw new Refusal(401, "unauthorized");
    const alreadyApplied =
      current.version === version + 1 &&
      (fields.name === undefined || fields.name === current.name) &&
      (fields.language === undefined || fields.language === current.language);
    if (current.version !== version && !alreadyApplied) throw new Refusal(409, "version_conflict");
    if (current.version === version && Object.keys(set).length > 0) {
      const updated = await tx
        .update(s.users)
        .set(set)
        .where(and(eq(s.users.id, userId), eq(s.users.version, version)))
        .returning({ id: s.users.id });
      if (updated.length === 0) throw new Refusal(409, "version_conflict");
    }
    return readMe(tx, userId);
  });
}
