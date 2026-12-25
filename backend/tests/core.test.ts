import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import * as agreementsRoutes from "@/app/api/v1/businesses/[businessId]/agreements/route";
import * as agreementRoutes from "@/app/api/v1/businesses/[businessId]/agreements/[agreementId]/route";
import * as versionsRoutes from "@/app/api/v1/businesses/[businessId]/agreements/[agreementId]/versions/route";
import * as customersRoutes from "@/app/api/v1/businesses/[businessId]/customers/route";
import * as customerRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/route";
import * as consentsRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/consents/route";
import * as contactsRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/contacts/route";
import * as contactRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/contacts/[contactId]/route";
import * as mergeRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/merge/route";
import * as customerPetsRoutes from "@/app/api/v1/businesses/[businessId]/customers/[customerId]/pets/route";
import * as petRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/route";
import * as alertsRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/alerts/route";
import * as alertRemoveRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/alerts/[alertId]/remove/route";
import * as petPricesRoutes from "@/app/api/v1/businesses/[businessId]/pets/[petId]/service-prices/route";
import * as servicesRoutes from "@/app/api/v1/businesses/[businessId]/services/route";
import * as serviceRoutes from "@/app/api/v1/businesses/[businessId]/services/[serviceId]/route";
import * as surchargesRoutes from "@/app/api/v1/businesses/[businessId]/surcharges/route";
import * as surchargeRoutes from "@/app/api/v1/businesses/[businessId]/surcharges/[surchargeId]/route";
import {
  agreementListSchema,
  agreementSchema,
  consentSchema,
  contactSchema,
  createdCustomerSchema,
  customerPageSchema,
  customerSchema,
  petAlertSchema,
  petProfileSchema,
  petSchema,
  petServicePriceListSchema,
  serviceListSchema,
  serviceSchema,
  surchargeListSchema,
  surchargeSchema,
} from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase } from "@/server/db/client";
import { call, type CallOptions, refusal } from "./fixtures/http";
import { type Attempt, contract, describeRoles, peopleMaker, type Person, recordOperations, type Role } from "./fixtures/roles";
import { type Salon, seedSalon } from "./fixtures/salon";

const sent = vi.hoisted(() => [] as { code: string }[]);
vi.mock("@/server/auth/mailer", () => ({
  requireSender: () => undefined,
  sendSignInCode: vi.fn(async (_to: string, code: string) => {
    sent.push({ code });
  }),
}));

const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const { signedInPerson, memberWith } = peopleMaker(owner, sent);

let salon: Salon;
let other: Salon;
let merging: Salon;
let people: Record<Role, Person>;
let stranger: Omit<Person, "memberId">;
let outsider: Person;
let mergeOwner: Person;

type Options = CallOptions & { business?: string };
type Handler = Parameters<typeof call>[0];

/** Calls an operation of the salon under test. */
const at = (handler: Handler, method: string, path: string, options: Options = {}) => {
  const business = options.business ?? salon.business;
  return call(handler, method, `/businesses/${business}${path}`, {
    ...options,
    params: { businessId: business, ...options.params },
  });
};
const as = (role: Role, extra: Options = {}): Options => ({ token: people[role].token, ...extra });

/** The answer, checked against its status and its contract shape. */
async function ok<S extends z.ZodType>(response: Response, status: number, schema: S): Promise<z.infer<S>> {
  if (response.status !== status) expect(await response.json()).toBe(`an answer with status ${status}`);
  return schema.parse(await response.json());
}
/** A refusal that names exactly one field. */
async function field(response: Response, path: string, code = "invalid") {
  const body = await refusal(response, 422, "validation_failed");
  expect(body.fields).toEqual([{ path, code }]);
}
const version = async (table: string, id: string): Promise<number> =>
  (await owner.query(`SELECT version FROM ${table} WHERE id = $1`, [id])).rows[0].version;
const audits = async (entity: string, entityId: string): Promise<string[]> =>
  (
    await owner.query("SELECT action FROM audit_log WHERE entity = $1 AND entity_id = $2 ORDER BY occurred_at, id", [
      entity,
      entityId,
    ])
  ).rows.map((row) => row.action);

// ── Requests ────────────────────────────────────────────────────────────────

let phone = 1000;
const newService = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  nameEn: "De-shedding",
  nameEs: "Deslanado",
  kind: "main",
  bathMinutes: 30,
  finishMinutes: 30,
  prices: [{ size: "small", priceFromCents: 3000, priceToCents: 4500 }],
  ...extra,
});
const newSurcharge = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  nameEn: "Fleas",
  nameEs: "Pulgas",
  amountCents: 1500,
  ...extra,
});
const newAgreement = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  kind: "emergency_vet_authorization",
  nameEn: "Emergency vet",
  nameEs: "Veterinario de emergencia",
  firstVersion: { id: randomUUID(), textEn: "I authorize emergency care.", textEs: "Autorizo atención de emergencia." },
  ...extra,
});
const newContact = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  name: "Iris Nieves",
  phone: `+1787555${phone++}`,
  language: "es",
  ...extra,
});
const newPet = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  name: "Luna",
  species: "dog",
  size: "medium",
  ...extra,
});
const newCustomer = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  name: "Nieves",
  contacts: [newContact()],
  ...extra,
});

const customerPath = (id: string, rest = "") => ({ path: `/customers/${id}${rest}`, params: { customerId: id } });
const petPath = (id: string, rest = "") => ({ path: `/pets/${id}${rest}`, params: { petId: id } });

async function addCustomer(extra: Record<string, unknown> = {}, options: Options = as("owner")) {
  const body = newCustomer(extra);
  const created = await ok(
    await at(customersRoutes.POST, "POST", "/customers", { ...options, body }),
    201,
    createdCustomerSchema,
  );
  return { body, ...created };
}
async function addPet(customerId: string, extra: Record<string, unknown> = {}, options: Options = as("owner")) {
  const { path, params } = customerPath(customerId, "/pets");
  return ok(await at(customerPetsRoutes.POST, "POST", path, { ...options, params, body: newPet(extra) }), 201, petSchema);
}
async function customer(id: string, options: Options = as("owner")) {
  const { path, params } = customerPath(id);
  return ok(await at(customerRoutes.GET, "GET", path, { ...options, params }), 200, customerSchema);
}
async function profile(id: string, options: Options = as("owner")) {
  const { path, params } = petPath(id);
  return ok(await at(petRoutes.GET, "GET", path, { ...options, params }), 200, petProfileSchema);
}
async function find(query: string, options: Options = as("owner")) {
  return ok(await at(customersRoutes.GET, "GET", `/customers${query}`, options), 200, customerPageSchema);
}

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.throttle CASCADE');
  salon = await seedSalon("salon", "es");
  other = await seedSalon("elsewhere", "en");
  merging = await seedSalon("merging", "en");
  people = {
    owner: await memberWith("owner", salon.business),
    front_desk: await memberWith("front_desk", salon.business),
    groomer: await memberWith("groomer", salon.business),
  };
  stranger = await signedInPerson();
  outsider = await memberWith("owner", other.business);
  mergeOwner = await memberWith("owner", merging.business);
  // The groomer under test grooms the seeded pet, Coco.
  await owner.query("UPDATE appointments SET groomer_id = $1 WHERE id = $2", [people.groomer.memberId, salon.appointment]);
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

// ── Every role tries every operation ────────────────────────────────────────

