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

/** Makes sure a person who has just proved they own `email` has a user row. */
export async function ensureUser(userId: string, email: string, language: Language): Promise<void> {
  await withUser(userId, (tx) =>
    tx.insert(s.users).values({ id: userId, email, name: "", language }).onConflictDoNothing({ target: s.users.id }),
  );
}

interface InvitationRow extends Record<string, unknown> {
  business_id: string;
  business_name: string;
  member_id: string;
  is_owner: boolean;
  is_front_desk: boolean;
  is_groomer: boolean;
  invited_by_name: string;
  invited_by_email: string;
  invited_at: Date | string;
}

async function readMe(tx: Transaction, userId: string): Promise<Me> {
  const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId));
  if (!user) throw new Refusal(401, "unauthorized");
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
  const { rows: invitations } = await tx.execute<InvitationRow>(sql`select * from my_invitations()`);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    language: user.language,
    version: user.version,
    memberships,
    invitations: invitations.map((row) => ({
      businessId: row.business_id,
      businessName: row.business_name,
      memberId: row.member_id,
      isOwner: row.is_owner,
      isFrontDesk: row.is_front_desk,
      isGroomer: row.is_groomer,
      invitedBy: { name: row.invited_by_name, email: row.invited_by_email },
      invitedAt: new Date(row.invited_at).toISOString(),
    })),
    closedSalons: [],
    // Until sessions carry their own details.
    session: { id: user.id, kind: "personal", businessId: null, trustedUntil: null },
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

/** The invitation one salon sent to the signed-in person's own email, if it still waits. */
const waitingFrom = (businessId: string, email: string) => and(eq(s.memberships.businessId, businessId), waitingFor(email));

/**
 * Joins a salon that invited the person. A person with no name yet takes the
 * one the salon wrote on the invitation. Accepting again changes nothing.
 */
export function acceptInvitation(userId: string, businessId: string): Promise<Me> {
  return withUser(userId, async (tx) => {
    const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId));
    if (!user) throw new Refusal(401, "unauthorized");
    const [joined] = await tx
      .update(s.memberships)
      .set({ userId, status: "active", acceptedAt: sql`now()` })
      .where(waitingFrom(businessId, user.email))
      .returning({ name: s.memberships.name });
    if (joined) {
      if (user.name === "") await tx.update(s.users).set({ name: joined.name }).where(eq(s.users.id, userId));
    } else {
      const [already] = await tx
        .select({ id: s.memberships.id })
        .from(s.memberships)
        .where(
          and(
            eq(s.memberships.businessId, businessId),
            eq(s.memberships.userId, userId),
            eq(s.memberships.status, "active"),
          ),
        );
      if (!already) throw new Refusal(404, "not_found");
    }
    return readMe(tx, userId);
  });
}

/** Turns an invitation down. The owner sees a removed member who never joined. Declining again changes nothing. */
export function declineInvitation(userId: string, businessId: string): Promise<Me> {
  return withUser(userId, async (tx) => {
    const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId));
    if (!user) throw new Refusal(401, "unauthorized");
    await tx
      .update(s.memberships)
      .set({ userId, status: "removed", removedAt: sql`now()` })
      .where(waitingFrom(businessId, user.email));
    return readMe(tx, userId);
  });
}
