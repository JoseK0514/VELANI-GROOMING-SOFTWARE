import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import * as checkInRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/check-in/route";
import * as pickupRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/pickup/route";
import * as readyRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/ready/route";
import * as appointmentRoutes from "@/app/api/v1/businesses/[businessId]/appointments/[appointmentId]/route";
import * as appointmentsRoutes from "@/app/api/v1/businesses/[businessId]/appointments/route";
import * as signRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/signatures/route";
import * as reviewRoutes from "@/app/api/v1/businesses/[businessId]/documents/[documentId]/review/route";
import * as documentUrlRoutes from "@/app/api/v1/businesses/[businessId]/documents/[documentId]/url/route";
import * as documentRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/documents/route";
import * as cardRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/groom-card/route";
import * as noteRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/notes/route";
import * as photoRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/photos/route";
import * as petRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/route";
import * as photoUrlRoutes from "@/app/api/v1/businesses/[businessId]/photos/[photoId]/url/route";
import * as signatureUrlRoutes from "@/app/api/v1/businesses/[businessId]/signatures/[signatureId]/url/route";
import * as uploadRoutes from "@/app/api/v1/businesses/[businessId]/uploads/route";
import {
  agreementSignaturePageSchema,
  agreementSignatureSchema,
  appointmentSchema,
  documentSchema,
  fileUrlSchema,
  groomCardSchema,
  notePageSchema,
  noteSchema,
  petProfileSchema,
  photoPageSchema,
  photoSchema,
  uploadSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase } from "@/server/db/client";
import { looksLike } from "@/server/files/storage";
import { call, type CallOptions, refusal } from "./fixtures/http";
import { type Attempt, contract, describeRoles, peopleMaker, type Person, recordOperations, type Role } from "./fixtures/roles";
import { Refusal } from "@/server/http/problem";
import { putOnDay, type Salon, seedSalon } from "./fixtures/salon";

const sent = vi.hoisted(() => [] as { code: string }[]);
vi.mock("@/server/auth/mailer", () => ({
  requireSender: () => undefined,
  sendSignInCode: vi.fn(async (_to: string, code: string) => {
    sent.push({ code });
  }),
}));

/** The bucket, in memory: what was sent to each place, and the type it was declared as. */
const bucket = vi.hoisted(() => new Map<string, { contentType: string; bytes: Uint8Array }>());
/** Set while the storage is not answering. */
const outage = vi.hoisted(() => ({ on: false }));
vi.mock("@/server/files/storage", async (original) => ({
  ...(await original<typeof import("@/server/files/storage")>()),
  uploadAddress: async (key: string, contentType: string, byteSize: number) => ({
    url: `https://files.test/${key}?put=${contentType}&size=${byteSize}`,
    headers: { "Content-Type": contentType, "If-None-Match": "*" },
    expiresAt: new Date(Date.now() + 600_000),
  }),
  readAddress: async (key: string) => ({ url: `https://files.test/${key}?get`, expiresAt: new Date(Date.now() + 300_000) }),
  opening: async (key: string) => {
    if (outage.on) throw new Refusal(503, "service_unavailable", { detail: "file storage did not answer" });
    const file = bucket.get(key);
    return file && { contentType: file.contentType, byteSize: file.bytes.length, bytes: file.bytes.slice(0, 16) };
  },
}));

const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const { signedInPerson, memberWith } = peopleMaker(owner, sent);

let salon: Salon;
let other: Salon;
let people: Record<Role, Person>;
let stranger: Omit<Person, "memberId">;
let outsider: Person;

type Options = CallOptions & { business?: string };
type Handler = Parameters<typeof call>[0];

const at = (handler: Handler, method: string, path: string, options: Options = {}) => {
  const business = options.business ?? salon.business;
  return call(handler, method, `/businesses/${business}${path}`, {
    ...options,
    params: { businessId: business, ...options.params },
  });
};
const as = (role: Role, extra: Options = {}): Options => ({ token: people[role].token, ...extra });

async function ok<S extends z.ZodType>(response: Response, status: number, schema: S): Promise<z.infer<S>> {
  if (response.status !== status) expect(await response.json()).toBe(`an answer with status ${status}`);
  return schema.parse(await response.json());
}
async function field(response: Response, path: string, code = "invalid") {
  const body = await refusal(response, 422, "validation_failed");
  expect(body.fields).toEqual([{ path, code }]);
}
const audits = async (entity: string, entityId: string): Promise<string[]> =>
  (
    await owner.query("SELECT action FROM audit_log WHERE entity = $1 AND entity_id = $2 ORDER BY occurred_at, id", [entity, entityId])
  ).rows.map((row) => row.action);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

// ── Files as an app would send them ─────────────────────────────────────────

