import { and, asc, desc, eq, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import {
  type consentSchema,
  type contactSchema,
  createContactBodySchema,
  createCustomerBodySchema,
  type customerSchema,
  type customerSummarySchema,
  listCustomersQuerySchema,
  mergeCustomersBodySchema,
  recordConsentBodySchema,
  updateContactBodySchema,
  updateCustomerBodySchema,
} from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { checked, isId } from "@/server/http/route";
import { balancesOf } from "./appointments";
import { addPets, onAssignments, openCustomer, petSummaries } from "./pets";
import { type Caller, difference, invalid, notFound, salonRoute, taken } from "./scope";

type Customer = z.infer<typeof customerSchema>;
type CustomerRow = typeof s.customers.$inferSelect;
type CustomerSummary = z.infer<typeof customerSummarySchema>;
type Contact = z.infer<typeof contactSchema>;
type ContactRow = typeof s.customerContacts.$inferSelect;
type Consent = z.infer<typeof consentSchema>;
type ConsentRow = typeof s.consents.$inferSelect;

const oneCustomer = (businessId: string, id: string) =>
  and(eq(s.customers.businessId, businessId), eq(s.customers.id, id));
const contactsOf = (businessId: string, customerId: string) =>
  and(eq(s.customerContacts.businessId, businessId), eq(s.customerContacts.customerId, customerId));

/** A household has a pet on this person's assignments. */
const hasAssignedPet = (businessId: string, memberId: string): SQL =>
  sql`exists (
    select 1 from ${s.pets}
    where ${s.pets.businessId} = ${businessId}
      and ${s.pets.customerId} = ${s.customers.id}
      and ${onAssignments(businessId, memberId, s.pets.id)}
  )`;

// ── Shapes ──────────────────────────────────────────────────────────────────

export const shownContact = (row: ContactRow): Contact => ({
  id: row.id,
  name: row.name,
  phone: row.phone,
  email: row.email,
  channel: row.channel,
  language: row.language,
  isPrimary: row.isPrimary,
  mayPickUp: row.mayPickUp,
  isEmergency: row.isEmergency,
  archivedAt: row.archivedAt?.toISOString() ?? null,
  version: row.version,
});

const shownConsent = (row: ConsentRow): Consent => ({
  id: row.id,
  customerId: row.customerId,
  contactId: row.contactId,
  petId: row.petId,
  kind: row.kind,
  granted: row.granted,
  source: row.source,
  recordedBy: row.recordedBy,
  recordedAt: row.recordedAt.toISOString(),
});

/** Households as lists show them. */
async function summaries(
  tx: Transaction,
  businessId: string,
  caller: Caller,
  rows: CustomerRow[],
): Promise<CustomerSummary[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const primaries = await tx
    .select({
      customerId: s.customerContacts.customerId,
      name: s.customerContacts.name,
      phone: s.customerContacts.phone,
    })
    .from(s.customerContacts)
    .where(
      and(
        eq(s.customerContacts.businessId, businessId),
        inArray(s.customerContacts.customerId, ids),
        eq(s.customerContacts.isPrimary, true),
        isNull(s.customerContacts.archivedAt),
      ),
    );
  const pets = await petSummaries(tx, businessId, caller, ids);
  return rows.map((row) => {
    const primary = primaries.find((contact) => contact.customerId === row.id);
    return {
      id: row.id,
      name: row.name,
      archivedAt: row.archivedAt?.toISOString() ?? null,
      primaryContact: primary ? { name: primary.name, phone: primary.phone } : null,
      pets: pets.get(row.id)!,
    };
  });
}

/**
 * A household in full. Records that are never changed, such as consents and
 * no-shows, stay on a household that was merged in, so they are read from
 * this household and from every one merged into it.
 */
async function household(tx: Transaction, businessId: string, caller: Caller, row: CustomerRow): Promise<Customer> {
  const mergedIn = await tx
    .select({ id: s.customers.id })
    .from(s.customers)
    .where(and(eq(s.customers.businessId, businessId), eq(s.customers.mergedIntoId, row.id)));
  const family = [row.id, ...mergedIn.map((customer) => customer.id)];
  const contacts = await tx
    .select()
    .from(s.customerContacts)
    .where(contactsOf(businessId, row.id))
    .orderBy(desc(s.customerContacts.isPrimary), asc(s.customerContacts.name), asc(s.customerContacts.id));
  const pets = (await petSummaries(tx, businessId, caller, [row.id])).get(row.id)!;
  // A groomer learns nothing about the household's other pets: not their
  // no-shows, and not the consents recorded for them.
  const shown = pets.map((pet) => pet.id);
  const [noShows] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(s.appointments)
    .where(
      and(
        eq(s.appointments.businessId, businessId),
        inArray(s.appointments.customerId, family),
        eq(s.appointments.status, "no_show"),
        caller.isOffice ? undefined : shown.length ? inArray(s.appointments.petId, shown) : sql`false`,
      ),
    );
  const consents = await tx
    .selectDistinctOn([s.consents.kind, s.consents.contactId, s.consents.petId])
    .from(s.consents)
    .where(
      and(
        eq(s.consents.businessId, businessId),
        inArray(s.consents.customerId, family),
        caller.isOffice
          ? undefined
          : or(isNull(s.consents.petId), shown.length ? inArray(s.consents.petId, shown) : sql`false`),
      ),
    )
    .orderBy(s.consents.kind, s.consents.contactId, s.consents.petId, desc(s.consents.recordedAt), desc(s.consents.id));
  return {
    id: row.id,
    name: row.name,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    mergedIntoId: row.mergedIntoId,
    version: row.version,
    contacts: contacts.map(shownContact),
    pets,
    noShowCount: noShows?.count ?? 0,
    consents: consents.map(shownConsent),
    unpaidVisits: caller.isOffice ? await unpaidVisits(tx, businessId, family) : null,
  };
}

/** The finished visits a household still owes money for, the oldest first. */
async function unpaidVisits(tx: Transaction, businessId: string, family: string[]): Promise<NonNullable<Customer["unpaidVisits"]>> {
  const visits = await tx
    .select({ id: s.appointments.id, serviceDate: s.appointments.serviceDate, petName: s.pets.name })
    .from(s.appointments)
    .innerJoin(s.pets, and(eq(s.pets.businessId, businessId), eq(s.pets.id, s.appointments.petId)))
    .where(
      and(
        eq(s.appointments.businessId, businessId),
        inArray(s.appointments.customerId, family),
        eq(s.appointments.status, "completed"),
      ),
    )
    .orderBy(asc(s.appointments.serviceDate), asc(s.appointments.dropOffFrom), asc(s.appointments.id));
  const balances = await balancesOf(
    tx,
    businessId,
    visits.map((visit) => visit.id),
  );
  return visits.flatMap(({ id, serviceDate, petName }) => {
    const { dueCents } = balances.get(id)!;
    return dueCents > 0 ? [{ appointmentId: id, serviceDate, petName, dueCents }] : [];
  });
}

// ── Finding ─────────────────────────────────────────────────────────────────

/** The place in the list where a page ended: the name as it is ordered, and the id. */
function readCursor(cursor: string): { key: string; id: string } {
  try {
    const [key, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [unknown, unknown];
    if (typeof id === "string" && isId(id)) return { key: checked(key, z.string().max(200)), id: id.toLowerCase() };
  } catch {
    // Falls through to the refusal below.
  }
  throw invalid("cursor");
}

const marks = /[\u0300-\u036f]/g;
/** A name without its accents, so that "munoz" finds "Muñoz". The search is stripped the same way. */
const plain = (column: AnyPgColumn): SQL => sql`regexp_replace(normalize(${column}, NFD), '[\u0300-\u036f]', '', 'g')`;

/** What a search matches: the household's name, a contact's name, phone or email, or a pet's name. Accents do not count in names. */
function matching(businessId: string, caller: Caller, search: string): SQL {
  const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  const like = contains(search);
  const name = contains(search.normalize("NFD").replace(marks, ""));
  const digits = search.replace(/\D/g, "");
  const phone =
    digits.length >= 3 && /^[\d\s()+.-]+$/.test(search)
      ? sql`or ${s.customerContacts.phone} like ${`%${digits}%`}`
      : sql``;
  return sql`(
    ${plain(s.customers.name)} ilike ${name}
    or exists (
      select 1 from ${s.customerContacts}
      where ${s.customerContacts.businessId} = ${businessId}
        and ${s.customerContacts.customerId} = ${s.customers.id}
        and (${plain(s.customerContacts.name)} ilike ${name} or ${s.customerContacts.email} ilike ${like} ${phone})
    )
    or exists (
      select 1 from ${s.pets}
      where ${s.pets.businessId} = ${businessId}
        and ${s.pets.customerId} = ${s.customers.id}
        and ${plain(s.pets.name)} ilike ${name}
        ${caller.isOffice ? sql`` : sql`and ${onAssignments(businessId, caller.id, s.pets.id)}`}
    )
  )`;
}

export const listCustomers = salonRoute(
  "listCustomers",
  { query: listCustomersQuerySchema },
  async ({ tx, businessId, caller, query }) => {
    const after = query.cursor ? readCursor(query.cursor) : undefined;
    const key = sql<string>`lower(${s.customers.name})`;
    const rows = await tx
      .select({ customer: s.customers, key })
      .from(s.customers)
      .where(
        and(
          eq(s.customers.businessId, businessId),
          isNull(s.customers.mergedIntoId),
          caller.isOffice ? undefined : hasAssignedPet(businessId, caller.id),
          query.search ? matching(businessId, caller, query.search) : undefined,
          after ? sql`(${key}, ${s.customers.id}) > (${after.key}, ${after.id})` : undefined,
        ),
      )
      .orderBy(key, asc(s.customers.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await summaries(
        tx,
        businessId,
        caller,
        page.map((row) => row.customer),
      ),
      nextCursor:
        rows.length > query.limit && last
          ? Buffer.from(JSON.stringify([last.key, last.customer.id])).toString("base64url")
          : null,
    };
  },
);

export const getCustomer = salonRoute("getCustomer", { ids: ["customerId"] }, async ({ tx, businessId, caller, ids }) => {
  const [row] = await tx.select().from(s.customers).where(oneCustomer(businessId, ids.customerId));
  if (!row) throw notFound();
  if (!caller.isOffice) {
    const [mine] = await tx
      .select({ id: s.customers.id })
      .from(s.customers)
      .where(and(oneCustomer(businessId, row.id), hasAssignedPet(businessId, caller.id)));
    if (!mine) throw new Refusal(403, "forbidden");
  }
  return household(tx, businessId, caller, row);
});

// ── Households ──────────────────────────────────────────────────────────────

/** Messages by phone need a phone, and messages by email need an email. */
function checkChannel(
  contact: { channel?: string | null | undefined; phone?: string | null | undefined; email?: string | null | undefined },
  path: string,
): void {
  const needs = contact.channel === "email" ? contact.email : contact.channel ? contact.phone : true;
  if (!needs) throw invalid(`${path}channel`);
}

async function freeContactIds(tx: Transaction, businessId: string, ids: string[], path: (index: number) => string) {
  const existing = await tx
    .select({ id: s.customerContacts.id })
    .from(s.customerContacts)
    .where(and(eq(s.customerContacts.businessId, businessId), inArray(s.customerContacts.id, ids)));
  ids.forEach((id, index) => {
    if (ids.indexOf(id) !== index || existing.some((row) => row.id === id)) throw taken(path(index));
  });
}

export const createCustomer = salonRoute(
  "createCustomer",
  { body: createCustomerBodySchema },
  async ({ tx, businessId, caller, body, audit }) => {
    const [existing] = await tx
      .select({ id: s.customers.id })
      .from(s.customers)
      .where(oneCustomer(businessId, body.id));
    if (existing) throw taken("id");
    await freeContactIds(
      tx,
      businessId,
      body.contacts.map((contact) => contact.id),
      (index) => `contacts.${index}.id`,
    );
    body.contacts.forEach((contact, index) => checkChannel(contact, `contacts.${index}.`));

    const [row] = await tx.insert(s.customers).values({ businessId, id: body.id, name: body.name }).returning();
    await tx.insert(s.customerContacts).values(
      body.contacts.map((contact, index) => ({
        businessId,
        customerId: body.id,
        id: contact.id,
        name: contact.name,
        phone: contact.phone ?? null,
        email: contact.email ?? null,
        channel: contact.channel ?? null,
        language: contact.language,
        isPrimary: index === 0,
        mayPickUp: contact.mayPickUp,
        isEmergency: contact.isEmergency,
      })),
    );
    const pets = await addPets(tx, businessId, body.id, body.pets ?? [], (index) => `pets.${index}.`);
    await audit({ action: "created", entity: "customer", entityId: body.id });
    for (const pet of pets) await audit({ action: "created", entity: "pet", entityId: pet.id });

    // A shared phone or email never blocks a household. Staff see who else
    // has it and decide whether the two are the same family.
    const phones = body.contacts.flatMap((contact) => (contact.phone ? [contact.phone] : []));
    const emails = body.contacts.flatMap((contact) => (contact.email ? [contact.email.toLowerCase()] : []));
    const shared = or(
      phones.length > 0 ? inArray(s.customerContacts.phone, phones) : undefined,
      emails.length > 0 ? inArray(sql`lower(${s.customerContacts.email})`, emails) : undefined,
    );
    const duplicates = shared
      ? await tx
          .selectDistinct({ customer: s.customers, key: sql<string>`lower(${s.customers.name})` })
          .from(s.customers)
          .innerJoin(
            s.customerContacts,
            and(
              eq(s.customerContacts.businessId, s.customers.businessId),
              eq(s.customerContacts.customerId, s.customers.id),
            ),
          )
          .where(
            and(
              eq(s.customers.businessId, businessId),
              ne(s.customers.id, body.id),
              isNull(s.customers.mergedIntoId),
              shared,
            ),
          )
          .orderBy(sql`lower(${s.customers.name})`, asc(s.customers.id))
          .limit(20)
      : [];
    return {
      customer: await household(tx, businessId, caller, row!),
      possibleDuplicates: await summaries(
        tx,
        businessId,
        caller,
        duplicates.map((duplicate) => duplicate.customer),
      ),
    };
  },
);

export const updateCustomer = salonRoute(
  "updateCustomer",
  { ids: ["customerId"], body: updateCustomerBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const { version, archived, ...changes } = body;
    const before = await openCustomer(tx, businessId, ids.customerId);
    if (before.version !== version) throw new Refusal(409, "version_conflict");
    const set = {
      ...changes,
      ...(archived === undefined || archived === (before.archivedAt !== null)
        ? {}
        : { archivedAt: archived ? new Date() : null }),
    };
    const changed = difference(before, { ...before, ...set }, ["name", "archivedAt"]);
    if (Object.keys(changed).length === 0) return household(tx, businessId, caller, before);
    const [after] = await tx.update(s.customers).set(set).where(oneCustomer(businessId, before.id)).returning();
    await audit({ action: "updated", entity: "customer", entityId: before.id, changes: changed });
    return household(tx, businessId, caller, after!);
  },
);

export const mergeCustomers = salonRoute(
  "mergeCustomers",
  { ids: ["customerId"], body: mergeCustomersBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    if (body.intoCustomerId === ids.customerId) throw invalid("intoCustomerId");
    // A merge also changes the households merged earlier into the one that
    // goes away, so a salon's merges run one at a time: two of them can then
    // never wait on each other. Both households are held against other changes.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${businessId}:merge`}, 0))`);
    const held = await tx
      .select()
      .from(s.customers)
      .where(
        and(eq(s.customers.businessId, businessId), inArray(s.customers.id, [ids.customerId, body.intoCustomerId])),
      )
      .orderBy(asc(s.customers.id))
      .for("no key update");
    const from = held.find((customer) => customer.id === ids.customerId);
    const into = held.find((customer) => customer.id === body.intoCustomerId);
    if (!from) throw notFound();
    if (!into) throw invalid("intoCustomerId");
    if (from.mergedIntoId) throw invalid("customerId", "merged");
    if (into.mergedIntoId) throw invalid("intoCustomerId", "merged");
    if (into.archivedAt) throw invalid("intoCustomerId", "archived");

    // The household that stays keeps its own primary contact.
    await tx
      .update(s.customerContacts)
      .set({ customerId: into.id, isPrimary: false })
      .where(contactsOf(businessId, from.id));
    // An appointment names its pet together with the pet's household, so the
    // two move in one statement. Neither can change before the other.
    await tx.execute(sql`
      with moved as (
        update ${s.pets} set customer_id = ${into.id}
        where ${s.pets.businessId} = ${businessId} and ${s.pets.customerId} = ${from.id}
        returning 1
      )
      update ${s.appointments} set customer_id = ${into.id}
      where ${s.appointments.businessId} = ${businessId} and ${s.appointments.customerId} = ${from.id}
    `);
    // Households merged into this one earlier now point to where it went.
    await tx
      .update(s.customers)
      .set({ mergedIntoId: into.id })
      .where(
        and(
          eq(s.customers.businessId, businessId),
          or(eq(s.customers.id, from.id), eq(s.customers.mergedIntoId, from.id)),
        ),
      );
    await audit({
      action: "merged",
      entity: "customer",
      entityId: from.id,
      changes: { mergedIntoId: { from: null, to: into.id } },
    });
    return household(tx, businessId, caller, into);
  },
);

// ── Contacts ────────────────────────────────────────────────────────────────

const contactFields = [
  "name",
  "phone",
  "email",
  "channel",
  "language",
  "isPrimary",
  "mayPickUp",
  "isEmergency",
  "archivedAt",
] as const;

/** Takes the primary mark off whoever has it, so that another contact can take it. */
const demotePrimary = (tx: Transaction, businessId: string, customerId: string) =>
  tx
    .update(s.customerContacts)
    .set({ isPrimary: false })
    .where(and(contactsOf(businessId, customerId), eq(s.customerContacts.isPrimary, true)));

export const createContact = salonRoute(
  "createContact",
  { ids: ["customerId"], body: createContactBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const customer = await openCustomer(tx, businessId, ids.customerId);
    await freeContactIds(tx, businessId, [body.id], () => "id");
    checkChannel(body, "");
    if (body.isPrimary) await demotePrimary(tx, businessId, customer.id);
    const [row] = await tx
      .insert(s.customerContacts)
      .values({
        businessId,
        customerId: customer.id,
        id: body.id,
        name: body.name,
        phone: body.phone ?? null,
        email: body.email ?? null,
        channel: body.channel ?? null,
        language: body.language,
        isPrimary: body.isPrimary,
        mayPickUp: body.mayPickUp,
        isEmergency: body.isEmergency,
      })
      .returning();
    await audit({ action: "created", entity: "contact", entityId: body.id });
    return shownContact(row!);
  },
);

export const updateContact = salonRoute(
  "updateContact",
  { ids: ["customerId", "contactId"], body: updateContactBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const { version, archived, ...changes } = body;
    // Holding the household makes changes to who is primary take turns.
    const customer = await openCustomer(tx, businessId, ids.customerId);
    const mine = and(contactsOf(businessId, customer.id), eq(s.customerContacts.id, ids.contactId));
    const [before] = await tx.select().from(s.customerContacts).where(mine);
    if (!before) throw notFound();
    if (before.version !== version) throw new Refusal(409, "version_conflict");
    const set = {
      ...changes,
      ...(archived === undefined || archived === (before.archivedAt !== null)
        ? {}
        : { archivedAt: archived ? new Date() : null }),
    };
    const wanted = { ...before, ...set };
    checkChannel(wanted, "");

    // A household always keeps one primary contact that is not archived. To
    // replace the primary, make another contact primary first.
    const isThePrimary = before.isPrimary && before.archivedAt === null;
    if (isThePrimary && !wanted.isPrimary) throw invalid("isPrimary", "last_primary");
    if (isThePrimary && wanted.archivedAt !== null) throw invalid("archived", "last_primary");
    if (wanted.isPrimary && wanted.archivedAt !== null) throw invalid("isPrimary");

    const changed = difference(before, wanted, contactFields);
    if (Object.keys(changed).length === 0) return shownContact(before);
    if (wanted.isPrimary && !isThePrimary) await demotePrimary(tx, businessId, customer.id);
    const [after] = await tx.update(s.customerContacts).set(set).where(mine).returning();
    await audit({ action: "updated", entity: "contact", entityId: before.id, changes: changed });
    return shownContact(after!);
  },
);

// ── Consents ────────────────────────────────────────────────────────────────

export const recordConsent = salonRoute(
  "recordConsent",
  { ids: ["customerId"], body: recordConsentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const customer = await openCustomer(tx, businessId, ids.customerId);
    const [existing] = await tx
      .select({ id: s.consents.id })
      .from(s.consents)
      .where(and(eq(s.consents.businessId, businessId), eq(s.consents.id, body.id)));
    if (existing) throw taken("id");
    if (body.contactId) {
      const [contact] = await tx
        .select({ id: s.customerContacts.id })
        .from(s.customerContacts)
        .where(and(contactsOf(businessId, customer.id), eq(s.customerContacts.id, body.contactId)));
      if (!contact) throw invalid("contactId");
    }
    if (body.petId) {
      const [pet] = await tx
        .select({ id: s.pets.id })
        .from(s.pets)
        .where(and(eq(s.pets.businessId, businessId), eq(s.pets.customerId, customer.id), eq(s.pets.id, body.petId)));
      if (!pet) throw invalid("petId");
    }
    const [row] = await tx
      .insert(s.consents)
      .values({
        businessId,
        id: body.id,
        customerId: customer.id,
        contactId: body.contactId ?? null,
        petId: body.petId ?? null,
        kind: body.kind,
        granted: body.granted,
        source: body.source,
        recordedBy: caller.id,
      })
      .returning();
    await audit({
      action: "consent_recorded",
      entity: "customer",
      entityId: customer.id,
      changes: { kind: body.kind, granted: body.granted },
    });
    return shownConsent(row!);
  },
);
