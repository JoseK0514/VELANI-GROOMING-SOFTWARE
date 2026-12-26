import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as requestCode } from "@/app/api/v1/auth/codes/route";
import { POST as signIn } from "@/app/api/v1/auth/sessions/route";
import * as salonRoutes from "@/app/api/v1/businesses/[businessId]/route";
import * as auditRoutes from "@/app/api/v1/businesses/[businessId]/audit-log/route";
import * as locationsRoutes from "@/app/api/v1/businesses/[businessId]/locations/route";
import * as locationRoutes from "@/app/api/v1/businesses/[businessId]/locations/[locationId]/route";
import * as windowRoutes from "@/app/api/v1/businesses/[businessId]/locations/[locationId]/drop-off-windows/route";
import * as hoursRoutes from "@/app/api/v1/businesses/[businessId]/locations/[locationId]/hours/route";
import * as membersRoutes from "@/app/api/v1/businesses/[businessId]/members/route";
import * as memberRoutes from "@/app/api/v1/businesses/[businessId]/members/[memberId]/route";
import * as invitationRoutes from "@/app/api/v1/businesses/[businessId]/members/[memberId]/invitation/route";
import * as removeRoutes from "@/app/api/v1/businesses/[businessId]/members/[memberId]/remove/route";
import * as servicesRoutes from "@/app/api/v1/businesses/[businessId]/members/[memberId]/services/route";
import * as shiftsRoutes from "@/app/api/v1/businesses/[businessId]/members/[memberId]/shifts/route";
import * as closureRoutes from "@/app/api/v1/businesses/[businessId]/closure/route";
import * as pinRoutes from "@/app/api/v1/businesses/[businessId]/members/[memberId]/pin/route";
import * as myPinRoutes from "@/app/api/v1/businesses/[businessId]/my-pin/route";
import * as sharedDevicesRoutes from "@/app/api/v1/businesses/[businessId]/shared-devices/route";
import * as sharedDeviceRoutes from "@/app/api/v1/businesses/[businessId]/shared-devices/[sharedDeviceId]/route";
import * as timeOffRoutes from "@/app/api/v1/businesses/[businessId]/time-off/route";
import * as timeOffItemRoutes from "@/app/api/v1/businesses/[businessId]/time-off/[timeOffId]/route";
import { POST as acceptInvitation } from "@/app/api/v1/me/invitations/[businessId]/accept/route";
import { GET as getMe } from "@/app/api/v1/me/route";
import {
  auditEntryPageSchema,
  businessSchema,
  locationListSchema,
  locationSchema,
  memberListSchema,
  memberSchema,
  meSchema,
  signedInSchema,
  timeOffListSchema,
  timeOffSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase } from "@/server/db/client";
import { unconfirm } from "./fixtures/app";
import { call, type CallOptions, refusal } from "./fixtures/http";
import { type Attempt, contract, describeRoles, peopleMaker, type Person, type Role } from "./fixtures/roles";
import { type Salon, seedSalon } from "./fixtures/salon";

const sent = vi.hoisted(() => {
  process.env.RESEND_API_KEY = "made-up";
  process.env.SIGN_IN_EMAIL_FROM = "PomBop <local@example.test>";
  process.env.WEB_APP_URL = "https://app.example.test";
  return [] as { code: string }[];
});
vi.mock("@/server/auth/mailer", async (original) => ({
  ...(await original<typeof import("@/server/auth/mailer")>()),
  sendSignInCode: vi.fn(async (_to: string, code: string) => {
    sent.push({ code });
  }),
}));

/** What reached the mail service, in memory. Nothing leaves this machine: any other address fails the test. */
const mail: { from: string; to: string; subject: string; text: string; html: string }[] = [];
let mailAnswers = 200;
vi.stubGlobal("fetch", async (input: string, init: { body: string }) => {
  expect(input).toBe("https://api.resend.com/emails");
  if (mailAnswers !== 200) return new Response("{}", { status: mailAnswers });
  mail.push(JSON.parse(init.body));
  return new Response('{"id":"local"}');
});

const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });

const { signedInPerson, memberWith } = peopleMaker(owner, sent);

let salon: Salon;
let other: Salon;
let people: Record<Role, Person>;
let stranger: Omit<Person, "memberId">;
let outsider: Person;

/** Calls an operation of the salon under test. */
const at = (
  handler: Parameters<typeof call>[0],
  method: string,
  path: string,
  options: Options = {},
) => {
  const business = options.business ?? salon.business;
  return call(handler, method, `/businesses/${business}${path}`, {
    ...options,
    params: { businessId: business, ...options.params },
  });
};
type Options = CallOptions & { business?: string };
const asOwner = (extra: Options = {}): Options => ({ token: people.owner.token, ...extra });

async function currentBusiness() {
  return businessSchema.parse(await (await at(salonRoutes.GET, "GET", "", asOwner())).json());
}
async function member(id: string) {
  const response = await at(memberRoutes.GET, "GET", `/members/${id}`, asOwner({ params: { memberId: id } }));
  return memberSchema.parse(await response.json());
}
/** The version of a location or a member, as an app that just read it would have it. */
async function versionOf(table: "locations" | "memberships", id: string): Promise<number> {
  return (await owner.query(`SELECT version FROM ${table} WHERE id = $1`, [id.toLowerCase()])).rows[0].version;
}
async function auditCount(entity?: string): Promise<number> {
  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM audit_log WHERE business_id = $1 AND ($2::text IS NULL OR entity = $2)",
    [salon.business, entity ?? null],
  );
  return rows[0].n;
}
const invitation = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  email: `${randomUUID()}@invited.example`,
  name: "Carmen Ortiz",
  isOwner: false,
  isFrontDesk: false,
  isGroomer: true,
  ...extra,
});
const invite = (body: Record<string, unknown>, options: Options = {}) =>
  at(membersRoutes.POST, "POST", "/members", asOwner({ body, ...options }));

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.throttle CASCADE');
  salon = await seedSalon("salon", "es");
  other = await seedSalon("elsewhere", "en");
  people = {
    owner: await memberWith("owner", salon.business),
    front_desk: await memberWith("front_desk", salon.business),
    groomer: await memberWith("groomer", salon.business),
  };
  stranger = await signedInPerson();
  outsider = await memberWith("owner", other.business);
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

// ── Every role tries every operation ────────────────────────────────────────

const location = () => ({ path: `/locations/${salon.location}`, params: { locationId: salon.location } });
const groomer = () => ({ path: `/members/${salon.groomer}`, params: { memberId: salon.groomer } });

