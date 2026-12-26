import { createHash } from "node:crypto";
import type { Language } from "@/contract/schemas";
import { Refusal } from "@/server/http/problem";
import { authPool } from "./auth";

/** How many times an hour each thing may happen. */
export const limits = {
  /**
   * Codes sent to one email. With three tries a code that is 15 guesses an
   * hour against a hundred million codes: someone attacking one email without
   * pause has about a 0.1% chance in a year, while its owner receives 120
   * emails a day.
   */
  codesPerEmail: 5,
  /** Codes requested from one address, whatever the emails. */
  codesPerAddress: 20,
  /** Sign-in attempts from one address. Counted apart for each way in, so that using up one leaves the others. */
  triesPerAddress: 40,
  /**
   * Passwords tried for one email. Guessing them can keep the owner of the
   * account from using their password for an hour, and never from using an
   * emailed code, which is counted apart.
   */
  passwordTriesPerEmail: 10,
  /**
   * Passwords chosen by one signed-in person. There is no limit like it on
   * emergency codes tried for one email: twenty random letters cannot be
   * guessed, and a limit would let anyone who knows the email lock its owner
   * out of the last way in.
   */
  passwordChangesPerPerson: 10,
  /** Wrong answers when a signed-in person confirms it is them. */
  identityTriesPerPerson: 10,
  /** Invitations sent to one email, whichever salons send them. */
  invitationsPerEmail: 3,
  /** Invitations sent by one owner, whatever the salons. */
  invitationsPerSender: 20,
} as const;

const keyOf = (kind: string, value: string) =>
  `${kind}:${createHash("sha256").update(value.toLowerCase()).digest("hex")}`;

/**
 * Counts one more use of `kind` by `value` in the current hour and refuses
 * with `rate_limited` past `max`. The value is stored only as a hash.
 */
export async function count(kind: string, value: string, max: number, language?: Language): Promise<void> {
  const { rows } = await authPool().query<{ count: number; retry_after: number }>(
    `INSERT INTO throttle AS t (key, count, language) VALUES ($1, 1, $2)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN t.window_started_at <= now() - interval '1 hour' THEN 1 ELSE t.count + 1 END,
       window_started_at = CASE WHEN t.window_started_at <= now() - interval '1 hour' THEN now() ELSE t.window_started_at END,
       language = COALESCE(EXCLUDED.language, t.language)
     RETURNING count, ceil(extract(epoch FROM (window_started_at + interval '1 hour' - now())))::int AS retry_after`,
    [keyOf(kind, value), language ?? null],
  );
  const row = rows[0]!;
  if (row.count > max) {
    throw new Refusal(429, "rate_limited", { headers: { "retry-after": String(Math.max(1, row.retry_after)) } });
  }
}

/** Starts a count over, once a right answer shows who was trying. */
export async function forget(kind: string, value: string): Promise<void> {
  await authPool().query("DELETE FROM throttle WHERE key = $1", [keyOf(kind, value)]);
}

/** The language the last code for this email was requested in. */
export async function requestedLanguage(email: string): Promise<Language> {
  const { rows } = await authPool().query<{ language: Language | null }>(
    "SELECT language FROM throttle WHERE key = $1",
    [keyOf("code:email", email)],
  );
  return rows[0]?.language ?? "en";
}

/** Drops counters, codes and sessions that ended long ago. */
export async function prune(): Promise<void> {
  await authPool().query("DELETE FROM throttle WHERE window_started_at < now() - interval '1 day'");
  await authPool().query(`DELETE FROM verification WHERE "expiresAt" < now() - interval '1 day'`);
  await authPool().query(`DELETE FROM session WHERE "expiresAt" < now() - interval '1 day'`);
}
