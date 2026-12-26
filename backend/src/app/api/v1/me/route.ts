import { updateMeBodySchema } from "@/contract/schemas";
import { loadMe, updateMe } from "@/server/account/me";
import { personRoute } from "@/server/account/person";

export const dynamic = "force-dynamic";

/** The signed-in person and the salons they work in. */
export const GET = personRoute("getMe", {}, ({ person }) => loadMe(person));

/** Changes the person's name or language. The version makes a repeat harmless. */
export const PATCH = personRoute("updateMe", { body: updateMeBodySchema }, ({ person, body }) => updateMe(person, body));
