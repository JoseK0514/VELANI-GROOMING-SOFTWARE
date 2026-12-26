import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as requestCode } from "@/app/api/v1/auth/codes/route";
import { DELETE as signOut } from "@/app/api/v1/auth/sessions/current/route";
import { POST as signIn } from "@/app/api/v1/auth/sessions/route";
import { GET as getBusiness } from "@/app/api/v1/businesses/[businessId]/route";
import { POST as createBusiness } from "@/app/api/v1/businesses/route";
import { POST as acceptInvitation } from "@/app/api/v1/me/invitations/[businessId]/accept/route";
import { POST as declineInvitation } from "@/app/api/v1/me/invitations/[businessId]/decline/route";
import { GET as getMe, PATCH as updateMe } from "@/app/api/v1/me/route";
import { businessSchema, type Me, meSchema, signedInSchema } from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { limits } from "@/server/auth/throttle";
import { closeDatabase } from "@/server/db/client";
import { call, refusal } from "./fixtures/http";
import { seedSalon } from "./fixtures/salon";

const sent = vi.hoisted(() => [] as { to: string; code: string; language: string }[]);
vi.mock("@/server/auth/mailer", () => ({
  requireSender: () => undefined,
  sendSignInCode: vi.fn(async (to: string, code: string, language: string) => {
    sent.push({ to, code, language });
  }),
}));

const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const askForCode = (
  email: string,
  extra: { language?: string; address?: string; headers?: Record<string, string> } = {},
) =>
  call(requestCode, "POST", "/auth/codes", {
    body: { email, ...(extra.language ? { language: extra.language } : {}) },
    ...(extra.address ? { address: extra.address } : {}),
    ...(extra.headers ? { headers: extra.headers } : {}),
  });
const trySignIn = (email: string, code: string) =>
  call(signIn, "POST", "/auth/sessions", { body: { email, code } });
const me = (token?: string) => call(getMe, "GET", "/me", token ? { token } : {});

async function signInAs(email: string, language?: string): Promise<{ token: string; me: Me }> {
  expect((await askForCode(email, language ? { language } : {})).status).toBe(202);
  const response = await trySignIn(email, sent.at(-1)!.code);
  expect(response.status).toBe(201);
  return signedInSchema.parse(await response.json());
}

