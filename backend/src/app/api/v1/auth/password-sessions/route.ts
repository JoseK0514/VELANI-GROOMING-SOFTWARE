import { signInWithPasswordBodySchema } from "@/contract/schemas";
import { signInWithPassword } from "@/server/account/ways-in";
import { readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** signInWithPassword: exchanges the email and the password for a token. */
export const POST = route(async (request) =>
  Response.json(await signInWithPassword(request, await readBody(request, signInWithPasswordBodySchema)), { status: 201 }),
);