const start = (...bytes: number[]) => Uint8Array.from([...bytes, ...new Array(64).fill(7)]);
const files = {
  "image/jpeg": start(0xff, 0xd8, 0xff, 0xe0),
  "image/png": start(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  "image/heic": start(0, 0, 0, 0x18, ...Buffer.from("ftypheic")),
  "application/pdf": start(...Buffer.from("%PDF-1.7")),
} as const;
type ContentType = keyof typeof files;

const openUpload = (purpose: string, contentType: string, options: Options = as("owner"), extra: Record<string, unknown> = {}) =>
  at(uploadRoutes.POST, "POST", "/uploads", {
    ...options,
    body: { id: randomUUID(), purpose, contentType, byteSize: 68, ...extra },
  });
/** Opens an upload and sends its file, the way the app does. Gives the upload's id. */
async function upload(purpose: string, contentType: ContentType = "image/jpeg", bytes: Uint8Array = files[contentType], options?: Options) {
  const opened = await ok(await openUpload(purpose, contentType, options, { byteSize: bytes.length }), 201, uploadSchema);
  bucket.set(new URL(opened.uploadUrl).pathname.slice(1), { contentType, bytes });
  return opened.uploadId;
}

// ── Households, pets and visits ─────────────────────────────────────────────

interface Household {
  customerId: string;
  petId: string;
  contactId: string;
}
async function household(business = salon.business): Promise<Household> {
  const [customerId, petId, contactId] = [randomUUID(), randomUUID(), randomUUID()];
  await owner.query("INSERT INTO customers (business_id, id, name) VALUES ($1, $2, 'Familia Rivera')", [business, customerId]);
  await owner.query(
    `INSERT INTO customer_contacts (business_id, id, customer_id, name, language, is_primary, may_pick_up)
     VALUES ($1, $2, $3, 'Ana Rivera', 'es', true, true)`,
    [business, contactId, customerId],
  );
  await owner.query("INSERT INTO pets (business_id, id, customer_id, name, species, size) VALUES ($1, $2, $3, 'Luna', 'dog', 'small')", [
    business,
    petId,
    customerId,
  ]);
  return { customerId, petId, contactId };
}

let dayNumber = 0;
function nextDay(): string {
  for (;;) {
    const day = new Date(Date.UTC(2027, 7, 2) + dayNumber++ * 86_400_000);
    if (day.getUTCDay() !== 0) return day.toISOString().slice(0, 10);
  }
}
/** Books the pet with the groomer under test, which puts it on that groomer's assignments. */
async function book(home: Household, groomerId = people.groomer.memberId): Promise<string> {
  const day = nextDay();
  const response = await at(appointmentsRoutes.POST, "POST", "/appointments", {
    ...as("owner"),
    body: {
      id: randomUUID(),
      locationId: salon.location,
      petId: home.petId,
      serviceIds: [salon.bath],
      groomerId,
      serviceDate: day,
      dropOff: { exactTime: new Date(`${day}T09:00:00-04:00`).toISOString() },
    },
  });
  return (await ok(response, 201, appointmentSchema)).id;
}
/** A household whose pet the groomer under test has an appointment with. */
async function assigned(): Promise<Household & { appointmentId: string }> {
  const home = await household();
  return { ...home, appointmentId: await book(home) };
}
const step = (handler: Handler, id: string, rest: string, body: unknown) =>
  at(handler, "POST", `/appointments/${id}${rest}`, { ...as("owner"), params: { appointmentId: id }, body });
/** Takes a booked visit to the door: checked in, not groomed, ready, picked up. */
async function complete(appointmentId: string) {
  const day = await putOnDay(owner, appointmentId);
  for (const [handler, rest, body] of [
    [checkInRoutes.POST, "/check-in", { occurredAt: ago(0) }],
    [readyRoutes.POST, "/ready", { occurredAt: ago(0), outcome: "not_performed", outcomeReason: "Nervous", notifyCustomer: false }],
    [pickupRoutes.POST, "/pickup", { occurredAt: ago(0), releasedToName: "Ana Rivera", releaseAuthorizedBy: "Ana Rivera" }],
  ] as const) {
    expect((await step(handler, appointmentId, rest, body)).status).toBe(200);
  }
  await putOnDay(owner, appointmentId, day);
}
const appointment = async (id: string) =>
  ok(await at(appointmentRoutes.GET, "GET", `/appointments/${id}`, { ...as("owner"), params: { appointmentId: id } }), 200, appointmentSchema);

const pet = (id: string, rest = "") => ({ path: `/pets/${id}${rest}`, params: { petId: id } });
const profile = async (petId: string) => ok(await at(petRoutes.GET, "GET", pet(petId).path, { ...as("owner"), params: { petId } }), 200, petProfileSchema);

const document = (uploadId: string, extra: Record<string, unknown> = {}) => ({ id: randomUUID(), kind: "vaccination_record", uploadId, ...extra });
const file = (petId: string, body: unknown, options: Options = as("owner")) =>
  at(documentRoutes.POST, "POST", pet(petId, "/documents").path, { ...options, params: { petId }, body });
const review = (documentId: string, body: unknown, options: Options = as("owner")) =>
  at(reviewRoutes.POST, "POST", `/documents/${documentId}/review`, { ...options, params: { documentId }, body });
const documentUrl = (documentId: string, options: Options = as("owner")) =>
  at(documentUrlRoutes.GET, "GET", `/documents/${documentId}/url`, { ...options, params: { documentId } });

const signature = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  agreementVersionId: salon.agreementVersion,
  signedName: "Ana Rivera",
  language: "es",
  method: "on_device",
  signedAt: ago(1),
  ...extra,
});
const sign = (customerId: string, body: unknown, options: Options = as("owner")) =>
  at(signRoutes.POST, "POST", `/customers/${customerId}/signatures`, { ...options, params: { customerId }, body });
const signatures = (customerId: string, query = "", options: Options = as("owner")) =>
  at(signRoutes.GET, "GET", `/customers/${customerId}/signatures${query}`, { ...options, params: { customerId } });
const signatureUrl = (signatureId: string, options: Options = as("owner")) =>
  at(signatureUrlRoutes.GET, "GET", `/signatures/${signatureId}/url`, { ...options, params: { signatureId } });

const note = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  kind: "internal",
  body: "Le teme a la secadora.",
  language: "es",
  writtenAt: ago(2),
  ...extra,
});
const write = (petId: string, body: unknown, options: Options = as("owner")) =>
  at(noteRoutes.POST, "POST", pet(petId, "/notes").path, { ...options, params: { petId }, body });
const notes = (petId: string, query = "", options: Options = as("owner")) =>
  at(noteRoutes.GET, "GET", `${pet(petId, "/notes").path}${query}`, { ...options, params: { petId } });

const photo = (uploadId: string, extra: Record<string, unknown> = {}) => ({ id: randomUUID(), kind: "condition", uploadId, takenAt: ago(3), ...extra });
const snap = (petId: string, body: unknown, options: Options = as("owner")) =>
  at(photoRoutes.POST, "POST", pet(petId, "/photos").path, { ...options, params: { petId }, body });
const photos = (petId: string, query = "", options: Options = as("owner")) =>
  at(photoRoutes.GET, "GET", `${pet(petId, "/photos").path}${query}`, { ...options, params: { petId } });
const photoUrl = (photoId: string, options: Options = as("owner")) =>
  at(photoUrlRoutes.GET, "GET", `/photos/${photoId}/url`, { ...options, params: { photoId } });
