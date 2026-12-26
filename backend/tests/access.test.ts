import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  type AccountSecurity,
  accountSecuritySchema,
  type Me,
  meSchema,
  recoveryCodeCreatedSchema,
  signedInDeviceListSchema,
  signedInDeviceSchema,
  signedInSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { tooCommon } from "@/server/auth/passwords";
import { limits } from "@/server/auth/throttle";
import { closeDatabase } from "@/server/db/client";
import { type Account, address, api, endedMeanwhile, enter, join, mailbox, unconfirm } from "./fixtures/app";
import { type CallOptions, refusal } from "./fixtures/http";
import { seedSalon } from "./fixtures/salon";

const box = mailbox();
const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const good = "caminata azul 42";
const better = "otra frase larga 7";

const post = (path: string, body: unknown, extra: CallOptions = {}) => api("POST", path, { body, key: null, ...extra });
const as = (person: { token: string }, method: string, path: string, body?: unknown) =>
  api(method, path, { token: person.token, key: null, ...(body !== undefined ? { body } : {}) });
const withPassword = (email: string, password: string, extra: Record<string, unknown> = {}, options: CallOptions = {}) =>
  post("/auth/password-sessions", { email, password, ...extra }, options);
const alive = async (person: { token: string }) => (await as(person, "GET", "/me")).status === 200;
const security = async (person: { token: string }): Promise<AccountSecurity> =>
  accountSecuritySchema.parse(await (await as(person, "GET", "/me/security")).json());

