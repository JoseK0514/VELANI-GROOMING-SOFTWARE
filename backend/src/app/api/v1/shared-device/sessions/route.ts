import { signInWithPinBodySchema } from "@/contract/schemas";
import { signInWithPin } from "@/server/account/shared-device";
import { readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** signInWithPin: opens the salon as one of its staff, with their PIN. */
export const POST = route(async (request) =>
  Response.json(await signInWithPin(request, await readBody(request, signInWithPinBodySchema)), { status: 201 }),
);