const attempts: Attempt[] = [
  { operationId: "listServices", handler: servicesRoutes.GET, method: "GET", request: async () => ({ path: "/services" }) },
  {
    operationId: "createService",
    handler: servicesRoutes.POST,
    method: "POST",
    request: async () => ({ path: "/services", body: newService() }),
  },
  {
    operationId: "updateService",
    handler: serviceRoutes.PATCH,
    method: "PATCH",
    request: async () => ({
      path: `/services/${salon.nails}`,
      params: { serviceId: salon.nails },
      body: { version: await version("services", salon.nails), finishMinutes: 15 },
    }),
  },
  { operationId: "listSurcharges", handler: surchargesRoutes.GET, method: "GET", request: async () => ({ path: "/surcharges" }) },
  {
    operationId: "createSurcharge",
    handler: surchargesRoutes.POST,
    method: "POST",
    request: async () => ({ path: "/surcharges", body: newSurcharge() }),
  },
  {
    operationId: "updateSurcharge",
    handler: surchargeRoutes.PATCH,
    method: "PATCH",
    request: async () => ({
      path: `/surcharges/${salon.matting}`,
      params: { surchargeId: salon.matting },
      body: { version: await version("surcharges", salon.matting), amountCents: 2500 },
    }),
  },
  { operationId: "listAgreements", handler: agreementsRoutes.GET, method: "GET", request: async () => ({ path: "/agreements" }) },
  {
    operationId: "createAgreement",
    handler: agreementsRoutes.POST,
    method: "POST",
    request: async () => ({ path: "/agreements", body: newAgreement() }),
  },
  {
    operationId: "updateAgreement",
    handler: agreementRoutes.PATCH,
    method: "PATCH",
    request: async () => ({
      path: `/agreements/${salon.agreement}`,
      params: { agreementId: salon.agreement },
      body: { version: await version("agreements", salon.agreement), required: true },
    }),
  },
  {
    operationId: "publishAgreementVersion",
    handler: versionsRoutes.POST,
    method: "POST",
    request: async () => ({
      path: `/agreements/${salon.agreement}/versions`,
      params: { agreementId: salon.agreement },
      body: { id: randomUUID(), textEn: "A newer text.", textEs: "Un texto más nuevo." },
    }),
  },
  { operationId: "listCustomers", handler: customersRoutes.GET, method: "GET", request: async () => ({ path: "/customers" }) },
  {
    operationId: "createCustomer",
    handler: customersRoutes.POST,
    method: "POST",
    request: async () => ({ path: "/customers", body: newCustomer() }),
  },
  // The seeded household has Coco, who is on the groomer's assignments.
  { operationId: "getCustomer", handler: customerRoutes.GET, method: "GET", request: async () => customerPath(salon.customer) },
  {
    operationId: "updateCustomer",
    handler: customerRoutes.PATCH,
    method: "PATCH",
    request: async () => ({
      ...customerPath(salon.customer),
      body: { version: await version("customers", salon.customer), name: "Vega" },
    }),
  },
  {
    operationId: "mergeCustomers",
    handler: mergeRoutes.POST,
    method: "POST",
    request: async () => {
      const duplicate = randomUUID();
      await owner.query("INSERT INTO customers (business_id, id, name) VALUES ($1, $2, 'Vega again')", [
        salon.business,
        duplicate,
      ]);
      return { ...customerPath(duplicate, "/merge"), body: { intoCustomerId: salon.customer } };
    },
  },
  {
    operationId: "createContact",
    handler: contactsRoutes.POST,
    method: "POST",
    request: async () => ({ ...customerPath(salon.customer, "/contacts"), body: newContact() }),
  },
  {
    operationId: "updateContact",
    handler: contactRoutes.PATCH,
    method: "PATCH",
    request: async () => ({
      path: `/customers/${salon.customer}/contacts/${salon.contact}`,
      params: { customerId: salon.customer, contactId: salon.contact },
      body: { version: await version("customer_contacts", salon.contact), isEmergency: true },
    }),
  },
  {
    operationId: "recordConsent",
    handler: consentsRoutes.POST,
    method: "POST",
    request: async () => ({
      ...customerPath(salon.customer, "/consents"),
      body: { id: randomUUID(), kind: "marketing_messages", granted: true, source: "in_person" },
    }),
  },
  {
    operationId: "createPet",
    handler: customerPetsRoutes.POST,
    method: "POST",
    request: async () => ({ ...customerPath(salon.customer, "/pets"), body: newPet() }),
  },
  { operationId: "getPet", handler: petRoutes.GET, method: "GET", request: async () => petPath(salon.pet) },
  {
    operationId: "updatePet",
    handler: petRoutes.PATCH,
    method: "PATCH",
    request: async () => ({ ...petPath(salon.pet), body: { version: await version("pets", salon.pet), weightGrams: 6200 } }),
  },
  {
    operationId: "addPetAlert",
    handler: alertsRoutes.POST,
    method: "POST",
    request: async () => ({
      ...petPath(salon.pet, "/alerts"),
      body: { id: randomUUID(), code: "other", detail: "Dislikes the dryer", detailLanguage: "en" },
    }),
  },
  {
    operationId: "removePetAlert",
    handler: alertRemoveRoutes.POST,
    method: "POST",
    request: async () => {
      const alert = randomUUID();
      await owner.query(
        "INSERT INTO pet_alerts (business_id, id, pet_id, code, detail, detail_language, created_by) VALUES ($1, $2, $3, 'other', 'Old note', 'en', $4)",
        [salon.business, alert, salon.pet, salon.owner],
      );
      return { path: `/pets/${salon.pet}/alerts/${alert}/remove`, params: { petId: salon.pet, alertId: alert } };
    },
  },
  {
    operationId: "replacePetServicePrices",
    handler: petPricesRoutes.PUT,
    method: "PUT",
    request: async () => ({
      ...petPath(salon.pet, "/service-prices"),
      body: { prices: [{ serviceId: salon.bath, priceCents: 5000, durationMinutes: null }] },
    }),
  },
];

describe("roles", () => {
  it("covers every service, customer and pet operation of the contract, with the ones tested beside files", () => {
    const expected = [...contract].filter(([, rule]) => ["catalog", "clients", "pets"].includes(rule.tag)).map(([id]) => id);
    expect([...attempts.map((attempt) => attempt.operationId), ...recordOperations].sort()).toEqual(expected.sort());
  });

  describeRoles(attempts, () => ({ business: salon.business, people, stranger, outsider }));
});

// ── Services, extra charges and agreements ──────────────────────────────────

