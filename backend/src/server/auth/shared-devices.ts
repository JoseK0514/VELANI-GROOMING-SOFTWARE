import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import type { Device } from "@/contract/schemas";
import { env } from "@/server/env";
import { Refusal } from "@/server/http/problem";
import { authPool, authTransaction } from "./auth";
import { holdSession, type SignedIn } from "./sessions";

/**
 * A salon's shared devices and its staff's PINs. Both are ways in, so they
 * are kept beside the sessions, where the role that serves salon data cannot
 * read them. A device token is kept as a hash. A PIN is only four digits, so
 * its hash is slow and also needs the server's own secret: a copy of the
 * table alone is not enough to try all ten thousand.
 */

// ── Devices ─────────────────────────────────────────────────────────────────

/** A device stops after this long without use. */
const unused = "interval '90 days'";
const live = `coalesce(last_used_at, authorized_at) > now() - ${unused}`;
const columns = `business_id AS "businessId", id, name, json_build_object('kind', device_kind, 'name', device_name) AS device,
  authorized_by AS "authorizedBy", authorized_at AS "authorizedAt", last_used_at AS "lastUsedAt"`;

export interface SharedDeviceRow {
  businessId: string;
  id: string;
  name: string;
  device: Device;
  authorizedBy: string;
  authorizedAt: Date;
  lastUsedAt: Date | null;
}

const hashed = (token: string) => createHash("sha256").update(token).digest("base64url");

export async function devicesOf(businessId: string): Promise<SharedDeviceRow[]> {
  const { rows } = await authPool().query<SharedDeviceRow>(
    `SELECT ${columns} FROM shared_device WHERE business_id = $1 AND ${live} ORDER BY name, id`,
    [businessId],
  );
  return rows;
}

/** The device that holds a token, noting that it was used, at most every ten minutes. */
export async function deviceWith(token: string): Promise<SharedDeviceRow | undefined> {
  const { rows } = await authPool().query<SharedDeviceRow & { stale: boolean }>(
    `SELECT ${columns}, coalesce(last_used_at < now() - interval '10 minutes', true) AS stale
       FROM shared_device WHERE token_hash = $1 AND ${live}`,
    [hashed(token)],
  );
  const device = rows[0];
  if (device?.stale) {
    await authPool().query("UPDATE shared_device SET last_used_at = now() WHERE business_id = $1 AND id = $2", [device.businessId, device.id]);
  }
  return device;
}

/**
 * Lets a device be shared and makes its token, which is shown this once. The
 * same id again gets a new token, and the earlier one stops with the
 * sessions it opened.
 */
export function authorizeDevice(
  person: SignedIn,
  businessId: string,
  { id, name, device, authorizedBy }: { id: string; name: string; device: Device; authorizedBy: string },
): Promise<{ row: SharedDeviceRow; token: string; added: boolean }> {
  const token = randomBytes(32).toString("base64url");
  return authTransaction(async (client) => {
    await holdSession(client, person);
    const { rows } = await client.query<SharedDeviceRow & { added: boolean }>(
      `INSERT INTO shared_device (business_id, id, name, device_kind, device_name, token_hash, authorized_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (business_id, id) DO UPDATE SET name = EXCLUDED.name, device_kind = EXCLUDED.device_kind,
         device_name = EXCLUDED.device_name, token_hash = EXCLUDED.token_hash, authorized_by = EXCLUDED.authorized_by,
         authorized_at = now(), last_used_at = NULL
       RETURNING ${columns}, xmax = 0 AS added`,
      [businessId, id, name, device.kind, device.name, hashed(token), authorizedBy],
    );
    const { added, ...row } = rows[0]!;
    if (!added) await client.query(`DELETE FROM session WHERE "businessId" = $1 AND "sharedDeviceId" = $2`, [businessId, id]);
    return { row, token, added };
  });
}

/** Stops one device from being shared, or every device of the salon. Its staff sessions end with it. */
export async function removeDevices(businessId: string, id?: string): Promise<{ id: string; name: string }[]> {
  const { rows } = await authPool().query<{ id: string; name: string }>(
    "DELETE FROM shared_device WHERE business_id = $1 AND ($2::uuid IS NULL OR id = $2) RETURNING id, name",
    [businessId, id ?? null],
  );
  return rows;
}

// ── PINs ────────────────────────────────────────────────────────────────────

/** Four of the same digit, or four in a row either way. */
export function pinTooCommon(pin: string): boolean {
  const steps = [...pin].slice(1).map((digit, index) => (Number(digit) - Number(pin[index]) + 10) % 10);
  return [0, 1, 9].includes(steps[0]!) && steps.every((step) => step === steps[0]);
}

function slowly(memberId: string, pin: string, salt: Buffer): Promise<Buffer> {
  const secret = env().AUTH_SECRET;
  if (!secret) throw new Refusal(503, "service_unavailable", { detail: "sign-in is not configured" });
  // A key of its own, so that the secret signs nothing here that it signs elsewhere.
  const key = createHmac("sha256", secret).update("staff pin").digest();
  const input = createHmac("sha256", key).update(`${memberId}:${pin}`).digest();
  return new Promise((resolve, reject) =>
    scrypt(input, salt, 32, { N: 16384, r: 8, p: 1 }, (error, hash) => (error ? reject(error) : resolve(hash))),
  );
}

