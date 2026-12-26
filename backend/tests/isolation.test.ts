import { sql } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase, withBusiness } from "@/server/db/client";

/**
 * Proves the isolation pattern every business table will use, on a scratch
 * table that exists only for this test: row-level security forced on, one
 * policy comparing business_id to the transaction's business.
 */
const salonA = "11111111-1111-4111-8111-111111111111";
const salonB = "22222222-2222-4222-8222-222222222222";

const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });

beforeAll(async () => {
  await owner.connect();
  await owner.query(`
    DROP SCHEMA IF EXISTS isolation_test CASCADE;
    CREATE SCHEMA isolation_test;
    GRANT USAGE ON SCHEMA isolation_test TO app_api;
    CREATE TABLE isolation_test.notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL,
      body text NOT NULL
    );
    ALTER TABLE isolation_test.notes ENABLE ROW LEVEL SECURITY;
    ALTER TABLE isolation_test.notes FORCE ROW LEVEL SECURITY;
    CREATE POLICY business_isolation ON isolation_test.notes
      USING (business_id = current_business_id())
      WITH CHECK (business_id = current_business_id());
    GRANT SELECT, INSERT, UPDATE, DELETE ON isolation_test.notes TO app_api;
  `);
  await withBusiness(salonA, (tx) =>
    tx.execute(sql`insert into isolation_test.notes (business_id, body) values (${salonA}, 'a note')`),
  );
});

afterAll(async () => {
  await owner.query("DROP SCHEMA IF EXISTS isolation_test CASCADE");
  await owner.end();
  await closeDatabase();
});

const countNotes = (businessId: string) =>
  withBusiness(businessId, async (tx) => {
    const result = await tx.execute(sql`select count(*)::int as n from isolation_test.notes`);
    return result.rows[0]?.n;
  });

describe("business isolation", () => {
  it("lets a salon read its own rows", async () => {
    expect(await countNotes(salonA)).toBe(1);
  });

  it("hides another salon's rows", async () => {
    expect(await countNotes(salonB)).toBe(0);
  });

  it("refuses to write a row for another salon", async () => {
    await expect(
      withBusiness(salonB, (tx) =>
        tx.execute(
          sql`insert into isolation_test.notes (business_id, body) values (${salonA}, 'forged')`,
        ),
      ),
    ).rejects.toThrow();
    expect(await countNotes(salonA)).toBe(1);
  });

  it("cannot change or delete another salon's rows", async () => {
    await withBusiness(salonB, async (tx) => {
      const updated = await tx.execute(sql`update isolation_test.notes set body = 'changed'`);
      const deleted = await tx.execute(sql`delete from isolation_test.notes`);
      expect(updated.rowCount).toBe(0);
      expect(deleted.rowCount).toBe(0);
    });
    expect(await countNotes(salonA)).toBe(1);
  });

  it("does not leak the business from one transaction into the next", async () => {
    await countNotes(salonA);
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const unscoped = await client.query("select count(*)::int as n from isolation_test.notes");
      expect(unscoped.rows[0].n).toBe(0);
    } finally {
      await client.end();
    }
  });

  it("rejects a business id that is not a UUID", async () => {
    await expect(withBusiness("not-a-uuid", async () => undefined)).rejects.toThrow();
  });

  it("connects with a role that cannot bypass row-level security", async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const role = await client.query(
        "select rolsuper, rolbypassrls from pg_roles where rolname = current_user",
      );
      expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    } finally {
      await client.end();
    }
  });
});

describe("shared devices, PINs and closed salons", () => {
  const as = async (url: string | undefined, query: string, params: unknown[] = []) => {
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      return await client.query(query, params);
    } finally {
      await client.end();
    }
  };
  const [api, signIn] = [process.env.DATABASE_URL, process.env.AUTH_DATABASE_URL];

  it("keeps devices, PINs and what may be done to a person from the API's role", async () => {
    for (const query of [
      "SELECT token_hash FROM sign_in.shared_device",
      "SELECT hash FROM sign_in.staff_pin",
      "DELETE FROM sign_in.shared_device",
      `SELECT sign_in.move_email('${salonA}', 'someone@else.example')`,
      `SELECT sign_in.release_member('${salonA}', '${salonB}')`,
      `SELECT sign_in.erase_account('${salonA}')`,
    ]) {
      await expect(as(api, query), query).rejects.toThrow(/permission denied/);
    }
  });

  it("keeps the salon's tables and the erasing of one from the sign-in role", async () => {
    for (const query of ["SELECT closed_at FROM public.businesses", "SELECT public.salons_to_erase()", `SELECT public.erase_salon('${salonA}')`]) {
      await expect(as(signIn, query), query).rejects.toThrow(/permission denied/);
    }
  });

  it("lets nobody but those two roles call them", async () => {
    const { rows } = await owner.query(
      `SELECT p.proname AS name, array_agg(DISTINCT a.grantee::regrole::text ORDER BY a.grantee::regrole::text) AS who
         FROM pg_proc p, aclexplode(p.proacl) a
        WHERE p.proname IN ('move_email', 'release_member', 'erase_account', 'salons_to_erase', 'erase_salon') AND a.grantee <> p.proowner
        GROUP BY 1 ORDER BY 1`,
    );
    expect(rows).toEqual([
      { name: "erase_account", who: ["app_auth"] },
      { name: "erase_salon", who: ["app_api"] },
      { name: "move_email", who: ["app_auth"] },
      { name: "release_member", who: ["app_auth"] },
      { name: "salons_to_erase", who: ["app_api"] },
    ]);
  });

  it("cannot close, open or see the closing of another salon", async () => {
    await owner.query("INSERT INTO businesses (id, name, language) VALUES ($1, 'A', 'en'), ($2, 'B', 'en') ON CONFLICT DO NOTHING", [salonA, salonB]);
    try {
      const changed = await withBusiness(salonA, (tx) => tx.execute(sql`update businesses set closed_at = now() - interval '31 days' where id = ${salonB}`));
      expect(changed.rowCount).toBe(0);
      const { rows } = await owner.query("SELECT closed_at FROM businesses WHERE id = $1", [salonB]);
      expect(rows).toEqual([{ closed_at: null }]);
    } finally {
      await owner.query("DELETE FROM businesses WHERE id IN ($1, $2)", [salonA, salonB]);
    }
  });
});
