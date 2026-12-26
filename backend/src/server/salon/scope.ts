import { and, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { operationRule } from "@/contract/paths/all";
import type { Role } from "@/contract/paths/api";
import { calendarDaySchema, type Problem, type ProblemCode } from "@/contract/schemas";
import { enforceSession, keepSession, type SignedIn, signedIn } from "@/server/auth/sessions";
import { type Transaction, withBusiness } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { canonical, checked, idempotencyKey, isId, parseBody, route } from "@/server/http/route";

/** The caller's place in the salon, read from the database for this request. */
export interface Caller {
  id: string;
  isOwner: boolean;
  isFrontDesk: boolean;
  isGroomer: boolean;
  /** An owner or front desk: someone who sees the whole salon. */
  isOffice: boolean;
}

export interface AuditEntry {
  action: string;
  entity: string;
  entityId: string;
  changes?: Record<string, unknown>;
}

type Shape<S> = S extends z.ZodType ? z.infer<S> : undefined;

export interface SalonCall<I extends string, B, Q> {
  tx: Transaction;
  businessId: string;
  /** The person behind the caller, and the session they came with. */
  person: SignedIn;
  caller: Caller;
  ids: Record<I, string>;
  body: Shape<B>;
  query: Shape<Q>;
  /** Records who did what. Call it for every change. */
  audit(entry: AuditEntry): Promise<void>;
  /**
   * The id of this change's own record, written now so that other rows can
   * point at it. Only a change has one.
   */
  change(): Promise<string>;
}

interface Options<I extends string, B, Q> {
  /** Path ids besides the salon's. */
  ids?: readonly I[];
  body?: B;
  query?: Q;
  /** Path parameters that are calendar days. They arrive with the ids. */
  days?: readonly I[];
  /** Query parameters that may be repeated, read as lists. */
  lists?: readonly string[];
  /** A step of a visit. The work may refuse with `Flagged`, and the refusal is then kept. */
  flags?: boolean;
  /** The one change that waits for every other change in the salon to finish, and lets none begin meanwhile. */
  closes?: boolean;
}

/**
 * A refused step that the salon keeps for a person to look at. The step is
 * not applied and the app is told so, and the record of it stays, so that
 * work done on a device without a connection never vanishes without a trace.
 */
export class Flagged extends Refusal {
  constructor(
    refusal: Refusal,
    /** When the step was taken on the device. */
    readonly deviceTime: Date,
  ) {
    super(refusal.status, refusal.code, { ...refusal.extra, data: { ...refusal.extra.data, flagged: true } });
  }
}

/**
 * Thrown when a change finds that another change to the same appointment
 * began after it and finished before it. History is ordered by when each
 * change began, so this one starts over and takes its place at the end.
 */
export class Overtaken extends Error {}

/** What is stored of a kept refusal, and sent again when the app repeats the request. */
interface KeptProblem {
  status: number;
  code: ProblemCode;
  data?: Problem["data"];
}
/** Carries a kept refusal out of the transaction, so that its record is written and not undone. */
class Kept {
  constructor(readonly problem: KeptProblem) {}
}

type Context = { params: Promise<Record<string, string | undefined>> };

const rolesOf = (caller: Caller): Role[] => [
  ...(caller.isOwner ? (["owner"] as const) : []),
  ...(caller.isFrontDesk ? (["front_desk"] as const) : []),
  ...(caller.isGroomer ? (["groomer"] as const) : []),
];

/**
 * Builds the handler of one operation inside a salon. Everything a salon
 * operation must check happens here, in this order, so that no route can
 * forget a step:
 *
 * 1. The token names a person (401), and a staff session names this salon (403).
 * 2. That person is an active member of this salon (403).
 * 3. One of their roles may call the operation, as the contract lists (403).
 * 4. The salon is open (403).
 * 5. The session is the person's own, and recently confirmed, for the
 *    operations that ask for it (403).
 * 6. For a change with a key: the request carries it and its body is valid (422), a
 *    key seen before returns the stored answer instead of running again, and
 *    the subscription is active (403).
 * 7. Once the work is done, for a change that only the person's own session
 *    may make: that session has not ended meanwhile (401).
 *
 * The work, the stored answer and the audit entries share one transaction
 * scoped to the salon, so a change is recorded completely or not at all. A
 * change that the contract calls keyless is harmless to repeat: it has no key
 * and its answer is never stored, which matters where the answer is a secret.
 */
export function salonRoute<
  I extends string = never,
  B extends z.ZodType | undefined = undefined,
  Q extends z.ZodType | undefined = undefined,
>(operationId: string, options: Options<I, B, Q>, work: (call: SalonCall<I, B, Q>) => Promise<unknown>) {
  const rule = operationRule(operationId);
  const keyed = rule.changes && !rule.keyless;

  return route(async (request: Request, context: Context) => {
    const person = await signedIn(request);
    const params = await context.params;
    // An id that cannot exist names no salon this person belongs to.
    if (!isId(params.businessId)) throw new Refusal(403, "forbidden");
    // One spelling of the id, because the locks below are named after it.
    const businessId = params.businessId.toLowerCase();
    if (person.session.businessId && person.session.businessId !== businessId) throw new Refusal(403, "forbidden");
    const url = new URL(request.url);
    const text = options.body ? await request.text() : "";

    const sent = (body: unknown) => ({ path: url.pathname.toLowerCase(), body: body ?? null });

    const run = () =>
      withBusiness(
        businessId,
        async (tx) => {
          const mine = await tx
            .select({
              id: s.memberships.id,
              status: s.memberships.status,
              isOwner: s.memberships.isOwner,
              isFrontDesk: s.memberships.isFrontDesk,
              isGroomer: s.memberships.isGroomer,
            })
            .from(s.memberships)
            .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.userId, person.userId)));
          const member = mine.find((row) => row.status === "active");
          const caller: Caller | undefined = member && { ...member, isOffice: member.isOwner || member.isFrontDesk };

          /** The answer stored for this key, if this person sent this very request before. */
          const stored = async (key: string, request: unknown): Promise<{ answer: unknown } | "other" | undefined> => {
            const [earlier] = await tx
              .select()
              .from(s.clientChanges)
              .where(and(eq(s.clientChanges.businessId, businessId), eq(s.clientChanges.id, key)));
            if (!earlier) return undefined;
            const same =
              mine.some((row) => row.id === earlier.membershipId) &&
              earlier.operation === operationId &&
              canonical(earlier.request) === canonical(request);
            if (!same) return "other";
            // A change that was refused and kept is refused the same way again.
            return { answer: earlier.outcome === "applied" ? earlier.response : new Kept(earlier.response as KeptProblem) };
          };

          /**
           * Refuses, unless this person already made this very change and only
           * asks again. A change can cost the person what allowed it: an owner
           * who stepped down or removed themself, or who closed the salon.
           */
          const refuseUnlessRepeated = async (code: "forbidden" | "salon_closed"): Promise<unknown> => {
            const key = request.headers.get("idempotency-key");
            if (keyed && isId(key ?? undefined)) {
              let again: unknown;
              try {
                again = sent(options.body ? parseBody(text, options.body) : undefined);
              } catch {
                throw new Refusal(403, code);
              }
              const earlier = await stored(key!.toLowerCase(), again);
              if (earlier && earlier !== "other") return earlier.answer;
            }
            throw new Refusal(403, code);
          };

          if (!caller || !rolesOf(caller).some((role) => rule.roles.includes(role))) return refuseUnlessRepeated("forbidden");

          // A change holds the salon open until it is done, so that a booking
          // and the closing of the salon cannot pass each other.
          const salon = tx
            .select({ status: s.businesses.status, closedAt: s.businesses.closedAt })
            .from(s.businesses)
            .where(eq(s.businesses.id, businessId));
          const [business] = await (rule.changes ? salon.for(options.closes ? "update" : "key share") : salon);
          if (!business || business.closedAt) return refuseUnlessRepeated("salon_closed");
          enforceSession(rule, person);

          const key = keyed ? idempotencyKey(request) : undefined;
          const ids = {} as Record<I, string>;
          for (const name of options.ids ?? []) {
            const value = params[name];
            if (!isId(value)) throw new Refusal(404, "not_found");
            ids[name] = value.toLowerCase();
          }
          for (const name of options.days ?? []) {
            const value = params[name];
            if (!calendarDaySchema.safeParse(value).success) throw new Refusal(404, "not_found");
            ids[name] = value!;
          }
          const body = (options.body ? parseBody(text, options.body) : undefined) as Shape<B>;
          const asked: Record<string, unknown> = Object.fromEntries(url.searchParams);
          for (const name of options.lists ?? []) {
            if (url.searchParams.has(name)) asked[name] = url.searchParams.getAll(name);
          }
          const query = (options.query ? checked(asked, options.query) : undefined) as Shape<Q>;

          if (key) {
            // Copies of one request wait here for the first to finish, then are
            // answered from what it stored. The lock ends with the transaction.
            await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${businessId}:${key}`}, 0))`);
            const earlier = await stored(key, sent(body));
            if (earlier === "other") throw new Refusal(409, "idempotency_key_reused");
            if (earlier) return earlier.answer;

            if (business.status !== "active") throw new Refusal(403, "subscription_suspended");
          }

          let recorded = false;
          const record = (response: unknown) => ({
            businessId,
            id: key!,
            membershipId: caller.id,
            operation: operationId,
            request: sent(body),
            response,
            outcome: "applied" as const,
          });
          const call = (within: Transaction): SalonCall<I, B, Q> => ({
            tx: within,
            businessId,
            person,
            caller,
            ids,
            body,
            query,
            audit: async (entry) => {
              await tx.insert(s.auditLog).values({
                businessId,
                actorId: caller.id,
                action: entry.action,
                entity: entry.entity,
                entityId: entry.entityId,
                changes: entry.changes ?? null,
              });
            },
            change: async () => {
              if (!key) throw new Error(`${operationId} is not a change and has no record`);
              if (!recorded) await tx.insert(s.clientChanges).values(record(null));
              recorded = true;
              return key;
            },
          });
          let answer: unknown;
          if (options.flags && key) {
            try {
              // Inside a savepoint, so that nothing the step wrote before it was refused is left behind.
              answer = await tx.transaction((step) => work(call(step)));
            } catch (error) {
              if (!(error instanceof Flagged)) throw error;
              const kept: KeptProblem = {
                status: error.status,
                code: error.code,
                ...(error.extra.data ? { data: error.extra.data } : {}),
              };
              await tx
                .insert(s.clientChanges)
                .values({ ...record(kept), outcome: "flagged", flagReason: error.code, deviceTime: error.deviceTime });
              return new Kept(kept);
            }
          } else {
            answer = await work(call(tx));
          }

          if (key && recorded) {
            await tx
              .update(s.clientChanges)
              .set({ response: answer ?? null })
              .where(and(eq(s.clientChanges.businessId, businessId), eq(s.clientChanges.id, key)));
          } else if (key) {
            await tx.insert(s.clientChanges).values(record(answer ?? null));
          }
          if (rule.personal && rule.changes) await keepSession(tx, person);
          return answer;
        },
        person.userId,
      );

    let answer: unknown;
    for (let attempt = 1; ; attempt++) {
      try {
        answer = await run();
        break;
      } catch (error) {
        // Two requests claimed the same new id at the same moment: the loser
        // runs again and is told the id is taken. Or two changes each held
        // what the other needed, and the database let one go. Or this change
        // was overtaken, and runs again from the start.
        const code = (error as { cause?: { code?: string } }).cause?.code;
        const again = error instanceof Overtaken || (rule.changes && (code === "23505" || code === "40P01"));
        if (!again || attempt === 3) throw error;
      }
    }
    if (answer instanceof Kept) {
      throw new Refusal(answer.problem.status, answer.problem.code, answer.problem.data ? { data: answer.problem.data } : {});
    }
    return rule.status === 204 ? new Response(null, { status: 204 }) : Response.json(answer, { status: rule.status });
  });
}

