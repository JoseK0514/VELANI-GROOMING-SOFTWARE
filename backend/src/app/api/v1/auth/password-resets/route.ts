import { resetPasswordBodySchema } from "@/contract/schemas";
import { resetPassword } from "@/server/account/ways-in";
import { readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** resetPassword: sets a new password with the emailed code and signs in. */
export const POST = route(async (request) =>
  Response.json(await resetPassword(request, await readBody(request, resetPasswordBodySchema)), { status: 201 }),
);