/** A person with a password. */
async function withOne(password = good): Promise<Account> {
  const person = await enter(box);
  expect((await as(person, "PUT", "/me/password", { newPassword: password })).status).toBe(200);
  return person;
}
async function opened(response: Response, email: string): Promise<Account> {
  expect(response.status).toBe(201);
  return { ...signedInSchema.parse(await response.json()), email };
}

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.shared_device CASCADE');
});
beforeEach(async () => {
  box.mail.length = 0;
  await owner.query("TRUNCATE sign_in.throttle");
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

// ── The rules every operation keeps ─────────────────────────────────────────

/**
 * What a PIN on a shared device may do. A new operation fails the test below
 * until someone writes it in one of these lists. Running the day belongs
 * here. What changes who controls the salon, where its money goes or how it
 * is set up does not, and nor does anything about the person's account.
 */
const openToAPin = [
  // Themself: who they are, the language of the screen, whether they have a PIN, and going out.
  "getMe", "updateMe", "getMyPin", "signOut",
  // Reading how the salon is set up, which every screen of the day needs.
  "getBusiness", "listLocations", "listMembers", "getMember", "listServices", "listSurcharges", "listAgreements",
  // Who is off, which changes on the day itself.
  "listTimeOff", "createTimeOff", "deleteTimeOff",
  // Clients and their pets.
  "listCustomers", "createCustomer", "getCustomer", "updateCustomer", "mergeCustomers", "createContact", "updateContact",
  "recordConsent", "listCustomerSignatures", "signAgreement", "getSignatureUrl",
  "createPet", "getPet", "updatePet", "addPetAlert", "removePetAlert", "replacePetServicePrices", "getGroomCard",
  "listPetNotes", "addNote", "listPetPhotos", "addPhoto", "getPhotoUrl",
  "createUpload", "createDocument", "reviewDocument", "getDocumentUrl",
  // Booking.
  "getAvailability", "findOpenDays", "getDay", "listAppointments", "createAppointment", "getAppointment", "rescheduleAppointment",
  "reassignAppointment", "replaceAppointmentServices", "confirmAppointment", "cancelAppointment", "markNoShow",
  // The visit, its price and its payment.
  "checkIn", "acceptPrice", "startGrooming", "markReady", "completePickup", "sendReadyMessage", "undoCheckIn", "returnToGrooming",
  "recordPayment", "getDayMoney", "getCommissionReport",
  // Messages, and work done without a connection.
  "listMessages", "retryMessage", "getOfflineBundle", "listFlaggedChanges", "resolveChange",
];
const closedToAPin = [
  // The person's account.
  "getAccountSecurity", "requestIdentityCode", "confirmIdentity", "setPassword", "createRecoveryCode", "requestEmailChange", "changeEmail",
  "listSignedInDevices", "setDeviceTrust", "signOutOtherDevices", "signOutDevice", "acceptInvitation", "declineInvitation",
  "createBusiness", "previewAccountDeletion", "deleteAccount", "leaveSalon", "reopenSalon",
  // Who controls the salon, and who can get in.
  "inviteMember", "sendInvitation", "updateMember", "removeMember", "previewSalonClosure", "closeSalon",
  "listSharedDevices", "authorizeSharedDevice", "removeSharedDevice", "setMyPin", "removePin", "listAuditLog",
  // How it is set up.
  "updateBusiness", "createLocation", "updateLocation", "replaceDropOffWindows", "replaceLocationHours",
  "replaceMemberShifts", "replaceMemberServices", "createService", "updateService", "createSurcharge", "updateSurcharge",
  "createAgreement", "updateAgreement", "publishAgreementVersion",
];
/** Refused until the person has proved in the last ten minutes who they are, whatever is sent. */
const asksWhoItIs = [
  "setPassword", "createRecoveryCode", "requestEmailChange", "changeEmail", "setDeviceTrust", "deleteAccount", "leaveSalon",
  "reopenSalon", "closeSalon", "authorizeSharedDevice", "setMyPin",
];

describe("every operation of the contract", () => {
  const document = parse(readFileSync(new URL("../../contract/openapi.yaml", import.meta.url), "utf8")) as {
    paths: Record<string, Record<string, { operationId?: string; security?: unknown[] }>>;
  };
  const operations = Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods).flatMap(([method, { operationId, security: asked }]) =>
      operationId && !["getHealth"].includes(operationId)
        ? [{ operationId, method: method.toUpperCase(), path: path.replace("/api/v1", ""), signedIn: asked?.some((way) => "sessionToken" in (way as object)) ?? true }]
        : [],
    ),
  );
  const signedIn = operations.filter((operation) => operation.signedIn);
  const filled = (path: string, business: string) => path.replace("{businessId}", business).replace(/\{\w+\}/g, () => randomUUID());

  it.each(signedIn)("$operationId refuses a request without a token", async ({ method, path }) => {
    await refusal(await api(method, filled(path, randomUUID()), { key: null }), 401, "unauthorized");
  });

  it("has been decided for a session that a PIN opened", () => {
    expect([...openToAPin, ...closedToAPin].sort()).toEqual(signedIn.map(({ operationId }) => operationId).sort());
  });

  const named = (names: string[]) => names.map((name) => signedIn.find((one) => one.operationId === name) ?? { operationId: name, method: "", path: "" });
  let salon: Awaited<ReturnType<typeof seedSalon>>;
  let person: Account;
  let device: string;
  const staffSession = async () => {
    const staff = randomUUID();
    await owner.query(
      `INSERT INTO sign_in.session (token, "userId", "updatedAt", "expiresAt", "businessId", "sharedDeviceId", "confirmedAt")
       VALUES ($1, $2, now(), now() + interval '1 hour', $3, $4, now())`,
      [staff, person.me.id, salon.business, device],
    );
    return staff;
  };
  beforeAll(async () => {
    salon = await seedSalon("rules", "en");
    person = await enter(box);
    await owner.query(
      "INSERT INTO memberships (business_id, id, user_id, email, name, status, is_owner, accepted_at) VALUES ($1, $2, $3, $4, 'Rules', 'active', true, now())",
      [salon.business, randomUUID(), person.me.id, person.email],
    );
    device = randomUUID();
    await owner.query(
      "INSERT INTO sign_in.shared_device (business_id, id, name, device_kind, device_name, token_hash, authorized_by) VALUES ($1, $2, 'Counter', 'ipad', 'iPad', $3, 'x')",
      [salon.business, device, randomUUID()],
    );
  });

  // This owner proved who they are a moment ago, so nothing but the PIN is in the way.
  it.each(named(closedToAPin))("$operationId refuses a staff session", async ({ method, path }) => {
    await refusal(await api(method, filled(path, salon.business), { token: await staffSession() }), 403, "personal_sign_in_required");
  });
  it.each(named(openToAPin))("$operationId lets a staff session in", async ({ method, path }) => {
    const answer = await api(method, filled(path, salon.business), { token: await staffSession() });
    // Past the door: it answers, or finds fault with what was asked.
    expect([200, 204, 404, 422]).toContain(answer.status);
  });
  it.each(named(asksWhoItIs))("$operationId asks who it is after ten minutes", async ({ method, path }) => {
    await unconfirm(owner, person.token);
    await refusal(await api(method, filled(path, salon.business), { token: person.token }), 403, "identity_required");
  });
  it.each(named(closedToAPin.filter((name) => !asksWhoItIs.includes(name))))("$operationId does not ask who it is", async ({ method, path }) => {
    const own = await enter(box, person.email);
    await unconfirm(owner, own.token);
    const answer = await api(method, filled(path, salon.business), { token: own.token });
    if (answer.status === 403) expect(((await answer.json()) as { code: string }).code).not.toBe("identity_required");
  });
});

// ── Passwords ───────────────────────────────────────────────────────────────

