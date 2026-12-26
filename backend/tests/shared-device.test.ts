import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditEntryPageSchema,
  meSchema,
  sharedDeviceAuthorizedSchema,
  sharedDeviceListSchema,
  sharedDeviceStaffSchema,
  signedInDeviceListSchema,
  signedInSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { pinTooCommon } from "@/server/auth/shared-devices";
import { closeDatabase } from "@/server/db/client";
import { type Account, address, api, enter, join, mailbox } from "./fixtures/app";
import { refusal } from "./fixtures/http";
import { type Salon, seedSalon } from "./fixtures/salon";

const box = mailbox();
const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const as = (person: { token: string }, method: string, path: string, body?: unknown) =>
  api(method, path, { token: person.token, key: null, ...(body !== undefined ? { body } : {}) });

let salon: Salon;
let boss: Account & { memberId: string };
let ana: Account & { memberId: string };
let luis: Account & { memberId: string };
const member = async (roles: Parameters<typeof join>[3], name: string, at = salon) => {
  const account = await enter(box);
  return { ...account, memberId: await join(owner, account, at.business, roles, name) };
};

const inSalon = (path: string) => `/businesses/${salon.business}${path}`;
const authorize = async (id: string = randomUUID(), person: { token: string } = boss) => {
  const response = await as(person, "POST", inSalon("/shared-devices"), { id, name: "Front counter", device: { kind: "ipad", name: "iPad Air" } });
  expect(response.status).toBe(201);
  return sharedDeviceAuthorizedSchema.parse(await response.json());
};
const onDevice = (deviceToken: string, method: string, path: string, body?: unknown) =>
  api(method, path, { key: null, headers: { "x-pombop-device": deviceToken }, ...(body !== undefined ? { body } : {}) });
