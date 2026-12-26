import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Pool, PoolClient } from "pg";
import type { OperationRule } from "@/contract/paths/all";
import type { Device } from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import { Refusal } from "@/server/http/problem";
import { fromWebServer } from "@/server/http/route";
import { authPool } from "./auth";

/**
 * Who a request comes from, and how long that lasts (docs/decisions/0017).
 *
 * - A session ends 12 hours after its last use.
 * - On a device the person chose to stay signed in on, it ends 30 days after
 *   its last use and 90 days after that choice, whichever comes first.
 * - A staff session, which a PIN opened on a salon's shared device, ends 12
 *   hours after it began, used or not.
 */
const idle = "interval '12 hours'";
const trustedIdle = "interval '30 days'";
const trustedMost = "interval '90 days'";
/** How long a proof that it is still the same person lasts. */
const proofLasts = "interval '10 minutes'";
/** Use is written down at most this often, so that most requests only read. */
const noted = "interval '10 minutes'";

/** A connection, inside a transaction or not. */
export type AuthQuery = Pool | PoolClient;

export interface SessionDetails {
  id: string;
  kind: "personal" | "staff";
  /** The one salon a staff session works in. */
  businessId: string | null;
  trustedUntil: Date | null;
  /** Until when the person may make sensitive changes. Null when they have to prove again who they are. */
  confirmedUntil: Date | null;
}

export interface SignedIn {
  userId: string;
  email: string;
  session: SessionDetails;
}

interface Row {
  id: string;
  user_id: string;
  email: string;
  business_id: string | null;
  trusted_until: Date | null;
  confirmed_until: Date | null;
  stale: boolean;
}

/** The person a token belongs to. Refuses anything else. */
export async function personOf(token: string): Promise<SignedIn> {
  const { rows } = await authPool().query<Row>(
    `SELECT s.id, s."userId" AS user_id, u.email, s."businessId" AS business_id,
            CASE WHEN s."trustedUntil" > now() THEN s."trustedUntil" END AS trusted_until,
            CASE WHEN s."confirmedAt" + ${proofLasts} > now() THEN s."confirmedAt" + ${proofLasts} END AS confirmed_until,
            s."updatedAt" < now() - ${noted} AS stale
       FROM session s JOIN "user" u ON u.id = s."userId"
      WHERE s.token = $1 AND s."expiresAt" > now() AND u."emailVerified"`,
    [token],
  );
  const row = rows[0];
  if (!row) throw new Refusal(401, "unauthorized");
  if (row.stale) {
    await authPool().query(
      `UPDATE session SET "updatedAt" = now(), "expiresAt" = CASE
         WHEN "sharedDeviceId" IS NOT NULL THEN "expiresAt"
         WHEN "trustedUntil" > now() THEN least(now() + ${trustedIdle}, "trustedUntil")
         ELSE now() + ${idle} END
       WHERE id = $1 AND "expiresAt" > now()`,
      [row.id],
    );
  }
  return {
    userId: row.user_id,
    email: row.email,
    session: {
      id: row.id,
      kind: row.business_id ? "staff" : "personal",
      businessId: row.business_id,
      trustedUntil: row.trusted_until,
      confirmedUntil: row.confirmed_until,
    },
  };
}

/**
 * The person a request's token belongs to. Only `personRoute` and
 * `salonRoute` call this, because each also enforces what the contract says
 * about the operation. A route that asked for itself could forget to.
 */
export async function signedIn(request: Request): Promise<SignedIn> {
  const token = /^bearer\s+(\S+)$/i.exec(request.headers.get("authorization")?.trim() ?? "")?.[1];
  if (!token) throw new Refusal(401, "unauthorized");
  return personOf(token);
}

/** What the contract asks of the session itself, whatever the person's roles. */
export function enforceSession(rule: OperationRule, { session }: SignedIn): void {
  if (rule.personal && session.kind === "staff") throw new Refusal(403, "personal_sign_in_required");
  if (rule.identity) requireIdentity(session);
}

/** Refuses until the person has proved in the last 10 minutes who they are. For a change that asks only sometimes. */
export function requireIdentity(session: SessionDetails): void {
  if (!session.confirmedUntil) throw new Refusal(403, "identity_required");
}

// ── While a change is being written ─────────────────────────────────────────
//
// A request is let in at its start, and its session can end before it writes:
// someone chose a new password, or signed that device out. Whatever changes
// how a person gets in holds that person first, so such changes come one after
// another, and each looks again at the session it came with.
//
// The order is always the person, then everything else. A way in, which adds
// a session, holds the person lightly for the same reason: two of them can
// pass each other, and none passes a change.

/** Makes every other change to how this person gets in wait until this one is written. */
export async function holdPerson(client: PoolClient, userId: string): Promise<void> {
  // Better to fail than to keep a person waiting for a change that is stuck.
  await client.query("SET LOCAL lock_timeout = '10s'");
  await client.query(`SELECT 1 FROM "user" WHERE id = $1 FOR UPDATE`, [userId]);
}

