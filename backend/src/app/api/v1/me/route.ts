import { updateMeBodySchema } from "@/contract/schemas";
import { loadMe, updateMe } from "@/server/account/me";
import { signedIn } from "@/server/auth/auth";
import { idempotencyKey, readBody, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** getMe: the signed-in person and the salons they work in. */
export const GET = route(async (request) => {
  const { userId } = await signedIn(request);
  return Response.json(await loadMe(userId));
});

/** updateMe: changes the person's name or language. */
export const PATCH = route(async (request) => {
  const { userId } = await signedIn(request);
  // The version makes a repeat harmless; the key is still required of every change.
  idempotencyKey(request);
  const body = await readBody(request, updateMeBodySchema);
  return Response.json(await updateMe(userId, body));
});
