import { createBusinessBodySchema } from "@/contract/schemas";
import { createBusiness } from "@/server/account/business";
import { signedIn } from "@/server/auth/auth";
import { idempotencyKey, readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** createBusiness: a new salon, its first location and its owner. */
export const POST = route(async (request) => {
  const { userId } = await signedIn(request);
  const key = idempotencyKey(request);
  const body = await readBody(request, createBusinessBodySchema);
  return Response.json(await createBusiness(userId, key, body), { status: 201 });
});
