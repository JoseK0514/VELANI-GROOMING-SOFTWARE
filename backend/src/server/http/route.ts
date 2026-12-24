import type { z } from "zod";
import { problem, Refusal } from "./problem";

/**
 * Wraps a route so that a `Refusal` becomes its problem and anything else
 * becomes `internal_error`, with the cause in the log and not in the answer.
 */
export function route<A extends unknown[]>(
  work: (request: Request, ...rest: A) => Promise<Response>,
): (request: Request, ...rest: A) => Promise<Response> {
  return async (request, ...rest) => {
    try {
      return await work(request, ...rest);
    } catch (error) {
      if (error instanceof Refusal) return problem(error.status, error.code, error.extra);
      console.error(`${request.method} ${new URL(request.url).pathname} failed`, error);
      return problem(500, "internal_error");
    }
  };
}

const fieldCodes: Record<string, string> = {
  too_big: "too_long",
  too_small: "too_short",
  unrecognized_keys: "unknown",
};

/** Reads a JSON body and checks it against its contract schema. */
export async function readBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw new Refusal(422, "validation_failed", { fields: [{ path: "", code: "invalid_json" }] });
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return parsed.data;
  throw new Refusal(422, "validation_failed", {
    fields: parsed.error.issues.map((issue) => ({
      path: issue.path.join("."),
      code:
        issue.code === "invalid_type" && issue.input === undefined
          ? "required"
          : (fieldCodes[issue.code] ?? "invalid"),
    })),
  });
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The key that makes a change safe to send twice. */
export function idempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key");
  if (key && uuid.test(key)) return key.toLowerCase();
  throw new Refusal(422, "validation_failed", {
    fields: [{ path: "Idempotency-Key", code: key ? "invalid" : "required" }],
  });
}

/** The caller's address as Vercel reports it. Absent when run locally. */
export function callerAddress(request: Request): string | undefined {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
}