const attempts: Attempt[] = [
  { operationId: "previewSalonClosure", handler: closureRoutes.GET, method: "GET", request: async () => ({ path: "/closure" }) },
  { operationId: "listSharedDevices", handler: sharedDevicesRoutes.GET, method: "GET", request: async () => ({ path: "/shared-devices" }) },
  {
    operationId: "authorizeSharedDevice",
    handler: sharedDevicesRoutes.POST,
    method: "POST",
    request: async () => ({ path: "/shared-devices", body: { id: randomUUID(), name: "Counter", device: { kind: "ipad", name: "iPad" } } }),
  },
  {
    operationId: "removeSharedDevice",
    handler: sharedDeviceRoutes.DELETE,
    method: "DELETE",
    request: async () => {
      const sharedDeviceId = randomUUID();
      return { path: `/shared-devices/${sharedDeviceId}`, params: { sharedDeviceId } };
    },
  },
  { operationId: "getMyPin", handler: myPinRoutes.GET, method: "GET", request: async () => ({ path: "/my-pin" }) },
  { operationId: "setMyPin", handler: myPinRoutes.PUT, method: "PUT", request: async () => ({ path: "/my-pin", body: { pin: "2580" } }) },
  {
    operationId: "removePin",
    handler: pinRoutes.DELETE,
    method: "DELETE",
    // Each person's own. An owner removes anyone's, which has its own test.
    request: async (person) => {
      const memberId = person?.memberId ?? salon.groomer;
      return { path: `/members/${memberId}/pin`, params: { memberId } };
    },
  },
  { operationId: "getBusiness", handler: salonRoutes.GET, method: "GET", request: async () => ({ path: "" }) },
  {
    operationId: "updateBusiness",
    handler: salonRoutes.PATCH,
    method: "PATCH",
    request: async () => ({ path: "", body: { version: (await currentBusiness()).version, noShowLimit: 3 } }),
  },
  { operationId: "listLocations", handler: locationsRoutes.GET, method: "GET", request: async () => ({ path: "/locations" }) },
  {
    operationId: "createLocation",
    handler: locationsRoutes.POST,
    method: "POST",
    request: async () => ({
      path: "/locations",
      body: { id: randomUUID(), name: "Second", timeZone: "America/New_York", holdingPlaces: 4 },
    }),
  },
  {
    operationId: "updateLocation",
    handler: locationRoutes.PATCH,
    method: "PATCH",
    request: async () => ({ ...location(), body: { version: await versionOf("locations", salon.location), phone: "+17875550199" } }),
  },
  {
    operationId: "replaceDropOffWindows",
    handler: windowRoutes.PUT,
    method: "PUT",
    request: async () => ({
      path: `${location().path}/drop-off-windows`,
      params: location().params,
      body: {
        version: await versionOf("locations", salon.location),
        windows: [{ id: randomUUID(), opensAt: "08:00", closesAt: "09:30" }],
      },
    }),
  },
  {
    operationId: "replaceLocationHours",
    handler: hoursRoutes.PUT,
    method: "PUT",
    request: async () => ({
      path: `${location().path}/hours`,
      params: location().params,
      body: { version: await versionOf("locations", salon.location), hours: [{ weekday: 1, opensAt: "08:00", closesAt: "17:00" }] },
    }),
  },
  { operationId: "listMembers", handler: membersRoutes.GET, method: "GET", request: async () => ({ path: "/members" }) },
  { operationId: "inviteMember", handler: membersRoutes.POST, method: "POST", request: async () => ({ path: "/members", body: invitation() }) },
  {
    operationId: "sendInvitation",
    handler: invitationRoutes.POST,
    method: "POST",
    request: async () => {
      const added = invitation();
      expect((await invite(added)).status).toBe(201);
      return { path: `/members/${added.id}/invitation`, params: { memberId: added.id } };
    },
  },
  {
    operationId: "getMember",
    handler: memberRoutes.GET,
    method: "GET",
    // Their own entry, which every role may read. Reading a coworker is tested below.
    request: async (person) => {
      const memberId = person?.memberId ?? salon.groomer;
      return { path: `/members/${memberId}`, params: { memberId } };
    },
  },
  {
    operationId: "updateMember",
    handler: memberRoutes.PATCH,
    method: "PATCH",
    request: async () => ({ ...groomer(), body: { version: (await member(salon.groomer)).version, maxPetsPerDay: 4 } }),
  },
  {
    operationId: "removeMember",
    handler: removeRoutes.POST,
    method: "POST",
    request: async () => {
      const added = invitation();
      expect((await invite(added)).status).toBe(201);
      return { path: `/members/${added.id}/remove`, params: { memberId: added.id } };
    },
  },
  {
    operationId: "replaceMemberShifts",
    handler: shiftsRoutes.PUT,
    method: "PUT",
    request: async () => ({
      path: `${groomer().path}/shifts`,
      params: groomer().params,
      body: {
        version: await versionOf("memberships", salon.groomer),
        shifts: [{ id: randomUUID(), locationId: salon.location, weekday: 2, startsAt: "09:00", endsAt: "15:00" }],
      },
    }),
  },
  {
    operationId: "replaceMemberServices",
    handler: servicesRoutes.PUT,
    method: "PUT",
    request: async () => ({
      path: `${groomer().path}/services`,
      params: groomer().params,
      body: { version: await versionOf("memberships", salon.groomer), serviceIds: [salon.bath] },
    }),
  },
  {
    operationId: "listTimeOff",
    handler: timeOffRoutes.GET,
    method: "GET",
    request: async () => ({ path: "/time-off?from=2027-04-01&to=2027-04-30" }),
  },
  {
    operationId: "createTimeOff",
    handler: timeOffRoutes.POST,
    method: "POST",
    request: async () => ({
      path: "/time-off",
      body: { id: randomUUID(), memberId: salon.groomer, firstDay: "2027-05-03", lastDay: "2027-05-04" },
    }),
  },
  {
    operationId: "deleteTimeOff",
    handler: timeOffItemRoutes.DELETE,
    method: "DELETE",
    request: async () => {
      const id = randomUUID();
      await owner.query(
        "INSERT INTO time_off (business_id, id, membership_id, first_day, last_day) VALUES ($1, $2, $3, '2027-06-01', '2027-06-02')",
        [salon.business, id, salon.groomer],
      );
      return { path: `/time-off/${id}`, params: { timeOffId: id } };
    },
  },
  { operationId: "listAuditLog", handler: auditRoutes.GET, method: "GET", request: async () => ({ path: "/audit-log" }) },
];

describe("roles", () => {
  it("covers every salon and staff operation of the contract, and the audit log", () => {
    // Closing the salon is tried on a salon of its own, in `leaving.test.ts`.
    const expected = [...contract].filter(
      ([id, rule]) => (["business", "team"].includes(rule.tag) && id !== "closeSalon") || id === "listAuditLog",
    );
    expect(attempts.map((attempt) => attempt.operationId).sort()).toEqual(expected.map(([id]) => id).sort());
  });

  describeRoles(attempts, () => ({ business: salon.business, people, stranger, outsider }));

  it("reads roles from the database on every request", async () => {
    const person = await memberWith("front_desk", salon.business);
    const days = { id: randomUUID(), memberId: salon.groomer, firstDay: "2027-07-01", lastDay: "2027-07-01" };
    expect((await at(timeOffRoutes.POST, "POST", "/time-off", { token: person.token, body: days })).status).toBe(201);
    await owner.query("UPDATE memberships SET is_front_desk = false, is_groomer = true WHERE id = $1", [person.memberId]);
    await refusal(
      await at(timeOffRoutes.POST, "POST", "/time-off", { token: person.token, body: { ...days, id: randomUUID() } }),
      403,
      "forbidden",
    );
  });

  it("gives a person with two roles what either role may do", async () => {
    const person = await memberWith("groomer", salon.business);
    await owner.query("UPDATE memberships SET is_owner = true WHERE id = $1", [person.memberId]);
    expect((await at(auditRoutes.GET, "GET", "/audit-log", { token: person.token })).status).toBe(200);
  });

  it("treats an id that cannot exist as a salon the person is not in, and a record that is not there", async () => {
    await refusal(await call(salonRoutes.GET, "GET", "/businesses/nope", asOwner({ params: { businessId: "nope" } })), 403, "forbidden");
    await refusal(await at(memberRoutes.GET, "GET", "/members/nope", asOwner({ params: { memberId: "nope" } })), 404, "not_found");
  });
});

