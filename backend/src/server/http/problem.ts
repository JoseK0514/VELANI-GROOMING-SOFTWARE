import type { Problem, ProblemCode } from "@/contract/schemas";

/**
 * Builds the one error shape every endpoint returns.
 *
 * `code` is stable and is what the apps map to their own English or Spanish
 * message. `detail` is for logs and developers and is never shown to users.
 */
export function problem(status: number, code: ProblemCode, detail?: string): Response {
  const body: Problem = { code, status, ...(detail ? { detail } : {}) };
  return Response.json(body, {
    status,
    headers: { "content-type": "application/problem+json" },
  });
}
