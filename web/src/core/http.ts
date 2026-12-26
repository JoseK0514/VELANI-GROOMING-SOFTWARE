import type { components } from "@/api/schema";
import { bookingRefusal } from "./bookingRefusals";
import { APIError, type Failure, fail, type StatusConflict, type VisitStatus } from "./failure";

type Problem = components["schemas"]["Problem"];

export interface Answer<T> {
  status: number;
  body: T;
}

export interface CallOptions {
  body?: unknown;
  /** Names the try, so the server applies it once however often it arrives. */
  idempotencyKey?: string;
}

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** How long the app waits for an answer before it says the server did not answer. */
const patienceMs = 20_000;

/**
 * Sends one request to the server through this site's own address. The
 * session travels in a cookie the page cannot read, so no token is ever in
 * the page's hands.
 */
export async function call<T>(method: string, path: string, options: CallOptions = {}): Promise<Answer<T>> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.idempotencyKey) headers["idempotency-key"] = options.idempotencyKey;

  let response: Response;
  const wasOffline = isOffline();
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(patienceMs),
    });
  } catch {
    // A change that left while there was a connection may have arrived, even if the connection is gone now.
    throw fail(wasOffline || (method === "GET" && isOffline()) ? { kind: "offline" } : { kind: "noAnswer" });
  }

  // Some answers carry nothing: 204 always, and 202 when the server only took note, as it does for a sign-in code.
  const text = await response.text().catch(() => "");
  let json: unknown;
  if (text !== "") {
    try {
      json = JSON.parse(text);
    } catch {
      if (response.ok) throw fail({ kind: "unexpected", status: response.status });
    }
  }
  if (response.ok) return { status: response.status, body: json as T };
  throw new APIError(failureFrom(json as Problem | undefined, response.status, response.headers.get("retry-after")), (json as Problem | undefined)?.data);
}

/** Turns a refusal into the reason the app works with. */
export function failureFrom(problem: Problem | undefined, status: number, retryAfter?: string | null): Failure {
  const booking = bookingRefusal(problem);
  if (booking) return { kind: "booking", reason: booking };
  switch (problem?.code) {
    case "invalid_code":
      return { kind: "wrongCode" };
    case "code_attempts_exceeded":
      return { kind: "tooManyTries" };
    case "unauthorized":
      return { kind: "signedOut" };
    case "validation_failed":
      return { kind: "invalid", fields: (problem.fields ?? []).map((field) => field.path) };
    case "not_found":
      return { kind: "notFound" };
    case "version_conflict":
    case "idempotency_key_reused":
      return { kind: "conflict" };
    case "rate_limited":
      return { kind: "wait", seconds: seconds(retryAfter) };
    case "invalid_transition":
    case "correction_not_allowed": {
      const conflict = statusConflict(problem.data);
      return conflict ? { kind: "moved", conflict } : { kind: "conflict" };
    }
    case "price_not_accepted":
      return { kind: "refused", reason: "priceNotAccepted" };
    case "agreement_missing":
      return { kind: "refused", reason: "agreementMissing" };
    case "document_missing":
      return { kind: "refused", reason: "documentMissing" };
    case "owner_approval_required":
      return { kind: "refused", reason: "ownerNeeded" };
    case "forbidden":
      return { kind: "refused", reason: "notAllowed" };
    case "subscription_suspended":
      return { kind: "refused", reason: "salonSuspended" };
    case "not_today":
      return { kind: "refused", reason: "notToday" };
    default:
      if (status === 401) return { kind: "signedOut" };
      if (status === 429) return { kind: "wait", seconds: seconds(retryAfter) };
      return { kind: "unexpected", status };
  }
}

function seconds(retryAfter?: string | null): number | undefined {
  const value = Number(retryAfter);
  return retryAfter && Number.isFinite(value) && value > 0 ? value : undefined;
}

const statuses: readonly string[] = ["scheduled", "checked_in", "in_progress", "ready", "completed", "cancelled", "no_show"];

function statusConflict(data: Problem["data"]): StatusConflict | undefined {
  const status = data?.currentStatus;
  if (typeof status !== "string" || !statuses.includes(status)) return undefined;
  const by = data?.changedBy as { name?: unknown } | null | undefined;
  const at = typeof data?.changedAt === "string" ? new Date(data.changedAt) : undefined;
  return {
    status: status as VisitStatus,
    byName: typeof by?.name === "string" && by.name ? by.name : undefined,
    at: at && !Number.isNaN(at.getTime()) ? at : undefined,
  };
}

/** A new id, the way the server writes them. */
export const newId = (): string => crypto.randomUUID();
