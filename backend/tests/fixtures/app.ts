import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { expect, vi } from "vitest";
import { type Me, signedInSchema } from "@/contract/schemas";
import { call, type CallOptions } from "./http";

/** Every route file of the API, found the way the framework finds them. */
const files = import.meta.glob("../../src/app/api/v1/**/route.ts") as Record<string, () => Promise<Record<string, never>>>;
const routes = Object.entries(files)
  .map(([file, load]) => ({ parts: file.split("/v1/")[1]!.split("/").slice(0, -1), load }))
  // A fixed name wins over an id, as it does in the framework.
  .sort((a, b) => a.parts.filter((part) => part.startsWith("[")).length - b.parts.filter((part) => part.startsWith("[")).length);

/** Calls the API by method and path. A path that no route file answers fails the test. */
export async function api(method: string, path: string, options: Omit<CallOptions, "params"> = {}): Promise<Response> {
  const wanted = path.split("?")[0]!.split("/").filter(Boolean);
  for (const { parts, load } of routes) {
    if (parts.length !== wanted.length) continue;
    const params: Record<string, string> = {};
    const matches = parts.every((part, index) => {
      if (!part.startsWith("[")) return part === wanted[index];
      params[part.slice(1, -1)] = wanted[index]!;
      return true;
    });
    if (!matches) continue;
    const handler = (await load())[method];
    if (handler) return call(handler, method, path, { ...options, params });
  }
  throw new Error(`no route answers ${method} ${path}`);
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * What reached the mail service, in memory. Nothing leaves this machine: any
 * other address fails the test. Call it once at the top of a test file.
 */
export function mailbox() {
  process.env.RESEND_API_KEY = "made-up";
  process.env.SIGN_IN_EMAIL_FROM = "PomBop <local@example.test>";
  const mail: Mail[] = [];
  vi.stubGlobal("fetch", async (input: string, init: { body: string }) => {
    expect(input).toBe("https://api.resend.com/emails");
    mail.push(JSON.parse(init.body));
    return new Response('{"id":"local"}');
  });
  return {
    mail,
    to: (email: string) => mail.filter((one) => one.to === email),
    /** The digits of the last code sent to an email. */
    code: (email: string) => mail.filter((one) => one.to === email && /^\d{8}/.test(one.subject)).at(-1)!.subject.slice(0, 8),
  };
}

export const address = () => `${randomUUID()}@access.example`;

export interface Account {
  token: string;
  me: Me;
  email: string;
}

/** Signs a person in with an emailed code. */
export async function enter(box: ReturnType<typeof mailbox>, email = address(), body: Record<string, unknown> = {}): Promise<Account> {
  expect((await api("POST", "/auth/codes", { body: { email }, key: null })).status).toBe(202);
  const response = await api("POST", "/auth/sessions", { body: { email, code: box.code(email), ...body }, key: null });
  expect(response.status).toBe(201);
  return { ...signedInSchema.parse(await response.json()), email };
}

/** Makes a person an active member of a salon. */
export async function join(
  owner: Client,
  account: Account,
  businessId: string,
  roles: { owner?: boolean; frontDesk?: boolean; groomer?: boolean },
  name = "Test Person",
): Promise<string> {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO memberships (business_id, id, user_id, email, name, status, is_owner, is_front_desk, is_groomer, accepted_at)
     VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8, now())`,
    [businessId, id, account.me.id, account.email, name, roles.owner ?? false, roles.frontDesk ?? false, roles.groomer ?? false],
  );
  return id;
}

/** Lets the ten minutes since a session proved who it is run out. */
export const unconfirm = (owner: Client, token: string) =>
  owner.query(`UPDATE sign_in.session SET "confirmedAt" = now() - interval '11 minutes' WHERE token = $1`, [token]);
