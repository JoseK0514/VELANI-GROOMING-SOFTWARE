import type { Health } from "@/contract/schemas";
import { pingDatabase } from "@/server/db/client";
import { problem } from "@/server/http/problem";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    await pingDatabase();
  } catch (error) {
    console.error("health: database unreachable", error);
    return problem(503, "service_unavailable");
  }
  const body: Health = { status: "ok" };
  return Response.json(body);
}