describe("services", () => {
  const list = async (query = "") =>
    (await ok(await at(servicesRoutes.GET, "GET", `/services${query}`, as("groomer")), 200, serviceListSchema)).items;
  const create = (body: Record<string, unknown>) => at(servicesRoutes.POST, "POST", "/services", as("owner", { body }));
  const update = (id: string, body: Record<string, unknown>, options: Options = as("owner")) =>
    at(serviceRoutes.PATCH, "PATCH", `/services/${id}`, { ...options, params: { serviceId: id }, body });

  it("tells whoever receives an answer or a refusal to keep no copy of it", async () => {
    const answered = await at(servicesRoutes.GET, "GET", "/services", as("groomer"));
    expect(answered.status).toBe(200);
    expect(answered.headers.get("cache-control")).toBe("no-store");
    const refused = await at(servicesRoutes.POST, "POST", "/services", as("groomer", { body: newService() }));
    expect(refused.status).toBe(403);
    expect(refused.headers.get("cache-control")).toBe("no-store");
  });

  it("adds a service at the end of the list, with a price for each size sent", async () => {
    const body = newService({
      prices: [
        { size: "large", priceFromCents: 6000, priceToCents: 6000 },
        { size: "small", priceFromCents: 3000, priceToCents: 4500 },
      ],
    });
    const created = await ok(await create(body), 201, serviceSchema);
    expect(created).toMatchObject({ id: body.id, nameEs: "Deslanado", retiredAt: null, version: 1 });
    expect(created.prices.map((price) => price.size)).toEqual(["small", "large"]);
    const all = await list();
    expect(all.at(-1)!.id).toBe(body.id);
    expect(created.position).toBeGreaterThan(all[0]!.position);
    expect(await audits("service", body.id)).toEqual(["created"]);
  });

  it("refuses a service that could not be booked or priced", async () => {
    const taken = newService();
    await ok(await create(taken), 201, serviceSchema);
    await field(await create(newService({ id: taken.id })), "id", "taken");
    const body = await refusal(await create(newService({ bathMinutes: 0, finishMinutes: 0 })), 422, "validation_failed");
    expect(body.fields?.map((entry) => entry.path)).toEqual(["bathMinutes", "finishMinutes"]);
    const price = { size: "small", priceFromCents: 3000, priceToCents: 4500 };
    await field(await create(newService({ prices: [price, { ...price, priceFromCents: 1 }] })), "prices.1.size", "taken");
    await field(await create(newService({ prices: [{ ...price, priceToCents: 2999 }] })), "prices.0.priceToCents");
    await field(await create(newService({ bathMinutes: 40000 })), "bathMinutes", "too_long");
    await field(await create(newService({ prices: [{ ...price, size: "giant" }] })), "prices.0.size");
  });

  it("changes a service and its prices, raising the version each time", async () => {
    const body = newService();
    await ok(await create(body), 201, serviceSchema);
    const renamed = await ok(await update(body.id, { version: 1, nameEn: "De-shed" }), 200, serviceSchema);
    expect(renamed).toMatchObject({ nameEn: "De-shed", version: 2, prices: body.prices });

    const prices = [{ size: "medium", priceFromCents: 4000, priceToCents: 5000 }];
    const repriced = await ok(await update(body.id, { version: 2, prices }), 200, serviceSchema);
    expect(repriced).toMatchObject({ version: 3, prices });
    // The same prices again change nothing and leave no record.
    expect(await ok(await update(body.id, { version: 3, prices }), 200, serviceSchema)).toEqual(repriced);
    expect(await audits("service", body.id)).toEqual(["created", "updated", "updated"]);

    await refusal(await update(body.id, { version: 2, nameEn: "Late" }), 409, "version_conflict");
    const zero = await refusal(await update(body.id, { version: 3, bathMinutes: 0, finishMinutes: 0 }), 422, "validation_failed");
    expect(zero.fields).toHaveLength(2);
    await refusal(await update(randomUUID(), { version: 1, nameEn: "Nobody" }), 404, "not_found");
    await refusal(await update(other.bath, { version: 1, nameEn: "Not ours" }), 404, "not_found");
  });

  it("retires a service, which leaves the list until it is asked for, and brings it back", async () => {
    const body = newService();
    await ok(await create(body), 201, serviceSchema);
    const retired = await ok(await update(body.id, { version: 1, retired: true }), 200, serviceSchema);
    expect(retired.retiredAt).not.toBeNull();
    expect((await list()).map((service) => service.id)).not.toContain(body.id);
    expect((await list("?includeRetired=true")).map((service) => service.id)).toContain(body.id);
    expect((await list("?includeRetired=false")).map((service) => service.id)).not.toContain(body.id);
    await field(await at(servicesRoutes.GET, "GET", "/services?includeRetired=maybe", as("owner")), "includeRetired");
    const back = await ok(await update(body.id, { version: 2, retired: false }), 200, serviceSchema);
    expect(back).toMatchObject({ retiredAt: null, version: 3 });
  });
});

describe("extra charges", () => {
  const update = (id: string, body: Record<string, unknown>) =>
    at(surchargeRoutes.PATCH, "PATCH", `/surcharges/${id}`, as("owner", { params: { surchargeId: id }, body }));

  it("adds, changes and retires an extra charge", async () => {
    const body = newSurcharge();
    const created = await ok(await at(surchargesRoutes.POST, "POST", "/surcharges", as("owner", { body })), 201, surchargeSchema);
    expect(created).toMatchObject({ ...body, retiredAt: null, version: 1 });
    await field(await at(surchargesRoutes.POST, "POST", "/surcharges", as("owner", { body })), "id", "taken");
    await field(
      await at(surchargesRoutes.POST, "POST", "/surcharges", as("owner", { body: newSurcharge({ amountCents: 0 }) })),
      "amountCents",
      "too_short",
    );

    expect(await ok(await update(body.id, { version: 1, amountCents: 2000 }), 200, surchargeSchema)).toMatchObject({
      amountCents: 2000,
      version: 2,
    });
    await refusal(await update(body.id, { version: 1, amountCents: 2100 }), 409, "version_conflict");
    await ok(await update(body.id, { version: 2, retired: true }), 200, surchargeSchema);
    const shown = async (query: string) =>
      (await ok(await at(surchargesRoutes.GET, "GET", `/surcharges${query}`, as("front_desk")), 200, surchargeListSchema)).items
        .map((surcharge) => surcharge.id)
        .includes(body.id);
    expect([await shown(""), await shown("?includeRetired=true")]).toEqual([false, true]);
    await refusal(await update(other.matting, { version: 1, amountCents: 1 }), 404, "not_found");
  });
});

describe("agreements", () => {
  const update = (id: string, body: Record<string, unknown>) =>
    at(agreementRoutes.PATCH, "PATCH", `/agreements/${id}`, as("owner", { params: { agreementId: id }, body }));
  const publish = (id: string, body: Record<string, unknown>) =>
    at(versionsRoutes.POST, "POST", `/agreements/${id}/versions`, as("owner", { params: { agreementId: id }, body }));

  it("adds an agreement with its first text, and publishes a newer text as the next version", async () => {
    const body = newAgreement();
    const created = await ok(await at(agreementsRoutes.POST, "POST", "/agreements", as("owner", { body })), 201, agreementSchema);
    expect(created).toMatchObject({ id: body.id, required: false, version: 1 });
    expect(created.currentVersion).toMatchObject({ id: body.firstVersion.id, number: 1, textEs: body.firstVersion.textEs });

    const next = { id: randomUUID(), textEn: "I authorize care up to $500.", textEs: "Autorizo atención hasta $500." };
    const published = await ok(await publish(body.id, next), 201, agreementSchema);
    expect(published.version).toBe(2);
    expect(published.currentVersion).toMatchObject({ id: next.id, number: 2, textEn: next.textEn });
    // The first text is kept: signed copies point at the version they were signed with.
    const { rows } = await owner.query("SELECT number FROM agreement_versions WHERE agreement_id = $1 ORDER BY number", [body.id]);
    expect(rows.map((row) => row.number)).toEqual([1, 2]);
    const listed = (await ok(await at(agreementsRoutes.GET, "GET", "/agreements", as("groomer")), 200, agreementListSchema)).items;
    expect(listed.find((agreement) => agreement.id === body.id)!.currentVersion.number).toBe(2);

    await field(await publish(body.id, next), "id", "taken");
    // The numbering has an end, and reaching it is refused, not an error.
    await owner.query("UPDATE agreement_versions SET number = 32767 WHERE id = $1", [next.id]);
    await field(await publish(body.id, { ...next, id: randomUUID() }), "agreementId", "too_long");
    await owner.query("UPDATE agreement_versions SET number = 2 WHERE id = $1", [next.id]);
    await field(await publish(body.id, { ...next, id: randomUUID(), textEs: " " }), "textEs", "too_short");
    await refusal(await publish(randomUUID(), { ...next, id: randomUUID() }), 404, "not_found");
    await field(
      await at(agreementsRoutes.POST, "POST", "/agreements", as("owner", { body: newAgreement({ firstVersion: next }) })),
      "firstVersion.id",
      "taken",
    );
    await field(await at(agreementsRoutes.POST, "POST", "/agreements", as("owner", { body })), "id", "taken");
  });

  it("makes an agreement required, retires it, and keeps it in the list", async () => {
    const body = newAgreement();
    await ok(await at(agreementsRoutes.POST, "POST", "/agreements", as("owner", { body })), 201, agreementSchema);
    expect(await ok(await update(body.id, { version: 1, required: true }), 200, agreementSchema)).toMatchObject({
      required: true,
      version: 2,
    });
    const retired = await ok(await update(body.id, { version: 2, retired: true }), 200, agreementSchema);
    expect(retired.retiredAt).not.toBeNull();
    const listed = (await ok(await at(agreementsRoutes.GET, "GET", "/agreements", as("owner")), 200, agreementListSchema)).items;
    expect(listed.find((agreement) => agreement.id === body.id)!.retiredAt).not.toBeNull();
    await refusal(await update(body.id, { version: 1, required: false }), 409, "version_conflict");
    expect(await audits("agreement", body.id)).toEqual(["created", "updated", "updated"]);
  });
});