// ── Safe retries, the audit log and a suspended salon ───────────────────────

describe("every change", () => {
  it("needs an idempotency key", async () => {
    const body = await refusal(await invite(invitation(), { key: null }), 422, "validation_failed");
    expect(body.fields).toEqual([{ path: "Idempotency-Key", code: "required" }]);
  });

  it("runs once when the same request is sent again, and returns the first answer", async () => {
    const [key, body] = [randomUUID(), invitation()];
    const before = await auditCount("member");
    const first = await invite(body, { key });
    expect(first.status).toBe(201);
    const again = await invite(body, { key });
    expect([again.status, await again.json()]).toEqual([201, await first.json()]);
    expect(await auditCount("member")).toBe(before + 1);
  });

  it("runs once when the same request arrives twice at the same moment", async () => {
    const [key, body] = [randomUUID(), invitation()];
    const answers = await Promise.all([invite(body, { key }), invite(body, { key }), invite(body, { key })]);
    expect(answers.map((answer) => answer.status)).toEqual([201, 201, 201]);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM memberships WHERE id = $1", [body.id]);
    expect(rows[0].n).toBe(1);
  });

  it("refuses a key that was used for a different request, by another operation or by another person", async () => {
    const [key, body] = [randomUUID(), invitation()];
    expect((await invite(body, { key })).status).toBe(201);
    await refusal(await invite({ ...body, name: "Someone Else" }, { key }), 409, "idempotency_key_reused");
    await refusal(
      await at(timeOffRoutes.POST, "POST", "/time-off", asOwner({
        key,
        body: { id: randomUUID(), memberId: salon.groomer, firstDay: "2027-08-02", lastDay: "2027-08-02" },
      })),
      409,
      "idempotency_key_reused",
    );
    const second = await memberWith("owner", salon.business);
    await refusal(await invite(body, { key, token: second.token }), 409, "idempotency_key_reused");
  });

  it("answers every copy of one request the same, whatever the operation", async () => {
    const before = await currentBusiness();
    const [key, body] = [randomUUID(), { version: before.version, noShowLimit: (before.noShowLimit ?? 1) + 1 }];
    const edits = await Promise.all([1, 2, 3].map(() => at(salonRoutes.PATCH, "PATCH", "", asOwner({ key, body }))));
    expect(edits.map((answer) => answer.status)).toEqual([200, 200, 200]);
    expect((await currentBusiness()).version).toBe(before.version + 1);

    const id = randomUUID();
    await owner.query(
      "INSERT INTO time_off (business_id, id, membership_id, first_day, last_day) VALUES ($1, $2, $3, '2027-12-01', '2027-12-01')",
      [salon.business, id, salon.groomer],
    );
    const removeKey = randomUUID();
    const removals = await Promise.all(
      [1, 2, 3].map(() =>
        at(timeOffItemRoutes.DELETE, "DELETE", `/time-off/${id}`, asOwner({ key: removeKey, params: { timeOffId: id } })),
      ),
    );
    expect(removals.map((answer) => answer.status)).toEqual([204, 204, 204]);
  });

  it("answers a repeated request from its record even when it cost the sender their role", async () => {
    const person = await memberWith("owner", salon.business);
    const key = randomUUID();
    const stepDown = () =>
      at(memberRoutes.PATCH, "PATCH", `/members/${person.memberId}`, {
        token: person.token,
        key,
        params: { memberId: person.memberId },
        body: { version: 1, isOwner: false, isGroomer: true },
      });
    const first = await stepDown();
    expect(first.status).toBe(200);
    const again = await stepDown();
    expect([again.status, await again.json()]).toEqual([200, await first.json()]);
    // Anything new is refused: they are a groomer now.
    await refusal(
      await at(memberRoutes.PATCH, "PATCH", `/members/${person.memberId}`, {
        token: person.token,
        params: { memberId: person.memberId },
        body: { version: 2, isOwner: true },
      }),
      403,
      "forbidden",
    );
  });

  it("keeps the first of three people who save the same member at the same moment, and tells the others", async () => {
    const added = invitation();
    await invite(added);
    const target = { params: { memberId: added.id } };
    for (let round = 0; round < 4; round++) {
      const { version } = await member(added.id);
      const answers = await Promise.all([
        at(memberRoutes.PATCH, "PATCH", `/members/${added.id}`, asOwner({ ...target, body: { version, maxPetsPerDay: round + 2 } })),
        at(shiftsRoutes.PUT, "PUT", `/members/${added.id}/shifts`, asOwner({
          ...target,
          body: { version, shifts: [{ id: randomUUID(), locationId: salon.location, weekday: round, startsAt: "09:00", endsAt: "17:00" }] },
        })),
        at(servicesRoutes.PUT, "PUT", `/members/${added.id}/services`, asOwner({ ...target, body: { version, serviceIds: [salon.bath] } })),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409, 409]);
      for (const answer of answers) if (answer.status === 409) await refusal(answer, 409, "version_conflict");
      expect((await member(added.id)).version).toBe(version + 1);
    }
  });

  it("treats an id in capital letters as the same id, as the iPhone app sends them", async () => {
    const added = invitation();
    await invite({ ...added, id: added.id.toUpperCase() });
    const upper = added.id.toUpperCase();
    const shift = { id: randomUUID().toUpperCase(), locationId: salon.location.toUpperCase(), weekday: 4, startsAt: "09:00", endsAt: "17:00" };
    const shifts = await at(shiftsRoutes.PUT, "PUT", `/members/${upper}/shifts`, asOwner({ params: { memberId: upper }, body: { version: 1, shifts: [shift] } }));
    expect(memberSchema.parse(await shifts.json()).shifts).toEqual([
      { ...shift, id: shift.id.toLowerCase(), locationId: salon.location },
    ]);
    const twice = await refusal(
      await at(shiftsRoutes.PUT, "PUT", `/members/${upper}/shifts`, asOwner({
        params: { memberId: upper },
        body: { version: 2, shifts: [shift, { ...shift, id: shift.id.toLowerCase() }] },
      })),
      422,
      "validation_failed",
    );
    expect(twice.fields).toEqual([{ path: "shifts.1.id", code: "taken" }]);
    const services = await at(servicesRoutes.PUT, "PUT", `/members/${upper}/services`, asOwner({
      params: { memberId: upper },
      body: { version: 2, serviceIds: [salon.bath.toUpperCase()] },
    }));
    expect(memberSchema.parse(await services.json()).serviceIds).toEqual([salon.bath]);
    const key = randomUUID();
    const body = invitation();
    const first = await invite(body, { key: key.toUpperCase() });
    const again = await invite(body, { key });
    expect([again.status, await again.json()]).toEqual([201, await first.json()]);
  });

  it("refuses what the database could not store, instead of failing", async () => {
    const field = async (response: Response, path: string) => {
      const body = await refusal(response, 422, "validation_failed");
      expect(body.fields?.map((entry) => entry.path)).toEqual([path]);
    };
    await field(await invite(invitation({ maxPetsPerDay: 40000 })), "maxPetsPerDay");
    await field(await invite(invitation({ name: "Ana\ud800" })), "name");
    const { version } = await currentBusiness();
    await field(await at(salonRoutes.PATCH, "PATCH", "", asOwner({ body: { version, noShowLimit: 40000 } })), "noShowLimit");
    await field(
      await at(timeOffRoutes.POST, "POST", "/time-off", asOwner({
        body: { id: randomUUID(), memberId: salon.groomer, firstDay: "0000-01-01", lastDay: "2027-01-01" },
      })),
      "firstDay",
    );
    await field(await at(timeOffRoutes.GET, "GET", "/time-off?from=0000-01-01&to=2027-01-01", asOwner()), "from");
    for (const zone of ["+05:00", "-0330", "EST5EDT", "Etc/GMT+5", "GMT", "America/Nowhere", "america/new_york"]) {
      await field(
        await at(locationsRoutes.POST, "POST", "/locations", asOwner({
          body: { id: randomUUID(), name: "Odd zone", timeZone: zone, holdingPlaces: 2 },
        })),
        "timeZone",
      );
    }
    const cursor = Buffer.from(JSON.stringify(["2027-13-45T99:99:99.000000Z", randomUUID()])).toString("base64url");
    await field(await at(auditRoutes.GET, "GET", `/audit-log?cursor=${cursor}`, asOwner()), "cursor");
    const unreal = "11111111-1111-1111-1111-111111111111";
    await refusal(await call(salonRoutes.GET, "GET", `/businesses/${unreal}`, asOwner({ params: { businessId: unreal } })), 403, "forbidden");
  });

  it("does not store an answer for a refused request, so a corrected one can use the key", async () => {
    const [key, body] = [randomUUID(), invitation({ isGroomer: false })];
    await refusal(await invite(body, { key }), 422, "validation_failed");
    expect((await invite({ ...body, isGroomer: true }, { key })).status).toBe(201);
  });

  it("leaves nothing behind when it is refused halfway", async () => {
    const before = await auditCount();
    const windows = [
      { id: randomUUID(), opensAt: "08:00", closesAt: "09:00" },
      { id: randomUUID(), opensAt: "10:00", closesAt: "09:00" },
    ];
    await refusal(
      await at(windowRoutes.PUT, "PUT", `/locations/${salon.location}/drop-off-windows`, asOwner({
        params: { locationId: salon.location },
        body: { version: await versionOf("locations", salon.location), windows },
      })),
      422,
      "validation_failed",
    );
    expect(await auditCount()).toBe(before);
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM drop_off_windows WHERE id = $1", [windows[0]!.id]);
    expect(rows[0].n).toBe(0);
  });

  it("is refused while the subscription is suspended, and reading still works", async () => {
    const suspended = await seedSalon("suspended", "en");
    const person = await memberWith("owner", suspended.business);
    await owner.query("UPDATE businesses SET status = 'suspended' WHERE id = $1", [suspended.business]);
    const options = { token: person.token, business: suspended.business };
    expect((await at(salonRoutes.GET, "GET", "", options)).status).toBe(200);
    expect((await at(membersRoutes.GET, "GET", "/members", options)).status).toBe(200);
    await refusal(await at(membersRoutes.POST, "POST", "/members", { ...options, body: invitation() }), 403, "subscription_suspended");
  });
});

