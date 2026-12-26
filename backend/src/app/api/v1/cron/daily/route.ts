import { daily } from "@/server/daily";
import { env } from "@/server/env";
import { Refusal } from "@/server/http/problem";
import { route, sameText } from "@/server/http/route";

export const dynamic = "force-dynamic";
/** Seconds. A run that is cut short carries on the next day. */
export const maxDuration = 300;

/**
 * The daily job, for the host's scheduler and nobody else. It is not in the
 * contract because no app calls it. Without `CRON_SECRET` it does not exist.
 */
export const GET = route(async (request) => {
  const { CRON_SECRET: secret } = env();
  if (!secret) throw new Refusal(404, "not_found");
  if (!sameText(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) throw new Refusal(401, "unauthorized");
  return Response.json(await daily());
});