describe("a password", () => {
  it("opens the same person as the emailed code, with the same salons and invitations", async () => {
    const person = await withOne();
    const salon = await seedSalon("same", "en");
    await owner.query(
      "INSERT INTO memberships (business_id, id, email, name, is_groomer, invited_by) VALUES ($1, $2, $3, 'Invited', true, $4)",
      [salon.business, randomUUID(), person.email, salon.owner],
    );
    const byPassword = await opened(await withPassword(person.email.toUpperCase(), good), person.email);
    const byCode = await enter(box, person.email);
    expect(byPassword.me.id).toBe(person.me.id);
    expect({ ...byPassword.me, session: null }).toEqual({ ...byCode.me, session: null });
    expect(byPassword.me.invitations).toHaveLength(1);
  });

  it("gets one answer for a wrong password, an email nobody uses and a person without one", async () => {
    const [known, codeOnly] = [await withOne(), await enter(box)];
    const answers = [
      await withPassword(known.email, "not the password"),
      await withPassword(address(), good),
      await withPassword(codeOnly.email, good),
    ];
    const bodies = [];
    for (const answer of answers) bodies.push(await refusal(answer, 401, "invalid_credentials"));
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
  });

  it("takes as long to refuse an email nobody uses as a wrong password", async () => {
    const known = await withOne();
    const time = async (email: string) => {
      const from = performance.now();
      await withPassword(email, "not the password");
      return performance.now() - from;
    };
    await time(address());
    const [real, nobody] = [[] as number[], [] as number[]];
    for (let i = 0; i < 5; i++) {
      real.push(await time(known.email));
      nobody.push(await time(address()));
    }
    const middle = (all: number[]) => all.sort((a, b) => a - b)[2]!;
    // Both hash. Without that, the second would be a few milliseconds of about fifty.
    expect(middle(nobody)).toBeGreaterThan(middle(real) * 0.5);
  });

  it("stops after ten wrong tries for one email, and leaves the emailed code working", async () => {
    const person = await withOne();
    for (let i = 0; i < limits.passwordTriesPerEmail; i++) await refusal(await withPassword(person.email, "wrong one"), 401, "invalid_credentials");
    const refused = await withPassword(person.email, good);
    await refusal(refused, 429, "rate_limited");
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(3000);
    expect((await enter(box, person.email)).me.id).toBe(person.me.id);
    // Choosing a new one with a code works too, and starts the count over.
    await post("/auth/password-codes", { email: person.email });
    expect((await post("/auth/password-resets", { email: person.email, code: box.code(person.email), newPassword: better })).status).toBe(201);
    expect((await withPassword(person.email, better)).status).toBe(201);
  });

  it("counts tries that arrive together", async () => {
    const person = await withOne();
    const answers = await Promise.all(Array.from({ length: 14 }, () => withPassword(person.email, "wrong one")));
    expect(answers.filter((answer) => answer.status === 401)).toHaveLength(limits.passwordTriesPerEmail);
  });

  it("limits tries from one address without closing the other ways in from there", async () => {
    const options = { address: "203.0.113.50" };
    for (let i = 0; i < limits.triesPerAddress; i++) expect((await withPassword(address(), "x", {}, options)).status).toBe(401);
    await refusal(await withPassword(address(), "x", {}, options), 429, "rate_limited");
    const email = address();
    await post("/auth/codes", { email }, options);
    expect((await post("/auth/sessions", { email, code: box.code(email) }, options)).status).toBe(201);
  });

  it("is kept only as a slow hash", async () => {
    const person = await withOne();
    const { rows } = await owner.query(`SELECT * FROM sign_in.account WHERE "userId" = $1`, [person.me.id]);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(good);
    expect(rows[0].password).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
  });
});

describe("setPassword", () => {
  it("leaves other sessions when it is the first, and ends them when it changes", async () => {
    const [phone, browser] = [await enter(box), await enter(box)];
    const other = await enter(box, phone.email);
    expect(await security(phone)).toMatchObject({ hasPassword: false, passwordChangedAt: null, emailVerified: true });
    expect((await as(phone, "PUT", "/me/password", { newPassword: good })).status).toBe(200);
    expect(await alive(other)).toBe(true);
    // The same request again, as after a lost answer, is not a change.
    expect((await as(phone, "PUT", "/me/password", { newPassword: good })).status).toBe(200);
    expect(await alive(other)).toBe(true);

    box.mail.length = 0;
    const after = accountSecuritySchema.parse(await (await as(phone, "PUT", "/me/password", { newPassword: better })).json());
    expect(after).toMatchObject({ hasPassword: true, passwordChangedAt: expect.any(String), identityConfirmedUntil: expect.any(String) });
    expect([await alive(phone), await alive(other), await alive(browser)]).toEqual([true, false, true]);
    await refusal(await withPassword(phone.email, good), 401, "invalid_credentials");
    expect((await withPassword(phone.email, better)).status).toBe(201);
    expect(box.to(phone.email).map((mail) => mail.subject)).toEqual(["Your PomBop password was changed"]);
    expect(JSON.stringify(box.mail)).not.toContain(better);
  });

  it("answers ten times an hour for one person, on any session", async () => {
    const person = await withOne();
    const other = await enter(box, person.email);
    for (let i = 1; i < limits.passwordChangesPerPerson; i++) {
      expect((await as(i % 2 ? person : other, "PUT", "/me/password", { newPassword: good })).status).toBe(200);
    }
    const refused = await as(person, "PUT", "/me/password", { newPassword: better });
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(3500);
    await refusal(refused, 429, "rate_limited");
    expect((await withPassword(person.email, good)).status).toBe(201);
  });

  it("refuses short, long and well-known passwords and the person's own email", async () => {
    const person = await enter(box);
    const code = async (newPassword: string) =>
      (await refusal(await as(person, "PUT", "/me/password", { newPassword }), 422, "validation_failed")).fields;
    expect(await code("too short")).toEqual([{ path: "newPassword", code: "too_short" }]);
    expect(await code("x".repeat(129))).toEqual([{ path: "newPassword", code: "too_long" }]);
    for (const common of ["1234567890", "Password123!", "contraseña1", "pombop2026", "PomBop 1234", "aaaaaaaaaaaa", person.email]) {
      expect(await code(common)).toEqual([{ path: "newPassword", code: "too_common" }]);
    }
  });

  it("knows what everyone tries first, and lets a sentence through", () => {
    for (const common of ["qwertyuiop", "Grooming2026", "marisol.vega1", "iloveyou!!", "ababababab"]) {
      expect(tooCommon(common, "marisol.vega@example.com")).toBe(true);
    }
    for (const fine of [good, "grooming on mondays", "tres perros felices", "Xk29vLqa81"]) expect(tooCommon(fine, "marisol@example.com")).toBe(false);
  });
});