// ── Customers ───────────────────────────────────────────────────────────────

describe("households", () => {
  it("adds a household with its contacts and pets, the first contact as the primary one", async () => {
    const second = newContact({ name: "Pedro Nieves", email: "pedro@correo.example", channel: "email", mayPickUp: true });
    const pet = newPet({ preferences: "Corte corto", preferencesLanguage: "es", weightGrams: 9000 });
    const { body, customer: created, possibleDuplicates } = await addCustomer({
      contacts: [newContact({ channel: "whatsapp" }), second],
      pets: [pet],
    });
    expect(possibleDuplicates).toEqual([]);
    expect(created).toMatchObject({ id: body.id, name: "Nieves", archivedAt: null, mergedIntoId: null, version: 1, noShowCount: 0 });
    expect(created.contacts.map((contact) => [contact.name, contact.isPrimary, contact.channel])).toEqual([
      ["Iris Nieves", true, "whatsapp"],
      ["Pedro Nieves", false, "email"],
    ]);
    expect(created.pets).toEqual([{ id: pet.id, name: "Luna", species: "dog", size: "medium", status: "active", alertCodes: [] }]);
    expect((await profile(pet.id)).pet).toMatchObject({ preferences: "Corte corto", preferencesLanguage: "es", weightGrams: 9000 });
    expect(await audits("customer", body.id)).toEqual(["created"]);
    expect(await audits("pet", pet.id)).toEqual(["created"]);
  });

  it("warns about households that share a phone or an email, and adds the new one anyway", async () => {
    const first = await addCustomer({ contacts: [newContact({ email: "Shared@Correo.example" })] });
    const samePhone = await addCustomer({ name: "Nieves 2", contacts: [newContact({ phone: first.body.contacts[0]!.phone })] });
    expect(samePhone.possibleDuplicates.map((duplicate) => duplicate.id)).toEqual([first.body.id]);
    const sameEmail = await addCustomer({ name: "Nieves 3", contacts: [newContact({ email: "shared@correo.EXAMPLE" })] });
    expect(sameEmail.possibleDuplicates.map((duplicate) => duplicate.id)).toEqual([first.body.id]);
    // A phone used in another salon is not a duplicate here.
    const elsewhere = await addCustomer({ contacts: [newContact({ phone: "+17875550123" })] }, { token: outsider.token, business: other.business });
    expect(elsewhere.possibleDuplicates.map((duplicate) => duplicate.id)).toEqual([other.customer]);
  });

  it("refuses a household it could not keep whole, and keeps nothing of it", async () => {
    const create = (body: Record<string, unknown>) => at(customersRoutes.POST, "POST", "/customers", as("front_desk", { body }));
    const before = (await owner.query("SELECT count(*)::int AS n FROM customers WHERE business_id = $1", [salon.business])).rows[0].n;
    const contact = newContact();
    await field(await create(newCustomer({ contacts: [contact, { ...contact, name: "Twice" }] })), "contacts.1.id", "taken");
    await field(await create(newCustomer({ contacts: [newContact({ id: salon.contact })] })), "contacts.0.id", "taken");
    await field(await create(newCustomer({ contacts: [newContact({ phone: undefined, channel: "sms" })] })), "contacts.0.channel");
    await field(await create(newCustomer({ contacts: [newContact({ channel: "email" })] })), "contacts.0.channel");
    await field(await create(newCustomer({ contacts: [] })), "contacts", "too_short");
    await field(await create(newCustomer({ contacts: [newContact({ phone: "787-555-0100" })] })), "contacts.0.phone");
    await field(await create(newCustomer({ pets: [newPet({ preferences: "Short" })] })), "pets.0.preferencesLanguage", "required");
    await field(await create(newCustomer({ pets: [newPet({ preferredGroomerId: other.groomer })] })), "pets.0.preferredGroomerId");
    await field(await create(newCustomer({ pets: [newPet({ id: salon.pet })] })), "pets.0.id", "taken");
    await field(await create(newCustomer({ id: salon.customer })), "id", "taken");
    // Lists have an end, and a value of the wrong kind is not a missing one.
    await field(await create(newCustomer({ contacts: Array.from({ length: 21 }, () => newContact()) })), "contacts", "too_long");
    await field(await create(newCustomer({ pets: Array.from({ length: 21 }, () => newPet()) })), "pets", "too_long");
    await field(await create(newCustomer({ name: 5 })), "name");
    await field(await create(newCustomer({ name: undefined })), "name", "required");
    const after = (await owner.query("SELECT count(*)::int AS n FROM customers WHERE business_id = $1", [salon.business])).rows[0].n;
    expect(after).toBe(before);
  });

  it("renames a household, archives it and brings it back", async () => {
    const { body } = await addCustomer();
    const update = (change: Record<string, unknown>) =>
      at(customerRoutes.PATCH, "PATCH", `/customers/${body.id}`, as("front_desk", { params: { customerId: body.id }, body: change }));
    expect(await ok(await update({ version: 1, name: "Nieves Ortiz" }), 200, customerSchema)).toMatchObject({
      name: "Nieves Ortiz",
      version: 2,
    });
    const archived = await ok(await update({ version: 2, archived: true }), 200, customerSchema);
    expect(archived.archivedAt).not.toBeNull();
    // An archived household still shows in the list, marked.
    expect((await find("?search=Nieves%20Ortiz")).items.map((item) => [item.id, item.archivedAt !== null])).toEqual([[body.id, true]]);
    expect(await ok(await update({ version: 3, archived: false }), 200, customerSchema)).toMatchObject({ archivedAt: null, version: 4 });
    await refusal(await update({ version: 1, name: "Late" }), 409, "version_conflict");
    await refusal(
      await at(customerRoutes.PATCH, "PATCH", `/customers/${other.customer}`, as("owner", { params: { customerId: other.customer }, body: { version: 1, name: "Not ours" } })),
      404,
      "not_found",
    );
    await refusal(await at(customerRoutes.GET, "GET", `/customers/${other.customer}`, as("owner", { params: { customerId: other.customer } })), 404, "not_found");
  });
});