const card = (petId: string, options: Options = as("owner")) =>
  at(cardRoutes.GET, "GET", pet(petId, "/groom-card").path, { ...options, params: { petId } });

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.throttle CASCADE');
  salon = await seedSalon("records", "es");
  other = await seedSalon("elsewhere", "en");
  people = {
    owner: await memberWith("owner", salon.business),
    front_desk: await memberWith("front_desk", salon.business),
    groomer: await memberWith("groomer", salon.business),
  };
  stranger = await signedInPerson();
  outsider = await memberWith("owner", other.business);

  for (const weekday of [2, 3, 4, 5, 6]) {
    await owner.query(
      "INSERT INTO location_hours (business_id, location_id, weekday, opens_at, closes_at) VALUES ($1, $2, $3, '08:00', '17:00')",
      [salon.business, salon.location, weekday],
    );
  }
  for (const weekday of [1, 2, 3, 4, 5, 6]) {
    await owner.query(
      `INSERT INTO staff_shifts (business_id, membership_id, location_id, weekday, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, '08:00', '17:00')`,
      [salon.business, people.groomer.memberId, salon.location, weekday],
    );
  }
  await owner.query("INSERT INTO staff_services (business_id, membership_id, service_id) VALUES ($1, $2, $3)", [
    salon.business,
    people.groomer.memberId,
    salon.bath,
  ]);
  await owner.query("UPDATE memberships SET max_pets_per_day = NULL, max_pets_at_once = NULL WHERE id = $1", [people.groomer.memberId]);
  await owner.query("UPDATE locations SET holding_places = 500 WHERE id = $1", [salon.location]);
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

// ── Every role tries every operation ────────────────────────────────────────

const attempts: Attempt[] = [
  {
    operationId: "createUpload",
    handler: uploadRoutes.POST,
    method: "POST",
    request: async () => ({ path: "/uploads", body: { id: randomUUID(), purpose: "photo", contentType: "image/jpeg", byteSize: 1000 } }),
  },
  {
    operationId: "createDocument",
    handler: documentRoutes.POST,
    method: "POST",
    request: async () => ({ ...pet((await assigned()).petId, "/documents"), body: document(await upload("document", "application/pdf")) }),
  },
  {
    operationId: "reviewDocument",
    handler: reviewRoutes.POST,
    method: "POST",
    request: async () => {
      const filed = await ok(await file((await household()).petId, document(await upload("document"))), 201, documentSchema);
      return { path: `/documents/${filed.id}/review`, params: { documentId: filed.id }, body: { decision: "accepted", expiresOn: "2031-05-01" } };
    },
  },
  {
    operationId: "getDocumentUrl",
    handler: documentUrlRoutes.GET,
    method: "GET",
    request: async () => {
      const filed = await ok(await file((await assigned()).petId, document(await upload("document"))), 201, documentSchema);
      return { path: `/documents/${filed.id}/url`, params: { documentId: filed.id } };
    },
  },
  {
    operationId: "signAgreement",
    handler: signRoutes.POST,
    method: "POST",
    request: async () => {
      const { customerId } = await household();
      return { path: `/customers/${customerId}/signatures`, params: { customerId }, body: signature() };
    },
  },
  {
    operationId: "listCustomerSignatures",
    handler: signRoutes.GET,
    method: "GET",
    request: async () => {
      const { customerId } = await household();
      return { path: `/customers/${customerId}/signatures`, params: { customerId } };
    },
  },
  {
    operationId: "getSignatureUrl",
    handler: signatureUrlRoutes.GET,
    method: "GET",
    request: async () => {
      const { customerId } = await household();
      const signed = await ok(await sign(customerId, signature({ uploadId: await upload("signature", "image/png") })), 201, agreementSignatureSchema);
      return { path: `/signatures/${signed.id}/url`, params: { signatureId: signed.id } };
    },
  },
  {
    operationId: "addNote",
    handler: noteRoutes.POST,
    method: "POST",
    request: async () => ({ ...pet((await assigned()).petId, "/notes"), body: note() }),
  },
  {
    operationId: "listPetNotes",
    handler: noteRoutes.GET,
    method: "GET",
    request: async () => pet((await assigned()).petId, "/notes"),
  },
  {
    operationId: "addPhoto",
    handler: photoRoutes.POST,
    method: "POST",
    request: async () => ({ ...pet((await assigned()).petId, "/photos"), body: photo(await upload("photo")) }),
  },
  {
    operationId: "listPetPhotos",
    handler: photoRoutes.GET,
    method: "GET",
    request: async () => pet((await assigned()).petId, "/photos"),
  },
  {
    operationId: "getPhotoUrl",
    handler: photoUrlRoutes.GET,
    method: "GET",
    request: async () => {
      const { petId } = await assigned();
      const taken = await ok(await snap(petId, photo(await upload("photo"))), 201, photoSchema);
      return { path: `/photos/${taken.id}/url`, params: { photoId: taken.id } };
    },
  },
  {
    operationId: "getGroomCard",
    handler: cardRoutes.GET,
    method: "GET",
    request: async () => pet((await assigned()).petId, "/groom-card"),
  },
];
describeRoles(attempts, () => ({ business: salon.business, people, stranger, outsider }));

it("covers every file operation of the contract, and the customer and pet operations that keep files", () => {
  const documents = [...contract].filter(([, rule]) => rule.tag === "documents").map(([id]) => id);
  expect(attempts.map((attempt) => attempt.operationId).sort()).toEqual([...documents, ...recordOperations].sort());
});

describe("whose pet it is", () => {
  it("keeps a groomer to the pets on their own assignments", async () => {
    const theirs = await assigned();
    // A pet the groomer has never been given.
    const someoneElses = await household();
    const shot = await ok(await snap(someoneElses.petId, photo(await upload("photo"))), 201, photoSchema);
    const filed = await ok(await file(someoneElses.petId, document(await upload("document"))), 201, documentSchema);
    const tries = [
      async () => file(someoneElses.petId, document(await upload("document")), as("groomer")),
      async () => write(someoneElses.petId, note(), as("groomer")),
      async () => notes(someoneElses.petId, "", as("groomer")),
      async () => snap(someoneElses.petId, photo(await upload("photo")), as("groomer")),
      async () => photos(someoneElses.petId, "", as("groomer")),
      async () => photoUrl(shot.id, as("groomer")),
      async () => documentUrl(filed.id, as("groomer")),
      async () => card(someoneElses.petId, as("groomer")),
    ];
    for (const send of tries) await refusal(await send(), 403, "forbidden");
    await ok(await write(theirs.petId, note(), as("groomer")), 201, noteSchema);
    // The office filed it, and it is about a pet they groom.
    const seen = await ok(await file(theirs.petId, document(await upload("document"))), 201, documentSchema);
    await ok(await documentUrl(seen.id, as("groomer")), 200, fileUrlSchema);
  });

  it("finds nothing of another salon", async () => {
    const there = await household(other.business);
    await refusal(await file(there.petId, document(await upload("document"))), 404, "not_found");
    await refusal(await write(there.petId, note()), 404, "not_found");
    await refusal(await notes(there.petId), 404, "not_found");
    await refusal(await snap(there.petId, photo(await upload("photo"))), 404, "not_found");
    await refusal(await card(there.petId), 404, "not_found");
    await refusal(await sign(there.customerId, signature()), 404, "not_found");
    await refusal(await signatures(there.customerId), 404, "not_found");
    await refusal(await photos(there.petId), 404, "not_found");
    const { rows } = await owner.query("SELECT id FROM documents WHERE business_id = $1", [other.business]);
    await refusal(await documentUrl(rows[0].id), 404, "not_found");
    await refusal(await review(rows[0].id, { decision: "accepted", expiresOn: "2031-01-01" }), 404, "not_found");
    await refusal(await photoUrl(randomUUID()), 404, "not_found");
    await refusal(await signatureUrl(randomUUID()), 404, "not_found");
    await refusal(await card("not-an-id"), 404, "not_found");
  });
});