const wrongCodeFor = (code: string) => (code === "00000000" ? "11111111" : "00000000");
const address = () => `${randomUUID()}@sign-in.example`;

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification CASCADE');
});
beforeEach(async () => {
  sent.length = 0;
  await owner.query("TRUNCATE sign_in.throttle");
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

describe("requestSignInCode", () => {
  it("emails an eight-digit code in the language asked for", async () => {
    const email = address();
    const response = await askForCode(email, { language: "es" });
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
    expect(sent).toEqual([{ to: email, code: expect.stringMatching(/^\d{8}$/), language: "es" }]);
  });

  it("answers the same for an email with an account and one without", async () => {
    const known = address();
    await signInAs(known);
    const [a, b] = [await askForCode(known), await askForCode(address())];
    expect([a.status, await a.text()]).toEqual([b.status, await b.text()]);
  });

  it("keeps neither the code nor the email in the clear", async () => {
    const email = address();
    await askForCode(email);
    const { rows: codes } = await owner.query("SELECT value FROM sign_in.verification WHERE identifier LIKE $1", [`%${email}`]);
    expect(codes).toHaveLength(1);
    expect(codes[0].value).not.toContain(sent[0]!.code);
    const { rows: counters } = await owner.query("SELECT key FROM sign_in.throttle");
    expect(counters.map((row) => row.key).join()).not.toContain(email);
  });

  it("refuses the sixth request in an hour for one email, and no one else's", async () => {
    const email = address();
    for (let i = 0; i < limits.codesPerEmail; i++) expect((await askForCode(email)).status).toBe(202);
    const refused = await askForCode(email);
    await refusal(refused, 429, "rate_limited");
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(3500);
    expect(sent).toHaveLength(limits.codesPerEmail);
    expect((await askForCode(address())).status).toBe(202);
  });

  it("allows the email again once its hour has passed", async () => {
    const email = address();
    for (let i = 0; i <= limits.codesPerEmail; i++) await askForCode(email);
    await owner.query("UPDATE sign_in.throttle SET window_started_at = now() - interval '61 minutes'");
    expect((await askForCode(email)).status).toBe(202);
  });

  it("limits one address across many emails", async () => {
    for (let i = 0; i < limits.codesPerAddress; i++) {
      expect((await askForCode(address(), { address: "203.0.113.7" })).status).toBe(202);
    }
    await refusal(await askForCode(address(), { address: "203.0.113.7" }), 429, "rate_limited");
    expect((await askForCode(address(), { address: "203.0.113.8" })).status).toBe(202);
  });

  it("counts a browser behind the web app under its own address, when the web server proves who it is", async () => {
    const webServer = "198.51.100.20";
    const through = (browser: string, secret = "test-only-proxy-secret-test-only-0000") =>
      askForCode(address(), {
        address: webServer,
        headers: { "x-velani-client-address": browser, "x-velani-proxy-secret": secret },
      });
    for (let i = 0; i < limits.codesPerAddress; i++) {
      expect((await through("203.0.113.40")).status).toBe(202);
    }
    await refusal(await through("203.0.113.40"), 429, "rate_limited");
    // Another browser behind the same web server has its own count.
    expect((await through("203.0.113.41")).status).toBe(202);
  });

  it("ignores a claimed address from a caller without the secret", async () => {
    const liar = "198.51.100.30";
    const claim = (pretended: string, secret?: string) =>
      askForCode(address(), {
        address: liar,
        headers: { "x-velani-client-address": pretended, ...(secret ? { "x-velani-proxy-secret": secret } : {}) },
      });
    for (let i = 0; i < limits.codesPerAddress; i++) {
      // A new pretended address each time, with no secret, a wrong one, or something that is no address.
      const secret = i % 3 === 0 ? undefined : "wrong-secret-wrong-secret-wrong-secret";
      expect((await claim(`203.0.113.${100 + i}`, secret)).status).toBe(202);
    }
    await refusal(await claim("203.0.113.200"), 429, "rate_limited");
    await refusal(
      await askForCode(address(), {
        address: liar,
        headers: { "x-velani-client-address": "not an address", "x-velani-proxy-secret": "test-only-proxy-secret-test-only-0000" },
      }),
      429,
      "rate_limited",
    );
  });

  it("refuses something that is not an email", async () => {
    const body = await refusal(await askForCode("not-an-email"), 422, "validation_failed");
    expect(body.fields).toEqual([{ path: "email", code: "invalid" }]);
    expect(sent).toHaveLength(0);
  });
});

describe("signIn", () => {
  it("signs in a new person in the language they asked in", async () => {
    const email = address();
    const signedIn = await signInAs(email, "es");
    expect(signedIn.token.length).toBeGreaterThanOrEqual(32);
    expect(signedIn.me).toMatchObject({ email, name: "", language: "es", memberships: [] });
  });

  it("gives a returning person the same account", async () => {
    const email = address();
    const first = await signInAs(email);
    const second = await signInAs(email.toUpperCase());
    expect(second.me.id).toBe(first.me.id);
    expect(second.token).not.toBe(first.token);
  });

  it("stops a code after three wrong tries", async () => {
    const email = address();
    await askForCode(email);
    const code = sent[0]!.code;
    for (let i = 0; i < 3; i++) await refusal(await trySignIn(email, wrongCodeFor(code)), 401, "invalid_code");
    await refusal(await trySignIn(email, wrongCodeFor(code)), 401, "code_attempts_exceeded");
    await refusal(await trySignIn(email, code), 401, "invalid_code");
  });

  it("takes a code once", async () => {
    const email = address();
    await signInAs(email);
    await refusal(await trySignIn(email, sent[0]!.code), 401, "invalid_code");
  });

  it("refuses a code after its five minutes", async () => {
    const email = address();
    await askForCode(email);
    await owner.query(`UPDATE sign_in.verification SET "expiresAt" = now() - interval '1 second'`);
    await refusal(await trySignIn(email, sent[0]!.code), 401, "invalid_code");
  });

  it("refuses a code that is not eight digits before looking it up", async () => {
    for (const code of ["123456", "123456789", "1234 5678"]) {
      const body = await refusal(await trySignIn(address(), code), 422, "validation_failed");
      expect(body.fields).toEqual([{ path: "code", code: "invalid" }]);
    }
  });

  it("limits attempts from one address", async () => {
    const tryFrom = (from: string) =>
      call(signIn, "POST", "/auth/sessions", { body: { email: address(), code: "00000000" }, address: from });
    for (let i = 0; i < limits.triesPerAddress; i++) expect((await tryFrom("203.0.113.9")).status).toBe(401);
    await refusal(await tryFrom("203.0.113.9"), 429, "rate_limited");
  });
});

describe("invitations", () => {
  async function invite(salon: { business: string; owner: string }, email: string, name: string) {
    const id = randomUUID();
    await owner.query(
      "INSERT INTO memberships (business_id, id, email, name, is_groomer, invited_by) VALUES ($1, $2, $3, $4, true, $5)",
      [salon.business, id, email, name, salon.owner],
    );
    return id;
  }
  const answer = (handler: typeof acceptInvitation, token: string, business: string, word: string) =>
    call(handler, "POST", `/me/invitations/${business}/${word}`, { token, key: null, params: { businessId: business } });
  const accept = (token: string, business: string) => answer(acceptInvitation, token, business, "accept");
  const decline = (token: string, business: string) => answer(declineInvitation, token, business, "decline");
  const stored = async (member: string) =>
    (await owner.query("SELECT status, user_id, accepted_at, removed_at FROM memberships WHERE id = $1", [member])).rows[0];

  it("shows a waiting invitation with the salon and the owner who sent it, and joins nothing by itself", async () => {
    const salon = await seedSalon("invited", "es");
    const email = address();
    const member = await invite(salon, email.toUpperCase(), "Ana Ríos");
    const signedIn = await signInAs(email);
    expect(signedIn.me.name).toBe("");
    expect(signedIn.me.memberships).toEqual([]);
    expect(signedIn.me.invitations).toEqual([
      {
        businessId: salon.business,
        businessName: "invited",
        memberId: member,
        isOwner: false,
        isFrontDesk: false,
        isGroomer: true,
        invitedBy: { name: "invited owner", email: "owner@invited.example" },
        invitedAt: expect.any(String),
      },
    ]);
    expect(await stored(member)).toMatchObject({ status: "invited", user_id: null });
    // Nothing in the salon answers until the person accepts.
    await refusal(
      await call(getBusiness, "GET", `/businesses/${salon.business}`, { token: signedIn.token, params: { businessId: salon.business } }),
      403,
      "forbidden",
    );
  });

  it("joins the salon when the person accepts, with the name the salon gave", async () => {
    const salon = await seedSalon("accepted", "es");
    const email = address();
    const member = await invite(salon, email, "Ana Ríos");
    const { token, me: person } = await signInAs(email);
    const response = await accept(token, salon.business);
    expect(response.status).toBe(200);
    const joined = meSchema.parse(await response.json());
    expect(joined).toMatchObject({ name: "Ana Ríos", invitations: [] });
    expect(joined.memberships).toEqual([
      {
        businessId: salon.business,
        businessName: "accepted",
        memberId: member,
        status: "active",
        isOwner: false,
        isFrontDesk: false,
        isGroomer: true,
      },
    ]);
    expect(await stored(member)).toMatchObject({ status: "active", user_id: person.id, accepted_at: expect.any(Date) });
    expect(
      (await call(getBusiness, "GET", `/businesses/${salon.business}`, { token, params: { businessId: salon.business } })).status,
    ).toBe(200);
    // Accepting again changes nothing, and so does a capital-letter id.
    const again = await accept(token, salon.business.toUpperCase());
    expect([again.status, await again.json()]).toEqual([200, joined]);
  });

  it("keeps the name a person already has", async () => {
    const salon = await seedSalon("named", "en");
    const email = address();
    const { token, me: person } = await signInAs(email);
    await call(updateMe, "PATCH", "/me", { token, body: { version: person.version, name: "Lucía Marrero" } });
    await invite(salon, email, "Lucy");
    expect(meSchema.parse(await (await accept(token, salon.business)).json()).name).toBe("Lucía Marrero");
  });

  it("lists an invitation sent after the person signed in", async () => {
    const salon = await seedSalon("later", "en");
    const email = address();
    const { token } = await signInAs(email);
    await invite(salon, email, "Luis");
    const body = meSchema.parse(await (await me(token)).json());
    expect(body.memberships).toEqual([]);
    expect(body.invitations.map((invitation) => invitation.businessId)).toEqual([salon.business]);
  });

  it("removes a declined invitation, which the owner sees as someone who never joined", async () => {
    const salon = await seedSalon("declined", "en");
    const email = address();
    const member = await invite(salon, email, "Not interested");
    const { token, me: person } = await signInAs(email);
    const response = await decline(token, salon.business);
    expect(response.status).toBe(200);
    expect(meSchema.parse(await response.json())).toMatchObject({ memberships: [], invitations: [] });
    expect(await stored(member)).toMatchObject({
      status: "removed",
      user_id: person.id,
      accepted_at: null,
      removed_at: expect.any(Date),
    });
    // Declining again changes nothing, it cannot be accepted any more, and the owner can invite again.
    expect((await decline(token, salon.business)).status).toBe(200);
    await refusal(await accept(token, salon.business), 404, "not_found");
    await invite(salon, email, "Second try");
    expect(meSchema.parse(await (await me(token)).json()).invitations).toHaveLength(1);
  });

  it("does not show or answer an invitation for another email", async () => {
    const salon = await seedSalon("other", "en");
    const member = await invite(salon, address(), "Not me");
    const signedIn = await signInAs(address());
    expect(signedIn.me.invitations).toEqual([]);
    await refusal(await accept(signedIn.token, salon.business), 404, "not_found");
    expect((await decline(signedIn.token, salon.business)).status).toBe(200);
    expect(await stored(member)).toMatchObject({ status: "invited", user_id: null });
  });

  it("needs a token, and an id that can exist", async () => {
    const { token } = await signInAs(address());
    await refusal(await call(acceptInvitation, "POST", "/me/invitations/x/accept", { key: null, params: { businessId: randomUUID() } }), 401, "unauthorized");
    await refusal(await accept(token, "nope"), 404, "not_found");
    await refusal(await decline(token, "nope"), 404, "not_found");
  });

  it("refuses an invitation without the owner who sent it", async () => {
    const salon = await seedSalon("unsigned", "en");
    await expect(
      owner.query("INSERT INTO memberships (business_id, id, email, name, is_groomer) VALUES ($1, $2, $3, 'No sender', true)", [
        salon.business,
        randomUUID(),
        address(),
      ]),
    ).rejects.toThrow(/memberships_invitation_sender/);
  });

  it("drops a salon from the list the moment the person is removed", async () => {
    const salon = await seedSalon("removed", "en");
    const email = address();
    const member = await invite(salon, email, "Eva");
    const { token } = await signInAs(email);
    expect((await accept(token, salon.business)).status).toBe(200);
    await owner.query("UPDATE memberships SET status = 'removed', removed_at = now() WHERE id = $1", [member]);
    expect(meSchema.parse(await (await me(token)).json()).memberships).toEqual([]);
  });
});

describe("a session", () => {
  it("answers getMe for its token and for nothing else", async () => {
    const { token, me: person } = await signInAs(address());
    expect(meSchema.parse(await (await me(token)).json())).toEqual(person);
    await refusal(await me(), 401, "unauthorized");
    await refusal(await me(token.slice(0, -1) + (token.endsWith("a") ? "b" : "a")), 401, "unauthorized");
    await refusal(await me("not-a-token"), 401, "unauthorized");
  });

  it("lasts 12 hours from its last use, and use renews it", async () => {
    const { token, me: person } = await signInAs(address());
    const hoursLeft = async () =>
      Number(
        (await owner.query(`SELECT extract(epoch FROM "expiresAt" - now()) / 3600 AS hours FROM sign_in.session WHERE "userId" = $1`, [person.id]))
          .rows[0].hours,
      );
    expect(await hoursLeft()).toBeCloseTo(12, 1);
    await owner.query(
      `UPDATE sign_in.session SET "expiresAt" = now() + interval '2 hours', "updatedAt" = now() - interval '10 hours' WHERE "userId" = $1`,
      [person.id],
    );
    expect((await me(token)).status).toBe(200);
    expect(await hoursLeft()).toBeCloseTo(12, 1);
  });

  it("is refused once it has ended", async () => {
    const { token, me: person } = await signInAs(address());
    await owner.query(`UPDATE sign_in.session SET "expiresAt" = now() - interval '1 second' WHERE "userId" = $1`, [person.id]);
    await refusal(await me(token), 401, "unauthorized");
  });

  it("ends at sign-out, on that device only", async () => {
    const email = address();
    const phone = await signInAs(email);
    const tablet = await signInAs(email);
    const response = await call(signOut, "DELETE", "/auth/sessions/current", { token: phone.token, key: null });
    expect(response.status).toBe(204);
    await refusal(await me(phone.token), 401, "unauthorized");
    expect((await me(tablet.token)).status).toBe(200);
    await refusal(
      await call(signOut, "DELETE", "/auth/sessions/current", { token: phone.token, key: null }),
      401,
      "unauthorized",
    );
  });
});

describe("updateMe", () => {
  const change = (token: string, body: unknown, key?: string | null) =>
    call(updateMe, "PATCH", "/me", { token, body, ...(key !== undefined ? { key } : {}) });

  it("changes the name and the language, once", async () => {
    const { token, me: person } = await signInAs(address());
    const body = { version: person.version, name: "  Marisol Vega ", language: "es" };
    const changed = meSchema.parse(await (await change(token, body)).json());
    expect(changed).toMatchObject({ name: "Marisol Vega", language: "es", version: person.version + 1 });
    // The same request again, as after a lost answer, changes nothing more.
    expect(meSchema.parse(await (await change(token, body)).json())).toEqual(changed);
  });

  it("refuses an edit made from an old version", async () => {
    const { token, me: person } = await signInAs(address());
    await change(token, { version: person.version, name: "First" });
    await refusal(await change(token, { version: person.version, name: "Second" }), 409, "version_conflict");
  });

  it("requires the key, a token and a name that is not blank", async () => {
    const { token, me: person } = await signInAs(address());
    const noKey = await refusal(await change(token, { version: person.version, name: "A" }, null), 422, "validation_failed");
    expect(noKey.fields).toEqual([{ path: "Idempotency-Key", code: "required" }]);
    const blank = await refusal(await change(token, { version: person.version, name: "   " }), 422, "validation_failed");
    expect(blank.fields).toEqual([{ path: "name", code: "too_short" }]);
    await refusal(await call(updateMe, "PATCH", "/me", { body: { version: 1, name: "A" } }), 401, "unauthorized");
  });
});

describe("createBusiness", () => {
  const salonBody = () => ({
    id: randomUUID(),
    name: "Peluquería Coquí",
    language: "es",
    memberId: randomUUID(),
    location: { id: randomUUID(), name: "Bayamón", timeZone: "America/Puerto_Rico", holdingPlaces: 8 },
  });
  const create = (token: string | undefined, body: unknown, key?: string) =>
    call(createBusiness, "POST", "/businesses", { body, ...(token ? { token } : {}), ...(key ? { key } : {}) });

  async function namedOwner(name = "Marisol Vega") {
    const { token, me: person } = await signInAs(address());
    await call(updateMe, "PATCH", "/me", { token, body: { version: person.version, name } });
    return { token, id: person.id, email: person.email };
  }

  it("creates the salon, its first location and the owner together", async () => {
    const person = await namedOwner();
    const body = salonBody();
    const response = await create(person.token, body);
    expect(response.status).toBe(201);
    expect(businessSchema.parse(await response.json())).toMatchObject({
      id: body.id,
      name: body.name,
      language: "es",
      status: "active",
      version: 1,
    });
    expect(meSchema.parse(await (await me(person.token)).json()).memberships).toEqual([
      {
        businessId: body.id,
        businessName: body.name,
        memberId: body.memberId,
        status: "active",
        isOwner: true,
        isFrontDesk: false,
        isGroomer: false,
      },
    ]);
    const counts = await owner.query(
      `SELECT (SELECT count(*) FROM locations WHERE business_id = $1)::int AS locations,
              (SELECT count(*) FROM memberships WHERE business_id = $1 AND name = 'Marisol Vega' AND email = $2)::int AS owners,
              (SELECT count(*) FROM audit_log WHERE business_id = $1 AND entity = 'business' AND action = 'created')::int AS audits`,
      [body.id, person.email],
    );
    expect(counts.rows[0]).toEqual({ locations: 1, owners: 1, audits: 1 });
  });

  it("answers a repeat of the same request with the same salon and creates nothing more", async () => {
    const person = await namedOwner();
    const [body, key] = [salonBody(), randomUUID()];
    const first = await (await create(person.token, body, key)).json();
    const again = await create(person.token, body, key);
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual(first);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM memberships WHERE business_id = $1", [body.id]);
    expect(rows[0].n).toBe(1);
  });

  it("applies two copies that arrive at the same moment once", async () => {
    const person = await namedOwner();
    const [body, key] = [salonBody(), randomUUID()];
    const answers = await Promise.all([create(person.token, body, key), create(person.token, body, key)]);
    expect(answers.map((r) => r.status)).toEqual([201, 201]);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM audit_log WHERE business_id = $1", [body.id]);
    expect(rows[0].n).toBe(1);
  });

  it("refuses the same key with a different request", async () => {
    const person = await namedOwner();
    const [body, key] = [salonBody(), randomUUID()];
    await create(person.token, body, key);
    await refusal(await create(person.token, { ...body, name: "Otro nombre" }, key), 409, "idempotency_key_reused");
  });

  it("refuses a key that already created another salon", async () => {
    const person = await namedOwner();
    const key = randomUUID();
    expect((await create(person.token, salonBody(), key)).status).toBe(201);
    await refusal(await create(person.token, salonBody(), key), 409, "idempotency_key_reused");
    expect(meSchema.parse(await (await me(person.token)).json()).memberships).toHaveLength(1);
  });

  it("refuses a time zone that does not exist and text the database cannot store", async () => {
    const person = await namedOwner();
    const body = salonBody();
    const zone = await refusal(
      await create(person.token, { ...body, location: { ...body.location, timeZone: "Not/AZone" } }),
      422,
      "validation_failed",
    );
    expect(zone.fields).toEqual([{ path: "location.timeZone", code: "invalid" }]);
    const text = await refusal(await create(person.token, { ...body, name: "a\u0000b" }), 422, "validation_failed");
    expect(text.fields).toEqual([{ path: "name", code: "invalid" }]);
  });

  it("refuses an id that is already someone's salon, and shows them nothing of it", async () => {
    const first = await namedOwner();
    const body = salonBody();
    await create(first.token, body);
    const stranger = await namedOwner("Stranger");
    const refused = await refusal(await create(stranger.token, { ...salonBody(), id: body.id }), 422, "validation_failed");
    expect(refused.fields).toEqual([{ path: "id", code: "taken" }]);
    expect(meSchema.parse(await (await me(stranger.token)).json()).memberships).toEqual([]);
  });

  it("needs the person's name first, a token, and a complete body", async () => {
    const { token } = await signInAs(address());
    const unnamed = await refusal(await create(token, salonBody()), 422, "validation_failed");
    expect(unnamed.fields).toEqual([{ path: "me.name", code: "required" }]);
    await refusal(await create(undefined, salonBody()), 401, "unauthorized");
    const person = await namedOwner();
    const incomplete: Record<string, unknown> = salonBody();
    delete incomplete.location;
    const missing = await refusal(await create(person.token, incomplete), 422, "validation_failed");
    expect(missing.fields).toEqual([{ path: "location", code: "required" }]);
  });
});

describe("what the database itself refuses", () => {
  const as = async <T>(url: string, userId: string | null, work: (client: Client) => Promise<T>) => {
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      await client.query("BEGIN");
      if (userId) await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      return await work(client);
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      await client.end();
    }
  };
  const api = process.env.DATABASE_URL!;
  const authUrl = process.env.AUTH_DATABASE_URL!;

  it("keeps the sign-in tables from the API's role and salon data from the sign-in role", async () => {
    await expect(as(api, null, (c) => c.query("SELECT token FROM sign_in.session"))).rejects.toThrow(/permission denied/);
    await expect(as(api, null, (c) => c.query("SELECT value FROM sign_in.verification"))).rejects.toThrow(/permission denied/);
    await expect(as(authUrl, null, (c) => c.query("SELECT email FROM public.users"))).rejects.toThrow(/permission denied/);
    await expect(as(authUrl, null, (c) => c.query("SELECT name FROM public.businesses"))).rejects.toThrow(/permission denied/);
  });

  it("shows a person only the chosen salon while one is chosen", async () => {
    const [home, other] = [await seedSalon("home", "en"), await seedSalon("away", "en")];
    const { me: person } = await signInAs(address());
    await owner.query(
      "INSERT INTO memberships (business_id, id, user_id, email, name, status, is_groomer) VALUES ($1, $2, $3, $4, 'Two salons', 'active', true), ($5, $6, $3, $4, 'Two salons', 'active', true)",
      [home.business, randomUUID(), person.id, person.email, other.business, randomUUID()],
    );
    const seen = (business: string | null) =>
      as(api, person.id, async (c) => {
        if (business) await c.query("SELECT set_config('app.business_id', $1, true)", [business]);
        const memberships = await c.query("SELECT DISTINCT business_id FROM memberships");
        const salons = await c.query("SELECT id FROM businesses");
        return { memberships: memberships.rows.map((r) => r.business_id).sort(), salons: salons.rows.map((r) => r.id).sort() };
      });
    const both = [home.business, other.business].sort();
    expect(await seen(null)).toEqual({ memberships: both, salons: both });
    expect(await seen(home.business)).toEqual({ memberships: [home.business], salons: [home.business] });
  });

  it("does not let the API's role change a person's email", async () => {
    const { me: person } = await signInAs(address());
    await expect(
      as(api, person.id, (c) => c.query("UPDATE users SET email = 'taken@over.example' WHERE id = $1", [person.id])),
    ).rejects.toThrow(/permission denied/);
  });

  it("lets a person accept their own invitation and change nothing else on it", async () => {
    const salon = await seedSalon("guarded", "en");
    const email = address();
    const { me: person } = await signInAs(email);
    const [mine, theirs] = [randomUUID(), randomUUID()];
    await owner.query(
      "INSERT INTO memberships (business_id, id, email, name, is_groomer, invited_by) VALUES ($1, $2, $3, 'Mine', true, $6), ($1, $4, $5, 'Theirs', true, $6)",
      [salon.business, mine, email, theirs, address(), salon.owner],
    );
    const accept = "user_id = $1, status = 'active', accepted_at = now()";
    await expect(
      as(api, person.id, (c) => c.query(`UPDATE memberships SET ${accept}, is_owner = true WHERE id = $2`, [person.id, mine])),
    ).rejects.toThrow(/only be edited inside its salon/);
    // Nor from inside another salon's scope, where the invitation is not theirs to see.
    const elsewhere = await seedSalon("elsewhere", "en");
    const moved = await as(api, person.id, async (c) => {
      await c.query("SELECT set_config('app.business_id', $1, true)", [elsewhere.business]);
      return c.query("UPDATE memberships SET business_id = $1, is_owner = true WHERE id = $2", [elsewhere.business, mine]);
    });
    expect(moved.rowCount).toBe(0);
    const other = await as(api, person.id, (c) => c.query(`UPDATE memberships SET ${accept} WHERE id = $2`, [person.id, theirs]));
    expect(other.rowCount).toBe(0);
    // Nor can the answer leave the invitation unclaimed, or claim it for someone else.
    await expect(
      as(api, person.id, (c) => c.query("UPDATE memberships SET status = 'removed', removed_at = now() WHERE id = $1", [mine])),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(api, person.id, (c) => c.query(`UPDATE memberships SET ${accept} WHERE id = $2`, [randomUUID(), mine])),
    ).rejects.toThrow();
    const own = await as(api, person.id, (c) => c.query(`UPDATE memberships SET ${accept} WHERE id = $2`, [person.id, mine]));
    expect(own.rowCount).toBe(1);
  });
});