const enterPin = (deviceToken: string, memberId: string, pin: string) => onDevice(deviceToken, "POST", "/shared-device/sessions", { memberId, pin });
const setPin = async (person: { token: string }, pin: string) => expect((await as(person, "PUT", inSalon("/my-pin"), { pin })).status).toBe(200);
const staffSession = async (deviceToken: string, memberId: string, pin: string) => {
  const response = await enterPin(deviceToken, memberId, pin);
  expect(response.status).toBe(201);
  return signedInSchema.parse(await response.json());
};
const audits = async () =>
  auditEntryPageSchema.parse(await (await as(boss, "GET", inSalon("/audit-log"))).json()).items.map(({ action, entity }) => `${entity} ${action}`);

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.shared_device CASCADE');
});
beforeEach(async () => {
  await owner.query("TRUNCATE sign_in.throttle");
  salon = await seedSalon(`counter-${randomUUID().slice(0, 8)}`, "es");
  boss = await member({ owner: true }, "Rosa");
  ana = await member({ groomer: true }, "Ana");
  luis = await member({ frontDesk: true }, "Luis");
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

describe("a shared device", () => {
  it("shows the salon and its active staff by name, and nothing else", async () => {
    await setPin(ana, "2580");
    const { sharedDevice, deviceToken } = await authorize();
    expect(sharedDevice).toMatchObject({ name: "Front counter", authorizedBy: "Rosa", device: { kind: "ipad", name: "iPad Air" } });
    const shown = sharedDeviceStaffSchema.parse(await (await onDevice(deviceToken, "GET", "/shared-device")).json());
    expect(shown).toMatchObject({ id: sharedDevice.id, businessId: salon.business });
    expect(shown.staff.filter((one) => ["Ana", "Luis", "Rosa"].includes(one.name))).toEqual([
      { memberId: ana.memberId, name: "Ana", hasPin: true, lockedUntil: null },
      { memberId: luis.memberId, name: "Luis", hasPin: false, lockedUntil: null },
      { memberId: boss.memberId, name: "Rosa", hasPin: false, lockedUntil: null },
    ]);
    // The seeded groomer was invited and never joined.
    expect(shown.staff.map((one) => one.memberId)).not.toContain(salon.groomer);
    expect(JSON.stringify(shown)).not.toContain("@");
  });

  it("is not a way into the salon or an account", async () => {
    const { deviceToken } = await authorize();
    for (const path of ["/me", inSalon(""), inSalon("/members")]) {
      await refusal(await onDevice(deviceToken, "GET", path), 401, "unauthorized");
      await refusal(await as({ token: deviceToken }, "GET", path), 401, "unauthorized");
    }
    // Nor does a person's own token stand for a device.
    await refusal(await onDevice(boss.token, "GET", "/shared-device"), 401, "device_not_authorized");
    await refusal(await api("GET", "/shared-device"), 401, "device_not_authorized");
  });

  it("gets a new token when the same request is sent again, and the earlier one stops", async () => {
    const id = randomUUID();
    const [first, second] = [await authorize(id), await authorize(id.toUpperCase())];
    expect(second.sharedDevice.id).toBe(id);
    await refusal(await onDevice(first.deviceToken, "GET", "/shared-device"), 401, "device_not_authorized");
    expect((await onDevice(second.deviceToken, "GET", "/shared-device")).status).toBe(200);
    const { items } = sharedDeviceListSchema.parse(await (await as(boss, "GET", inSalon("/shared-devices"))).json());
    expect(items.map((one) => one.id)).toEqual([id]);
    expect((await audits()).filter((entry) => entry === "shared_device added")).toHaveLength(1);
  });

  it("keeps its token out of every table", async () => {
    const { deviceToken } = await authorize();
    for (const table of ["client_changes", "audit_log", "sign_in.shared_device"]) {
      const { rows } = await owner.query(`SELECT * FROM ${table}`);
      expect(JSON.stringify(rows)).not.toContain(deviceToken);
    }
    expect((await owner.query("SELECT 1 FROM client_changes WHERE operation = 'authorizeSharedDevice'")).rowCount).toBe(0);
  });

  it("stops with its sessions the moment an owner removes it", async () => {
    await setPin(ana, "2580");
    const { sharedDevice, deviceToken } = await authorize();
    const staff = await staffSession(deviceToken, ana.memberId, "2580");
    expect((await as(staff, "GET", inSalon(""))).status).toBe(200);
    await refusal(await as(luis, "DELETE", inSalon(`/shared-devices/${sharedDevice.id}`)), 403, "forbidden");
    expect((await as(boss, "DELETE", inSalon(`/shared-devices/${sharedDevice.id}`))).status).toBe(204);
    await refusal(await as(staff, "GET", inSalon("")), 401, "unauthorized");
    await refusal(await onDevice(deviceToken, "GET", "/shared-device"), 401, "device_not_authorized");
    await refusal(await enterPin(deviceToken, ana.memberId, "2580"), 401, "device_not_authorized");
    // Again, after a lost answer.
    expect((await as(boss, "DELETE", inSalon(`/shared-devices/${sharedDevice.id}`))).status).toBe(204);
    expect((await audits()).filter((entry) => entry === "shared_device removed")).toHaveLength(1);
  });

  it("belongs to one salon, even when another uses the same id", async () => {
    const id = randomUUID();
    const here = await authorize(id);
    const away = await seedSalon(`away-${randomUUID().slice(0, 8)}`, "en");
    const neighbor = await member({ owner: true }, "Neighbor", away);
    const there = await as(neighbor, "POST", `/businesses/${away.business}/shared-devices`, { id, name: "Theirs", device: { kind: "ipad", name: "iPad" } });
    expect(there.status).toBe(201);
    expect((await as(neighbor, "DELETE", `/businesses/${away.business}/shared-devices/${id}`)).status).toBe(204);
    expect((await onDevice(here.deviceToken, "GET", "/shared-device")).status).toBe(200);
    // A PIN from one salon opens nothing at another salon's device.
    await setPin(ana, "2580");
    const theirs = sharedDeviceAuthorizedSchema.parse(
      await (await as(neighbor, "POST", `/businesses/${away.business}/shared-devices`, { id, name: "Theirs", device: { kind: "ipad", name: "iPad" } })).json(),
    );
    await refusal(await enterPin(theirs.deviceToken, ana.memberId, "2580"), 401, "invalid_pin");
  });

  it("stops after ninety days without use", async () => {
    const { deviceToken } = await authorize();
    await owner.query("UPDATE sign_in.shared_device SET last_used_at = NULL, authorized_at = now() - interval '91 days' WHERE business_id = $1", [salon.business]);
    await refusal(await onDevice(deviceToken, "GET", "/shared-device"), 401, "device_not_authorized");
    expect(sharedDeviceListSchema.parse(await (await as(boss, "GET", inSalon("/shared-devices"))).json()).items).toEqual([]);
  });
});

describe("a PIN", () => {
  it("opens the salon as that person, with their roles, and never their account", async () => {
    const other = await seedSalon(`second-${randomUUID().slice(0, 8)}`, "en");
    await join(owner, ana, other.business, { owner: true }, "Ana");
    await setPin(ana, "2580");
    const { deviceToken } = await authorize();
    const staff = await staffSession(deviceToken, ana.memberId, "2580");
    expect(staff.me.session).toMatchObject({ kind: "staff", businessId: salon.business, trustedUntil: null });
    expect(staff.me.memberships.map((one) => one.businessId)).toEqual([salon.business]);
    expect([staff.me.invitations, staff.me.closedSalons]).toEqual([[], []]);
    expect((await as(staff, "GET", inSalon(""))).status).toBe(200);
    // A groomer does not see what an owner sees.
    await refusal(await as(staff, "GET", inSalon("/audit-log")), 403, "forbidden");
    // She owns the other salon, and still cannot reach it from here.
    await refusal(await as(staff, "GET", `/businesses/${other.business}`), 403, "forbidden");
    await refusal(await as(staff, "GET", "/me/security"), 403, "personal_sign_in_required");
    await refusal(await as(staff, "PUT", inSalon("/my-pin"), { pin: "1357" }), 403, "personal_sign_in_required");
    // It shows on her own list of devices, marked as shared.
    const devices = signedInDeviceListSchema.parse(await (await as(ana, "GET", "/me/devices")).json()).items;
    expect(devices.map((one) => one.isShared)).toEqual([false, true]);
  });

  it("does not let an owner's session hand the salon over", async () => {
    await setPin(boss, "2580");
    const { deviceToken, sharedDevice } = await authorize();
    const staff = await staffSession(deviceToken, boss.memberId, "2580");
    const attempts: [string, string, unknown?][] = [
      ["POST", "/members", { id: randomUUID(), email: address(), name: "Outsider", isOwner: true, isFrontDesk: false, isGroomer: false }],
      ["POST", `/members/${salon.groomer}/invitation`],
      ["PATCH", `/members/${ana.memberId}`, { version: 1, isOwner: true }],
      ["POST", `/members/${boss.memberId}/remove`],
      ["DELETE", `/members/${ana.memberId}/pin`],
      ["DELETE", `/shared-devices/${sharedDevice.id}`],
      ["PATCH", "", { version: 1, name: "Another name" }],
    ];
    const members = async () => (await owner.query("SELECT * FROM memberships WHERE business_id = $1 ORDER BY id", [salon.business])).rows;
    const was = await members();
    for (const [method, path, body] of attempts) {
      const answer = await api(method, inSalon(path), { token: staff.token, ...(body ? { body } : {}) });
      await refusal(answer, 403, "personal_sign_in_required");
    }
    expect(await members()).toEqual(was);
    // The day goes on from the same session.
    expect((await as(staff, "GET", inSalon("/customers"))).status).toBe(200);
  });

  it("shows no email of the account and changes only the language", async () => {
    await setPin(ana, "2580");
    const { deviceToken } = await authorize();
    const staff = await staffSession(deviceToken, ana.memberId, "2580");
    // She never wrote her own name, so the shared screen shows the salon's.
    expect(staff.me).toMatchObject({ email: null, name: "Ana" });
    const patch = (person: { token: string }, body: unknown) => api("PATCH", "/me", { token: person.token, body });
    await refusal(await patch(staff, { version: staff.me.version, name: "Renamed" }), 403, "personal_sign_in_required");
    await refusal(await patch(staff, { version: staff.me.version, name: "Renamed", language: "es" }), 403, "personal_sign_in_required");
    const changed = meSchema.parse(await (await patch(staff, { version: staff.me.version, language: "es" })).json());
    expect(changed).toMatchObject({ email: null, language: "es" });
    const own = meSchema.parse(await (await as(ana, "GET", "/me")).json());
    expect(own).toMatchObject({ email: ana.email, name: "", language: "es" });
  });

  it("lasts twelve hours from the start, however much the session is used", async () => {
    await setPin(ana, "2580");
    const { deviceToken } = await authorize();
    const staff = await staffSession(deviceToken, ana.memberId, "2580");
    await owner.query(`UPDATE sign_in.session SET "expiresAt" = now() + interval '30 minutes', "updatedAt" = now() - interval '1 hour' WHERE token = $1`, [staff.token]);
    expect((await as(staff, "GET", "/me")).status).toBe(200);
    const { rows } = await owner.query(`SELECT "expiresAt" < now() + interval '31 minutes' AS kept FROM sign_in.session WHERE token = $1`, [staff.token]);
    expect(rows[0].kept).toBe(true);
    await owner.query(`UPDATE sign_in.session SET "expiresAt" = now() - interval '1 second' WHERE token = $1`, [staff.token]);
    await refusal(await as(staff, "GET", "/me"), 401, "unauthorized");
  });

  it("gives the device to one person at a time", async () => {
    await setPin(ana, "2580");
    await setPin(luis, "1397");
    const [counter, back] = [await authorize(), await authorize()];
    const elsewhere = await staffSession(back.deviceToken, ana.memberId, "2580");
    const first = await staffSession(counter.deviceToken, ana.memberId, "2580");
    const second = await staffSession(counter.deviceToken, luis.memberId, "1397");
    await refusal(await as(first, "GET", "/me"), 401, "unauthorized");
    expect((await as(second, "GET", "/me")).status).toBe(200);
    expect((await as(elsewhere, "GET", "/me")).status).toBe(200);
  });

  it("locks for fifteen minutes after five wrong ones in a row, for that person on that device only", async () => {
    await setPin(ana, "2580");
    await setPin(luis, "1397");
    const [counter, back] = [await authorize(), await authorize()];
    // A right one in between starts the count over.
    for (let i = 0; i < 4; i++) await refusal(await enterPin(counter.deviceToken, ana.memberId, "0000"), 401, "invalid_pin");
    await staffSession(counter.deviceToken, ana.memberId, "2580");
    for (let i = 0; i < 4; i++) await refusal(await enterPin(counter.deviceToken, ana.memberId, "0000"), 401, "invalid_pin");
    const locked = await enterPin(counter.deviceToken, ana.memberId, "0000");
    await refusal(locked, 429, "rate_limited");
    expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(890);
    await refusal(await enterPin(counter.deviceToken, ana.memberId, "2580"), 429, "rate_limited");
    const shown = sharedDeviceStaffSchema.parse(await (await onDevice(counter.deviceToken, "GET", "/shared-device")).json());
    const until = shown.staff.find((one) => one.memberId === ana.memberId)!.lockedUntil!;
    expect((Date.parse(until) - Date.now()) / 60_000).toBeCloseTo(15, 0);

    await staffSession(counter.deviceToken, luis.memberId, "1397");
    await staffSession(back.deviceToken, ana.memberId, "2580");
    // Trying during the lock does not make it longer.
    await owner.query("UPDATE sign_in.throttle SET window_started_at = window_started_at - interval '15 minutes'");
    await staffSession(counter.deviceToken, ana.memberId, "2580");
  });

  it("checks at most five when many arrive together", async () => {
    await setPin(ana, "2580");
    const { deviceToken } = await authorize();
    const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => enterPin(deviceToken, ana.memberId, `00${10 + i}`)));
    expect(answers.filter((answer) => answer.status === 401)).toHaveLength(4);
    expect(answers.filter((answer) => answer.status === 429)).toHaveLength(8);
  });

  it("gets one answer for a wrong PIN, a person without one and someone who is not there", async () => {
    await setPin(ana, "2580");
    const { deviceToken } = await authorize();
    for (const memberId of [ana.memberId, luis.memberId, salon.groomer, randomUUID()]) {
      await refusal(await enterPin(deviceToken, memberId, "9753"), 401, "invalid_pin");
    }
  });

  it("is kept as a slow hash and never comes back", async () => {
    await setPin(ana, "2580");
    const { rows } = await owner.query("SELECT hash FROM sign_in.staff_pin WHERE member_id = $1", [ana.memberId]);
    expect(rows[0].hash).toMatch(/^[\w-]{22}:[\w-]{43}$/);
    expect(await (await as(ana, "GET", inSalon("/my-pin"))).json()).toEqual({ hasPin: true });
    for (const table of ["client_changes", "audit_log"]) {
      expect(JSON.stringify((await owner.query(`SELECT * FROM ${table} WHERE business_id = $1`, [salon.business])).rows)).not.toContain('"2580"');
    }
  });

  it("refuses the ones anyone would try", async () => {
    const refused = await refusal(await as(ana, "PUT", inSalon("/my-pin"), { pin: "1234" }), 422, "validation_failed");
    expect(refused.fields).toEqual([{ path: "pin", code: "too_common" }]);
    for (const pin of ["0000", "7777", "0123", "4321", "9876", "6789"]) expect(pinTooCommon(pin)).toBe(true);
    for (const pin of ["2580", "1357", "1123", "2468", "9630"]) expect(pinTooCommon(pin)).toBe(false);
  });

  it("ends its staff sessions when it changes, and when it is removed", async () => {
    await setPin(ana, "2580");
    const { deviceToken } = await authorize();
    const first = await staffSession(deviceToken, ana.memberId, "2580");
    await setPin(ana, "1397");
    await refusal(await as(first, "GET", "/me"), 401, "unauthorized");
    await refusal(await enterPin(deviceToken, ana.memberId, "2580"), 401, "invalid_pin");

    const second = await staffSession(deviceToken, ana.memberId, "1397");
    const pin = inSalon(`/members/${ana.memberId}/pin`);
    await refusal(await as(luis, "DELETE", pin), 403, "forbidden");
    expect((await as(boss, "DELETE", pin)).status).toBe(204);
    await refusal(await as(second, "GET", "/me"), 401, "unauthorized");
    await refusal(await enterPin(deviceToken, ana.memberId, "1397"), 401, "invalid_pin");
    expect((await as(boss, "DELETE", pin)).status).toBe(204);
    expect((await audits()).filter((entry) => entry === "member pin_removed")).toHaveLength(1);
    // Her own account was not touched.
    expect((await as(ana, "GET", "/me")).status).toBe(200);
  });

  it("stops with the person's place in the salon", async () => {
    await setPin(luis, "2580");
    const { deviceToken } = await authorize();
    const staff = await staffSession(deviceToken, luis.memberId, "2580");
    expect((await api("POST", inSalon(`/members/${luis.memberId}/remove`), { token: boss.token })).status).toBe(200);
    await refusal(await as(staff, "GET", inSalon("")), 401, "unauthorized");
    await refusal(await enterPin(deviceToken, luis.memberId, "2580"), 401, "invalid_pin");
  });

  describe("of someone who may have had a thief in their account", () => {
    let second: Salon;
    let there: string;
    const pinsOf = async (person: Account) =>
      (await owner.query("SELECT business_id FROM sign_in.staff_pin WHERE user_id = $1", [person.me.id])).rows.map((row) => row.business_id).sort();
    const reset = async (person: Account) => {
      expect((await api("POST", "/auth/password-codes", { body: { email: person.email }, key: null })).status).toBe(202);
      const body = { email: person.email, code: box.code(person.email), newPassword: "caminata azul 42" };
      expect((await api("POST", "/auth/password-resets", { body, key: null })).status).toBe(201);
      return box.to(person.email).at(-1)!.text;
    };
    const emergency = async (person: Account) => {
      const { recoveryCode } = (await (await as(person, "POST", "/me/recovery-code")).json()) as { recoveryCode: string };
      expect((await api("POST", "/auth/recovery-sessions", { body: { email: person.email, recoveryCode }, key: null })).status).toBe(201);
      return box.to(person.email).at(-1)!.text;
    };
    beforeEach(async () => {
      second = await seedSalon(`second-${randomUUID().slice(0, 8)}`, "en");
      there = await join(owner, ana, second.business, { groomer: true }, "Ana");
      await setPin(ana, "2580");
      await setPin(luis, "1397");
      expect((await as(ana, "PUT", `/businesses/${second.business}/my-pin`, { pin: "9753" })).status).toBe(200);
    });

    it.each([["a password reset", reset], ["the emergency code", emergency]] as const)("goes in every salon with %s, and nobody else's does", async (_way, back) => {
      const { deviceToken } = await authorize();
      const staff = await staffSession(deviceToken, ana.memberId, "2580");
      await back(ana);
      expect([await pinsOf(ana), await pinsOf(luis)]).toEqual([[], [salon.business]]);
      await refusal(await as(staff, "GET", "/me"), 401, "unauthorized");

      // The device stays, and shows her as it shows anyone who never made a PIN.
      const shown = sharedDeviceStaffSchema.parse(await (await onDevice(deviceToken, "GET", "/shared-device")).json());
      expect(shown.staff.find((one) => one.memberId === ana.memberId)).toEqual({ memberId: ana.memberId, name: "Ana", hasPin: false, lockedUntil: null });
      const refused = await refusal(await enterPin(deviceToken, ana.memberId, "2580"), 401, "invalid_pin");
      expect(refused).toEqual(await refusal(await enterPin(deviceToken, boss.memberId, "2580"), 401, "invalid_pin"));
      await staffSession(deviceToken, luis.memberId, "1397");
      expect((await owner.query("SELECT 1 FROM memberships WHERE id = ANY($1) AND status = 'active'", [[ana.memberId, there]])).rowCount).toBe(2);
    });

    it("is named in the email about it, only when there was one, in the person's language", async () => {
      expect(await emergency(ana)).toContain("Your PIN stopped working too: make a new one in PomBop.");
      // The next time there is no PIN left to speak of.
      expect(await reset(ana)).not.toContain("PIN");
      await owner.query("UPDATE users SET language = 'es' WHERE id = $1", [luis.me.id]);
      expect(await reset(luis)).toContain("Su PIN también dejó de servir: cree uno nuevo en PomBop.");
    });

    it("stays when the person changes the password while signed in, or a reset is refused", async () => {
      const both = [salon.business, second.business].sort();
      for (const newPassword of ["caminata azul 42", "otra frase larga 7"]) {
        expect((await as(ana, "PUT", "/me/password", { newPassword })).status).toBe(200);
        expect(box.to(ana.email).at(-1)!.text).not.toContain("PIN");
      }
      const body = { email: ana.email, code: "00000000", newPassword: "caminata azul 42" };
      await refusal(await api("POST", "/auth/password-resets", { body, key: null }), 401, "invalid_code");
      expect(await pinsOf(ana)).toEqual(both);
    });
  });

  it("ends its session when the person signs out everywhere else", async () => {
    await setPin(ana, "2580");
    const { deviceToken } = await authorize();
    const staff = await staffSession(deviceToken, ana.memberId, "2580");
    expect(await (await as(ana, "POST", "/me/devices/sign-out-others")).json()).toEqual({ signedOut: 1 });
    await refusal(await as(staff, "GET", "/me"), 401, "unauthorized");
    // Signing out of a staff session leaves the device as it was.
    const again = await staffSession(deviceToken, ana.memberId, "2580");
    expect((await as(again, "DELETE", "/auth/sessions/current")).status).toBe(204);
    expect((await onDevice(deviceToken, "GET", "/shared-device")).status).toBe(200);
  });

  it("does not make a person who was never on the team visible", async () => {
    const outsider = await enter(box, address());
    await refusal(await as(outsider, "GET", inSalon("/my-pin")), 403, "forbidden");
    expect(meSchema.parse(await (await as(outsider, "GET", "/me")).json()).memberships).toEqual([]);
  });
});