// ── Uploads ─────────────────────────────────────────────────────────────────

describe("opening an upload", () => {
  it("gives an address under the salon's own name, and what to send with the file", async () => {
    const id = randomUUID();
    const response = await at(uploadRoutes.POST, "POST", "/uploads", {
      ...as("groomer"),
      body: { id, purpose: "photo", contentType: "image/heic", byteSize: 2_400_000 },
    });
    const opened = await ok(response, 201, uploadSchema);
    expect(opened.uploadId).toBe(id);
    expect(new URL(opened.uploadUrl).pathname).toBe(`/${salon.business}/photos/${id}`);
    expect(opened.uploadUrl).toContain("put=image/heic&size=2400000");
    expect(opened.headers).toEqual({ "Content-Type": "image/heic", "If-None-Match": "*" });
    const left = Date.parse(opened.expiresAt) - Date.now();
    expect(left).toBeGreaterThan(9 * 60_000);
    expect(left).toBeLessThanOrEqual(10 * 60_000);
  });

  it("gives the same address when the app asks again", async () => {
    const options = as("owner", { key: randomUUID() });
    const body = { id: randomUUID(), purpose: "document", contentType: "application/pdf", byteSize: 500 };
    const first = await ok(await at(uploadRoutes.POST, "POST", "/uploads", { ...options, body }), 201, uploadSchema);
    expect(await ok(await at(uploadRoutes.POST, "POST", "/uploads", { ...options, body }), 201, uploadSchema)).toEqual(first);
  });

  it("takes pictures for anything and a PDF only as a document", async () => {
    for (const purpose of ["photo", "signature"]) await field(await openUpload(purpose, "application/pdf"), "contentType");
    await ok(await openUpload("document", "application/pdf"), 201, uploadSchema);
    await field(await openUpload("photo", "image/gif"), "contentType");
    await field(await openUpload("photo", "text/html"), "contentType");
    await field(await openUpload("receipt", "image/png"), "purpose");
  });

  it("takes a file of up to 20 MB", async () => {
    await ok(await openUpload("photo", "image/jpeg", undefined, { byteSize: 20_971_520 }), 201, uploadSchema);
    await field(await openUpload("photo", "image/jpeg", undefined, { byteSize: 20_971_521 }), "byteSize", "too_long");
    await field(await openUpload("photo", "image/jpeg", undefined, { byteSize: 0 }), "byteSize", "too_short");
    await field(await openUpload("photo", "image/jpeg", undefined, { byteSize: 1.5 }), "byteSize");
  });

  it("opens nothing over a file a record already keeps", async () => {
    const { petId } = await household();
    const uploadId = await upload("photo");
    await ok(await snap(petId, photo(uploadId)), 201, photoSchema);
    await field(await openUpload("photo", "image/jpeg", undefined, { id: uploadId }), "id", "taken");
    // The same id under another purpose is another place.
    await ok(await openUpload("document", "image/jpeg", undefined, { id: uploadId }), 201, uploadSchema);
  });
});

describe("telling what a file is", () => {
  it("goes by how the file starts", () => {
    for (const [type, bytes] of Object.entries(files)) {
      expect(looksLike(type, bytes)).toBe(true);
      for (const otherType of Object.keys(files).filter((name) => name !== type)) expect(looksLike(otherType, bytes)).toBe(false);
    }
    expect(looksLike("image/jpeg", new Uint8Array())).toBe(false);
    expect(looksLike("image/heic", start(0, 0, 0, 0x18, ...Buffer.from("ftypisom")))).toBe(false);
    expect(looksLike("image/heic", start(0, 0, 0, 0x18, ...Buffer.from("ftypmif1")))).toBe(true);
    expect(looksLike("text/html", start(...Buffer.from("<html>")))).toBe(false);
  });
});

// ── Documents ───────────────────────────────────────────────────────────────

