import { signInBodySchema } from "@/contract/schemas";
import { signIn } from "@/server/account/ways-in";
import { readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** signIn: exchanges the email and the code for a token. */
export const POST = route(async (request) =>
  Response.json(await signIn(request, await readBody(request, signInBodySchema)), { status: 201 }),
);
