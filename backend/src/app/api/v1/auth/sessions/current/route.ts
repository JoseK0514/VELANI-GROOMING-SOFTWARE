import { auth, signedIn } from "@/server/auth/auth";
import { route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** signOut: ends the session of the token that was sent. */
export const DELETE = route(async (request) => {
  const { headers } = await signedIn(request);
  await auth().api.signOut({ headers });
  return new Response(null, { status: 204 });
});
