import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase, withBusiness, withUser, type Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { seedSalon, type Salon } from "./fixtures/salon";

/**
 * Two complete salons, A and B. Every test asks the same question from a
 * different side: can anything that belongs to B be reached while working
 * as A? The answer must be no, for every table.
 */
const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
let a: Salon;
let b: Salon;
let salonTables: string[];

const asA = <T>(work: (tx: Transaction) => Promise<T>) => withBusiness(a.business, work, a.user);
const table = (name: string) => sql.identifier(name);

beforeAll(async () => {
  await owner.connect();
  await owner.query("TRUNCATE businesses, users CASCADE");
  a = await seedSalon("salon-a", "es");
  b = await seedSalon("salon-b", "en");
  const found = await owner.query(
    `select table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'business_id' order by 1`,
  );
  salonTables = found.rows.map((row) => row.table_name);
});

afterAll(async () => {
  await owner.end();
  await closeDatabase();
});

describe("every table is protected", () => {
  it("has row-level security forced on, with a policy", async () => {
    const tables = await owner.query(
      `select c.relname as name, c.relrowsecurity as enabled, c.relforcerowsecurity as forced,
              (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by 1`,
    );
    expect(tables.rows).toHaveLength(32);
    for (const row of tables.rows) {
      expect(row, row.name).toMatchObject({ enabled: true, forced: true });
      expect(row.policies, row.name).toBeGreaterThan(0);
    }
  });

  it("carries the business id on every table except users and businesses", () => {
    expect(salonTables).toHaveLength(30);
  });
});

describe("salon A cannot reach salon B", () => {
  it("reads its own rows in every table and none of B's", async () => {
    await asA(async (tx) => {
      for (const name of salonTables) {
        const result = await tx.execute(
          sql`select count(*) filter (where business_id = ${a.business})::int as own,
                     count(*) filter (where business_id <> ${a.business})::int as foreign
                from ${table(name)}`,
        );
        expect(result.rows[0]?.own, `${name}: own rows`).toBeGreaterThan(0);
        expect(result.rows[0]?.foreign, `${name}: foreign rows`).toBe(0);
      }
    });
  });

  it("cannot insert a row that belongs to B into any table", async () => {
    for (const name of salonTables) {
      const theirs = await owner.query(
        `select to_jsonb(t) as row from ${name} t where business_id = $1 limit 1`,
        [b.business],
      );
      const row = JSON.stringify(theirs.rows[0].row);
      await expect(
        asA((tx) =>
          tx.execute(
            sql`insert into ${table(name)} select * from jsonb_populate_record(null::${table(name)}, ${row}::jsonb)`,
          ),
        ),
        name,
      ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
    }
  });

  it("cannot change or delete B's rows in any table", async () => {
    const before = await owner.query("select count(*)::int as n from payments");
    for (const name of salonTables) {
      for (const statement of [
        sql`update ${table(name)} set business_id = business_id where business_id = ${b.business}`,
        sql`delete from ${table(name)} where business_id = ${b.business}`,
      ]) {
        const outcome = await asA((tx) => tx.execute(statement)).then(
          (result) => result.rowCount,
          (error) => String(error.cause?.message),
        );
        // Either no row matched, or the role may not change this table at all.
        expect([0, `permission denied for table ${name}`], name).toContain(outcome);
      }
    }
    const after = await owner.query("select count(*)::int as n from payments");
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("sees only its own salon and its own user", async () => {
    await asA(async (tx) => {
      const salons = await tx.select({ id: s.businesses.id }).from(s.businesses);
      const people = await tx.select({ id: s.users.id }).from(s.users);
      expect(salons).toEqual([{ id: a.business }]);
      expect(people).toEqual([{ id: a.user }]);
    });
  });

  it("cannot link its own row to a row of B", async () => {
    await expect(
      asA((tx) =>
        tx.insert(s.pets).values({
          businessId: a.business,
          customerId: b.customer,
          name: "Stray",
          species: "dog",
          size: "small",
        }),
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/foreign key/) } });
  });

  it("cannot book a pet under another household", async () => {
    const other = randomUUID();
    await expect(
      asA(async (tx) => {
        await tx.insert(s.customers).values({ businessId: a.business, id: other, name: "Other" });
        await tx.insert(s.appointments).values({
          businessId: a.business,
          locationId: a.location,
          customerId: other,
          petId: a.pet,
          groomerId: a.owner,
          serviceDate: "2027-05-03",
          dropOffFrom: new Date("2027-05-03T12:00:00Z"),
          dropOffTo: new Date("2027-05-03T12:00:00Z"),
          expectedPickupAt: new Date("2027-05-03T15:00:00Z"),
          quotedFromCents: 5000,
          quotedToCents: 5000,
          createdBy: a.owner,
        });
      }),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/appointments_pet_of_household/) } });
  });
});

