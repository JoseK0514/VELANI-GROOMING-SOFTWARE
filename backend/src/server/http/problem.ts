import type { Problem, ProblemCode } from "@/contract/schemas";

export interface ProblemExtra {
  /** For logs and developers. Never shown to users. */
  detail?: string;
  fields?: Problem["fields"];
  data?: Problem["data"];
  headers?: Record<string, string>;
}

/**
 * Builds the one error shape every endpoint returns.
 *
 * `code` is stable and is what the apps map to their own English or Spanish
 * message.
 */
export function problem(status: number, code: ProblemCode, extra: ProblemExtra = {}): Response {
  const body: Problem = {
    code,
    status,
    ...(extra.detail ? { detail: extra.detail } : {}),
    ...(extra.fields ? { fields: extra.fields } : {}),
    ...(extra.data ? { data: extra.data } : {}),
  };
  return Response.json(body, {
    status,
    headers: { ...extra.headers, "content-type": "application/problem+json" },
  });
}

/** Thrown anywhere below a route to answer with a problem. */
export class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly code: ProblemCode,
    readonly extra: ProblemExtra = {},
  ) {
    super(extra.detail ?? code);
  }
}
