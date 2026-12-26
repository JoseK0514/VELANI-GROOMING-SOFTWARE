import type { z } from "zod";
import {
  type AccountSecurity,
  changeEmailBodySchema,
  confirmIdentityBodySchema,
  type Device,
  requestEmailChangeBodySchema,
  setPasswordBodySchema,
  setTrustBodySchema,
  type signedInDeviceSchema,
} from "@/contract/schemas";
import { authPool, authTransaction } from "@/server/auth/auth";
import { makeCode, makeRecoveryCode, movingTo, recoveryCodeMadeAt, takeCode } from "@/server/auth/codes";
import { requireSender, sendCode } from "@/server/auth/mailer";
import { hashPassword, matches, passwordOf, requireUncommon, storePassword } from "@/server/auth/passwords";
import { confirmSession, endSession, endSessions, holdSession, type SignedIn, signedIn, trustSession } from "@/server/auth/sessions";
import { count, forget, limits } from "@/server/auth/throttle";
import { Refusal } from "@/server/http/problem";
import { loadMe } from "./me";
import { personRoute } from "./person";
import { sharedDeviceHeader } from "./shared-device";
import { languageOf, tell } from "./ways-in";

/** The person's own password, codes, email and devices. */

async function securityOf({ userId, session }: SignedIn): Promise<AccountSecurity> {
  const [password, recovery] = [await passwordOf(userId), await recoveryCodeMadeAt(userId)];
  return {
    emailVerified: true,
    hasPassword: Boolean(password),
    passwordChangedAt: password?.changedAt.toISOString() ?? null,
    recoveryCodeCreatedAt: recovery?.toISOString() ?? null,
    identityConfirmedUntil: session.confirmedUntil?.toISOString() ?? null,
  };
}

export const getAccountSecurity = personRoute("getAccountSecurity", {}, ({ person }) => securityOf(person));

// ── Confirming it is still the same person ──────────────────────────────────

export const requestIdentityCode = personRoute("requestIdentityCode", {}, async ({ person: { userId, email } }) => {
  requireSender();
  await count("identity-code:person", userId, limits.codesPerEmail);
  await sendCode("identity", email, await makeCode("identity", email), await languageOf(userId));
});

export const confirmIdentity = personRoute("confirmIdentity", { body: confirmIdentityBodySchema }, async ({ request, person, body }) => {
  const { userId, email, session } = person;
  await count("identity:person", userId, limits.identityTriesPerPerson);
  if (body.password !== undefined) {
    if (!(await matches(body.password, (await passwordOf(userId))?.hash))) throw new Refusal(403, "invalid_credentials");
  } else {
    const refused = await authTransaction((client) => takeCode(client, "identity", email, body.code!));
    if (refused) throw new Refusal(403, refused);
  }
  await forget("identity:person", userId);
  await confirmSession(session.id);
  return securityOf(await signedIn(request));
});

// ── The password and the emergency code ─────────────────────────────────────

export const setPassword = personRoute("setPassword", { body: setPasswordBodySchema }, async ({ person, body }) => {
  const { userId, email, session } = person;
  requireUncommon(body.newPassword, email);
  // Each one costs a slow hash and an email.
  await count("password-change:person", userId, limits.passwordChangesPerPerson);
  const changed = await authTransaction(async (client) => {
    await holdSession(client, person);
    const before = await passwordOf(userId, client);
    // The password they already have changes nothing. A lost answer is sent
    // again this way, and must not end the sessions that a first password left.
    if (await matches(body.newPassword, before?.hash)) return false;
    await storePassword(client, userId, await hashPassword(body.newPassword));
    if (before) await endSessions(client, userId, session.id);
    return true;
  });
  if (!changed) return securityOf(person);
  await forget("password:email", email);
  await tell("passwordChanged", userId, email);
  return securityOf(person);
});

export const createRecoveryCode = personRoute("createRecoveryCode", {}, async ({ person }) => {
  const { code, createdAt } = await authTransaction(async (client) => {
    await holdSession(client, person);
    return makeRecoveryCode(client, person.userId);
  });
  await tell("recoveryMade", person.userId, person.email);
  return { recoveryCode: code, createdAt: createdAt.toISOString() };
});

// ── Moving to another email ─────────────────────────────────────────────────

