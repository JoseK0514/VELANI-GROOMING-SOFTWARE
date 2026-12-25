import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { problemSchema } from "@/contract/schemas";

const base = "http://test/api/v1";

type Handler = (
  request: Request,
  context: { params: Promise<Record<string, string | undefined>> },
) => Promise<Response>;

export interface CallOptions {
  body?: unknown;
  token?: string;
  /** Left out, a change gets a new key. `null` sends none. */
  key?: string | null;
  address?: string;
  /** Extra headers, as another server calling this one would send. */
  headers?: Record<string, string>;
  /** The ids in the path, as the router would pass them. */
  params?: Record<string, string>;
}

/** Calls a route handler the way the router would. */
export function call(handler: Handler, method: string, path: string, options: CallOptions = {}): Promise<Response> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.token) headers.set("authorization", `Bearer ${options.token}`);
  if (options.address) headers.set("x-forwarded-for", options.address);
  for (const [name, value] of Object.entries(options.headers ?? {})) headers.set(name, value);
  const key = options.key === undefined && method !== "GET" ? randomUUID() : options.key;
  if (key) headers.set("idempotency-key", key);
  return handler(
    new Request(base + path, {
      method,
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    }),
    { params: Promise.resolve(options.params ?? {}) },
  );
}

/** Checks that an answer is the one error shape, with this status and code. */
export async function refusal(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  const body = problemSchema.parse(await response.json());
  expect(body.code).toBe(code);
  return body;
}