describe("a forgotten password", () => {
  it("is answered the same whether or not the email has an account, and only one gets a code", async () => {
    const person = await enter(box);
    box.mail.length = 0;
    const [known, unknown] = [await post("/auth/password-codes", { email: person.email, language: "es" }), await post("/auth/password-codes", { email: address() })];
    expect([known.status, await known.text()]).toEqual([202, ""]);
    expect([unknown.status, await unknown.text()]).toEqual([202, ""]);
    expect(box.mail).toHaveLength(1);
    expect(box.mail[0]!.to).toBe(person.email);
    expect(box.mail[0]!.subject).toMatch(/^\d{8} es su código para elegir una contraseña nueva en PomBop$/);
  });

  it("is replaced with the code, signs in and ends every other session", async () => {
    const person = await withOne();
    const trusted = await enter(box, person.email, { stay: true });
    await post("/auth/password-codes", { email: person.email });
    const code = box.code(person.email);
    // A password that is not accepted does not use up the code.
    await refusal(await post("/auth/password-resets", { email: person.email, code, newPassword: "password123" }), 422, "validation_failed");
    box.mail.length = 0;
    const back = await opened(await post("/auth/password-resets", { email: person.email, code, newPassword: better }), person.email);
    expect(back.me.id).toBe(person.me.id);
    expect([await alive(back), await alive(person), await alive(trusted)]).toEqual([true, false, false]);
    expect(box.to(person.email)).toHaveLength(1);
    await refusal(await post("/auth/password-resets", { email: person.email, code, newPassword: good }), 401, "invalid_code");
    await refusal(await withPassword(person.email, good), 401, "invalid_credentials");
  });

  it("makes a first password for a person who only ever used codes", async () => {
    const person = await enter(box);
    await post("/auth/password-codes", { email: person.email });
    await opened(await post("/auth/password-resets", { email: person.email, code: box.code(person.email), newPassword: good }), person.email);
    expect((await withPassword(person.email, good)).status).toBe(201);
  });

  it("stops the code after three wrong tries and after five minutes", async () => {
    const person = await enter(box);
    const reset = (code: string) => post("/auth/password-resets", { email: person.email, code, newPassword: good });
    await post("/auth/password-codes", { email: person.email });
    const code = box.code(person.email);
    const wrong = code === "00000000" ? "11111111" : "00000000";
    for (let i = 0; i < 3; i++) await refusal(await reset(wrong), 401, "invalid_code");
    await refusal(await reset(code), 401, "code_attempts_exceeded");
    await refusal(await reset(code), 401, "invalid_code");

    await post("/auth/password-codes", { email: person.email });
    await owner.query(`UPDATE sign_in.verification SET "expiresAt" = now() - interval '1 second'`);
    await refusal(await reset(box.code(person.email)), 401, "invalid_code");
  });

  it("lets one of two requests with the same code through", async () => {
    const person = await enter(box);
    await post("/auth/password-codes", { email: person.email });
    const body = { email: person.email, code: box.code(person.email), newPassword: good };
    const answers = await Promise.all([post("/auth/password-resets", body), post("/auth/password-resets", body)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 401]);
  });

  it("limits codes for one email, whether or not it has an account", async () => {
    for (const email of [(await enter(box)).email, address()]) {
      for (let i = 0; i < limits.codesPerEmail; i++) expect((await post("/auth/password-codes", { email })).status).toBe(202);
      await refusal(await post("/auth/password-codes", { email }), 429, "rate_limited");
      // Signing in has a count of its own.
      expect((await post("/auth/codes", { email })).status).toBe(202);
    }
  });
});

describe("a code of one kind", () => {
  it("does nothing for another", async () => {
    const person = await enter(box);
    const moving = address();
    const codes: Record<string, string> = {};
    await post("/auth/codes", { email: person.email });
    codes.signIn = box.code(person.email);
    await post("/auth/password-codes", { email: person.email });
    codes.password = box.code(person.email);
    await as(person, "POST", "/me/identity-codes");
    codes.identity = box.code(person.email);
    await as(person, "POST", "/me/email-codes", { email: moving });
    codes.email = box.code(moving);
    expect(new Set(Object.values(codes)).size).toBe(4);

    const uses: Record<string, (code: string) => Promise<Response>> = {
      signIn: (code) => post("/auth/sessions", { email: person.email, code }),
      password: (code) => post("/auth/password-resets", { email: person.email, code, newPassword: good }),
      identity: (code) => as(person, "POST", "/me/identity", { code }),
      email: (code) => as(person, "PUT", "/me/email", { email: moving, code }),
    };
    for (const [use, send] of Object.entries(uses)) {
      for (const [kind, code] of Object.entries(codes)) {
        if (kind === use) continue;
        expect({ use, kind, status: (await send(code)).status }).toEqual({ use, kind, status: use === "identity" || use === "email" ? 403 : 401 });
      }
    }
  });

  it("for changing the email belongs to one person and one address", async () => {
    const [a, b] = [await enter(box), await enter(box)];
    const target = address();
    await as(a, "POST", "/me/email-codes", { email: target });
    const code = box.code(target);
    await refusal(await as(b, "PUT", "/me/email", { email: target, code }), 403, "invalid_code");
    await refusal(await as(a, "PUT", "/me/email", { email: address(), code }), 403, "invalid_code");
    expect((await as(a, "PUT", "/me/email", { email: target, code })).status).toBe(200);
  });
});

