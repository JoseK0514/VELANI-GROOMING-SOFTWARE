import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { ProblemCode } from "@/contract/schemas";
import type { PoolClient } from "pg";
import { auth, authPool } from "./auth";
import { storeSecret } from "./passwords";
import { type AuthQuery, holdPerson } from "./sessions";

/**
 * The codes besides the one that signs in: for choosing a new password, for
 * proving it is still the same person and for moving to another email. The
 * sign-in library makes and stores them as it does sign-in codes, each under
 * the name of its purpose, so a code of one kind is never found by another.
 */
export type CodePurpose = "password" | "identity" | "email";

const kinds = { password: "forget-password", identity: "email-verification", email: "change-email" } as const;
const tries = 3;

/** Who an email-change code is for: this person, moving to this address. */
export const movingTo = (userId: string, email: string) => `${userId}:${email}`;

/** Makes a code, which replaces the earlier one of the same purpose. Lasts 5 minutes. */
export const makeCode = (purpose: CodePurpose, subject: string): Promise<string> =>
  auth().api.createVerificationOTP({ body: { email: subject, type: kinds[purpose] } });

const digest = (code: string) => createHash("sha256").update(code).digest();

/**
 * Uses up a code: nothing when it was right, or the refusal. The row is held,
 * so two requests with one code cannot both be the first. The caller's
 * transaction has to be written either way, because a wrong try counts.
 */
export async function takeCode(
  client: AuthQuery,
  purpose: CodePurpose,
  subject: string,
  code: string,
): Promise<Extract<ProblemCode, "invalid_code" | "code_attempts_exceeded"> | undefined> {
  const { rows } = await client.query<{ id: string; value: string }>(
    `SELECT id, value FROM verification WHERE identifier = $1 AND "expiresAt" > now() ORDER BY "createdAt" DESC LIMIT 1 FOR UPDATE`,
    [`${kinds[purpose]}-otp-${subject.toLowerCase()}`],
  );
  const row = rows[0];
  if (!row) return "invalid_code";
  // The library keeps `<hash>:<wrong tries>`.
  const at = row.value.lastIndexOf(":");
  const used = Number(row.value.slice(at + 1));
  const stored = Buffer.from(row.value.slice(0, at), "base64url");
  const right = stored.length === 32 && timingSafeEqual(stored, digest(code));
  if (used < tries && !right) {
    await client.query("UPDATE verification SET value = $2 WHERE id = $1", [row.id, `${row.value.slice(0, at)}:${used + 1}`]);
    return "invalid_code";
  }
  await client.query("DELETE FROM verification WHERE id = $1", [row.id]);
  return used < tries ? undefined : "code_attempts_exceeded";
}

// ── The emergency code ──────────────────────────────────────────────────────

/** Without the letters and digits that are read as one another: I, L, O, U, 0 and 1. */
const letters = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const recoveryHash = (code: string) => createHash("sha256").update(`recovery:${code.toUpperCase().replace(/[\s-]/g, "")}`).digest("base64url");

/** Makes the person's emergency code, which ends the one before. Only its hash is kept. */
export async function makeRecoveryCode(client: AuthQuery, userId: string): Promise<{ code: string; createdAt: Date }> {
  const code = Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join("")).join("-");
  // Twenty random letters cannot be guessed from a fast hash, as a password or a PIN could.
  return { code, createdAt: await storeSecret(client, userId, "recovery", recoveryHash(code)) };
}

/**
 * Uses up an emergency code and says whose it was. A wrong one costs a single
 * read whatever was sent, so it always takes as long. For a right one the
 * person is held, and the code looked for again: a new password may have
 * ended it meanwhile.
 */
export async function takeRecoveryCode(client: PoolClient, email: string, code: string): Promise<string | undefined> {
  const found = await client.query<{ id: string }>(
    `SELECT u.id FROM account a JOIN "user" u ON u.id = a."userId"
      WHERE u.email = $1 AND a."providerId" = 'recovery' AND a.password = $2`,
    [email, recoveryHash(code)],
  );
  if (!found.rows[0]) return undefined;
  await holdPerson(client, found.rows[0].id);
  const { rows } = await client.query<{ id: string }>(
    `DELETE FROM account a USING "user" u
      WHERE u.id = a."userId" AND u.email = $1 AND a."providerId" = 'recovery' AND a.password = $2 RETURNING u.id`,
    [email, recoveryHash(code)],
  );
  return rows[0]?.id;
}

/** When the emergency code that works now was made. */
export async function recoveryCodeMadeAt(userId: string): Promise<Date | null> {
  const { rows } = await authPool().query<{ at: Date }>(
    `SELECT "updatedAt" AS at FROM account WHERE "userId" = $1 AND "providerId" = 'recovery'`,
    [userId],
  );
  return rows[0]?.at ?? null;
}