describe("filing a document", () => {
  it("keeps it as submitted until staff look at it", async () => {
    const { petId } = await assigned();
    const body = document(await upload("document", "application/pdf", undefined, as("groomer")), { label: "Rabia 2027", expiresOn: "2028-03-01" });
    const filed = await ok(await file(petId, body, as("groomer")), 201, documentSchema);
    expect(filed).toMatchObject({
      id: body.id,
      petId,
      kind: "vaccination_record",
      label: "Rabia 2027",
      state: "submitted",
      expiresOn: "2028-03-01",
      rejectionReason: null,
      uploadedBy: people.groomer.memberId,
      reviewedBy: null,
      reviewedAt: null,
      version: 1,
    });
    const shown = await profile(petId);
    expect(shown.documents).toEqual([filed]);
    expect(await audits("pet", petId)).toContain("document_filed");
    const { rows } = await owner.query("SELECT file_key FROM documents WHERE id = $1", [filed.id]);
    expect(rows[0].file_key).toBe(`${salon.business}/documents/${body.uploadId}`);
  });

  it("needs the file to have arrived, to be free and to be what it says", async () => {
    const { petId } = await household();
    // Opened, and nothing was sent.
    const opened = await ok(await openUpload("document", "image/jpeg"), 201, uploadSchema);
    await field(await file(petId, document(opened.uploadId)), "uploadId", "not_uploaded");
    await field(await file(petId, document(randomUUID())), "uploadId", "not_uploaded");
    // Sent as a photo, so there is no document there.
    await field(await file(petId, document(await upload("photo"))), "uploadId", "not_uploaded");
    // A web page that calls itself a picture.
    const page = Uint8Array.from(Buffer.from("<html><script>alert(1)</script></html>"));
    await field(await file(petId, document(await upload("document", "image/png", page))), "uploadId");
    expect((await profile(petId)).documents).toEqual([]);

    const uploadId = await upload("document", "image/heic");
    const first = await ok(await file(petId, document(uploadId, { kind: "other" })), 201, documentSchema);
    await field(await file(petId, document(uploadId)), "uploadId", "taken");
    await field(await file(petId, document(await upload("document"), { id: first.id })), "id", "taken");
    await field(await file(petId, document(await upload("document"), { kind: "passport" })), "kind");
    await field(await file(petId, document(await upload("document"), { expiresOn: "2028-02-30" })), "expiresOn");
    await field(await file(petId, { id: randomUUID(), kind: "other" }), "uploadId", "required");
  });

  it("keeps a PDF to documents even when one reached another place", async () => {
    const { petId, customerId } = await household();
    for (const purpose of ["photo", "signature"] as const) {
      const id = randomUUID();
      bucket.set(`${salon.business}/${purpose}s/${id}`, { contentType: "application/pdf", bytes: files["application/pdf"] });
      const response = purpose === "photo" ? await snap(petId, photo(id)) : await sign(customerId, signature({ uploadId: id }));
      await field(response, "uploadId");
    }
  });

  it("says the storage is not answering, keeps nothing, and files the document on the next try", async () => {
    const { petId } = await household();
    const options = as("owner", { key: randomUUID() });
    const body = document(await upload("document"));
    outage.on = true;
    try {
      await refusal(await file(petId, body, options), 503, "service_unavailable");
    } finally {
      outage.on = false;
    }
    expect((await profile(petId)).documents).toEqual([]);
    await ok(await file(petId, body, options), 201, documentSchema);
  });

  it("answers a request sent twice once", async () => {
    const { petId } = await household();
    const options = as("owner", { key: randomUUID() });
    const body = document(await upload("document"));
    const first = await ok(await file(petId, body, options), 201, documentSchema);
    expect(await ok(await file(petId, body, options), 201, documentSchema)).toEqual(first);
    expect((await profile(petId)).documents).toHaveLength(1);
  });

  it("lets one of two records that reach for the same file have it", async () => {
    const { petId } = await household();
    const uploadId = await upload("document");
    const answers = await Promise.all([file(petId, document(uploadId)), file(petId, document(uploadId))]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 422]);
    await field(answers.find((answer) => answer.status === 422)!, "uploadId", "taken");
  });
});

describe("reviewing a document", () => {
  it("accepts a vaccination record until a day, and then it counts", async () => {
    await owner.query("UPDATE businesses SET requires_vaccination_record = true WHERE id = $1", [salon.business]);
    try {
      const { petId } = await household();
      expect((await profile(petId)).requiredDocuments).toEqual([{ kind: "vaccination_record", state: "missing" }]);
      const filed = await ok(await file(petId, document(await upload("document"))), 201, documentSchema);
      expect((await profile(petId)).requiredDocuments[0]!.state).toBe("submitted");
      // Without the day it would count for good.
      await field(await review(filed.id, { decision: "accepted" }), "expiresOn", "required");
      const accepted = await ok(await review(filed.id, { decision: "accepted", expiresOn: "2031-06-30" }, as("front_desk")), 200, documentSchema);
      expect(accepted).toMatchObject({
        state: "accepted",
        expiresOn: "2031-06-30",
        reviewedBy: people.front_desk.memberId,
        rejectionReason: null,
        version: 2,
      });
      expect(Date.parse(accepted.reviewedAt!)).toBeGreaterThan(Date.now() - 60_000);
      expect((await profile(petId)).requiredDocuments[0]!.state).toBe("accepted");
      // A record that ran out says so, and stops counting.
      const past = await ok(await review(filed.id, { decision: "accepted", expiresOn: "2020-01-01" }), 200, documentSchema);
      expect(past.state).toBe("expired");
      expect((await profile(petId)).requiredDocuments[0]!.state).toBe("expired");
    } finally {
      await owner.query("UPDATE businesses SET requires_vaccination_record = false WHERE id = $1", [salon.business]);
    }
  });

  it("rejects with a reason, and a later review replaces the earlier one", async () => {
    const { petId } = await household();
    const filed = await ok(await file(petId, document(await upload("document"), { expiresOn: "2030-01-01" })), 201, documentSchema);
    await field(await review(filed.id, { decision: "rejected" }), "rejectionReason", "required");
    await field(await review(filed.id, { decision: "maybe" }), "decision");
    const rejected = await ok(await review(filed.id, { decision: "rejected", rejectionReason: "No se lee la fecha" }), 200, documentSchema);
    expect(rejected).toMatchObject({ state: "rejected", rejectionReason: "No se lee la fecha", expiresOn: "2030-01-01", version: 2 });
    // The day the uploader gave is enough to accept it later, and the reason goes.
    const accepted = await ok(await review(filed.id, { decision: "accepted", rejectionReason: "Not kept" }), 200, documentSchema);
    expect(accepted).toMatchObject({ state: "accepted", rejectionReason: null, expiresOn: "2030-01-01", version: 3 });
    expect((await audits("pet", petId)).filter((action) => action === "document_reviewed")).toHaveLength(2);
    await refusal(await review(randomUUID(), { decision: "accepted" }), 404, "not_found");
  });

  it("accepts any other document without a last day", async () => {
    const { petId } = await household();
    const filed = await ok(await file(petId, document(await upload("document"), { kind: "other" })), 201, documentSchema);
    expect(await ok(await review(filed.id, { decision: "accepted" }), 200, documentSchema)).toMatchObject({ state: "accepted", expiresOn: null });
  });
});