describe("a signed-in person who has not chosen a salon", () => {
  it("sees their memberships and their salons, and nothing inside a salon", async () => {
    await withUser(a.user, async (tx) => {
      const mine = await tx.select({ id: s.memberships.id }).from(s.memberships);
      const salons = await tx.select({ id: s.businesses.id }).from(s.businesses);
      expect(mine).toEqual([{ id: a.owner }]);
      expect(salons).toEqual([{ id: a.business }]);
      for (const name of salonTables.filter((name) => name !== "memberships")) {
        const result = await tx.execute(sql`select count(*)::int as n from ${table(name)}`);
        expect(result.rows[0]?.n, name).toBe(0);
      }
    });
  });

  it("does not see a salon they were removed from", async () => {
    await owner.query("update memberships set status = 'removed' where id = $1", [b.owner]);
    try {
      await withUser(b.user, async (tx) => {
        expect(await tx.select({ id: s.businesses.id }).from(s.businesses)).toEqual([]);
      });
    } finally {
      await owner.query("update memberships set status = 'active' where id = $1", [b.owner]);
    }
  });
});

describe("a connection with no business and no person", () => {
  it("sees no row in any table", async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      for (const name of [...salonTables, "businesses", "users"]) {
        const result = await client.query(`select count(*)::int as n from ${name}`);
        expect(result.rows[0].n, name).toBe(0);
      }
    } finally {
      await client.end();
    }
  });
});

describe("history cannot be rewritten", () => {
  const denied = { cause: { message: expect.stringMatching(/permission denied/) } };

  it.each([
    "appointment_events",
    "price_acceptances",
    "price_acceptance_lines",
    "agreement_versions",
    "agreement_signatures",
    "consents",
    "photos",
    "payments",
    "audit_log",
  ])("refuses to change or delete a row of %s", async (name) => {
    await expect(asA((tx) => tx.execute(sql`update ${table(name)} set id = id`))).rejects.toMatchObject(denied);
    await expect(asA((tx) => tx.execute(sql`delete from ${table(name)}`))).rejects.toMatchObject(denied);
  });

  it("lets a note receive its translation and nothing else", async () => {
    await asA((tx) => tx.update(s.notes).set({ translation: "A Coco le fue muy bien hoy." }));
    await expect(asA((tx) => tx.update(s.notes).set({ body: "rewritten" }))).rejects.toMatchObject(denied);
  });

  it.each(["customers", "pets", "services", "appointments", "memberships", "businesses", "users"])(
    "refuses to delete from %s",
    async (name) => {
      await expect(asA((tx) => tx.execute(sql`delete from ${table(name)}`))).rejects.toMatchObject(denied);
    },
  );
});

describe("rules the database enforces", () => {
  it("raises the version on every update", async () => {
    const read = () =>
      asA(async (tx) => {
        const rows = await tx.select({ version: s.pets.version }).from(s.pets).where(eq(s.pets.id, a.pet));
        return rows[0]?.version;
      });
    const before = await read();
    await asA((tx) => tx.update(s.pets).set({ breed: "Shih Tzu mix" }).where(eq(s.pets.id, a.pet)));
    expect(await read()).toBe((before ?? 0) + 1);
  });

  it("refuses a second appointment for the same pet at an overlapping time", async () => {
    await expect(
      asA((tx) =>
        tx.insert(s.appointments).values({
          businessId: a.business,
          locationId: a.location,
          customerId: a.customer,
          petId: a.pet,
          groomerId: a.groomer,
          serviceDate: "2027-03-01",
          dropOffFrom: new Date("2027-03-01T14:00:00Z"),
          dropOffTo: new Date("2027-03-01T14:00:00Z"),
          expectedPickupAt: new Date("2027-03-01T18:00:00Z"),
          quotedFromCents: 5000,
          quotedToCents: 5000,
          createdBy: a.owner,
        }),
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/appointments_pet_no_overlap/) } });
  });

  it("moves a checked-in appointment only forward, and never reopens a completed one", async () => {
    const setStatus = (values: Partial<typeof s.appointments.$inferInsert>) =>
      asA((tx) => tx.update(s.appointments).set(values).where(eq(s.appointments.id, a.appointment)));

    await setStatus({ status: "checked_in" });
    await expect(setStatus({ status: "cancelled" })).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/can only end completed/) },
    });
    // Completing needs the outcome and who took the pet.
    await expect(setStatus({ status: "completed" })).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/appointments_completed_has_release/) },
    });
    await setStatus({ status: "in_progress" });
    await setStatus({ status: "ready" });
    await setStatus({
      status: "completed",
      outcome: "complete",
      releasedToContactId: a.contact,
      releasedToName: "Marisol Vega",
      releasedAt: new Date("2027-03-01T16:50:00Z"),
      commissionBps: 5000,
    });
    await expect(setStatus({ status: "ready" })).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/cannot change status/) },
    });
  });

  it("refuses an accepted price whose total does not add up", async () => {
    await expect(
      asA((tx) =>
        tx.insert(s.priceAcceptances).values({
          businessId: a.business,
          appointmentId: a.appointment,
          quotedFromCents: 5000,
          quotedToCents: 6000,
          subtotalCents: 6500,
          discountCents: 500,
          totalCents: 6500,
          acceptedByName: "Marisol Vega",
          method: "in_person",
          acceptedAt: new Date("2027-03-01T12:10:00Z"),
          recordedBy: a.owner,
        }),
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/price_acceptances_total/) } });
  });
});
