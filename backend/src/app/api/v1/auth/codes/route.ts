import { requestSignInCodeBodySchema } from "@/contract/schemas";
import { auth } from "@/server/auth/auth";
import { requireSender, sendSignInCode } from "@/server/auth/mailer";
import { count, limits, prune } from "@/server/auth/throttle";
import { callerAddress, readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** requestSignInCode: emails an eight-digit code. */
export const POST = route(async (request) => {
  const body = await readBody(request, requestSignInCodeBodySchema);
  const email = body.email.toLowerCase();
  const language = body.language ?? "en";

  requireSender();
  await prune();
  const address = callerAddress(request);
  if (address) await count("code:address", address, limits.codesPerAddress);
  await count("code:email", email, limits.codesPerEmail, language);

  // Every email gets a code, whether or not it has an account, so the answer
  // and the time it takes say nothing about who is signed up.
  const code = await auth().api.createVerificationOTP({ body: { email, type: "sign-in" } });
  await sendSignInCode(email, code, language);
  return new Response(null, { status: 202 });
});