describe("listAuditLog", () => {
  it("says who changed what, newest first", async () => {
    const added = invitation({ isFrontDesk: true });
    await invite(added);
    const page = auditEntryPageSchema.parse(await (await at(auditRoutes.GET, "GET", "/audit-log?limit=1", asOwner())).json());
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      actorId: people.owner.memberId,
      action: "invited",
      entity: "member",
      entityId: added.id,
      changes: { isOwner: false, isFrontDesk: true, isGroomer: true },
    });
    expect(page.nextCursor).not.toBeNull();
  });

  it("walks every entry once, page by page", async () => {
    const total = await auditCount();
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const path: string = `/audit-log?limit=7${cursor ? `&cursor=${cursor}` : ""}`;
      const page = auditEntryPageSchema.parse(await (await at(auditRoutes.GET, "GET", path, asOwner())).json());
      seen.push(...page.items.map((entry) => entry.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });

  it("filters by what was changed, and refuses a cursor it did not issue", async () => {
    const path = `/audit-log?entity=service&entityId=${salon.bath}`;
    const page = auditEntryPageSchema.parse(await (await at(auditRoutes.GET, "GET", path, asOwner())).json());
    expect(page.items.map((entry) => entry.action)).toEqual(["service.price_changed"]);
    const body = await refusal(await at(auditRoutes.GET, "GET", "/audit-log?cursor=abc", asOwner()), 422, "validation_failed");
    expect(body.fields).toEqual([{ path: "cursor", code: "invalid" }]);
  });

  it("shows nothing of another salon", async () => {
    const page = auditEntryPageSchema.parse(
      await (await at(auditRoutes.GET, "GET", "/audit-log?limit=100", { token: outsider.token, business: other.business })).json(),
    );
    const { rows } = await owner.query("SELECT id FROM audit_log WHERE business_id = $1", [salon.business]);
    const theirs = new Set(rows.map((row) => row.id));
    expect(page.items.some((entry) => theirs.has(entry.id))).toBe(false);
  });
});

// ── The salon and its locations ─────────────────────────────────────────────

describe("the salon", () => {
  it("changes its settings and records what changed", async () => {
    const before = await currentBusiness();
    const response = await at(salonRoutes.PATCH, "PATCH", "", asOwner({
      body: { version: before.version, name: "Peluquería Coquí", tipsGoToGroomer: !before.tipsGoToGroomer },
    }));
    expect(response.status).toBe(200);
    const after = businessSchema.parse(await response.json());
    expect(after).toMatchObject({ name: "Peluquería Coquí", tipsGoToGroomer: !before.tipsGoToGroomer, version: before.version + 1 });
    const { rows } = await owner.query(
      "SELECT changes FROM audit_log WHERE business_id = $1 AND entity = 'business' ORDER BY occurred_at DESC LIMIT 1",
      [salon.business],
    );
    expect(rows[0].changes).toEqual({
      name: { from: before.name, to: "Peluquería Coquí" },
      tipsGoToGroomer: { from: before.tipsGoToGroomer, to: !before.tipsGoToGroomer },
    });
  });

  it("refuses an edit made from an older version", async () => {
    const before = await currentBusiness();
    await at(salonRoutes.PATCH, "PATCH", "", asOwner({ body: { version: before.version, noShowLimit: 2 } }));
    await refusal(
      await at(salonRoutes.PATCH, "PATCH", "", asOwner({ body: { version: before.version, noShowLimit: 5 } })),
      409,
      "version_conflict",
    );
    expect((await currentBusiness()).noShowLimit).toBe(2);
  });

  it("must keep drop-off windows or exact times", async () => {
    const { version } = await currentBusiness();
    const body = await refusal(
      await at(salonRoutes.PATCH, "PATCH", "", asOwner({ body: { version, offersDropOffWindows: false, offersExactTimes: false } })),
      422,
      "validation_failed",
    );
    expect(body.fields?.map((field) => field.path)).toEqual(["offersDropOffWindows", "offersExactTimes"]);
  });

  it("changes nothing and records nothing when the values are the ones it has", async () => {
    const before = await currentBusiness();
    const count = await auditCount("business");
    const response = await at(salonRoutes.PATCH, "PATCH", "", asOwner({ body: { version: before.version, name: before.name } }));
    expect(businessSchema.parse(await response.json()).version).toBe(before.version);
    expect(await auditCount("business")).toBe(count);
  });
});