// ── Confirming who it is ────────────────────────────────────────────────────

describe("confirmIdentity", () => {
  it("opens ten minutes for this session alone, with the password or a code", async () => {
    const person = await withOne();
    const other = await enter(box, person.email);
    for (const one of [person, other]) await unconfirm(owner, one.token);
    expect((await security(person)).identityConfirmedUntil).toBeNull();

    await refusal(await as(person, "POST", "/me/identity", { password: "wrong one" }), 403, "invalid_credentials");
    const confirmed = accountSecuritySchema.parse(await (await as(person, "POST", "/me/identity", { password: good })).json());
    const minutes = (Date.parse(confirmed.identityConfirmedUntil!) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10.1);
    await refusal(await as(other, "PUT", "/me/password", { newPassword: better }), 403, "identity_required");

    box.mail.length = 0;
    expect((await as(other, "POST", "/me/identity-codes")).status).toBe(202);
    const code = box.code(person.email);
    expect((await as(other, "POST", "/me/identity", { code })).status).toBe(200);
    await refusal(await as(other, "POST", "/me/identity", { code }), 403, "invalid_code");
  });

  it("takes exactly one proof", async () => {
    const person = await enter(box);
    for (const body of [{}, { password: "x", code: "12345678" }]) await refusal(await as(person, "POST", "/me/identity", body), 422, "validation_failed");
  });

  it("stops after ten wrong tries an hour for the person, on any session", async () => {
    const person = await withOne();
    const other = await enter(box, person.email);
    for (let i = 0; i < limits.identityTriesPerPerson; i++) {
      await refusal(await as(i % 2 ? person : other, "POST", "/me/identity", { password: "wrong one" }), 403, "invalid_credentials");
    }
    await refusal(await as(person, "POST", "/me/identity", { password: good }), 429, "rate_limited");
  });
});

// ── The emergency code ──────────────────────────────────────────────────────

describe("the emergency code", () => {
  const make = async (person: { token: string }) =>
    recoveryCodeCreatedSchema.parse(await (await as(person, "POST", "/me/recovery-code")).json()).recoveryCode;
  const recover = (email: string, recoveryCode: string) => post("/auth/recovery-sessions", { email, recoveryCode });

  it("signs in once, however it is typed, and ends the other sessions", async () => {
    const person = await enter(box);
    const code = await make(person);
    expect(code).toMatch(/^([2-9A-HJ-KM-NP-TV-Z]{5}-){3}[2-9A-HJ-KM-NP-TV-Z]{5}$/);
    expect((await security(person)).recoveryCodeCreatedAt).not.toBeNull();
    box.mail.length = 0;
    const back = await opened(await recover(person.email, code.toLowerCase().replaceAll("-", " ")), person.email);
    expect(back.me.id).toBe(person.me.id);
    expect(await alive(person)).toBe(false);
    expect((await security(back)).recoveryCodeCreatedAt).toBeNull();
    expect(box.to(person.email).map((mail) => mail.subject)).toEqual(["Your PomBop emergency code was used"]);
    await refusal(await recover(person.email, code), 401, "invalid_recovery_code");
  });

  it("is kept as a hash, and a new one ends the one before", async () => {
    const person = await enter(box);
    const [first, second] = [await make(person), await make(person)];
    const { rows } = await owner.query(`SELECT password FROM sign_in.account WHERE "userId" = $1`, [person.me.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].password).not.toContain(second.replaceAll("-", ""));
    await refusal(await recover(person.email, first), 401, "invalid_recovery_code");
    expect((await recover(person.email, second)).status).toBe(201);
  });

  it("opens nobody else and says nothing about who has one", async () => {
    const [a, b] = [await enter(box), await enter(box)];
    const code = await make(a);
    const bodies = [
      await refusal(await recover(b.email, code), 401, "invalid_recovery_code"),
      await refusal(await recover(address(), code), 401, "invalid_recovery_code"),
      await refusal(await recover(a.email, "AAAAA-BBBBB-CCCCC-DDDDD"), 401, "invalid_recovery_code"),
    ];
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
    // It is not a password either.
    await refusal(await withPassword(a.email, code), 401, "invalid_credentials");
    expect((await recover(a.email, code)).status).toBe(201);
  });

  it("still works after strangers tried their luck with the person's email, and limits each address", async () => {
    const person = await enter(box);
    const code = await make(person);
    const guess = (from: string) => post("/auth/recovery-sessions", { email: person.email, recoveryCode: "AAAAA-BBBBB-CCCCC-DDDDD" }, { address: from });
    for (let i = 0; i < limits.triesPerAddress; i++) await refusal(await guess("203.0.113.50"), 401, "invalid_recovery_code");
    await refusal(await guess("203.0.113.50"), 429, "rate_limited");
    expect((await recover(person.email, code)).status).toBe(201);
  });

  it("tells the person by email that one was made, in their language", async () => {
    const person = await enter(box);
    for (const [language, subject] of [["en", "A PomBop emergency code was made"], ["es", "Se creó un código de emergencia de PomBop"]]) {
      await owner.query("UPDATE users SET language = $2 WHERE id = $1", [person.me.id, language]);
      box.mail.length = 0;
      const code = await make(person);
      expect(box.to(person.email).map((mail) => mail.subject)).toEqual([subject]);
      expect(JSON.stringify(box.mail)).not.toContain(code);
    }
  });

  it("stops working when the password is made, changed or reset, and the person can see it", async () => {
    const person = await enter(box);
    const stops = async (change: () => Promise<Response>, status: number) => {
      const code = await make(person);
      const answer = await change();
      expect(answer.status).toBe(status);
      await refusal(await recover(person.email, code), 401, "invalid_recovery_code");
      return answer;
    };
    for (const newPassword of [good, better]) {
      const answer = await stops(() => as(person, "PUT", "/me/password", { newPassword }), 200);
      expect(accountSecuritySchema.parse(await answer.json()).recoveryCodeCreatedAt).toBeNull();
      expect(box.to(person.email).at(-1)!.text).toContain("emergency code");
    }
    await post("/auth/password-codes", { email: person.email });
    const reset = { email: person.email, code: box.code(person.email), newPassword: good };
    const back = await opened(await stops(() => post("/auth/password-resets", reset), 201), person.email);
    expect((await security(back)).recoveryCodeCreatedAt).toBeNull();
  });

  it("stays when the password sent is the one the person has, which changes nothing", async () => {
    const person = await withOne();
    const code = await make(person);
    expect((await as(person, "PUT", "/me/password", { newPassword: good })).status).toBe(200);
    expect((await recover(person.email, code)).status).toBe(201);
  });
});