async function pinHash(memberId: string, pin: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}:${(await slowly(memberId, pin, salt)).toString("base64url")}`;
}

/** Whether a PIN is right, in the same time when there is none. */
export async function pinMatches(memberId: string, pin: string, stored: string | undefined): Promise<boolean> {
  const [salt, hash] = (stored ?? "").split(":");
  const typed = await slowly(memberId, pin, salt ? Buffer.from(salt, "base64url") : randomBytes(16));
  const expected = Buffer.from(hash ?? "", "base64url");
  return expected.length === typed.length && timingSafeEqual(expected, typed);
}

export async function pinOf(businessId: string, memberId: string): Promise<{ userId: string; hash: string } | undefined> {
  const { rows } = await authPool().query<{ userId: string; hash: string }>(
    `SELECT user_id AS "userId", hash FROM staff_pin WHERE business_id = $1 AND member_id = $2`,
    [businessId, memberId],
  );
  return rows[0];
}

/** Which members of a salon have a PIN. */
export async function pinsOf(businessId: string): Promise<Set<string>> {
  const { rows } = await authPool().query<{ member_id: string }>("SELECT member_id FROM staff_pin WHERE business_id = $1", [businessId]);
  return new Set(rows.map((row) => row.member_id));
}

const endStaffSessions = `DELETE FROM session WHERE "businessId" = $1 AND "userId" = $2`;

/** Sets the signed-in person's PIN at a salon and ends the staff sessions opened with an earlier one. */
export async function storePin(person: SignedIn, businessId: string, memberId: string, pin: string): Promise<void> {
  const { userId } = person;
  const hash = await pinHash(memberId, pin);
  await authTransaction(async (client) => {
    await holdSession(client, person);
    await client.query(
      `INSERT INTO staff_pin (business_id, member_id, user_id, hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (business_id, member_id) DO UPDATE SET user_id = EXCLUDED.user_id, hash = EXCLUDED.hash, created_at = now()`,
      [businessId, memberId, userId, hash],
    );
    await client.query(endStaffSessions, [businessId, userId]);
  });
}

/** Removes a person's PIN with the staff sessions it opened. Says whether there was one. */
export function removePinOf(businessId: string, memberId: string): Promise<boolean> {
  return authTransaction(async (client) => {
    const { rows } = await client.query<{ user_id: string }>(
      "DELETE FROM staff_pin WHERE business_id = $1 AND member_id = $2 RETURNING user_id",
      [businessId, memberId],
    );
    if (!rows[0]) return false;
    await client.query(endStaffSessions, [businessId, rows[0].user_id]);
    return true;
  });
}

/**
 * Removes the person's PINs in every salon and says whether there were any.
 * For someone coming back after losing their way in: whoever was in their
 * account may have made one. The devices stay, and open nothing without it.
 * The caller ends the sessions.
 */
export async function removeEveryPin(client: PoolClient, userId: string): Promise<boolean> {
  const { rowCount } = await client.query("DELETE FROM staff_pin WHERE user_id = $1", [userId]);
  return Boolean(rowCount);
}

// ── Wrong PINs ──────────────────────────────────────────────────────────────

const pinTries = 5;
const lockLasts = "interval '15 minutes'";
type OnDevice = Pick<SharedDeviceRow, "businessId" | "id">;
const lockKey = ({ businessId, id }: OnDevice, memberId: string) =>
  `pin:${createHash("sha256").update(`${businessId}:${id}:${memberId}`).digest("hex")}`;

/**
 * Counts one try of a person's PIN on a device and refuses while it is
 * locked. Five wrong ones in a row lock it for 15 minutes, there and for that
 * person only. A count above five means that a try arrived during the lock.
 */
export async function countPin(device: OnDevice, memberId: string): Promise<{ lastTry: boolean; retryAfter: number }> {
  const locked = `t.count >= ${pinTries} AND t.window_started_at > now() - ${lockLasts}`;
  const { rows } = await authPool().query<{ count: number; retry_after: number }>(
    `INSERT INTO throttle AS t (key, count) VALUES ($1, 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN ${locked} THEN ${pinTries + 1} WHEN t.count >= ${pinTries} THEN 1 ELSE t.count + 1 END,
       window_started_at = CASE WHEN ${locked} THEN t.window_started_at ELSE now() END
     RETURNING count, ceil(extract(epoch FROM (window_started_at + ${lockLasts} - now())))::int AS retry_after`,
    [lockKey(device, memberId)],
  );
  const { count, retry_after } = rows[0]!;
  const retryAfter = Math.max(1, retry_after);
  if (count > pinTries) throw new Refusal(429, "rate_limited", { headers: { "retry-after": String(retryAfter) } });
  return { lastTry: count === pinTries, retryAfter };
}

export async function forgetPin(device: OnDevice, memberId: string): Promise<void> {
  await authPool().query("DELETE FROM throttle WHERE key = $1", [lockKey(device, memberId)]);
}

/** Until when each person's PIN is locked on a device. Nobody else is listed. */
export async function pinLocks(device: OnDevice, memberIds: string[]): Promise<Map<string, Date>> {
  const byKey = new Map(memberIds.map((memberId) => [lockKey(device, memberId), memberId]));
  const { rows } = await authPool().query<{ key: string; until: Date }>(
    `SELECT key, window_started_at + ${lockLasts} AS until FROM throttle
      WHERE key = ANY($1) AND count >= ${pinTries} AND window_started_at > now() - ${lockLasts}`,
    [[...byKey.keys()]],
  );
  return new Map(rows.map((row) => [byKey.get(row.key)!, row.until]));
}