describe("locations", () => {
  const create = (body: Record<string, unknown>) => at(locationsRoutes.POST, "POST", "/locations", asOwner({ body }));
  const fresh = async () => {
    const body = { id: randomUUID(), name: "Condado", timeZone: "America/Puerto_Rico", holdingPlaces: 3 };
    const response = await create(body);
    expect(response.status).toBe(201);
    return locationSchema.parse(await response.json());
  };
  const edit = (id: string, body: Record<string, unknown>) =>
    at(locationRoutes.PATCH, "PATCH", `/locations/${id}`, asOwner({ params: { locationId: id }, body }));

  const putWindows = async (id: string, windows: unknown[], version?: number) =>
    at(windowRoutes.PUT, "PUT", `/locations/${id}/drop-off-windows`, asOwner({
      params: { locationId: id },
      body: { version: version ?? (await versionOf("locations", id)), windows },
    }));
  const putHours = async (id: string, hours: unknown[], version?: number) =>
    at(hoursRoutes.PUT, "PUT", `/locations/${id}/hours`, asOwner({
      params: { locationId: id },
      body: { version: version ?? (await versionOf("locations", id)), hours },
    }));

  it("adds a location, and lists it with its windows and hours", async () => {
    const added = await fresh();
    expect(added).toMatchObject({ name: "Condado", archivedAt: null, version: 1, dropOffWindows: [], hours: [] });
    const list = locationListSchema.parse(await (await at(locationsRoutes.GET, "GET", "/locations", asOwner())).json());
    expect(list.items.map((item) => item.id)).toContain(added.id);
    const main = list.items.find((item) => item.id === salon.location)!;
    expect(main.hours.every((day) => /^\d\d:\d\d$/.test(day.opensAt))).toBe(true);
  });

  it.each([
    ["America/Indiana/Indianapolis", "America/Indianapolis"],
    ["America/Kentucky/Louisville", "America/Louisville"],
  ])("takes %s under each name a device gives it", async (now, earlier) => {
    for (const name of [now, earlier]) {
      const response = await create({ id: randomUUID(), name: "Mainland", timeZone: name, holdingPlaces: 3 });
      expect(response.status).toBe(201);
      const made = locationSchema.parse(await response.json());
      // Whichever name the database keeps, it is the same place and the database can count with it.
      expect([now, earlier]).toContain(made.timeZone);
      const moved = await edit(made.id, { version: made.version, timeZone: earlier });
      expect(moved.status).toBe(200);
      const { rows } = await owner.query("select to_char(timestamptz '2027-01-15 15:00Z' at time zone time_zone, 'HH24:MI') as at from locations where id = $1", [made.id]);
      expect(rows[0]!.at).toBe("10:00");
    }
  });

  it("refuses an id that is already a location, and a time zone that does not exist", async () => {
    const taken = await refusal(
      await create({ id: salon.location, name: "Again", timeZone: "America/Puerto_Rico", holdingPlaces: 2 }),
      422,
      "validation_failed",
    );
    expect(taken.fields).toEqual([{ path: "id", code: "taken" }]);
    const zone = await refusal(
      await create({ id: randomUUID(), name: "Nowhere", timeZone: "Mars/Olympus", holdingPlaces: 2 }),
      422,
      "validation_failed",
    );
    expect(zone.fields).toEqual([{ path: "timeZone", code: "invalid" }]);
  });

  it("archives a location and brings it back", async () => {
    const added = await fresh();
    const archived = locationSchema.parse(await (await edit(added.id, { version: 1, archived: true })).json());
    expect(archived.archivedAt).not.toBeNull();
    const back = locationSchema.parse(await (await edit(added.id, { version: archived.version, archived: false, address: null })).json());
    expect(back).toMatchObject({ archivedAt: null, version: archived.version + 1 });
    await refusal(await edit(added.id, { version: 1, name: "Stale" }), 409, "version_conflict");
  });

  it("replaces the drop-off windows with the list it is sent", async () => {
    const added = await fresh();
    await putHours(added.id, [{ weekday: 1, opensAt: "07:00", closesAt: "18:00" }]);
    const put = (windows: unknown[]) => putWindows(added.id, windows);
    const [early, late] = [
      { id: randomUUID(), opensAt: "07:30", closesAt: "09:00" },
      { id: randomUUID(), opensAt: "12:00", closesAt: "13:00" },
    ];
    expect(locationSchema.parse(await (await put([late, early])).json()).dropOffWindows).toEqual([early, late]);
    expect(locationSchema.parse(await (await put([late])).json()).dropOffWindows).toEqual([late]);

    const { rows } = await owner.query("SELECT id FROM drop_off_windows WHERE location_id = $1", [salon.location]);
    const stolen = await refusal(await put([{ id: rows[0].id, opensAt: "08:00", closesAt: "09:00" }]), 422, "validation_failed");
    expect(stolen.fields).toEqual([{ path: "windows.0.id", code: "taken" }]);
    const backwards = await refusal(await put([{ id: randomUUID(), opensAt: "10:00", closesAt: "10:00" }]), 422, "validation_failed");
    expect(backwards.fields).toEqual([{ path: "windows.0.closesAt", code: "invalid" }]);
  });

  it("replaces the weekly hours, one entry for each weekday at most", async () => {
    const added = await fresh();
    const put = (hours: unknown[]) => putHours(added.id, hours);
    const week = [
      { weekday: 5, opensAt: "09:00", closesAt: "18:00" },
      { weekday: 2, opensAt: "08:00", closesAt: "17:00" },
    ];
    expect(locationSchema.parse(await (await put(week)).json()).hours).toEqual([week[1], week[0]]);
    expect(locationSchema.parse(await (await put([])).json()).hours).toEqual([]);
    const twice = await refusal(await put([week[0], week[0]]), 422, "validation_failed");
    expect(twice.fields).toEqual([{ path: "hours.1.weekday", code: "taken" }]);
  });

  it("refuses hours and windows saved over somebody else's change", async () => {
    const added = await fresh();
    const monday = [{ weekday: 1, opensAt: "08:00", closesAt: "17:00" }];
    const first = locationSchema.parse(await (await putHours(added.id, monday, added.version)).json());
    expect(first.version).toBe(added.version + 1);
    await refusal(await putHours(added.id, [], added.version), 409, "version_conflict");
    await refusal(await putWindows(added.id, [], added.version), 409, "version_conflict");
    const window = { id: randomUUID(), opensAt: "08:00", closesAt: "10:00" };
    const second = locationSchema.parse(await (await putWindows(added.id, [window], first.version)).json());
    expect(second).toMatchObject({ version: first.version + 1, hours: monday, dropOffWindows: [window] });
    await refusal(await edit(added.id, { version: first.version, name: "Stale" }), 409, "version_conflict");
  });

  it("refuses a window that fits inside no day's hours, and names it", async () => {
    const added = await fresh();
    const window = (opensAt: string, closesAt: string) => ({ id: randomUUID(), opensAt, closesAt });
    const outside = async (windows: unknown[], index: number) => {
      const answer = await refusal(await putWindows(added.id, windows), 422, "validation_failed");
      expect(answer.fields).toEqual([{ path: `windows.${index}`, code: "outside_hours" }]);
    };
    // Without hours the location is always closed.
    await outside([window("08:00", "10:00")], 0);
    await putHours(added.id, [
      { weekday: 1, opensAt: "08:00", closesAt: "17:00" },
      { weekday: 6, opensAt: "09:00", closesAt: "13:00" },
    ]);
    await outside([window("08:00", "10:00"), window("16:00", "18:00")], 1);
    await outside([window("07:30", "09:00")], 0);
    // From opening to closing, and one that fits Monday and not Saturday.
    const fine = [window("08:00", "17:00"), window("14:00", "16:00")];
    expect((await putWindows(added.id, fine)).status).toBe(200);
    // Shorter hours are taken, and the windows wait for the owner instead of being deleted.
    const shorter = locationSchema.parse(await (await putHours(added.id, [{ weekday: 6, opensAt: "09:00", closesAt: "13:00" }])).json());
    expect(shorter.dropOffWindows).toEqual(fine);
  });

  it("does not find a location of another salon", async () => {
    await refusal(await edit(other.location, { version: 1, name: "Mine now" }), 404, "not_found");
    const { rows } = await owner.query("SELECT name FROM locations WHERE id = $1", [other.location]);
    expect(rows[0].name).toBe("Main");
  });
});