// ── The email ───────────────────────────────────────────────────────────────

describe("changeEmail", () => {
  const move = async (person: Account, email: string) => {
    expect((await as(person, "POST", "/me/email-codes", { email })).status).toBe(202);
    return as(person, "PUT", "/me/email", { email, code: box.code(email.toLowerCase()) });
  };

  it("moves the account, its memberships and its invitations, and tells the old address", async () => {
    const person = await withOne();
    const [works, invites] = [await seedSalon("works", "en"), await seedSalon("invites", "en")];
    const [member, target] = [randomUUID(), address()];
    await owner.query(
      "INSERT INTO memberships (business_id, id, user_id, email, name, status, is_groomer) VALUES ($1, $2, $3, $4, 'Works', 'active', true)",
      [works.business, member, person.me.id, person.email],
    );
    await owner.query(
      "INSERT INTO memberships (business_id, id, email, name, is_groomer, invited_by) VALUES ($1, $2, $3, 'Waiting', true, $4)",
      [invites.business, randomUUID(), target, invites.owner],
    );
    box.mail.length = 0;
    const moved = meSchema.parse(await (await move(person, target.toUpperCase())).json());
    expect(moved).toMatchObject({ id: person.me.id, email: target });
    expect(moved.memberships.map((one) => one.memberId)).toEqual([member]);
    expect(moved.invitations.map((one) => one.businessId)).toEqual([invites.business]);
    expect((await owner.query("SELECT email FROM memberships WHERE id = $1", [member])).rows[0].email).toBe(target);
    expect(box.to(person.email).map((mail) => mail.subject)).toEqual(["Your PomBop email was changed"]);

    // The old address opens nothing of this person's, by any way in.
    await refusal(await withPassword(person.email, good), 401, "invalid_credentials");
    expect((await withPassword(target, good)).status).toBe(201);
    expect((await enter(box, person.email)).me.id).not.toBe(person.me.id);
    // Sent again after a lost answer: nothing left to do.
    const again = await as(person, "PUT", "/me/email", { email: target, code: "00000000" });
    expect([again.status, ((await again.json()) as Me).email]).toEqual([200, target]);
  });

  it("refuses an address with an account, told only to whoever reads its email", async () => {
    const [person, neighbor] = [await enter(box), await enter(box)];
    box.mail.length = 0;
    expect((await as(person, "POST", "/me/email-codes", { email: neighbor.email })).status).toBe(202);
    await refusal(await as(person, "PUT", "/me/email", { email: neighbor.email, code: box.code(neighbor.email) === "00000000" ? "11111111" : "00000000" }), 403, "invalid_code");
    const refused = await refusal(await as(person, "PUT", "/me/email", { email: neighbor.email, code: box.code(neighbor.email) }), 422, "validation_failed");
    expect(refused.fields).toEqual([{ path: "email", code: "taken" }]);
    expect(meSchema.parse(await (await as(neighbor, "GET", "/me")).json()).id).toBe(neighbor.me.id);
  });

  it("does not ask a person to join a salon they already work in", async () => {
    const person = await enter(box);
    const salon = await seedSalon("both", "en");
    const [member, target] = [randomUUID(), address()];
    await owner.query(
      `INSERT INTO memberships (business_id, id, user_id, email, name, status, is_groomer, invited_by) VALUES
        ($1, $2, $3, $4, 'Here', 'active', true, NULL), ($1, $5, NULL, $6, 'Also invited', 'invited', true, $7)`,
      [salon.business, member, person.me.id, person.email, randomUUID(), target, salon.owner],
    );
    const moved = meSchema.parse(await (await move(person, target)).json());
    expect(moved.memberships).toHaveLength(1);
    expect(moved.invitations).toEqual([]);
    expect((await as(person, "POST", `/me/invitations/${salon.business}/accept`)).status).toBe(200);
    expect((await owner.query("SELECT count(*)::int AS n FROM memberships WHERE user_id = $1", [person.me.id])).rows[0].n).toBe(1);
  });
});