describe("finding households", () => {
  it("finds a household by its name, a contact's name, phone or email, or a pet's name", async () => {
    const { body } = await addCustomer({
      name: "Zorrilla",
      contacts: [newContact({ name: "Yadira Colón", phone: "+17875559876", email: "yadira@buzon.example" })],
      pets: [newPet({ name: "Canela" })],
    });
    for (const search of ["zorri", "YADIRA col", "(787) 555-9876", "5559876", "Yadira@Buzon", "canel"]) {
      const page = await find(`?search=${encodeURIComponent(search)}`);
      expect([search, page.items.map((item) => item.id)]).toEqual([search, [body.id]]);
    }
    const [found] = (await find("?search=zorrilla")).items;
    expect(found).toMatchObject({ name: "Zorrilla", primaryContact: { name: "Yadira Colón", phone: "+17875559876" } });
    expect(found!.pets.map((pet) => pet.name)).toEqual(["Canela"]);
    // Characters with a meaning in a search pattern are taken as written.
    for (const search of ["%", "_", "zorr%lla", "nobody at all"]) {
      expect([search, (await find(`?search=${encodeURIComponent(search)}`)).items]).toEqual([search, []]);
    }
    // Another salon's households are never found.
    expect((await find("?search=zorrilla", { token: outsider.token, business: other.business })).items).toEqual([]);
  });

  it("finds a name with accents by a search without them, and the other way round", async () => {
    const id = randomUUID();
    await owner.query("INSERT INTO customers (business_id, id, name) VALUES ($1, $2, 'Hogar Ibáñez')", [salon.business, id]);
    await owner.query(
      `INSERT INTO customer_contacts (business_id, id, customer_id, name, email, language, is_primary)
       VALUES ($1, gen_random_uuid(), $2, 'María Güemes Muñoz', 'jose@tilde.example', 'es', true)`,
      [salon.business, id],
    );
    // The ñ of the pet is an n and a separate mark, the way some keyboards send it.
    await owner.query("INSERT INTO pets (business_id, customer_id, name, species, size) VALUES ($1, $2, $3, 'dog', 'small')", [
      salon.business,
      id,
      "Pin\u0303a Colá",
    ]);
    for (const search of ["ibanez", "IBÁÑEZ", "maria guemes", "María", "munoz", "Muñoz", "pina cola", "piña", "jose@tilde"]) {
      const page = await find(`?search=${encodeURIComponent(search)}`);
      expect([search, page.items.map((item) => item.id)]).toEqual([search, expect.arrayContaining([id])]);
    }
    expect((await find("?search=ibanes")).items).toEqual([]);
    expect((await find("?search=ibanez", { token: outsider.token, business: other.business })).items).toEqual([]);
  });

  it("lists by name whatever the letter case, one page after another, each household once", async () => {
    for (const name of ["Paging b", "paging A", "PAGING d", "Paging c", "paging e"]) await addCustomer({ name });
    const names: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await find(`?search=paging&limit=2${cursor ? `&cursor=${cursor}` : ""}`);
      expect(page.items.length).toBeLessThanOrEqual(2);
      names.push(...page.items.map((item) => item.name));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor);
    expect(names).toEqual(["paging A", "Paging b", "Paging c", "PAGING d", "paging e"]);
    expect(pages).toBe(3);

    const bad = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    for (const cursor of ["not a cursor", bad(["a"]), bad(["a", "not-an-id"]), bad([5, randomUUID()]), bad(["a\u0000", randomUUID()])]) {
      await field(await at(customersRoutes.GET, "GET", `/customers?cursor=${cursor}`, as("owner")), "cursor");
    }
    await field(await at(customersRoutes.GET, "GET", "/customers?limit=101", as("owner")), "limit", "too_long");
  });
});

describe("contacts", () => {
  const add = (customerId: string, body: Record<string, unknown>) =>
    at(contactsRoutes.POST, "POST", `/customers/${customerId}/contacts`, as("front_desk", { params: { customerId }, body }));
  const update = (customerId: string, contactId: string, body: Record<string, unknown>) =>
    at(contactRoutes.PATCH, "PATCH", `/customers/${customerId}/contacts/${contactId}`, as("front_desk", { params: { customerId, contactId }, body }));
  const primaryOf = async (customerId: string) => (await customer(customerId)).contacts.filter((contact) => contact.isPrimary).map((contact) => contact.id);

  it("adds a contact, and a new primary contact takes the place of the old one", async () => {
    const { body } = await addCustomer();
    const first = body.contacts[0]!.id;
    const extra = newContact({ name: "Abuela Carmen", isEmergency: true });
    expect(await ok(await add(body.id, extra), 201, contactSchema)).toMatchObject({ id: extra.id, isPrimary: false, isEmergency: true, version: 1 });
    expect(await primaryOf(body.id)).toEqual([first]);

    const next = newContact({ name: "Pedro Nieves", isPrimary: true });
    expect((await ok(await add(body.id, next), 201, contactSchema)).isPrimary).toBe(true);
    expect(await primaryOf(body.id)).toEqual([next.id]);

    await field(await add(body.id, next), "id", "taken");
    await field(await add(body.id, newContact({ channel: "email" })), "channel");
    await refusal(await add(randomUUID(), newContact()), 404, "not_found");
    await refusal(await add(other.customer, newContact()), 404, "not_found");
  });

  it("changes a contact, and keeps one primary contact who is not archived", async () => {
    const second = newContact({ name: "Pedro Nieves" });
    const { body } = await addCustomer({ contacts: [newContact(), second] });
    const first = body.contacts[0]!.id;

    // The primary contact cannot lose the mark or be archived while it is the only one.
    await field(await update(body.id, first, { version: 1, isPrimary: false }), "isPrimary", "last_primary");
    await field(await update(body.id, first, { version: 1, archived: true }), "archived", "last_primary");

    const promoted = await ok(await update(body.id, second.id, { version: 1, isPrimary: true, email: "pedro@correo.example", channel: "email" }), 200, contactSchema);
    expect(promoted).toMatchObject({ isPrimary: true, channel: "email", version: 2 });
    expect(await primaryOf(body.id)).toEqual([second.id]);
    // The first contact was changed by the promotion, so its version moved.
    const archived = await ok(await update(body.id, first, { version: 2, archived: true }), 200, contactSchema);
    expect(archived.archivedAt).not.toBeNull();
    await field(await update(body.id, first, { version: 3, isPrimary: true }), "isPrimary");
    // Brought back and made primary in one step.
    expect(await ok(await update(body.id, first, { version: 3, archived: false, isPrimary: true }), 200, contactSchema)).toMatchObject({
      isPrimary: true,
      archivedAt: null,
    });
    expect(await primaryOf(body.id)).toEqual([first]);

    // The channel must stay reachable.
    await field(await update(body.id, second.id, { version: 3, email: null }), "channel");
    expect(await ok(await update(body.id, second.id, { version: 3, email: null, channel: null }), 200, contactSchema)).toMatchObject({
      email: null,
      channel: null,
    });
    await refusal(await update(body.id, second.id, { version: 1, name: "Late" }), 409, "version_conflict");
    // A contact is reached through its own household only.
    await refusal(await update(salon.customer, second.id, { version: 4, name: "Wrong door" }), 404, "not_found");
    expect(await audits("contact", second.id)).toEqual(["updated", "updated"]);
  });
});

describe("consents", () => {
  it("adds each answer and shows the latest one for each question", async () => {
    const pet = newPet();
    const { body } = await addCustomer({ pets: [pet] });
    const record = (answer: Record<string, unknown>, customerId = body.id) =>
      at(consentsRoutes.POST, "POST", `/customers/${customerId}/consents`, as("front_desk", { params: { customerId }, body: { id: randomUUID(), source: "in_person", ...answer } }));
    const yes = await ok(await record({ kind: "report_card_photos", granted: true, petId: pet.id }), 201, consentSchema);
    expect(yes).toMatchObject({ customerId: body.id, petId: pet.id, contactId: null, recordedBy: people.front_desk.memberId });
    const no = await ok(await record({ kind: "report_card_photos", granted: false, petId: pet.id, source: "phone" }), 201, consentSchema);
    const messages = await ok(await record({ kind: "appointment_messages", granted: true, contactId: body.contacts[0]!.id }), 201, consentSchema);
    const inForce = (await customer(body.id)).consents;
    expect(inForce.map((consent) => consent.id).sort()).toEqual([no.id, messages.id].sort());
    // Both answers are kept.
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM consents WHERE customer_id = $1", [body.id]);
    expect(rows[0].n).toBe(3);

    await field(await record({ kind: "marketing_messages", granted: true, contactId: salon.contact }), "contactId");
    await field(await record({ kind: "report_card_photos", granted: true, petId: salon.pet }), "petId");
    await field(await record({ id: yes.id, kind: "marketing_messages", granted: true }), "id", "taken");
    await field(await record({ kind: "everything", granted: true }), "kind");
    await refusal(await record({ kind: "marketing_messages", granted: true }, randomUUID()), 404, "not_found");
  });
});

