import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { POST as requestCode } from "@/app/api/v1/auth/codes/route";
import { POST as signIn } from "@/app/api/v1/auth/sessions/route";
import { signedInSchema } from "@/contract/schemas";
import { call, refusal } from "./http";

export type Role = "owner" | "front_desk" | "groomer";
export interface Person {
  token: string;
  userId: string;
  email: string;
  /** Their membership in the salon under test. */
  memberId: string;
}

/**
 * Makes people the way the app does: each signs in with a code. `sent` is
 * where the test's stand-in for the mailer keeps the codes.
 */
export function peopleMaker(owner: Client, sent: { code: string }[]) {
  async function signedInPerson(): Promise<Omit<Person, "memberId">> {
    const email = `${randomUUID()}@salon.example`;
    expect((await call(requestCode, "POST", "/auth/codes", { body: { email } })).status).toBe(202);
    const response = await call(signIn, "POST", "/auth/sessions", { body: { email, code: sent.at(-1)!.code } });
    const { token, me } = signedInSchema.parse(await response.json());
    return { token, userId: me.id, email };
  }

  /** Signs a new person in and makes them an active member with exactly one role. */
  async function memberWith(role: Role, businessId: string): Promise<Person> {
    const person = await signedInPerson();
    const memberId = randomUUID();
    await owner.query(
      `INSERT INTO memberships (business_id, id, user_id, email, name, status, is_owner, is_front_desk, is_groomer, accepted_at)
       VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8, now())`,
      [businessId, memberId, person.userId, person.email, `Test ${role}`, role === "owner", role === "front_desk", role === "groomer"],
    );
    return { ...person, memberId };
  }

  return { signedInPerson, memberWith };
}

/** The approved contract: who may call each operation and what success looks like. */
/** Customer and pet operations whose role checks live with the file tests, in `records.test.ts`. */
export const recordOperations = [
  "signAgreement",
  "listCustomerSignatures",
  "getSignatureUrl",
  "getGroomCard",
  "listPetNotes",
  "addNote",
  "addPhoto",
  "listPetPhotos",
  "getPhotoUrl",
];

export const contract = (() => {
  const document = parse(readFileSync(new URL("../../../contract/openapi.yaml", import.meta.url), "utf8")) as {
    paths: Record<string, Record<string, { operationId: string; tags: string[]; "x-roles"?: Role[]; responses: Record<string, unknown> }>>;
  };
  const found = new Map<string, { roles: Role[]; status: number; tag: string }>();
  for (const operations of Object.values(document.paths)) {
    for (const operation of Object.values(operations)) {
      if (typeof operation !== "object" || !("operationId" in operation)) continue;
      found.set(operation.operationId, {
        roles: operation["x-roles"] ?? [],
        status: Number(Object.keys(operation.responses).find((status) => status.startsWith("2"))),
        tag: operation.tags[0]!,
      });
    }
  }
  return found;
})();

export interface Attempt {
  operationId: string;
  handler: Parameters<typeof call>[0];
  method: string;
  /**
   * Builds a request that is valid for someone allowed to make it. `person`
   * is the member sending it, when one is.
   */
  request(person?: Person): Promise<{ path: string; params?: Record<string, string>; body?: unknown }>;
}

export interface World {
  business: string;
  people: Record<Role, Person>;
  /** Signed in, and a member of no salon. */
  stranger: { token: string };
  /** An owner of another salon. */
  outsider: { token: string };
}

/**
 * Sends every operation six ways: with no token, as a signed-in stranger, as
 * a member of another salon, and as each of the three roles. Each answer is
 * compared with what the contract file says.
 */
export function describeRoles(attempts: Attempt[], world: () => World): void {
  describe.each(attempts)("$operationId", (attempt) => {
    const rule = contract.get(attempt.operationId)!;
    const send = async (token: string | undefined, person?: Person) => {
      const { business } = world();
      const request = await attempt.request(person);
      return call(attempt.handler, attempt.method, `/businesses/${business}${request.path}`, {
        ...(token ? { token } : {}),
        params: { businessId: business, ...request.params },
        ...(request.body !== undefined ? { body: request.body } : {}),
      });
    };

    it("refuses a request without a token", async () => {
      await refusal(await send(undefined), 401, "unauthorized");
    });

    it("refuses a signed-in person who is not a member", async () => {
      await refusal(await send(world().stranger.token), 403, "forbidden");
    });

    it("refuses a member of another salon", async () => {
      await refusal(await send(world().outsider.token), 403, "forbidden");
    });

    it.each(["owner", "front_desk", "groomer"] as const)("answers %s as the contract says", async (role) => {
      const person = world().people[role];
      const response = await send(person.token, person);
      if (rule.roles.includes(role)) expect(response.status).toBe(rule.status);
      else await refusal(response, 403, "forbidden");
    });
  });
}