/** Holds the person and refuses when the session this change came with has ended. */
export async function holdSession(client: PoolClient, { userId, session }: SignedIn): Promise<void> {
  await holdPerson(client, userId);
  const { rowCount } = await client.query(`SELECT 1 FROM session WHERE id = $1 AND "userId" = $2 AND "expiresAt" > now()`, [session.id, userId]);
  if (!rowCount) throw new Refusal(401, "unauthorized");
}

/** Waits for a change to how this person gets in, before a way in is checked against it. */
export async function awaitChanges(client: PoolClient, userId: string): Promise<void> {
  await client.query(`SELECT 1 FROM "user" WHERE id = $1 FOR KEY SHARE`, [userId]);
}

/**
 * The same for a change to a salon's own tables. Call it last: nothing that
 * waits on another connection may follow, because the session is held.
 */
export async function keepSession(tx: Transaction, { session }: SignedIn): Promise<void> {
  const { rows } = await tx.execute<{ open: boolean }>(sql`select keep_session(${session.id}) as open`);
  if (!rows[0]!.open) throw new Refusal(401, "unauthorized");
}

// ── Opening ─────────────────────────────────────────────────────────────────

export interface Opening {
  /** The person chose to stay signed in on this device. */
  stay: boolean;
  device: Device;
}

/**
 * What a way in says about the device. An app that does not name it is told
 * apart by who is calling: the web app's server, or a phone.
 */
export function openingOf(request: Request, body: { stay?: boolean | undefined; device?: Device | undefined }, shared: boolean): Opening {
  return {
    // Nobody stays signed in on a device a salon shares.
    stay: body.stay === true && !shared,
    device: body.device ?? (fromWebServer(request) ? { kind: "browser", name: "Web" } : { kind: "iphone", name: "iPhone" }),
  };
}

const lasts = (stay: string) => `"trustedUntil" = CASE WHEN ${stay} THEN now() + ${trustedMost} END,
  "expiresAt" = CASE WHEN ${stay} THEN now() + ${trustedIdle} ELSE now() + ${idle} END`;

/** Opens a personal session and answers with its token. Signing in counts as proving who one is. */
export async function openSession(client: AuthQuery, userId: string, opening: Opening): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await client.query(
    `INSERT INTO session (token, "userId", "updatedAt", "expiresAt") VALUES ($1, $2, now(), now() + ${idle})`,
    [token, userId],
  );
  await describeSession(client, token, opening);
  return token;
}

/** Fills in what the sign-in library does not know about a session it opened. */
export async function describeSession(client: AuthQuery, token: string, { stay, device }: Opening): Promise<void> {
  await client.query(
    `UPDATE session SET ${lasts("$2::boolean")}, "confirmedAt" = now(), "deviceKind" = $3, "deviceName" = $4 WHERE token = $1`,
    [token, stay, device.kind, device.name],
  );
}

/** Opens a staff session on a shared device, and ends the one before it there. */
export async function openStaffSession(
  client: AuthQuery,
  userId: string,
  shared: { businessId: string; id: string; device: Device },
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await client.query(`DELETE FROM session WHERE "businessId" = $1 AND "sharedDeviceId" = $2`, [shared.businessId, shared.id]);
  await client.query(
    `INSERT INTO session (token, "userId", "updatedAt", "expiresAt", "businessId", "sharedDeviceId", "deviceKind", "deviceName")
     VALUES ($1, $2, now(), now() + ${idle}, $3, $4, $5, $6)`,
    [token, userId, shared.businessId, shared.id, shared.device.kind, shared.device.name],
  );
  return token;
}

// ── Changing and ending ─────────────────────────────────────────────────────

/** Notes that the person has just proved who they are. */
export async function confirmSession(sessionId: string): Promise<void> {
  await authPool().query(`UPDATE session SET "confirmedAt" = now() WHERE id = $1`, [sessionId]);
}

/** Whether a personal session stays. Choosing to stay again does not start the 90 days over. */
export async function trustSession(client: AuthQuery, sessionId: string, trusted: boolean): Promise<void> {
  await client.query(
    `UPDATE session SET ${lasts("$2::boolean")}, "updatedAt" = now()
      WHERE id = $1 AND "sharedDeviceId" IS NULL AND NOT ($2 AND coalesce("trustedUntil" > now(), false))`,
    [sessionId, trusted],
  );
}

/** Ends the person's sessions, all of them or all but one. Says how many were still open. */
export async function endSessions(client: AuthQuery, userId: string, except?: string): Promise<number> {
  const { rows } = await client.query<{ live: boolean }>(
    `DELETE FROM session WHERE "userId" = $1 AND id IS DISTINCT FROM $2::uuid RETURNING "expiresAt" > now() AS live`,
    [userId, except ?? null],
  );
  return rows.filter((row) => row.live).length;
}

/** Ends one of the person's own sessions. Another person's is left alone. */
export async function endSession(client: AuthQuery, userId: string, sessionId: string): Promise<void> {
  await client.query(`DELETE FROM session WHERE "userId" = $1 AND id = $2`, [userId, sessionId]);
}