// ── Helpers the operations share ───────────────────────────────────────────

export const taken = (path: string) =>
  new Refusal(422, "validation_failed", { fields: [{ path, code: "taken" }] });
export const invalid = (path: string, code = "invalid") =>
  new Refusal(422, "validation_failed", { fields: [{ path, code }] });
export const notFound = () => new Refusal(404, "not_found");

/** The fields of `after` that differ from `before`, each as what it was and what it became. */
export function difference<T extends Record<string, unknown>>(
  before: T,
  after: T,
  fields: readonly (keyof T & string)[],
): Record<string, { from: unknown; to: unknown }> {
  const changed: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of fields) {
    const [from, to] = [before[field], after[field]];
    const same = from instanceof Date && to instanceof Date ? from.getTime() === to.getTime() : from === to;
    if (!same) changed[field] = { from, to };
  }
  return changed;
}

const sameZone = (name: string) => new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;

/**
 * The name of a time zone as the database knows it, so that no later date
 * calculation can fail on it. A browser may still send the earlier name of a
 * place, such as America/Indianapolis for America/Indiana/Indianapolis.
 */
export async function knownTimeZone(tx: Transaction, name: string, path: string): Promise<string> {
  const { rows } = await tx.execute<{ name: string }>(sql`select name from pg_timezone_names order by name`);
  if (rows.some((row) => row.name === name)) return name;
  const zone = sameZone(name);
  const known = rows.find((row) => {
    try {
      return row.name.includes("/") && sameZone(row.name) === zone;
    } catch {
      // Not every name of the database is one of the system's.
      return false;
    }
  });
  if (!known) throw invalid(path);
  return known.name;
}

/** HH:MM from the database's HH:MM:SS. */
export const clock = (time: string): string => time.slice(0, 5);