export const requestEmailChange = personRoute(
  "requestEmailChange",
  { body: requestEmailChangeBodySchema },
  async ({ person: { userId }, body }) => {
    const email = body.email.toLowerCase();
    requireSender();
    await count("email-code:person", userId, limits.codesPerEmail);
    await count("email-code:email", email, limits.codesPerEmail);
    // Sent to an address that already has an account too. Only its owner finds out.
    await sendCode("email", email, await makeCode("email", movingTo(userId, email)), await languageOf(userId));
  },
);

export const changeEmail = personRoute("changeEmail", { body: changeEmailBodySchema }, async ({ request, person, body }) => {
  const email = body.email.toLowerCase();
  // The email they already have: this is a repeat whose first answer was lost.
  if (email === person.email) return loadMe(person);
  await count("email-try:person", person.userId, limits.identityTriesPerPerson);
  const outcome = await authTransaction(async (client) => {
    await holdSession(client, person);
    const refused = await takeCode(client, "email", movingTo(person.userId, email), body.code);
    if (refused) return refused;
    const { rows } = await client.query<{ outcome: "moved" | "taken" }>("SELECT move_email($1, $2) AS outcome", [person.userId, email]);
    return rows[0]!.outcome;
  }).catch((error: unknown) => {
    // Someone else began an account with that email at the same moment.
    if ((error as { code?: string }).code === "23505") return "taken" as const;
    throw error;
  });
  if (outcome === "taken") throw new Refusal(422, "validation_failed", { fields: [{ path: "email", code: "taken" }] });
  if (outcome !== "moved") throw new Refusal(403, outcome);
  await forget("email-try:person", person.userId);
  await tell("emailChanged", person.userId, person.email);
  return loadMe(await signedIn(request));
});

// ── The person's devices ────────────────────────────────────────────────────

interface DeviceRow {
  id: string;
  kind: Device["kind"] | null;
  name: string | null;
  signed_in_at: Date;
  last_used_at: Date;
  trusted_until: Date | null;
  shared: boolean;
}

async function devicesOf({ userId, session }: SignedIn): Promise<z.infer<typeof signedInDeviceSchema>[]> {
  const { rows } = await authPool().query<DeviceRow>(
    `SELECT id, "deviceKind" AS kind, "deviceName" AS name, "createdAt" AS signed_in_at, "updatedAt" AS last_used_at,
            CASE WHEN "trustedUntil" > now() THEN "trustedUntil" END AS trusted_until, "sharedDeviceId" IS NOT NULL AS shared
       FROM session WHERE "userId" = $1 AND "expiresAt" > now()
      ORDER BY id = $2 DESC, "updatedAt" DESC, id`,
    [userId, session.id],
  );
  return rows.map((row) => ({
    id: row.id,
    // Sessions from before devices had names.
    device: { kind: row.kind ?? "browser", name: row.name ?? "PomBop" },
    signedInAt: row.signed_in_at.toISOString(),
    lastUsedAt: row.last_used_at.toISOString(),
    trustedUntil: row.trusted_until?.toISOString() ?? null,
    isCurrent: row.id === session.id,
    isShared: row.shared,
  }));
}

export const listSignedInDevices = personRoute("listSignedInDevices", {}, async ({ person }) => ({ items: await devicesOf(person) }));

export const setDeviceTrust = personRoute("setDeviceTrust", { body: setTrustBodySchema }, async ({ request, person, body }) => {
  await authTransaction(async (client) => {
    await holdSession(client, person);
    await trustSession(client, person.session.id, body.trusted && !request.headers.has(sharedDeviceHeader));
  });
  return (await devicesOf(person))[0];
});

export const signOutOtherDevices = personRoute("signOutOtherDevices", {}, async ({ person }) => ({
  signedOut: await authTransaction(async (client) => {
    await holdSession(client, person);
    return endSessions(client, person.userId, person.session.id);
  }),
}));

export const signOutDevice = personRoute("signOutDevice", { ids: ["deviceId"] }, async ({ person, ids }) => {
  await authTransaction(async (client) => {
    await holdSession(client, person);
    await endSession(client, person.userId, ids.deviceId);
  });
});

export const signOut = personRoute("signOut", {}, async ({ person }) => {
  await endSession(authPool(), person.userId, person.session.id);
});
