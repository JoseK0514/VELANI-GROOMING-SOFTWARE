import type { z } from "zod";
import { operationRule } from "@/contract/paths/all";
import { enforceSession, type SignedIn, signedIn } from "@/server/auth/sessions";
import { Refusal } from "@/server/http/problem";
import { idempotencyKey, isId, readBody, route } from "@/server/http/route";

type Shape<S> = S extends z.ZodType ? z.infer<S> : undefined;
type Context = { params: Promise<Record<string, string | undefined>> };

export interface PersonCall<I extends string, B> {
  request: Request;
  person: SignedIn;
  ids: Record<I, string>;
  body: Shape<B>;
  /** Empty for a read and for a change that the contract lets repeat without one. */
  key: string;
}

/**
 * Builds the handler of one operation about the signed-in person. What
 * `salonRoute` is inside a salon, this is outside of one: every rule the
 * contract states about the operation is enforced here, in this order, so
 * that no route can forget one.
 *
 * 1. The token names a person (401).
 * 2. A staff session does not reach the person's account (403), and a
 *    sensitive change needs a proof from the last 10 minutes (403).
 * 3. A change carries its key, unless repeating it is harmless (422).
 * 4. The path ids can exist (404) and the body is valid (422).
 */
export function personRoute<I extends string = never, B extends z.ZodType | undefined = undefined>(
  operationId: string,
  options: { ids?: readonly I[]; body?: B },
  work: (call: PersonCall<I, B>) => Promise<unknown>,
) {
  const rule = operationRule(operationId);
  return route(async (request: Request, context: Context) => {
    const person = await signedIn(request);
    enforceSession(rule, person);
    const key = rule.changes && !rule.keyless ? idempotencyKey(request) : "";
    const params = await context.params;
    const ids = {} as Record<I, string>;
    for (const name of options.ids ?? []) {
      const value = params[name];
      if (!isId(value)) throw new Refusal(404, "not_found");
      ids[name] = value.toLowerCase();
    }
    const body = (options.body ? await readBody(request, options.body) : undefined) as Shape<B>;
    const answer = await work({ request, person, ids, body, key });
    return answer === undefined ? new Response(null, { status: rule.status }) : Response.json(answer, { status: rule.status });
  });
}