describe("viewing a document", () => {
  it("gives an address to the file that stops working in five minutes", async () => {
    const { petId } = await household();
    const body = document(await upload("document"));
    const filed = await ok(await file(petId, body), 201, documentSchema);
    const address = await ok(await documentUrl(filed.id, as("front_desk")), 200, fileUrlSchema);
    expect(address.url).toBe(`https://files.test/${salon.business}/documents/${body.uploadId}?get`);
    const left = Date.parse(address.expiresAt) - Date.now();
    expect(left).toBeGreaterThan(4 * 60_000);
    expect(left).toBeLessThanOrEqual(5 * 60_000);
  });
});

// ── Signatures ──────────────────────────────────────────────────────────────

describe("signing an agreement", () => {
  it("records what was signed, by whom and in which language", async () => {
    const home = await assigned();
    const signedAt = ago(7);
    const body = signature({ contactId: home.contactId, petId: home.petId, appointmentId: home.appointmentId, signedAt, method: "paper", language: "en" });
    const signed = await ok(await sign(home.customerId, body, as("front_desk")), 201, agreementSignatureSchema);
    expect(signed).toMatchObject({
      id: body.id,
      agreementId: salon.agreement,
      agreementVersionId: salon.agreementVersion,
      versionNumber: 1,
      customerId: home.customerId,
      contactId: home.contactId,
      petId: home.petId,
      appointmentId: home.appointmentId,
      signedName: "Ana Rivera",
      language: "en",
      method: "paper",
      hasFile: false,
      signedAt,
      recordedBy: people.front_desk.memberId,
    });
    expect((await appointment(home.appointmentId)).signatures).toEqual([signed]);
    expect(await audits("customer", home.customerId)).toContain("agreement_signed");
    await refusal(await signatureUrl(signed.id), 404, "not_found");
  });

  it("is what a required agreement waits for, on the text now in force", async () => {
    const home = await assigned();
    expect((await appointment(home.appointmentId)).requirements.missingAgreements).toHaveLength(1);
    // A newer text is published. A signature on the older one is kept, and does not count.
    const newer = randomUUID();
    await owner.query(
      `INSERT INTO agreement_versions (business_id, id, agreement_id, number, text_en, text_es, published_by)
       VALUES ($1, $2, $3, 2, 'New text', 'Texto nuevo', $4)`,
      [salon.business, newer, salon.agreement, salon.owner],
    );
    try {
      const old = await ok(await sign(home.customerId, signature()), 201, agreementSignatureSchema);
      expect(old.versionNumber).toBe(1);
      expect((await appointment(home.appointmentId)).requirements.missingAgreements).toHaveLength(1);
      const current = await ok(await sign(home.customerId, signature({ agreementVersionId: newer })), 201, agreementSignatureSchema);
      expect(current.versionNumber).toBe(2);
      expect((await appointment(home.appointmentId)).requirements.missingAgreements).toEqual([]);
    } finally {
      await owner.query("DELETE FROM agreement_signatures WHERE agreement_version_id = $1", [newer]);
      await owner.query("DELETE FROM agreement_versions WHERE id = $1", [newer]);
    }
  });

  it("keeps the drawn signature, which staff can view", async () => {
    const { customerId } = await household();
    const uploadId = await upload("signature", "image/png");
    const signed = await ok(await sign(customerId, signature({ uploadId })), 201, agreementSignatureSchema);
    expect(signed.hasFile).toBe(true);
    const address = await ok(await signatureUrl(signed.id, as("front_desk")), 200, fileUrlSchema);
    expect(address.url).toBe(`https://files.test/${salon.business}/signatures/${uploadId}?get`);
    // One drawing signs one agreement.
    await field(await sign(customerId, signature({ uploadId })), "uploadId", "taken");
    await field(await sign(customerId, signature({ uploadId: await upload("photo") })), "uploadId", "not_uploaded");
  });

  it("is about this household, its people, its pets and its visits", async () => {
    const home = await assigned();
    const elsewhere = await assigned();
    await field(await sign(home.customerId, signature({ agreementVersionId: randomUUID() })), "agreementVersionId");
    await field(await sign(home.customerId, signature({ agreementVersionId: other.agreementVersion })), "agreementVersionId");
    await field(await sign(home.customerId, signature({ contactId: elsewhere.contactId })), "contactId");
    await field(await sign(home.customerId, signature({ petId: elsewhere.petId })), "petId");
    await field(await sign(home.customerId, signature({ appointmentId: elsewhere.appointmentId })), "appointmentId");
    // A second pet of the household: its signature cannot name the first pet's visit.
    const sibling = randomUUID();
    await owner.query("INSERT INTO pets (business_id, id, customer_id, name, species, size) VALUES ($1, $2, $3, 'Sol', 'dog', 'small')", [
      salon.business,
      sibling,
      home.customerId,
    ]);
    await field(await sign(home.customerId, signature({ petId: sibling, appointmentId: home.appointmentId })), "appointmentId");
    await field(await sign(home.customerId, signature({ signedName: " " })), "signedName", "too_short");
    await field(await sign(home.customerId, signature({ method: "fax" })), "method");
    await field(await sign(home.customerId, signature({ language: "fr" })), "language");
    const first = await ok(await sign(home.customerId, signature()), 201, agreementSignatureSchema);
    await field(await sign(home.customerId, signature({ id: first.id })), "id", "taken");
  });

  it("reads a device clock that runs fast as now, and refuses a household that was merged away", async () => {
    const { customerId } = await household();
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const signed = await ok(await sign(customerId, signature({ signedAt: tomorrow })), 201, agreementSignatureSchema);
    expect(Date.parse(signed.signedAt)).toBeLessThanOrEqual(Date.parse(signed.recordedAt) + 1000);
    const kept = await household();
    await owner.query("UPDATE customers SET merged_into_id = $2 WHERE id = $1", [customerId, kept.customerId]);
    await field(await sign(customerId, signature()), "customerId", "merged");
  });
});

// ── Notes ───────────────────────────────────────────────────────────────────

