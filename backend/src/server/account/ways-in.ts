import type { SignedIn as SignedInBody } from "@/contract/schemas";
import type {
  requestPasswordCodeBodySchema,
  resetPasswordBodySchema,
  signInBodySchema,
  signInWithPasswordBodySchema,
  signInWithRecoveryCodeBodySchema,
} from "@/contract/schemas";
import type { z } from "zod";
import { auth, authTransaction } from "@/server/auth/auth";
import { makeCode, takeCode, takeRecoveryCode } from "@/server/auth/codes";
import { type Notice, requireSender, sendCode, sendNotice } from "@/server/auth/mailer";
import { accountAt, hashPassword, matches, requireUncommon, stillThePassword, storePassword } from "@/server/auth/passwords";
import { describeSession, endSessions, holdPerson, openSession, openingOf, personOf } from "@/server/auth/sessions";
import { removeEveryPin } from "@/server/auth/shared-devices";
import { count, forget, limits, requestedLanguage } from "@/server/auth/throttle";
import { withUser } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { afterAnswering, callerAddress } from "@/server/http/route";
import { ensureUser, loadMe } from "./me";
import { sharedDeviceHeader } from "./shared-device";

/**
 * The ways in: an emailed code, a password, a new password chosen with a
 * code, and the emergency code. Each opens the same person. None says whether
 * an email has an account, in what it answers or in how long it takes.
 */

/** The language a person reads. English for someone who has no row yet. */
export async function languageOf(userId: string) {
  const [user] = await withUser(userId, (tx) => tx.select({ language: s.users.language }).from(s.users).limit(1));
  return user?.language ?? "en";
}

/** Tells a person what happened to their account, without making the answer wait or fail. */
export const tell = (kind: Notice, userId: string, email: string, also: { pinRemoved?: boolean } = {}) =>
  afterAnswering(`${kind} notice`, async () => sendNotice(kind, email, await languageOf(userId), also));

const openingFor = (request: Request, body: Parameters<typeof openingOf>[1]) =>
  openingOf(request, body, request.headers.has(sharedDeviceHeader));

async function welcome(userId: string, email: string, token: string): Promise<SignedInBody> {
  await ensureUser(userId, email, await requestedLanguage(email));
  return { token, me: await loadMe(await personOf(token)) };
}

/** Counts one try from an address in a way in. */
async function countAddress(kind: string, request: Request, max: number): Promise<void> {
  const address = callerAddress(request);
  if (address) await count(`${kind}:address`, address, max);
}

/** What the sign-in library says about a code it will not take. */
const refusals: Record<string, "invalid_code" | "code_attempts_exceeded"> = {
  INVALID_OTP: "invalid_code",
  OTP_EXPIRED: "invalid_code",
  TOO_MANY_ATTEMPTS: "code_attempts_exceeded",
};

export async function signIn(request: Request, body: z.infer<typeof signInBodySchema>): Promise<SignedInBody> {
  const email = body.email.toLowerCase();
  await countAddress("try", request, limits.triesPerAddress);
  const session = await auth()
    .api.signInEmailOTP({ body: { email, otp: body.code } })
    .catch((error: unknown) => {
      const code = (error as { body?: { code?: string } }).body?.code;
      const refusal = code ? refusals[code] : undefined;
      if (refusal) throw new Refusal(401, refusal);
      throw error;
    });
  await authTransaction((client) => describeSession(client, session.token, openingFor(request, body)));
  return welcome(session.user.id, email, session.token);
}

export async function signInWithPassword(
  request: Request,
  body: z.infer<typeof signInWithPasswordBodySchema>,
): Promise<SignedInBody> {
  const email = body.email.toLowerCase();
  await countAddress("password", request, limits.triesPerAddress);
  // Counted before the password is checked, so that tries sent together are all counted.
  await count("password:email", email, limits.passwordTriesPerEmail);
  const account = await accountAt(email);
  const right = await matches(body.password, account?.hash);
  const token =
    right && account?.hash
      ? await authTransaction(async (client) =>
          (await stillThePassword(client, account.userId, account.hash!))
            ? openSession(client, account.userId, openingFor(request, body))
            : undefined,
        )
      : undefined;
  if (!token) throw new Refusal(401, "invalid_credentials");
  await forget("password:email", email);
  return welcome(account!.userId, email, token);
}

export async function requestPasswordCode(
  request: Request,
  body: z.infer<typeof requestPasswordCodeBodySchema>,
): Promise<void> {
  const email = body.email.toLowerCase();
  requireSender();
  await countAddress("password-code", request, limits.codesPerAddress);
  await count("password-code:email", email, limits.codesPerEmail);
  // Everyone gets a code made, and only a person who exists gets it sent, after the answer.
  const code = await makeCode("password", email);
  await afterAnswering("password code", async () => {
    const account = await accountAt(email);
    if (account) await sendCode("password", email, code, body.language ?? (await languageOf(account.userId)));
  });
}

export async function resetPassword(request: Request, body: z.infer<typeof resetPasswordBodySchema>): Promise<SignedInBody> {
  const email = body.email.toLowerCase();
  await countAddress("reset", request, limits.triesPerAddress);
  // Before the code, so that a password that is not accepted does not use it up.
  requireUncommon(body.newPassword, email);
  const hash = await hashPassword(body.newPassword);
  const outcome = await authTransaction(async (client) => {
    // The code first: until it is right, nothing here may depend on whether
    // the email has an account. The person is held before anything of theirs
    // is read or changed, so a change already running finishes or is refused.
    const refused = await takeCode(client, "password", email, body.code);
    if (refused) return { refused };
    const { rows } = await client.query<{ id: string }>(`SELECT id FROM "user" WHERE email = $1`, [email]);
    const userId = rows[0]?.id;
    if (!userId) return { refused: "invalid_code" as const };
    await holdPerson(client, userId);
    await storePassword(client, userId, hash);
    const pinRemoved = await removeEveryPin(client, userId);
    await endSessions(client, userId);
    return { userId, pinRemoved, token: await openSession(client, userId, openingFor(request, body)) };
  });
  if (outcome.refused) throw new Refusal(401, outcome.refused);
  await forget("password:email", email);
  await tell("passwordChanged", outcome.userId, email, outcome);
  return welcome(outcome.userId, email, outcome.token);
}

export async function signInWithRecoveryCode(
  request: Request,
  body: z.infer<typeof signInWithRecoveryCodeBodySchema>,
): Promise<SignedInBody> {
  const email = body.email.toLowerCase();
  await countAddress("recovery", request, limits.triesPerAddress);
  const opened = await authTransaction(async (client) => {
    const userId = await takeRecoveryCode(client, email, body.recoveryCode);
    if (!userId) return undefined;
    const pinRemoved = await removeEveryPin(client, userId);
    await endSessions(client, userId);
    return { userId, pinRemoved, token: await openSession(client, userId, openingFor(request, body)) };
  });
  if (!opened) throw new Refusal(401, "invalid_recovery_code");
  await tell("recoveryUsed", opened.userId, email, opened);
  return welcome(opened.userId, email, opened.token);
}