// ── Staff ───────────────────────────────────────────────────────────────────

describe("staff", () => {
  const edit = (id: string, body: Record<string, unknown>, options: Options = {}) =>
    at(memberRoutes.PATCH, "PATCH", `/members/${id}`, asOwner({ params: { memberId: id }, body, ...options }));
  const remove = (id: string, options: Options = {}) =>
    at(removeRoutes.POST, "POST", `/members/${id}/remove`, asOwner({ params: { memberId: id }, ...options }));

  it("invites a person, who joins when they accept after signing in with that email", async () => {
    const body = invitation({ commissionBps: 4500, maxPetsPerDay: 5 });
    const response = await invite({ ...body, email: body.email.toUpperCase() });
    expect(response.status).toBe(201);
    expect(memberSchema.parse(await response.json())).toMatchObject({
      id: body.id,
      email: body.email,
      status: "invited",
      commissionBps: 4500,
      maxPetsPerDay: 5,
      maxPetsAtOnce: null,
      acceptedAt: null,
      shifts: [],
      serviceIds: [],
    });

    expect((await call(requestCode, "POST", "/auth/codes", { body: { email: body.email } })).status).toBe(202);
    const session = await call(signIn, "POST", "/auth/sessions", { body: { email: body.email, code: sent.at(-1)!.code } });
    const { token, me } = signedInSchema.parse(await session.json());
    expect(me.memberships).toEqual([]);
    expect(me.invitations).toEqual([
      expect.objectContaining({
        businessId: salon.business,
        memberId: body.id,
        isGroomer: true,
        invitedBy: { name: "Test owner", email: people.owner.email },
      }),
    ]);
    await refusal(await at(salonRoutes.GET, "GET", "", { token }), 403, "forbidden");
    const accepted = await call(acceptInvitation, "POST", `/me/invitations/${salon.business}/accept`, {
      token,
      key: null,
      params: { businessId: salon.business },
    });
    expect(meSchema.parse(await accepted.json()).memberships.map((membership) => membership.memberId)).toEqual([body.id]);
    expect((await at(salonRoutes.GET, "GET", "", { token })).status).toBe(200);
    expect((await member(body.id)).status).toBe("active");
  });

  it("refuses an email already on the team, an id already used and a person with no role", async () => {
    const first = invitation();
    await invite(first);
    const email = await refusal(await invite(invitation({ email: first.email.toUpperCase() })), 422, "validation_failed");
    expect(email.fields).toEqual([{ path: "email", code: "taken" }]);
    const id = await refusal(await invite(invitation({ id: first.id })), 422, "validation_failed");
    expect(id.fields).toEqual([{ path: "id", code: "taken" }]);
    const roles = await refusal(await invite(invitation({ isGroomer: false })), 422, "validation_failed");
    expect(roles.fields).toEqual([{ path: "roles", code: "required" }]);
  });

  it("shows an owner and front desk everyone in full, and a groomer only names and roles of the others", async () => {
    const list = async (token: string) =>
      memberListSchema.parse(await (await at(membersRoutes.GET, "GET", "/members", { token })).json()).items;
    for (const role of ["owner", "front_desk"] as const) {
      expect((await list(people[role].token)).every((item) => "email" in item)).toBe(true);
    }
    const seen = await list(people.groomer.token);
    const full = seen.filter((item) => "email" in item);
    expect(full.map((item) => item.id)).toEqual([people.groomer.memberId]);
    const coworker = seen.find((item) => item.id === salon.owner)!;
    expect(Object.keys(coworker).sort()).toEqual(["id", "isFrontDesk", "isGroomer", "isOwner", "name", "status"]);
  });

  it("lets a groomer read their own entry and no one else's", async () => {
    const read = (id: string) =>
      at(memberRoutes.GET, "GET", `/members/${id}`, { token: people.groomer.token, params: { memberId: id } });
    expect((await read(people.groomer.memberId)).status).toBe(200);
    await refusal(await read(salon.owner), 403, "forbidden");
    expect(memberSchema.parse(await (await at(memberRoutes.GET, "GET", `/members/${salon.owner}`, {
      token: people.front_desk.token,
      params: { memberId: salon.owner },
    })).json()).commissionBps).toBe(5000);
  });

  it("changes roles, limits and commission, and records each field", async () => {
    const added = invitation();
    await invite(added);
    const response = await edit(added.id, { version: 1, isFrontDesk: true, commissionBps: 3500, maxPetsAtOnce: 2 });
    expect(memberSchema.parse(await response.json())).toMatchObject({
      isFrontDesk: true,
      isGroomer: true,
      commissionBps: 3500,
      maxPetsAtOnce: 2,
      version: 2,
    });
    const { rows } = await owner.query(
      "SELECT changes FROM audit_log WHERE entity_id = $1 AND action = 'updated'",
      [added.id],
    );
    expect(rows[0].changes).toEqual({
      isFrontDesk: { from: false, to: true },
      commissionBps: { from: null, to: 3500 },
      maxPetsAtOnce: { from: null, to: 2 },
    });
    await refusal(await edit(added.id, { version: 1, name: "Stale" }), 409, "version_conflict");
    const none = await refusal(await edit(added.id, { version: 2, isFrontDesk: false, isGroomer: false }), 422, "validation_failed");
    expect(none.fields).toEqual([{ path: "roles", code: "required" }]);
  });

  it("keeps at least one active owner", async () => {
    const lone = await seedSalon("lone", "en");
    const person = await memberWith("owner", lone.business);
    const scope = { token: person.token, business: lone.business };
    // The seeded owner goes first, which leaves this person as the only one.
    await owner.query("UPDATE appointments SET groomer_id = $1 WHERE business_id = $2", [lone.groomer, lone.business]);
    expect((await remove(lone.owner, scope)).status).toBe(200);
    await owner.query("UPDATE memberships SET is_owner = true WHERE id = $1", [lone.groomer]);

    const { rows } = await owner.query("SELECT version FROM memberships WHERE id = $1", [person.memberId]);
    const demoted = await refusal(
      await edit(person.memberId, { version: rows[0].version, isOwner: false, isGroomer: true }, scope),
      422,
      "validation_failed",
    );
    expect(demoted.fields).toEqual([{ path: "isOwner", code: "last_owner" }]);
    const gone = await refusal(await remove(person.memberId, scope), 422, "validation_failed");
    expect(gone.fields).toEqual([{ path: "memberId", code: "last_owner" }]);
    // An invited owner has not joined yet, so they do not count.
  });

  it("asks who it is before the owner role is given, taken or removed, and for nothing else in the team", async () => {
    const place = await seedSalon("roles", "en");
    const person = await memberWith("owner", place.business);
    const scope = { token: person.token, business: place.business };
    const invited = invitation({ isOwner: true, email: `${randomUUID()}@invited.example` });
    const send = (id: string) => at(invitationRoutes.POST, "POST", `/members/${id}/invitation`, { ...scope, params: { memberId: id } });
    const ownerChanges = [
      () => invite(invited, scope),
      () => edit(place.groomer, { version: 1, isOwner: true }, scope),
      () => edit(place.owner, { version: 1, isOwner: false, isGroomer: true }, scope),
      () => remove(place.owner, scope),
    ];
    await unconfirm(owner, person.token);
    const list = async () => (await owner.query("SELECT * FROM memberships WHERE business_id = $1 ORDER BY id", [place.business])).rows;
    const was = await list();
    for (const change of ownerChanges) await refusal(await change(), 403, "identity_required");
    expect(await list()).toEqual(was);

    const plain = invitation();
    expect((await invite(plain, scope)).status).toBe(201);
    expect((await send(plain.id)).status).toBe(200);
    expect((await edit(plain.id, { version: await versionOf("memberships", plain.id), isFrontDesk: true }, scope)).status).toBe(200);
    // An owner's name or limits are not their role.
    expect((await edit(place.owner, { version: 1, name: "Another name", isOwner: true }, scope)).status).toBe(200);
    expect((await remove(plain.id, scope)).status).toBe(200);

    await owner.query('UPDATE sign_in.session SET "confirmedAt" = now() WHERE token = $1', [person.token]);
    expect((await invite(invited, scope)).status).toBe(201);
    await unconfirm(owner, person.token);
    await refusal(await send(invited.id), 403, "identity_required");
    await refusal(await remove(invited.id, scope), 403, "identity_required");
  });

  it("lets only one of two owners step down when both try at once", async () => {
    const pair = await seedSalon("pair", "en");
    const [first, second] = [await memberWith("owner", pair.business), await memberWith("owner", pair.business)];
    await owner.query("UPDATE memberships SET is_owner = false WHERE id = $1", [pair.owner]);
    const stepDown = (person: Person) =>
      edit(person.memberId, { version: 1, isOwner: false, isGroomer: true }, { token: person.token, business: pair.business });
    const answers = await Promise.all([stepDown(first), stepDown(second)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 422]);
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM memberships WHERE business_id = $1 AND is_owner AND status = 'active'",
      [pair.business],
    );
    expect(rows[0].n).toBe(1);
  });

  it("refuses to remove someone who still has open appointments, and says how many", async () => {
    await owner.query("UPDATE appointments SET service_date = (now() + interval '30 days')::date WHERE id = $1", [salon.appointment]);
    const { rows } = await owner.query("SELECT service_date::text AS day FROM appointments WHERE id = $1", [salon.appointment]);
    const body = await refusal(await remove(salon.owner), 409, "member_has_appointments");
    expect(body.data).toEqual({ openAppointments: 1, nextServiceDate: rows[0].day });
    expect((await member(salon.owner)).status).toBe("active");
  });

  it("removes a person, who loses the salon at once and stays in the list", async () => {
    const person = await memberWith("front_desk", salon.business);
    expect((await at(salonRoutes.GET, "GET", "", { token: person.token })).status).toBe(200);
    const response = await remove(person.memberId);
    const removed = memberSchema.parse(await response.json());
    expect(removed.status).toBe("removed");
    expect(removed.removedAt).not.toBeNull();

    await refusal(await at(salonRoutes.GET, "GET", "", { token: person.token }), 403, "forbidden");
    const mine = meSchema.parse(await (await call(getMe, "GET", "/me", { token: person.token })).json());
    expect(mine.memberships).toEqual([]);
    const list = memberListSchema.parse(await (await at(membersRoutes.GET, "GET", "/members", asOwner())).json());
    expect(list.items.find((item) => item.id === person.memberId)?.status).toBe("removed");

    // Removing again changes nothing, and a removed person cannot be edited.
    expect((await remove(person.memberId)).status).toBe(200);
    const edited = await refusal(await edit(person.memberId, { version: removed.version, name: "Back" }), 422, "validation_failed");
    expect(edited.fields).toEqual([{ path: "memberId", code: "removed" }]);
  });

  it("lets a removed person be invited again with the same email", async () => {
    const first = invitation();
    await invite(first);
    await remove(first.id);
    expect((await invite(invitation({ email: first.email }))).status).toBe(201);
  });

  it("replaces a person's weekly shifts", async () => {
    const added = invitation();
    await invite(added);
    const put = async (shifts: unknown[], version?: number) =>
      at(shiftsRoutes.PUT, "PUT", `/members/${added.id}/shifts`, asOwner({
        params: { memberId: added.id },
        body: { version: version ?? (await versionOf("memberships", added.id)), shifts },
      }));
    const shift = (extra: Record<string, unknown> = {}) => ({
      id: randomUUID(),
      locationId: salon.location,
      weekday: 3,
      startsAt: "08:00",
      endsAt: "16:00",
      ...extra,
    });
    const [wednesday, monday] = [shift(), shift({ weekday: 1 })];
    expect(memberSchema.parse(await (await put([wednesday, monday])).json()).shifts).toEqual([monday, wednesday]);
    expect(memberSchema.parse(await (await put([monday])).json()).shifts).toEqual([monday]);

    const elsewhere = await refusal(await put([shift({ locationId: other.location })]), 422, "validation_failed");
    expect(elsewhere.fields).toEqual([{ path: "shifts.0.locationId", code: "invalid" }]);
    const { rows } = await owner.query("SELECT id FROM staff_shifts WHERE membership_id = $1", [salon.owner]);
    const stolen = await refusal(await put([shift({ id: rows[0].id })]), 422, "validation_failed");
    expect(stolen.fields).toEqual([{ path: "shifts.0.id", code: "taken" }]);
    const backwards = await refusal(await put([shift({ endsAt: "07:00" })]), 422, "validation_failed");
    expect(backwards.fields).toEqual([{ path: "shifts.0.endsAt", code: "invalid" }]);
    await refusal(await put([], 1), 409, "version_conflict");
    expect((await member(added.id)).shifts).toEqual([monday]);
  });

  it("sets which services a person performs, from this salon's services only", async () => {
    const added = invitation();
    await invite(added);
    const put = async (serviceIds: string[], version?: number) =>
      at(servicesRoutes.PUT, "PUT", `/members/${added.id}/services`, asOwner({
        params: { memberId: added.id },
        body: { version: version ?? (await versionOf("memberships", added.id)), serviceIds },
      }));
    const both = memberSchema.parse(await (await put([salon.nails, salon.bath, salon.bath])).json()).serviceIds;
    expect(both.sort()).toEqual([salon.bath, salon.nails].sort());
    expect(memberSchema.parse(await (await put([])).json()).serviceIds).toEqual([]);
    const foreign = await refusal(await put([salon.bath, other.bath]), 422, "validation_failed");
    expect(foreign.fields).toEqual([{ path: "serviceIds.1", code: "invalid" }]);
    await refusal(await put([salon.bath], 1), 409, "version_conflict");
  });
});

