import { declineInvitation } from "@/server/account/me";
import { personRoute } from "@/server/account/person";

export const dynamic = "force-dynamic";

/** declineInvitation: turns down a salon's invitation. */
export const POST = personRoute("declineInvitation", { ids: ["businessId"] }, ({ person, ids }) => declineInvitation(person, ids.businessId));
