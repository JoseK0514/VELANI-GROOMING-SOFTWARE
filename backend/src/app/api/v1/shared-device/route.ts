import { getSharedDevice } from "@/server/account/shared-device";
import { route } from "@/server/http/route";

export const dynamic = "force-dynamic";

/** getSharedDevice: whose PIN can open this device. */
export const GET = route(async (request) => Response.json(await getSharedDevice(request)));