describe("reading what a household signed", () => {
  it("lists it newest first, a page at a time, on every version", async () => {
    const { customerId, petId } = await household();
    expect(await ok(await signatures(customerId), 200, agreementSignaturePageSchema)).toEqual({ items: [], nextCursor: null });
    const made = [];
    for (const minutes of [30, 20, 20, 10]) {
      const body = signature({ signedAt: ago(minutes), signedName: `Ana ${minutes}`, petId });
      made.push(await ok(await sign(customerId, body), 201, agreementSignatureSchema));
    }
    const seen = [];
    let cursor = "";
    do {
      const page = await ok(await signatures(customerId, `?limit=2${cursor}`), 200, agreementSignaturePageSchema);
      seen.push(...page.items);
      cursor = page.nextCursor ? `&cursor=${page.nextCursor}` : "";
    } while (cursor);
    expect(seen.map((entry) => entry.signedName)).toEqual(["Ana 10", "Ana 20", "Ana 20", "Ana 30"]);
    expect(seen.map((entry) => entry.id).sort()).toEqual(made.map((entry) => entry.id).sort());
    expect(seen[0]).toEqual(made.at(-1));
    await field(await signatures(customerId, "?cursor=nonsense"), "cursor");
  });

  it("includes what a household merged into this one had signed", async () => {
    const [stays, goes] = [await household(), await household()];
    const signed = await ok(await sign(goes.customerId, signature()), 201, agreementSignatureSchema);
    await owner.query("UPDATE customers SET merged_into_id = $1 WHERE id = $2", [stays.customerId, goes.customerId]);
    const page = await ok(await signatures(stays.customerId), 200, agreementSignaturePageSchema);
    expect(page.items.map((entry) => entry.id)).toEqual([signed.id]);
  });
});

describe("writing a note", () => {
  it("keeps it as written, with who wrote it and when", async () => {
    const home = await assigned();
    const writtenAt = ago(11);
    const body = note({ kind: "condition", body: "Nudos detrás de las orejas.", appointmentId: home.appointmentId, writtenAt });
    const written = await ok(await write(home.petId, body, as("groomer")), 201, noteSchema);
    expect(written).toMatchObject({
      id: body.id,
      petId: home.petId,
      appointmentId: home.appointmentId,
      kind: "condition",
      body: "Nudos detrás de las orejas.",
      language: "es",
      translation: null,
      authorId: people.groomer.memberId,
      writtenAt,
    });
    expect((await appointment(home.appointmentId)).notes).toEqual([written]);
    expect(await audits("pet", home.petId)).toContain("note_added");
  });

  it("checks what it is told", async () => {
    const home = await assigned();
    const elsewhere = await assigned();
    await field(await write(home.petId, note({ appointmentId: elsewhere.appointmentId })), "appointmentId");
    await field(await write(home.petId, note({ appointmentId: randomUUID() })), "appointmentId");
    await field(await write(home.petId, note({ body: " " })), "body", "too_short");
    await field(await write(home.petId, note({ kind: "gossip" })), "kind");
    await field(await write(home.petId, note({ writtenAt: undefined })), "writtenAt", "required");
    const first = await ok(await write(home.petId, note({ writtenAt: new Date(Date.now() + 3_600_000).toISOString() })), 201, noteSchema);
    expect(Date.parse(first.writtenAt)).toBeLessThanOrEqual(Date.parse(first.recordedAt) + 1000);
    await field(await write(home.petId, note({ id: first.id })), "id", "taken");
  });
});

describe("reading a pet's notes", () => {
  it("lists them newest first, a page at a time", async () => {
    const home = await assigned();
    const written: string[] = [];
    for (const minutes of [50, 40, 30, 20, 10]) {
      written.push((await ok(await write(home.petId, note({ writtenAt: ago(minutes), body: `Hace ${minutes} minutos` })), 201, noteSchema)).id);
    }
    const first = await ok(await notes(home.petId, "?limit=2", as("groomer")), 200, notePageSchema);
    expect(first.items.map((item) => item.id)).toEqual([written[4], written[3]]);
    const second = await ok(await notes(home.petId, `?limit=2&cursor=${first.nextCursor}`), 200, notePageSchema);
    expect(second.items.map((item) => item.id)).toEqual([written[2], written[1]]);
    const third = await ok(await notes(home.petId, `?limit=2&cursor=${second.nextCursor}`), 200, notePageSchema);
    expect(third.items.map((item) => item.id)).toEqual([written[0]]);
    expect(third.nextCursor).toBeNull();
    await field(await notes(home.petId, "?cursor=nonsense"), "cursor");
    // A made-up cursor naming a day that does not exist.
    for (const day of ["2026-02-30", "2026-04-31", "2026-13-01"]) {
      const forged = Buffer.from(JSON.stringify([`${day}T00:00:00.000000Z`, randomUUID()])).toString("base64url");
      await field(await notes(home.petId, `?cursor=${forged}`), "cursor");
    }
    await field(await notes(home.petId, "?limit=0"), "limit", "too_short");
  });

  it("narrows to a visit or a kind", async () => {
    const home = await assigned();
    const general = await ok(await write(home.petId, note({ kind: "instructions" })), 201, noteSchema);
    const visit = await ok(await write(home.petId, note({ kind: "incident", appointmentId: home.appointmentId })), 201, noteSchema);
    const all = await ok(await notes(home.petId), 200, notePageSchema);
    expect(all.items.map((item) => item.id).sort()).toEqual([general.id, visit.id].sort());
    const ofVisit = await ok(await notes(home.petId, `?appointmentId=${home.appointmentId}`), 200, notePageSchema);
    expect(ofVisit.items).toEqual([visit]);
    expect((await ok(await notes(home.petId, "?kind=instructions"), 200, notePageSchema)).items).toEqual([general]);
    expect((await ok(await notes(home.petId, "?kind=report_card"), 200, notePageSchema)).items).toEqual([]);
    await field(await notes(home.petId, "?kind=gossip"), "kind");
  });
});

// ── Photos ──────────────────────────────────────────────────────────────────

