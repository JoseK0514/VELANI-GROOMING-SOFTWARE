import { and, eq, isNull, sql } from "drizzle-orm";
import type { Language, Me } from "@/contract/schemas";
import { type Transaction, withUser } from "@/server/db/client";
import type { SignedIn } from "@/server/auth/sessions";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";

/** How long a closed salon can be opened again. The database erases it on the same clock. */
const reopenDays = 30;
export const erasedAfter = (closedAt: Date): Date => new Date(closedAt.getTime() + reopenDays * 86_400_000);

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

async function readMe(tx: Transaction, { userId, session }: SignedIn): Promise<Me> {
  const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId));
  if (!user) throw new Refusal(401, "unauthorized");
  const rows = await tx
    .select({
      closedAt: s.businesses.closedAt,
      nameThere: s.memberships.name,
      membership: {
        businessId: s.memberships.businessId,
        businessName: s.businesses.name,
        memberId: s.memberships.id,
        status: s.memberships.status,
        isOwner: s.memberships.isOwner,
        isFrontDesk: s.memberships.isFrontDesk,
        isGroomer: s.memberships.isGroomer,
      },
    })
    .from(s.memberships)
    .innerJoin(s.businesses, eq(s.businesses.id, s.memberships.businessId))
    .where(
      and(
        eq(s.memberships.userId, userId),
        eq(s.memberships.status, "active"),
        // A staff session knows of the salon it was opened in and of no other.
        session.businessId ? eq(s.memberships.businessId, session.businessId) : undefined,
      ),
    )
    .orderBy(s.businesses.name);
  const personal = session.kind === "personal";
  const invitations = personal ? (await tx.execute<InvitationRow>(sql`select * from my_invitations()`)).rows : [];
  return {
    id: user.id,
    // A shared screen shows who is working, and not how they sign in.
    email: personal ? user.email : null,
    // Someone who never wrote their own name goes by the one they picked on the shared device.
    name: personal ? user.name : user.name || (rows[0]?.nameThere ?? ""),
    language: user.language,
    version: user.version,
    memberships: rows.filter((row) => !row.closedAt).map((row) => row.membership),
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
    closedSalons: personal
      ? rows
          .filter((row) => row.closedAt && row.membership.isOwner && erasedAfter(row.closedAt) > new Date())
          .map(({ closedAt, membership: { businessId, businessName } }) => ({
            businessId,
            businessName,
            erasedAfter: erasedAfter(closedAt!).toISOString(),
          }))
      : [],
    session: {
      id: session.id,
      kind: session.kind,
      businessId: session.businessId,
      trustedUntil: session.trustedUntil?.toISOString() ?? null,
    },
  };
}

/** The signed-in person and the salons they work in. */
export function loadMe(person: SignedIn): Promise<Me> {
  return withUser(person.userId, (tx) => readMe(tx, person));
}

/**
 * Changes the person's name or language. Sending the same change again after
 * it was applied answers with the person as they are, so a retry is safe.
 */
export function updateMe(
  person: SignedIn,
  change: { version: number; name?: string | undefined; language?: Language | undefined },
): Promise<Me> {
  const { userId, session } = person;
  // A PIN changes what the screen speaks. The name belongs to the account.
  if (session.kind === "staff" && change.name !== undefined) throw new Refusal(403, "personal_sign_in_required");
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
    return readMe(tx, person);
  });
}

/** The invitation one salon sent to the signed-in person's own email, if it still waits. */
const waitingFrom = (businessId: string, email: string) => and(eq(s.memberships.businessId, businessId), waitingFor(email));

/**
 * Joins a salon that invited the person. A person with no name yet takes the
 * one the salon wrote on the invitation. Accepting again changes nothing.
 */
export function acceptInvitation(person: SignedIn, businessId: string): Promise<Me> {
  const { userId } = person;
  return withUser(userId, async (tx) => {
    // Held, so that an account being deleted at this moment does not join a salon on its way out.
    const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId)).for("key share");
    if (!user) throw new Refusal(401, "unauthorized");
    const { rows: waiting } = await tx.execute(sql`select 1 from my_invitations() where business_id = ${businessId}`);
    const [joined] = waiting.length
      ? await tx
          .update(s.memberships)
          .set({ userId, status: "active", acceptedAt: sql`now()` })
          .where(waitingFrom(businessId, user.email))
          .returning({ name: s.memberships.name })
      : [];
    if (joined) {
      if (user.name === "") await tx.update(s.users).set({ name: joined.name }).where(eq(s.users.id, userId));
    } else {
      const [already] = await tx
        .select({ id: s.memberships.id })
        .from(s.memberships)
        .innerJoin(s.businesses, eq(s.businesses.id, s.memberships.businessId))
        .where(
          and(
            eq(s.memberships.businessId, businessId),
            eq(s.memberships.userId, userId),
            eq(s.memberships.status, "active"),
            isNull(s.businesses.closedAt),
          ),
        );
      if (!already) throw new Refusal(404, "not_found");
    }
    return readMe(tx, person);
  });
}

/** Turns an invitation down. The owner sees a removed member who never joined. Declining again changes nothing. */
export function declineInvitation(person: SignedIn, businessId: string): Promise<Me> {
  const { userId } = person;
  return withUser(userId, async (tx) => {
    const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId)).for("key share");
    if (!user) throw new Refusal(401, "unauthorized");
    await tx
      .update(s.memberships)
      .set({ userId, status: "removed", removedAt: sql`now()` })
      .where(waitingFrom(businessId, user.email));
    return readMe(tx, person);
  });
}
