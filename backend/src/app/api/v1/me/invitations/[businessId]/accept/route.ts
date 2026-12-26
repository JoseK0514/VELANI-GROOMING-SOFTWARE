import { acceptInvitation } from "@/server/account/me";
import { personRoute } from "@/server/account/person";

export const dynamic = "force-dynamic";

/** acceptInvitation: joins a salon that invited the signed-in person. */
export const POST = personRoute("acceptInvitation", { ids: ["businessId"] }, ({ person, ids }) => acceptInvitation(person, ids.businessId));