// ── Pets ────────────────────────────────────────────────────────────────────

describe("pets", () => {
  const update = (id: string, body: Record<string, unknown>, options: Options = as("front_desk")) =>
    at(petRoutes.PATCH, "PATCH", `/pets/${id}`, { ...options, params: { petId: id }, body });

  it("adds a pet to a household and shows its profile", async () => {
    const { body } = await addCustomer();
    const pet = await addPet(body.id, { name: "Toby", species: "cat", size: "small", birthDate: "2021-05-01", birthDateIsApproximate: true });
    expect(pet).toMatchObject({ customerId: body.id, name: "Toby", status: "active", birthDate: "2021-05-01", preferences: null, version: 1 });
    const shown = await profile(pet.id);
    expect(shown).toMatchObject({ pet, alerts: [], servicePrices: [], documents: [], requiredDocuments: [] });
    expect((await customer(body.id)).pets.map((entry) => entry.name)).toEqual(["Toby"]);

    const add = (customerId: string, extra: Record<string, unknown>) =>
      at(customerPetsRoutes.POST, "POST", `/customers/${customerId}/pets`, as("owner", { params: { customerId }, body: newPet(extra) }));
    await field(await add(body.id, { id: pet.id }), "id", "taken");
    await field(await add(body.id, { species: "bird" }), "species");
    await field(await add(body.id, { weightGrams: 0 }), "weightGrams", "too_short");
    await field(await add(body.id, { birthDate: "0000-01-01" }), "birthDate");
    await field(await add(body.id, { preferredGroomerId: salon.customer }), "preferredGroomerId");
    await refusal(await add(randomUUID(), {}), 404, "not_found");
    await refusal(await add(other.customer, {}), 404, "not_found");
  });

  it("changes a pet, and keeps its preferences with the language they were written in", async () => {
    const { body } = await addCustomer();
    const pet = await addPet(body.id);
    const sized = await ok(await update(pet.id, { version: 1, size: "large", preferredGroomerId: salon.groomer }), 200, petSchema);
    expect(sized).toMatchObject({ size: "large", preferredGroomerId: salon.groomer, version: 2 });

    await field(await update(pet.id, { version: 2, preferences: "Orejas largas" }), "preferencesLanguage", "required");
    const written = await ok(await update(pet.id, { version: 2, preferences: "Orejas largas", preferencesLanguage: "es" }), 200, petSchema);
    expect(written).toMatchObject({ preferences: "Orejas largas", preferencesLanguage: "es", preferencesTranslation: null, version: 3 });
    // A translation that was filled in is dropped when the text changes.
    await owner.query("UPDATE pets SET preferences_translation = 'Long ears' WHERE id = $1", [pet.id]);
    await field(await update(pet.id, { version: 4, preferences: "Orejas cortas" }), "preferencesLanguage", "required");
    const rewritten = await ok(await update(pet.id, { version: 4, preferences: "Orejas cortas", preferencesLanguage: "es" }), 200, petSchema);
    expect(rewritten.preferencesTranslation).toBeNull();
    const cleared = await ok(await update(pet.id, { version: 5, preferences: null, preferredGroomerId: null }), 200, petSchema);
    expect(cleared).toMatchObject({ preferences: null, preferencesLanguage: null, preferredGroomerId: null });

    const gone = await ok(await update(pet.id, { version: 6, status: "deceased" }), 200, petSchema);
    expect(gone.status).toBe("deceased");
    expect((await customer(body.id)).pets[0]!.status).toBe("deceased");
    // Sending what is already there changes nothing.
    expect(await ok(await update(pet.id, { version: 7, status: "deceased" }), 200, petSchema)).toEqual(gone);

    await refusal(await update(pet.id, { version: 1, name: "Late" }), 409, "version_conflict");
    await field(await update(pet.id, { version: 7, preferredGroomerId: other.groomer }), "preferredGroomerId");
    await field(await update(pet.id, { version: 7, usualIntervalWeeks: 40000 }), "usualIntervalWeeks", "too_long");
    await refusal(await update(other.pet, { version: 1, name: "Not ours" }), 404, "not_found");
    await refusal(await at(petRoutes.GET, "GET", `/pets/${other.pet}`, as("owner", { params: { petId: other.pet } })), 404, "not_found");
  });

  it("shows where a pet stands on the documents the salon requires", async () => {
    const { body } = await addCustomer();
    const pet = await addPet(body.id);
    await owner.query("UPDATE businesses SET requires_vaccination_record = true WHERE id = $1", [salon.business]);
    try {
      expect((await profile(pet.id)).requiredDocuments).toEqual([{ kind: "vaccination_record", state: "missing" }]);
      const document = randomUUID();
      await owner.query(
        `INSERT INTO documents (business_id, id, pet_id, kind, file_key, uploaded_by, expires_on)
         VALUES ($1, $2, $3, 'vaccination_record', 'k', $4, '2020-01-01')`,
        [salon.business, document, pet.id, salon.owner],
      );
      const state = async () => {
        const shown = await profile(pet.id);
        return [shown.documents.map((entry) => entry.state), shown.requiredDocuments[0]!.state];
      };
      expect(await state()).toEqual([["submitted"], "submitted"]);
      await owner.query("UPDATE documents SET status = 'accepted' WHERE id = $1", [document]);
      expect(await state()).toEqual([["expired"], "expired"]);
      await owner.query("UPDATE documents SET expires_on = '2099-01-01' WHERE id = $1", [document]);
      expect(await state()).toEqual([["accepted"], "accepted"]);
      // A rejected second copy does not take away the accepted one.
      await owner.query(
        `INSERT INTO documents (business_id, id, pet_id, kind, file_key, uploaded_by, status, rejection_reason)
         VALUES ($1, $2, $3, 'vaccination_record', 'k2', $4, 'rejected', 'Blurry')`,
        [salon.business, randomUUID(), pet.id, salon.owner],
      );
      expect(await state()).toEqual([["accepted", "rejected"], "accepted"]);
    } finally {
      await owner.query("UPDATE businesses SET requires_vaccination_record = false WHERE id = $1", [salon.business]);
    }
  });
});

