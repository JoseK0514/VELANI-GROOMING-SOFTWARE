import { type SignedIn as SignedInBody, signInBodySchema } from "@/contract/schemas";
import { ensureUser, loadMe } from "@/server/account/me";
import { auth } from "@/server/auth/auth";
import { count, limits, requestedLanguage } from "@/server/auth/throttle";
import { Refusal } from "@/server/http/problem";
import { callerAddress, readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** What the sign-in library says about a code it will not take. */
const refusals: Record<string, "invalid_code" | "code_attempts_exceeded"> = {
  INVALID_OTP: "invalid_code",
  OTP_EXPIRED: "invalid_code",
  TOO_MANY_ATTEMPTS: "code_attempts_exceeded",
};

/** signIn: exchanges the email and the code for a token. */
export const POST = route(async (request) => {
  const body = await readBody(request, signInBodySchema);
  const email = body.email.toLowerCase();

  const address = callerAddress(request);
  if (address) await count("try:address", address, limits.triesPerAddress);

  const session = await auth()
    .api.signInEmailOTP({ body: { email, otp: body.code } })
    .catch((error: unknown) => {
      const code = (error as { body?: { code?: string } }).body?.code;
      const refusal = code ? refusals[code] : undefined;
      if (refusal) throw new Refusal(401, refusal);
      throw error;
    });

  await ensureUser(session.user.id, email, await requestedLanguage(email));
  const answer: SignedInBody = { token: session.token, me: await loadMe(session.user.id) };
  return Response.json(answer, { status: 201 });
});