describe("emailing an invitation", () => {
  const send = (id: string, options: Options = {}) =>
    at(invitationRoutes.POST, "POST", `/members/${id}/invitation`, asOwner({ params: { memberId: id }, ...options }));
  const invited = async (extra: Record<string, unknown> = {}) => {
    const body = invitation(extra);
    expect((await invite(body)).status).toBe(201);
    return body;
  };
  beforeEach(async () => {
    mail.length = 0;
    mailAnswers = 200;
    await owner.query("TRUNCATE sign_in.throttle");
  });

  it("writes in both languages to someone new, with the salon, the owner and where to answer", async () => {
    const body = await invited();
    expect(mail).toEqual([]);
    expect((await member(body.id)).invitationSentAt).toBeNull();
    const sentTo = memberSchema.parse(await (await send(body.id)).json());
    expect(sentTo.invitationSentAt).not.toBeNull();
    expect(mail).toHaveLength(1);
    const { name } = await currentBusiness();
    expect(mail[0]).toMatchObject({
      from: "PomBop <local@example.test>",
      to: body.email,
      subject: `${name} invited you to PomBop / le invitó a PomBop`,
    });
    for (const text of [mail[0]!.text, mail[0]!.html]) {
      expect(text).toContain(`Test owner invited you to work at ${name}`);
      expect(text).toContain(`Test owner le invitó a trabajar en ${name}`);
      expect(text).toContain(people.owner.email);
      expect(text).toContain("https://app.example.test");
    }
  });

  it("writes in the language the person already uses, and only in that one", async () => {
    const known = await signedInPerson();
    await owner.query("UPDATE users SET language = 'es' WHERE id = $1", [known.userId]);
    const body = await invited({ email: known.email.toUpperCase() });
    expect((await send(body.id)).status).toBe(200);
    expect(mail[0]!.subject).toBe(`${(await currentBusiness()).name} le invitó a PomBop`);
    expect(mail[0]!.text).not.toContain("invited you");
  });

  it("keeps the invitation when the email fails, and sends it on the next try", async () => {
    const body = await invited();
    mailAnswers = 500;
    const key = randomUUID();
    await refusal(await send(body.id, { key }), 503, "service_unavailable");
    expect(await member(body.id)).toMatchObject({ status: "invited", invitationSentAt: null });
    mailAnswers = 200;
    expect((await send(body.id, { key })).status).toBe(200);
    // The same request again is answered from its record. A new one sends again.
    expect((await send(body.id, { key })).status).toBe(200);
    expect(mail).toHaveLength(1);
    expect((await send(body.id)).status).toBe(200);
    expect(mail).toHaveLength(2);
  });

  it("writes to one email three times an hour at most", async () => {
    const body = await invited();
    for (let sends = 0; sends < 3; sends++) expect((await send(body.id)).status).toBe(200);
    const refused = await send(body.id);
    await refusal(refused, 429, "rate_limited");
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(3500);
    expect(mail).toHaveLength(3);
  });

  it("sends nothing to someone who joined, was removed or belongs to another salon", async () => {
    const joined = await refusal(await send(people.groomer.memberId), 422, "validation_failed");
    expect(joined.fields).toEqual([{ path: "memberId", code: "joined" }]);
    const gone = await invited();
    await at(removeRoutes.POST, "POST", `/members/${gone.id}/remove`, asOwner({ params: { memberId: gone.id } }));
    const removed = await refusal(await send(gone.id), 422, "validation_failed");
    expect(removed.fields).toEqual([{ path: "memberId", code: "removed" }]);
    await refusal(await send(other.groomer), 404, "not_found");
    expect(mail).toEqual([]);
  });

  it("cannot be made to carry a link or markup in a salon's name", async () => {
    const { version, name } = await currentBusiness();
    const rename = (to: string, from: number) => at(salonRoutes.PATCH, "PATCH", "", asOwner({ body: { version: from, name: to } }));
    await rename('<a href="https://evil.example">Prize</a>\nwww.evil.example', version);
    const body = await invited();
    expect((await send(body.id)).status).toBe(200);
    await rename(name, version + 1);
    const { subject, text, html } = mail[0]!;
    expect(subject).not.toContain("\n");
    for (const part of [subject, text, html]) expect(part).not.toContain("evil.example");
    expect(html).not.toContain("<a href=\"https://evil");
  });
});