describe("alerts", () => {
  const add = (petId: string, body: Record<string, unknown>, options: Options = as("front_desk")) =>
    at(alertsRoutes.POST, "POST", `/pets/${petId}/alerts`, { ...options, params: { petId }, body: { id: randomUUID(), ...body } });
  const remove = (petId: string, alertId: string) =>
    at(alertRemoveRoutes.POST, "POST", `/pets/${petId}/alerts/${alertId}/remove`, as("front_desk", { params: { petId, alertId } }));

  it("adds each alert of the list once, and `other` as often as needed", async () => {
    const { body } = await addCustomer();
    const pet = await addPet(body.id);
    const bites = await ok(await add(pet.id, { code: "bites" }), 201, petAlertSchema);
    expect(bites).toMatchObject({ petId: pet.id, code: "bites", detail: null, createdBy: people.front_desk.memberId, removedAt: null });
    await field(await add(pet.id, { code: "bites" }), "code", "taken");
    await field(await add(pet.id, { code: "other" }), "detail", "required");
    await field(await add(pet.id, { code: "other", detail: "Le teme al secador" }), "detailLanguage", "required");
    await field(await add(pet.id, { code: "fleas" }), "code");
    await field(await add(pet.id, { id: bites.id, code: "senior" }), "id", "taken");
    await ok(await add(pet.id, { code: "other", detail: "Le teme al secador", detailLanguage: "es" }), 201, petAlertSchema);
    await ok(await add(pet.id, { code: "other", detail: "Cojea de la pata izquierda", detailLanguage: "es" }), 201, petAlertSchema);
    expect((await profile(pet.id)).alerts.map((alert) => alert.code)).toEqual(["bites", "other", "other"]);
    expect((await customer(body.id)).pets[0]!.alertCodes).toEqual(["bites", "other"]);
    expect(await audits("pet", pet.id)).toEqual(["created", "alert_added", "alert_added", "alert_added"]);
  });

  it("takes an alert off a pet and keeps the record of it", async () => {
    const { body } = await addCustomer();
    const pet = await addPet(body.id);
    const alert = await ok(await add(pet.id, { code: "senior" }), 201, petAlertSchema);
    const removed = await ok(await remove(pet.id, alert.id), 200, petAlertSchema);
    expect(removed).toMatchObject({ id: alert.id, removedBy: people.front_desk.memberId });
    expect(removed.removedAt).not.toBeNull();
    // Removing it again answers the same and records nothing more.
    expect(await ok(await remove(pet.id, alert.id), 200, petAlertSchema)).toEqual(removed);
    expect((await profile(pet.id)).alerts).toEqual([]);
    expect((await owner.query("SELECT count(*)::int AS n FROM pet_alerts WHERE id = $1", [alert.id])).rows[0].n).toBe(1);
    // The same alert can be added again later.
    await ok(await add(pet.id, { code: "senior" }), 201, petAlertSchema);
    expect(await audits("pet", pet.id)).toEqual(["created", "alert_added", "alert_removed", "alert_added"]);
    // An alert is reached through its own pet only.
    await refusal(await remove(salon.pet, alert.id), 404, "not_found");
    await refusal(await remove(pet.id, randomUUID()), 404, "not_found");
  });
});

describe("prices agreed for one pet", () => {
  it("replaces the list, which overrides the catalog for the services named", async () => {
    const { body } = await addCustomer();
    const pet = await addPet(body.id);
    const replace = (prices: unknown[]) =>
      at(petPricesRoutes.PUT, "PUT", `/pets/${pet.id}/service-prices`, as("owner", { params: { petId: pet.id }, body: { prices } }));
    // The two seeded services sit at the same place in the list, so their order is by id.
    const both = [
      { serviceId: salon.bath, priceCents: 5500, durationMinutes: null },
      { serviceId: salon.nails, priceCents: null, durationMinutes: 20 },
    ].sort((a, b) => a.serviceId.localeCompare(b.serviceId));
    expect((await ok(await replace(both), 200, petServicePriceListSchema)).items).toEqual(both);
    expect((await profile(pet.id)).servicePrices).toEqual(both);
    expect((await ok(await replace([both[1]]), 200, petServicePriceListSchema)).items).toEqual([both[1]]);
    // The same list again changes nothing.
    await ok(await replace([both[1]]), 200, petServicePriceListSchema);
    expect(await audits("pet", pet.id)).toEqual(["created", "service_prices_replaced", "service_prices_replaced"]);

    await field(await replace([both[0], both[0]]), "prices.1.serviceId", "taken");
    await field(await replace([{ serviceId: other.bath, priceCents: 1, durationMinutes: null }]), "prices.0.serviceId");
    await field(await replace([{ serviceId: salon.bath, priceCents: null, durationMinutes: null }]), "prices.0.priceCents", "required");
    await field(await replace([{ serviceId: salon.bath, priceCents: null, durationMinutes: 40000 }]), "prices.0.durationMinutes", "too_long");
    await field(await replace(Array.from({ length: 201 }, () => both[0])), "prices", "too_long");
    expect((await ok(await replace([]), 200, petServicePriceListSchema)).items).toEqual([]);
  });
});

// ── What a groomer sees ─────────────────────────────────────────────────────

describe("a groomer", () => {
  it("sees the households of the pets they groom, and only those pets", async () => {
    const elsewhere = await addCustomer({ name: "Unassigned", pets: [newPet({ name: "Sombra" })] });
    const sibling = await addPet(salon.customer, { name: "Hermano" });
    const groomer = as("groomer");

    const listed = (await find("", groomer)).items;
    expect(listed.map((item) => item.id)).toEqual([salon.customer]);
    expect(listed[0]!.pets.map((pet) => pet.name)).toEqual(["Coco"]);
    expect((await find("?search=unassigned", groomer)).items).toEqual([]);
    // Searching for a pet they do not groom finds nothing, not even its household.
    expect((await find("?search=hermano", groomer)).items).toEqual([]);
    expect((await find("?search=coco", groomer)).items.map((item) => item.id)).toEqual([salon.customer]);

    // What is recorded about the pet they do not groom stays out of their view.
    const consent = (petId: string) => ({ id: randomUUID(), kind: "report_card_photos", granted: true, source: "in_person", petId });
    for (const petId of [sibling.id, salon.pet]) {
      const { path, params } = customerPath(salon.customer, "/consents");
      await ok(await at(consentsRoutes.POST, "POST", path, as("owner", { params, body: consent(petId) })), 201, consentSchema);
    }
    await owner.query(
      `INSERT INTO appointments (business_id, id, location_id, customer_id, pet_id, groomer_id, service_date, status,
         drop_off_from, drop_off_to, expected_pickup_at, quoted_from_cents, quoted_to_cents, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, '2027-08-03', 'no_show', '2027-08-03T12:00Z', '2027-08-03T12:00Z', '2027-08-03T15:00Z', 0, 0, $6)`,
      [salon.business, randomUUID(), salon.location, salon.customer, sibling.id, salon.owner],
    );
    const full = await customer(salon.customer);
    expect(full.noShowCount).toBe(1);
    expect(full.consents.map((entry) => entry.petId)).toContain(sibling.id);

    const household = await customer(salon.customer, groomer);
    expect(household.noShowCount).toBe(0);
    const about = household.consents.map((entry) => entry.petId);
    expect(about).toContain(salon.pet);
    expect(about).not.toContain(sibling.id);
    expect(household.consents).toHaveLength(full.consents.length - 1);
    expect(household.pets.map((pet) => pet.name)).toEqual(["Coco"]);
    expect(household.contacts.map((contact) => contact.id)).toContain(salon.contact);
    expect((await profile(salon.pet, groomer)).pet.name).toBe("Coco");

    const get = (routes: { GET: Handler }, path: string, params: Record<string, string>) => at(routes.GET, "GET", path, as("groomer", { params }));
    await refusal(await get(customerRoutes, `/customers/${elsewhere.body.id}`, { customerId: elsewhere.body.id }), 403, "forbidden");
    await refusal(await get(petRoutes, `/pets/${sibling.id}`, { petId: sibling.id }), 403, "forbidden");
    const alert = { id: randomUUID(), code: "senior" };
    await refusal(await at(alertsRoutes.POST, "POST", `/pets/${sibling.id}/alerts`, as("groomer", { params: { petId: sibling.id }, body: alert })), 403, "forbidden");
    await ok(await at(alertsRoutes.POST, "POST", `/pets/${salon.pet}/alerts`, as("groomer", { params: { petId: salon.pet }, body: alert })), 201, petAlertSchema);
  });

  it("sees a pet as soon as they are its bather, and no longer once they are neither", async () => {
    const { body } = await addCustomer({ name: "Bathed" });
    const pet = await addPet(body.id, { name: "Burbuja" });
    const read = () => at(petRoutes.GET, "GET", `/pets/${pet.id}`, as("groomer", { params: { petId: pet.id } }));
    await refusal(await read(), 403, "forbidden");
    const appointment = randomUUID();
    await owner.query(
      `INSERT INTO appointments (business_id, id, location_id, customer_id, pet_id, groomer_id, bather_id, service_date,
         drop_off_from, drop_off_to, expected_pickup_at, quoted_from_cents, quoted_to_cents, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '2027-08-02', '2027-08-02T12:00Z', '2027-08-02T12:00Z', '2027-08-02T15:00Z', 0, 0, $6)`,
      [salon.business, appointment, salon.location, body.id, pet.id, salon.owner, people.groomer.memberId],
    );
    expect((await read()).status).toBe(200);
    await owner.query("UPDATE appointments SET bather_id = NULL WHERE id = $1", [appointment]);
    await refusal(await read(), 403, "forbidden");
  });
});