// ── Devices ─────────────────────────────────────────────────────────────────

describe("devices", () => {
  const list = async (person: { token: string }) => signedInDeviceListSchema.parse(await (await as(person, "GET", "/me/devices")).json()).items;
  const left = async (token: string) => {
    const { rows } = await owner.query(`SELECT extract(epoch FROM "expiresAt" - now())::int AS s FROM sign_in.session WHERE token = $1`, [token]);
    return rows[0].s / 3600;
  };
  const age = (token: string, last: string) =>
    owner.query(`UPDATE sign_in.session SET "updatedAt" = now() - $2::interval WHERE token = $1`, [token, last]);

  it("ends a session twelve hours after its last use unless the person chose to stay", async () => {
    const [plain, stays] = [await enter(box), await enter(box, address(), { stay: true })];
    expect(plain.me.session.trustedUntil).toBeNull();
    expect(await left(plain.token)).toBeCloseTo(12, 1);
    expect((Date.parse(stays.me.session.trustedUntil!) - Date.now()) / 86_400_000).toBeCloseTo(90, 1);
    expect(await left(stays.token)).toBeCloseTo(30 * 24, 0);
    // Use renews it.
    await owner.query(`UPDATE sign_in.session SET "expiresAt" = now() + interval '1 hour'`);
    for (const { token } of [plain, stays]) {
      await age(token, "1 hour");
      expect(await alive({ token })).toBe(true);
    }
    expect(await left(plain.token)).toBeCloseTo(12, 1);
    expect(await left(stays.token)).toBeCloseTo(30 * 24, 0);
  });

  it("never lasts past its ninety days, however much it is used", async () => {
    const person = await enter(box, address(), { stay: true });
    await owner.query(`UPDATE sign_in.session SET "trustedUntil" = now() + interval '2 days' WHERE token = $1`, [person.token]);
    await age(person.token, "1 hour");
    expect(await alive(person)).toBe(true);
    expect(await left(person.token)).toBeCloseTo(48, 0);
  });

  it("lists each one, this one first, and ends any of them at once", async () => {
    const phone = await enter(box, address(), { device: { kind: "iphone", name: "iPhone 17" }, stay: true });
    const browser = await enter(box, phone.email, { device: { kind: "browser", name: "Chrome on Windows" } });
    const stranger = await enter(box);
    const devices = await list(phone);
    expect(devices.map(({ device, isCurrent, isShared }) => ({ device, isCurrent, isShared }))).toEqual([
      { device: { kind: "iphone", name: "iPhone 17" }, isCurrent: true, isShared: false },
      { device: { kind: "browser", name: "Chrome on Windows" }, isCurrent: false, isShared: false },
    ]);
    expect(devices[0]!.trustedUntil).not.toBeNull();
    // Another person's device is not theirs to end.
    expect((await as(stranger, "DELETE", `/me/devices/${devices[1]!.id}`)).status).toBe(204);
    expect(await alive(browser)).toBe(true);
    expect((await as(phone, "DELETE", `/me/devices/${devices[1]!.id}`)).status).toBe(204);
    expect(await alive(browser)).toBe(false);
    expect((await as(phone, "DELETE", `/me/devices/${devices[1]!.id}`)).status).toBe(204);
    expect(await list(phone)).toHaveLength(1);
  });

  it("signs out everywhere else and says how many", async () => {
    const here = await enter(box);
    const others = [await enter(box, here.email), await enter(box, here.email)];
    const response = await as(here, "POST", "/me/devices/sign-out-others");
    expect(await response.json()).toEqual({ signedOut: 2 });
    for (const other of others) expect(await alive(other)).toBe(false);
    expect(await alive(here)).toBe(true);
    expect(await (await as(here, "POST", "/me/devices/sign-out-others")).json()).toEqual({ signedOut: 0 });
  });

  it("can be trusted later, and not over and over", async () => {
    const person = await enter(box);
    const trust = async (trusted: boolean) => signedInDeviceSchema.parse(await (await as(person, "PUT", "/me/devices/current/trust", { trusted })).json());
    const until = (await trust(true)).trustedUntil;
    expect(until).not.toBeNull();
    expect((await trust(true)).trustedUntil).toBe(until);
    expect((await trust(false)).trustedUntil).toBeNull();
    expect(await left(person.token)).toBeCloseTo(12, 1);
  });

  it("ignores the wish to stay on a salon's shared device", async () => {
    const email = address();
    await post("/auth/codes", { email });
    const response = await post("/auth/sessions", { email, code: box.code(email), stay: true }, { headers: { "x-pombop-device": "anything" } });
    expect((await opened(response, email)).me.session.trustedUntil).toBeNull();
  });
});

// ── A session that ends while its request is running ────────────────────────

