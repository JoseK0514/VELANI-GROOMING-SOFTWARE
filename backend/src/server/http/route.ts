import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { after } from "next/server";
import { z } from "zod";
import { env } from "@/server/env";
import { problem, Refusal } from "./problem";

/**
 * Wraps a route so that a `Refusal` becomes its problem and anything else
 * becomes `internal_error`, with the cause in the log and not in the answer.
 */
export function route<A extends unknown[]>(
  work: (request: Request, ...rest: A) => Promise<Response>,
): (request: Request, ...rest: A) => Promise<Response> {
  const answer = async (request: Request, rest: A): Promise<Response> => {
    try {
      return await work(request, ...rest);
    } catch (error) {
      if (error instanceof Refusal) return problem(error.status, error.code, error.extra);
      console.error(`${request.method} ${new URL(request.url).pathname} failed`, loggable(error));
      return problem(500, "internal_error");
    }
  };
  return async (request, ...rest) => {
    const response = await answer(request, rest);
    // Answers name clients and hold links to their files. Without this a phone may keep a copy on its disk.
    response.headers.set("cache-control", "no-store");
    return response;
  };
}

/**
 * What is safe to log about a failure. A failed query carries its parameters,
 * which hold names, emails and whole request bodies, so only the database's
 * own code and the object it names are kept.
 */
export function loggable(error: unknown): unknown {
  interface Failure {
    name?: unknown;
    message?: unknown;
    cause?: unknown;
    code?: unknown;
    query?: unknown;
    table?: unknown;
    constraint?: unknown;
    routine?: unknown;
  }
  const chain: Failure[] = [];
  for (let link = error; link instanceof Error && chain.length < 10; link = link.cause) chain.push(link as Failure);
  if (chain.length === 0) return { name: `not an error but ${typeof error}` };

  const pg = chain.find(({ code }) => typeof code === "string" && /^[0-9A-Z]{5}$/.test(code));
  if (pg) return { database: pg.code, table: pg.table, constraint: pg.constraint, routine: pg.routine };
  // The connection can also drop with no code from the database. The message
  // and the stack then repeat the query with everything it was sent with.
  const queried = chain.some(({ query, message }) => query !== undefined || String(message).includes("Failed query"));
  if (queried) {
    const { name, code } = chain.at(-1)!;
    return { database: "no answer", name, code };
  }
  const { name, message, stack } = error as Error;
  return { name, message, stack };
}

/** A NUL, or half of a surrogate pair on its own: text PostgreSQL refuses. */
const unstorableText = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** The path of the first string holding a character PostgreSQL cannot store. */
function unstorable(value: unknown, path = ""): string | undefined {
  if (typeof value === "string") return unstorableText.test(value) ? path : undefined;
  if (value && typeof value === "object") {
    for (const [key, part] of Object.entries(value)) {
      const found = unstorable(part, path ? `${path}.${key}` : key);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

const fieldCodes: Record<string, string> = {
  too_big: "too_long",
  too_small: "too_short",
  unrecognized_keys: "unknown",
};

/** Checks a value against its contract schema, answering with one entry for each field at fault. */
export function checked<S extends z.ZodType>(value: unknown, schema: S): z.infer<S> {
  const bad = unstorable(value);
  if (bad !== undefined) throw new Refusal(422, "validation_failed", { fields: [{ path: bad, code: "invalid" }] });
  const parsed = schema.safeParse(value, { reportInput: true });
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.map((issue) => ({
    path: issue.path.join("."),
    code:
      issue.code === "invalid_type" && issue.input === undefined ? "required" : (fieldCodes[issue.code] ?? "invalid"),
  }));
  // A value can fail two checks of one kind. The field is still named once.
  const seen = new Set<string>();
  throw new Refusal(422, "validation_failed", {
    fields: fields.filter((field) => !seen.has(`${field.path} ${field.code}`) && seen.add(`${field.path} ${field.code}`)),
  });
}

/** Checks the text of a JSON body against its contract schema. */
export function parseBody<S extends z.ZodType>(text: string, schema: S): z.infer<S> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Refusal(422, "validation_failed", { fields: [{ path: "", code: "invalid_json" }] });
  }
  return checked(json, schema);
}

/** Reads a JSON body and checks it against its contract schema. */
export async function readBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  return parseBody(await request.text(), schema);
}

/** JSON with its keys in order, because the database stores them in its own. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    part && typeof part === "object" && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => a.localeCompare(b)))
      : part,
  );

const uuid = z.uuid();

/** Whether a path segment can be an id at all, by the same rule the bodies and the database use. */
export const isId = (value: string | undefined): value is string => uuid.safeParse(value).success;

/** The key that makes a change safe to send twice. */
export function idempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key");
  if (isId(key ?? undefined)) return key!.toLowerCase();
  throw new Refusal(422, "validation_failed", {
    fields: [{ path: "Idempotency-Key", code: key ? "invalid" : "required" }],
  });
}

/** The two headers the web app's server sends when it calls for a browser. */
export const clientAddressHeader = "x-velani-client-address";
export const proxySecretHeader = "x-velani-proxy-secret";

/**
 * The caller's address, for the limits on sign-in. Absent when run locally.
 *
 * Vercel reports the address of whoever connected. For the web app that is
 * the web app's own server, which calls for every browser, so one busy salon
 * would use up the limit for all of them. The web server therefore passes the
 * browser's address in a header. That header is believed only when the
 * request also carries the secret the two servers share: anyone else who
 * sends it is ignored and counted under their real address.
 */
export function callerAddress(request: Request): string | undefined {
  const connected = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
  const claimed = request.headers.get(clientAddressHeader)?.trim();
  if (!claimed || !isIP(claimed)) return connected;
  return fromWebServer(request) ? claimed : connected;
}

/** Whether the web app's own server is calling, which it proves with the secret the two servers share. */
export function fromWebServer(request: Request): boolean {
  const secret = env().WEB_PROXY_SECRET;
  const shown = request.headers.get(proxySecretHeader);
  return Boolean(secret && shown && sameText(shown, secret));
}

/** Compared as hashes, so the comparison takes the same time whatever was sent. */
export function sameText(shown: string, expected: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(shown), digest(expected));
}

/**
 * Runs `work` once the answer is on its way, so that the time an answer takes
 * says nothing about whether there was anything to do. A failure goes to the
 * log, which `work` keeps free of names. Outside the server, in a test or a
 * script, it runs at once.
 */
export async function afterAnswering(what: string, work: () => Promise<void>): Promise<void> {
  const quietly = () =>
    work().catch((error: unknown) => console.error(`${what} did not finish`, error instanceof Error ? error.name : "unknown"));
  try {
    after(quietly);
  } catch {
    await quietly();
  }
}