// ── Merging duplicates ──────────────────────────────────────────────────────

describe("merging households", () => {
  const mine = (extra: Options = {}): Options => ({ token: mergeOwner.token, business: merging.business, ...extra });
  const merge = (from: string, into: string) =>
    at(mergeRoutes.POST, "POST", `/customers/${from}/merge`, mine({ params: { customerId: from }, body: { intoCustomerId: into } }));
  const stored = async (id: string) =>
    (await owner.query("SELECT merged_into_id FROM customers WHERE id = $1", [id])).rows[0].merged_into_id;

  it("folds a duplicate into the household that stays, with its people, pets and history", async () => {
    const stays = await addCustomer({ name: "Vega Colón", pets: [newPet({ name: "Bruno" })] }, mine());
    // The duplicate has a no-show, which must count for the household that stays.
    await owner.query("BEGIN");
    await owner.query("SET LOCAL session_replication_role = replica");
    await owner.query("UPDATE appointments SET status = 'no_show' WHERE id = $1", [merging.appointment]);
    await owner.query("COMMIT");

    const merged = await ok(await merge(merging.customer, stays.body.id), 200, customerSchema);
    expect(merged).toMatchObject({ id: stays.body.id, name: "Vega Colón", mergedIntoId: null, noShowCount: 1 });
    expect(merged.pets.map((pet) => pet.name)).toEqual(["Bruno", "Coco"]);
    expect(merged.contacts.map((contact) => [contact.name, contact.isPrimary])).toEqual([
      ["Iris Nieves", true],
      ["Marisol Vega", false],
    ]);
    // The consent the duplicate gave is in force for the household that stays.
    expect(merged.consents.map((consent) => [consent.kind, consent.contactId, consent.customerId])).toEqual([
      ["appointment_messages", merging.contact, merging.customer],
    ]);
    // The appointment follows its pet.
    const { rows } = await owner.query("SELECT customer_id FROM appointments WHERE id = $1", [merging.appointment]);
    expect(rows[0].customer_id).toBe(stays.body.id);
    expect((await profile(merging.pet, mine())).pet.customerId).toBe(stays.body.id);

    // The duplicate is kept, empty, with a pointer to where it went, and leaves the list.
    const left = await customer(merging.customer, mine());
    expect(left).toMatchObject({ mergedIntoId: stays.body.id, contacts: [], pets: [] });
    expect((await find("", mine())).items.map((item) => item.id)).not.toContain(merging.customer);
    expect(await audits("customer", merging.customer)).toEqual(["merged"]);
  });

  it("takes no more changes to a household that was merged away", async () => {
    const gone = merging.customer;
    const send = (handler: Handler, method: string, rest: string, body: unknown) =>
      at(handler, method, `/customers/${gone}${rest}`, mine({ params: { customerId: gone }, body }));
    await field(await send(customerRoutes.PATCH, "PATCH", "", { version: 2, name: "Back again" }), "customerId", "merged");
    await field(await send(contactsRoutes.POST, "POST", "/contacts", newContact()), "customerId", "merged");
    await field(await send(customerPetsRoutes.POST, "POST", "/pets", newPet()), "customerId", "merged");
    await field(await send(consentsRoutes.POST, "POST", "/consents", { id: randomUUID(), kind: "marketing_messages", granted: true, source: "phone" }), "customerId", "merged");
    const fresh = await addCustomer({}, mine());
    await field(await merge(gone, fresh.body.id), "customerId", "merged");
    await field(await merge(fresh.body.id, gone), "intoCustomerId", "merged");
  });

  it("refuses a merge that makes no sense", async () => {
    const one = await addCustomer({}, mine());
    const two = await addCustomer({}, mine());
    await field(await merge(one.body.id, one.body.id), "intoCustomerId");
    await field(await merge(one.body.id, randomUUID()), "intoCustomerId");
    await field(await merge(one.body.id, salon.customer), "intoCustomerId");
    await refusal(await merge(randomUUID(), one.body.id), 404, "not_found");
    await owner.query("UPDATE customers SET archived_at = now() WHERE id = $1", [two.body.id]);
    await field(await merge(one.body.id, two.body.id), "intoCustomerId", "archived");
    expect([await stored(one.body.id), await stored(two.body.id)]).toEqual([null, null]);
  });

  it("points every earlier merge at the household that finally stays", async () => {
    const [first, second, third] = [await addCustomer({ name: "First" }, mine()), await addCustomer({ name: "Second" }, mine()), await addCustomer({ name: "Third" }, mine())];
    const record = { id: randomUUID(), kind: "marketing_messages", granted: false, source: "written" };
    await ok(await at(consentsRoutes.POST, "POST", `/customers/${first.body.id}/consents`, mine({ params: { customerId: first.body.id }, body: record })), 201, consentSchema);
    await ok(await merge(first.body.id, second.body.id), 200, customerSchema);
    const last = await ok(await merge(second.body.id, third.body.id), 200, customerSchema);
    expect([await stored(first.body.id), await stored(second.body.id)]).toEqual([third.body.id, third.body.id]);
    expect(last.consents.map((consent) => consent.id)).toEqual([record.id]);
    expect(last.contacts).toHaveLength(3);
    expect(last.contacts.filter((contact) => contact.isPrimary)).toHaveLength(1);
  });

  it("gives every copy of a merge sent at once the same answer", async () => {
    const [from, into] = [await addCustomer({ pets: [newPet()] }, mine()), await addCustomer({}, mine())];
    const key = randomUUID();
    const answers = await Promise.all([1, 2, 3].map(() => at(mergeRoutes.POST, "POST", `/customers/${from.body.id}/merge`, mine({ key, params: { customerId: from.body.id }, body: { intoCustomerId: into.body.id } }))));
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    // Two merges that cross each other: one wins, the other is refused, neither hangs.
    const [a, b] = [await addCustomer({}, mine()), await addCustomer({}, mine())];
    const crossed = await Promise.all([merge(a.body.id, b.body.id), merge(b.body.id, a.body.id)]);
    expect(crossed.map((answer) => answer.status).sort()).toEqual([200, 422]);
    // A merge sent at the same moment as a late one for a household that was already merged away.
    for (let round = 0; round < 4; round += 1) {
      const [early, middle, last] = [await addCustomer({}, mine()), await addCustomer({}, mine()), await addCustomer({}, mine())];
      await ok(await merge(early.body.id, middle.body.id), 200, customerSchema);
      const together = await Promise.all([merge(middle.body.id, last.body.id), merge(early.body.id, middle.body.id), merge(early.body.id, last.body.id)]);
      expect(together.map((answer) => answer.status)).toEqual([200, 422, 422]);
      expect([await stored(early.body.id), await stored(middle.body.id)]).toEqual([last.body.id, last.body.id]);
    }
  });
});
