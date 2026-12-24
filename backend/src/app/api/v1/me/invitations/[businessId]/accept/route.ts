import { acceptInvitation } from "@/server/account/me";
import { signedIn } from "@/server/auth/auth";
import { Refusal } from "@/server/http/problem";
import { isId, route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** acceptInvitation: joins a salon that invited the signed-in person. */
export const POST = route(async (request, context: { params: Promise<{ businessId?: string }> }) => {
  const { userId } = await signedIn(request);
  const { businessId } = await context.params;
  if (!isId(businessId)) throw new Refusal(404, "not_found");
  return Response.json(await acceptInvitation(userId, businessId.toLowerCase()));
});