describe("time off", () => {
  const list = async (token: string, query: string) =>
    timeOffListSchema.parse(await (await at(timeOffRoutes.GET, "GET", `/time-off?${query}`, { token })).json()).items;
  const add = (body: Record<string, unknown>, token = people.front_desk.token) =>
    at(timeOffRoutes.POST, "POST", "/time-off", { token, body });

  it("records days away and lists the ones that touch a range", async () => {
    const days = { id: randomUUID(), memberId: people.groomer.memberId, firstDay: "2027-09-10", lastDay: "2027-09-14", note: "Family trip" };
    const response = await add(days);
    expect(response.status).toBe(201);
    expect(timeOffSchema.parse(await response.json())).toMatchObject(days);
    const ids = async (query: string) => (await list(people.owner.token, query)).map((item) => item.id);
    expect(await ids("from=2027-09-14&to=2027-09-30")).toContain(days.id);
    expect(await ids("from=2027-09-01&to=2027-09-09")).not.toContain(days.id);
    expect(await ids(`from=2027-09-01&to=2027-09-30&memberId=${salon.groomer}`)).not.toContain(days.id);
  });

  it("shows a groomer only their own days off", async () => {
    await add({ id: randomUUID(), memberId: people.groomer.memberId, firstDay: "2027-04-06", lastDay: "2027-04-06" });
    const all = await list(people.front_desk.token, "from=2027-04-01&to=2027-04-30");
    expect(new Set(all.map((item) => item.memberId)).size).toBeGreaterThan(1);
    for (const query of ["from=2027-04-01&to=2027-04-30", `from=2027-04-01&to=2027-04-30&memberId=${salon.groomer}`]) {
      const mine = await list(people.groomer.token, query);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((item) => item.memberId === people.groomer.memberId)).toBe(true);
    }
  });

  it("refuses days that run backwards, a range that does, and a person who is not on the team", async () => {
    const backwards = await refusal(
      await add({ id: randomUUID(), memberId: salon.groomer, firstDay: "2027-10-05", lastDay: "2027-10-04" }),
      422,
      "validation_failed",
    );
    expect(backwards.fields).toEqual([{ path: "lastDay", code: "invalid" }]);
    const foreign = await refusal(
      await add({ id: randomUUID(), memberId: other.groomer, firstDay: "2027-10-05", lastDay: "2027-10-05" }),
      422,
      "validation_failed",
    );
    expect(foreign.fields).toEqual([{ path: "memberId", code: "invalid" }]);
    await refusal(await at(timeOffRoutes.GET, "GET", "/time-off?from=2027-10-05&to=2027-10-01", asOwner()), 422, "validation_failed");
    const missing = await refusal(await at(timeOffRoutes.GET, "GET", "/time-off?from=2027-10-05", asOwner()), 422, "validation_failed");
    expect(missing.fields).toEqual([{ path: "to", code: "required" }]);
  });

  it("removes time off once, and does not find another salon's", async () => {
    const id = randomUUID();
    await add({ id, memberId: salon.groomer, firstDay: "2027-11-01", lastDay: "2027-11-01" });
    const remove = (target: string) =>
      at(timeOffItemRoutes.DELETE, "DELETE", `/time-off/${target}`, asOwner({ params: { timeOffId: target } }));
    const response = await remove(id);
    expect([response.status, await response.text()]).toEqual([204, ""]);
    await refusal(await remove(id), 404, "not_found");
    const { rows } = await owner.query("SELECT id FROM time_off WHERE business_id = $1", [other.business]);
    await refusal(await remove(rows[0].id), 404, "not_found");
  });
});