describe("a request whose session ended after it was let in", () => {
  let salon: Awaited<ReturnType<typeof seedSalon>>;
  let person: Account;
  /** Everything of this person and their salon that these requests could have changed. */
  const everything = async () => {
    const { rows } = await owner.query(
      `SELECT (SELECT jsonb_agg(a ORDER BY a."providerId") FROM sign_in.account a WHERE a."userId" = u.id) AS secrets,
              (SELECT jsonb_agg(p) FROM sign_in.staff_pin p WHERE p.user_id = u.id) AS pins,
              (SELECT jsonb_agg(d) FROM sign_in.shared_device d WHERE d.business_id = b.id) AS devices,
              (SELECT jsonb_agg(m ORDER BY m.id) FROM memberships m WHERE m.business_id = b.id) AS members,
              (SELECT jsonb_agg(l ORDER BY l.id) FROM audit_log l WHERE l.business_id = b.id) AS audit,
              u.email, b.name, b.closed_at
         FROM sign_in."user" u, businesses b WHERE u.id = $1 AND b.id = $2`,
      [person.me.id, salon.business],
    );
    return rows[0];
  };
  beforeEach(async () => {
    salon = await seedSalon(`ended-${randomUUID().slice(0, 8)}`, "en");
    person = await withOne();
    await join(owner, person, salon.business, { owner: true }, "Rosa");
  });

  const inSalon = (path: string) => `/businesses/${salon.business}${path}`;
  const change = (method: string, path: () => string, body?: () => unknown, before?: () => Promise<unknown>) => ({ method, path, body, before });
  const device = { kind: "ipad", name: "iPad" };
  const changes = {
    setPassword: change("PUT", () => "/me/password", () => ({ newPassword: better })),
    createRecoveryCode: change("POST", () => "/me/recovery-code"),
    deleteAccount: change("POST", () => "/me/deletion"),
    setDeviceTrust: change("PUT", () => "/me/devices/current/trust", () => ({ trusted: true })),
    signOutOtherDevices: change("POST", () => "/me/devices/sign-out-others"),
    signOutDevice: change("DELETE", () => `/me/devices/${otherDevice}`),
    leaveSalon: change("POST", () => `/me/memberships/${salon.business}/leave`),
    reopenSalon: change("POST", () => `/me/closed-salons/${salon.business}/reopen`, undefined, () =>
      owner.query("UPDATE businesses SET closed_at = now() WHERE id = $1", [salon.business]),
    ),
    closeSalon: change("POST", () => inSalon("/closure"), () => ({ businessName: everyName })),
    setMyPin: change("PUT", () => inSalon("/my-pin"), () => ({ pin: "2580" })),
    authorizeSharedDevice: change("POST", () => inSalon("/shared-devices"), () => ({ id: randomUUID(), name: "Counter", device })),
    inviteMember: change("POST", () => inSalon("/members"), () => ({ id: randomUUID(), email: address(), name: "New", isOwner: true, isFrontDesk: false, isGroomer: false })),
    updateBusiness: change("PATCH", () => inSalon(""), () => ({ version: 1, name: "Another name" })),
  };
  let everyName: string;
  let otherDevice: string;

  it.each(Object.keys(changes) as (keyof typeof changes)[])("%s is refused and changes nothing", async (name) => {
    const { method, path, body, before } = changes[name];
    everyName = (await owner.query("SELECT name FROM businesses WHERE id = $1", [salon.business])).rows[0].name;
    await before?.();
    const other = await enter(box, person.email);
    otherDevice = other.me.session.id;
    const was = await everything();
    const answer = await endedMeanwhile(person, () => api(method, path(), { token: person.token, ...(body ? { body: body() } : {}) }));
    await refusal(answer, 401, "unauthorized");
    expect(await everything()).toEqual(was);
    expect(await alive(other)).toBe(true);
  });

  it("changeEmail is refused and changes nothing", async () => {
    const target = address();
    await as(person, "POST", "/me/email-codes", { email: target });
    const was = await everything();
    const body = { email: target, code: box.code(target) };
    await refusal(await endedMeanwhile(person, () => as(person, "PUT", "/me/email", body)), 401, "unauthorized");
    expect(await everything()).toEqual(was);
  });

  it("never leaves a thief's password behind a reset that passed it", async () => {
    for (let run = 0; run < 8; run++) {
      await owner.query("TRUNCATE sign_in.throttle");
      const thief = await enter(box, person.email);
      await post("/auth/password-codes", { email: person.email });
      const code = box.code(person.email);
      const [reset] = await Promise.all([
        post("/auth/password-resets", { email: person.email, code, newPassword: better }),
        as(thief, "PUT", "/me/password", { newPassword: "la clave del ladron" }),
      ]);
      const back = await opened(reset, person.email);
      expect([await alive(back), await alive(thief)]).toEqual([true, false]);
      expect((await withPassword(person.email, "la clave del ladron")).status).toBe(401);
    }
  });

  it("answers every way in and every change of one person when they all come together", async () => {
    const code = recoveryCodeCreatedSchema.parse(await (await as(person, "POST", "/me/recovery-code")).json()).recoveryCode;
    await as(person, "PUT", inSalon("/my-pin"), { pin: "2580" });
    const answers = await Promise.all([
      withPassword(person.email, good),
      as(person, "PUT", "/me/password", { newPassword: better }),
      post("/auth/recovery-sessions", { email: person.email, recoveryCode: code }),
      as(person, "PUT", inSalon("/my-pin"), { pin: "1397" }),
      as(person, "POST", "/me/recovery-code"),
      withPassword(person.email, good),
      as(person, "POST", inSalon("/closure"), { businessName: "not its name" }),
    ]);
    // Each is done or refused. None waits for another that waits for it.
    for (const answer of answers) expect(answer.status).toBeLessThan(500);
  });
});
