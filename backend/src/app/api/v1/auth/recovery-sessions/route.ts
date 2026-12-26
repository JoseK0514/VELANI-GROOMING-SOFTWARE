import { signInWithRecoveryCodeBodySchema } from "@/contract/schemas";
import { signInWithRecoveryCode } from "@/server/account/ways-in";
import { readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** signInWithRecoveryCode: signs in with the emergency code, which then stops working. */
export const POST = route(async (request) =>
  Response.json(await signInWithRecoveryCode(request, await readBody(request, signInWithRecoveryCodeBodySchema)), { status: 201 }),
);
