import { requestPasswordCodeBodySchema } from "@/contract/schemas";
import { requestPasswordCode } from "@/server/account/ways-in";
import { readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** requestPasswordCode: emails a code for choosing a new password. */
export const POST = route(async (request) => {
  await requestPasswordCode(request, await readBody(request, requestPasswordCodeBodySchema));
  return new Response(null, { status: 202 });
});
