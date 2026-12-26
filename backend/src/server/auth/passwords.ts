import { randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { Refusal } from "@/server/http/problem";
import { authPool } from "./auth";
import type { PoolClient } from "pg";
import { type AuthQuery, awaitChanges } from "./sessions";

/**
 * A person's password. It sits in the sign-in library's `account` table under
 * the provider name the library uses, hashed with the library's own scrypt.
 */

// ── Which passwords are refused ─────────────────────────────────────────────

/** Passwords of ten characters or more that everyone tries first. */
const wellKnown = new Set(
  `1234567890 0123456789 0987654321 9876543210 12345678910 1234512345 1122334455 1q2w3e4r5t q1w2e3r4t5 1qaz2wsx3edc zaq12wsxcde
  qwertyuiop poiuytrewq asdfghjkl1 qwertyasdf asdfghjklñ abcdefghij abcd123456 abc1234567 a123456789 123456789a 1234567890a
  passw0rd123 p@ssw0rd123 contraseña contrasena iloveyou12 administrator`.split(/\s+/),
);
/** Words that stay easy to guess with a few digits or signs after them. */
const wellKnownWords = new Set(
  `password passwort contraseña contrasena clave qwerty qwertyuiop asdfgh abc abcdef abcdefgh admin administrator welcome
  bienvenido bienvenida letmein iloveyou teamo tequiero teamomucho football baseball basketball superman batman monkey dragon
  sunshine princess princesa princesita estrella mariposa boricua puertorico grooming groomer peluqueria mascotas perritos
  pombop velani salon`.split(/\s+/),
);

/** Whether a password is one of the first anyone would try for this person. */
export function tooCommon(password: string, email: string): boolean {
  const lower = password.normalize("NFC").trim().toLowerCase();
  const word = lower.replace(/[^\p{L}]+$/u, "");
  const own = email.toLowerCase();
  const name = own.split("@")[0]!;
  return (
    lower === own ||
    lower === name ||
    word === name ||
    wellKnown.has(lower) ||
    wellKnownWords.has(word) ||
    new Set(lower).size <= 2
  );
}

export function requireUncommon(password: string, email: string): void {
  if (tooCommon(password, email)) {
    throw new Refusal(422, "validation_failed", { fields: [{ path: "newPassword", code: "too_common" }] });
  }
}

// ── Checking ────────────────────────────────────────────────────────────────

export { hashPassword } from "better-auth/crypto";

/** The hash of a password nobody has. Checked when there is none, so that both take the same time. */
let nobodys: Promise<string> | undefined;

/** Whether `typed` matches `hash`, in the same time when there is no hash to match. */
export async function matches(typed: string, hash: string | null | undefined): Promise<boolean> {
  nobodys ??= hashPassword(randomBytes(32).toString("base64url"));
  const right = await verifyPassword({ hash: hash ?? (await nobodys), password: typed });
  return right && Boolean(hash);
}

export interface PasswordRow {
  hash: string;
  changedAt: Date;
}

export async function passwordOf(userId: string, client: AuthQuery = authPool()): Promise<PasswordRow | undefined> {
  const { rows } = await client.query<PasswordRow>(
    `SELECT password AS hash, "updatedAt" AS "changedAt" FROM account WHERE "userId" = $1 AND "providerId" = 'credential' AND password IS NOT NULL`,
    [userId],
  );
  return rows[0];
}

/** The person an email belongs to, with the hash of their password when they have one. */
export async function accountAt(email: string): Promise<{ userId: string; hash: string | null } | undefined> {
  const { rows } = await authPool().query<{ userId: string; hash: string | null }>(
    `SELECT u.id AS "userId", a.password AS hash FROM "user" u
       LEFT JOIN account a ON a."userId" = u.id AND a."providerId" = 'credential'
      WHERE u.email = $1`,
    [email],
  );
  return rows[0];
}

/**
 * Holds the password a person signed in with until their session is written.
 * False when it was changed meanwhile, so that no session opened with the old
 * password outlives the change that ends them.
 */
export async function stillThePassword(client: PoolClient, userId: string, hash: string): Promise<boolean> {
  await awaitChanges(client, userId);
  const { rowCount } = await client.query(
    `SELECT 1 FROM account WHERE "userId" = $1 AND "providerId" = 'credential' AND password = $2 FOR SHARE`,
    [userId, hash],
  );
  return rowCount === 1;
}

/**
 * Stores a password and ends the emergency code, whoever made it and whether
 * or not there was a password before. A person who chooses a new password
 * because someone got in must not leave that someone another way back.
 */
export async function storePassword(client: AuthQuery, userId: string, hash: string): Promise<void> {
  await storeSecret(client, userId, "credential", hash);
  await client.query(`DELETE FROM account WHERE "userId" = $1 AND "providerId" = 'recovery'`, [userId]);
}

/** Stores a way in: the password under `credential`, the emergency code under `recovery`. */
export async function storeSecret(client: AuthQuery, userId: string, provider: "credential" | "recovery", hash: string): Promise<Date> {
  const { rows } = await client.query<{ at: Date }>(
    `INSERT INTO account ("accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES ($1::text, $2, $1::uuid, $3, now(), now())
     ON CONFLICT ("userId", "providerId") DO UPDATE SET password = EXCLUDED.password, "updatedAt" = now()
     RETURNING "updatedAt" AS at`,
    [userId, provider, hash],
  );
  return rows[0]!.at;
}