describe("adding a photo", () => {
  it("keeps the photo with who took it, and gives an address to view it", async () => {
    const home = await assigned();
    const takenAt = ago(4);
    const uploadId = await upload("photo", "image/heic", undefined, as("groomer"));
    const body = photo(uploadId, { kind: "report_card", appointmentId: home.appointmentId, takenAt });
    const taken = await ok(await snap(home.petId, body, as("groomer")), 201, photoSchema);
    expect(taken).toMatchObject({
      id: body.id,
      petId: home.petId,
      appointmentId: home.appointmentId,
      kind: "report_card",
      takenBy: people.groomer.memberId,
      takenAt,
    });
    expect((await appointment(home.appointmentId)).photos).toEqual([taken]);
    expect(await audits("pet", home.petId)).toContain("photo_added");
    const address = await ok(await photoUrl(taken.id, as("groomer")), 200, fileUrlSchema);
    expect(address.url).toBe(`https://files.test/${salon.business}/photos/${uploadId}?get`);
  });

  it("checks what it is told", async () => {
    const home = await assigned();
    const elsewhere = await assigned();
    await field(await snap(home.petId, photo(await upload("photo"), { appointmentId: elsewhere.appointmentId })), "appointmentId");
    await field(await snap(home.petId, photo(randomUUID())), "uploadId", "not_uploaded");
    await field(await snap(home.petId, photo(await upload("document"))), "uploadId", "not_uploaded");
    await field(await snap(home.petId, photo(await upload("photo"), { kind: "selfie" })), "kind");
    const uploadId = await upload("photo");
    const first = await ok(await snap(home.petId, photo(uploadId)), 201, photoSchema);
    await field(await snap(home.petId, photo(uploadId)), "uploadId", "taken");
    await field(await snap(home.petId, photo(await upload("photo"), { id: first.id })), "id", "taken");
    expect((await appointment(home.appointmentId)).photos).toEqual([]);
  });
});

// ── The groom card ──────────────────────────────────────────────────────────

describe("reading a pet's photos", () => {
  it("lists every one newest first, from a visit or from none, a page at a time", async () => {
    const home = await assigned();
    const taken = [];
    for (const [minutes, extra] of [
      [50, {}],
      [40, { appointmentId: home.appointmentId }],
      [40, { kind: "report_card" }],
      [10, {}],
    ] as const) {
      const body = photo(await upload("photo"), { takenAt: ago(minutes), ...extra });
      taken.push(await ok(await snap(home.petId, body), 201, photoSchema));
    }
    const first = await ok(await photos(home.petId, "?limit=3", as("groomer")), 200, photoPageSchema);
    const rest = await ok(await photos(home.petId, `?limit=3&cursor=${first.nextCursor}`, as("groomer")), 200, photoPageSchema);
    expect(first.items[0]).toEqual(taken[3]);
    expect(rest).toEqual({ items: [taken[0]], nextCursor: null });
    expect([...first.items, ...rest.items].map((entry) => entry.id).sort()).toEqual(taken.map((entry) => entry.id).sort());
    await field(await photos(home.petId, "?limit=0"), "limit", "too_short");
  });
});

describe("the groom card", () => {
  it("is empty of visits for a pet that has never gone home from one", async () => {
    const home = await assigned();
    await owner.query(
      "UPDATE pets SET preferences = 'Corte corto, sin perfume', preferences_language = 'es', preferred_groomer_id = $2, usual_interval_weeks = 6 WHERE id = $1",
      [home.petId, people.groomer.memberId],
    );
    await owner.query(
      `INSERT INTO pet_alerts (business_id, pet_id, code, created_by) VALUES ($1, $2, 'bites', $3)`,
      [salon.business, home.petId, salon.owner],
    );
    const shown = await ok(await card(home.petId, as("groomer")), 200, groomCardSchema);
    expect(shown).toEqual({
      petId: home.petId,
      preferences: "Corte corto, sin perfume",
      preferencesLanguage: "es",
      preferencesTranslation: null,
      preferredGroomerId: people.groomer.memberId,
      usualIntervalWeeks: 6,
      alerts: [{ code: "bites", detail: null, detailLanguage: null, detailTranslation: null }],
      latestVisit: null,
      earlierVisits: [],
    });
  });

  it("shows the last visit with its notes and photos, and the ones before it", async () => {
    const home = await household();
    const visits = [await book(home), await book(home), await book(home)];
    // A general note and a booked visit that has not happened are not part of any visit shown.
    await ok(await write(home.petId, note({ kind: "instructions" })), 201, noteSchema);
    const upcoming = await book(home);
    const said = await ok(await write(home.petId, note({ kind: "report_card", appointmentId: visits[2] })), 201, noteSchema);
    const shot = await ok(await snap(home.petId, photo(await upload("photo"), { appointmentId: visits[2] })), 201, photoSchema);
    await ok(await write(home.petId, note({ appointmentId: visits[0] })), 201, noteSchema);
    for (const id of visits) await complete(id);

    const shown = await ok(await card(home.petId), 200, groomCardSchema);
    expect(shown.latestVisit).toMatchObject({
      appointmentId: visits[2],
      // The pet went home without the bath, and the card says so.
      outcome: "not_performed",
      serviceNames: [{ nameEn: "Bath and haircut", nameEs: "Baño y recorte" }],
      notes: [said],
      photos: [shot],
    });
    expect(shown.latestVisit!.serviceDate).toBe((await appointment(visits[2]!)).serviceDate);
    expect(shown.earlierVisits.map((visit) => visit.appointmentId)).toEqual([visits[1], visits[0]]);
    expect(shown.earlierVisits[0]).toEqual({
      appointmentId: visits[1],
      serviceDate: (await appointment(visits[1]!)).serviceDate,
      outcome: "not_performed",
      serviceNames: [{ nameEn: "Bath and haircut", nameEs: "Baño y recorte" }],
    });
    expect(JSON.stringify(shown)).not.toContain(upcoming);
  });

  it("lists at most twenty visits before the last", async () => {
    const home = await household();
    const first = await book(home);
    await complete(first);
    // The same visit, copied into the past.
    await owner.query("BEGIN");
    try {
      await owner.query("SET LOCAL session_replication_role = replica");
      await owner.query(
        `INSERT INTO appointments
         SELECT (jsonb_populate_record(a, jsonb_build_object(
           'id', gen_random_uuid(),
           'service_date', a.service_date - n,
           'drop_off_from', a.drop_off_from - make_interval(days => n),
           'drop_off_to', a.drop_off_to - make_interval(days => n),
           'expected_pickup_at', a.expected_pickup_at - make_interval(days => n)))).*
         FROM appointments a, generate_series(1, 24) n WHERE a.id = $1`,
        [first],
      );
      await owner.query("COMMIT");
    } catch (error) {
      await owner.query("ROLLBACK");
      throw error;
    }
    const shown = await ok(await card(home.petId), 200, groomCardSchema);
    expect(shown.latestVisit!.appointmentId).toBe(first);
    expect(shown.earlierVisits).toHaveLength(20);
    const days = shown.earlierVisits.map((visit) => visit.serviceDate);
    expect(days).toEqual([...days].sort().reverse());
  });
});
