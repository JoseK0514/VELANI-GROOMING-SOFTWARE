import { randomUUID } from "node:crypto";
import { S3Client } from "@aws-sdk/client-s3";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase, salonsToErase } from "@/server/db/client";
import { api, enter, join, mailbox } from "./fixtures/app";
import { refusal } from "./fixtures/http";
import { type Salon, seedSalon } from "./fixtures/salon";

const secret = "test-only-cron-secret-test-only-00000";
vi.hoisted(() => {
  process.env.CRON_SECRET = "test-only-cron-secret-test-only-00000";
  process.env.FILES_ENDPOINT = "https://storage.test";
  process.env.FILES_REGION = "us-east-1";
  process.env.FILES_BUCKET = "salon-files";
  process.env.FILES_ACCESS_KEY_ID = "made-up-id";
  process.env.FILES_SECRET_ACCESS_KEY = "made-up-secret";
});

const box = mailbox();
const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });

/** The bucket, in memory: each file's name and when it was saved. Lists two at a time, as the real one lists a thousand. */
const bucket = new Map<string, Date>();
let failsAt: string | undefined;
vi.spyOn(S3Client.prototype, "send").mockImplementation((async (command: { constructor: { name: string }; input: Record<string, string> }) => {
  const { Prefix = "", ContinuationToken = "", Key = "" } = command.input;
  if (command.constructor.name === "ListObjectsV2Command") {
    const keys = [...bucket.keys()].filter((key) => key.startsWith(Prefix) && key > ContinuationToken).sort();
    return {
      Contents: keys.slice(0, 2).map((key) => ({ Key: key, LastModified: bucket.get(key) })),
      IsTruncated: keys.length > 2,
      NextContinuationToken: keys[1],
    };
  }
  if (command.constructor.name === "DeleteObjectCommand") {
    if (Key === failsAt) throw Object.assign(new Error("down"), { name: "InternalError" });
    bucket.delete(Key);
    return {};
  }
  throw new Error(`the daily job does not send ${command.constructor.name}`);
}) as never);

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const run = (token?: string) => api("GET", "/cron/daily", token ? { token } : {});

/** Every table that holds rows of a salon, with how many it has of this one. */
async function rowsOf(businessId: string): Promise<Record<string, number>> {
  const { rows: tables } = await owner.query(
    `SELECT c.table_schema || '.' || c.table_name AS name, c.column_name AS key FROM information_schema.columns c
      JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE t.table_type = 'BASE TABLE' AND c.table_schema IN ('public', 'sign_in')
       AND (c.column_name IN ('business_id', 'businessId') OR (c.table_name = 'businesses' AND c.column_name = 'id'))`,
  );
  const counts: Record<string, number> = {};
  for (const { name, key } of tables) {
    counts[name] = (await owner.query(`SELECT count(*)::int AS n FROM ${name} WHERE "${key}" = $1`, [businessId])).rows[0].n;
  }
  return counts;
}

beforeAll(async () => {
  await owner.connect();
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.shared_device CASCADE');
});
beforeEach(() => {
  bucket.clear();
  failsAt = undefined;
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

describe("the daily job's address", () => {
  it("answers only the scheduler", async () => {
    await refusal(await run(), 401, "unauthorized");
    await refusal(await run("x".repeat(37)), 401, "unauthorized");
    expect((await run(secret)).status).toBe(200);
  });

  it("does not exist without its secret", async () => {
    vi.resetModules();
    const before = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    try {
      const { GET } = await import("@/app/api/v1/cron/daily/route");
      const response = await GET(new Request("http://test/api/v1/cron/daily", { headers: { authorization: "Bearer undefined" } }));
      expect(response.status).toBe(404);
    } finally {
      process.env.CRON_SECRET = before;
      vi.resetModules();
    }
  });
});

describe("erasing closed salons", () => {
  let salons: Record<"due" | "closed" | "open", Salon>;
  beforeEach(async () => {
    await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.shared_device CASCADE');
    salons = { due: await seedSalon("due", "en"), closed: await seedSalon("closed", "en"), open: await seedSalon("open", "en") };
    for (const salon of Object.values(salons)) {
      const person = await enter(box);
      const member = await join(owner, person, salon.business, { owner: true }, "Works here");
      const device = randomUUID();
      await owner.query("INSERT INTO sign_in.shared_device (business_id, id, name, device_kind, device_name, token_hash, authorized_by) VALUES ($1, $2, 'x', 'ipad', 'x', $3, 'x')", [salon.business, device, randomUUID()]);
      await owner.query("INSERT INTO sign_in.staff_pin (business_id, member_id, user_id, hash) VALUES ($1, $2, $3, 'x')", [salon.business, member, person.me.id]);
      await owner.query(`INSERT INTO sign_in.session (token, "userId", "updatedAt", "expiresAt", "businessId", "sharedDeviceId") VALUES ($1, $2, now(), now() + interval '1 hour', $3, $4)`, [randomUUID(), person.me.id, salon.business, device]);
      for (const folder of ["documents", "photos", "signatures"]) bucket.set(`${salon.business}/${folder}/${randomUUID()}`, new Date());
    }
    await owner.query("UPDATE businesses SET closed_at = now() - interval '31 days' WHERE id = $1", [salons.due.business]);
    await owner.query("UPDATE businesses SET closed_at = now() - interval '29 days' WHERE id = $1", [salons.closed.business]);
  });
  const filesOf = (salon: Salon) => [...bucket.keys()].filter((key) => key.startsWith(salon.business)).length;

  it("removes every row and file of a salon closed for thirty days, and nothing of any other", async () => {
    // The seeded salon has a row in every table, so a table the erasing forgot would show here.
    for (const [table, count] of Object.entries(await rowsOf(salons.due.business))) expect({ table, has: count > 0 }).toEqual({ table, has: true });
    const before = [await rowsOf(salons.closed.business), await rowsOf(salons.open.business)];
    const people = (await owner.query("SELECT count(*)::int AS n FROM users")).rows[0].n;

    expect(await (await run(secret)).json()).toEqual({ erasedSalons: 1, forgottenFiles: 0 });
    expect(new Set(Object.values(await rowsOf(salons.due.business)))).toEqual(new Set([0]));
    expect([await rowsOf(salons.closed.business), await rowsOf(salons.open.business)]).toEqual(before);
    expect([filesOf(salons.due), filesOf(salons.closed), filesOf(salons.open)]).toEqual([0, 3, 3]);
    // The people who worked there keep their own accounts.
    expect((await owner.query("SELECT count(*)::int AS n FROM users")).rows[0].n).toBe(people);
    expect(await (await run(secret)).json()).toEqual({ erasedSalons: 0, forgottenFiles: 0 });
  });

  it("keeps the rows until every file is gone, so the next run can finish", async () => {
    failsAt = [...bucket.keys()].filter((key) => key.startsWith(salons.due.business)).sort()[1];
    await refusal(await run(secret), 500, "internal_error");
    expect((await rowsOf(salons.due.business))["public.businesses"]).toBe(1);
    failsAt = undefined;
    expect(await (await run(secret)).json()).toMatchObject({ erasedSalons: 1 });
    expect(filesOf(salons.due)).toBe(0);
  });

  it("goes on with the others when one fails, does the rest of the job, and says so without naming anyone", async () => {
    const [second, third] = [await seedSalon("second", "en"), await seedSalon("third", "en")];
    for (const [salon, days] of [[second, 40], [third, 32]] as const) {
      await owner.query("UPDATE businesses SET closed_at = now() - make_interval(days => $2) WHERE id = $1", [salon.business, days]);
      bucket.set(`${salon.business}/photos/${randomUUID()}`, new Date());
    }
    const forgotten = `${salons.open.business}/photos/${randomUUID()}`;
    bucket.set(forgotten, daysAgo(8));
    await owner.query("INSERT INTO sign_in.throttle (key, count, window_started_at) VALUES ('old', 1, now() - interval '2 days')");
    // The one that closed first, so everything else comes after it.
    failsAt = [...bucket.keys()].find((key) => key.startsWith(second.business));

    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await refusal(await run(secret), 500, "internal_error");
      const said = JSON.stringify(log.mock.calls);
      expect(said).toContain(second.business);
      for (const personal of ["@", "second", failsAt!]) expect(said).not.toContain(personal);
    } finally {
      log.mockRestore();
    }
    const left = async (salon: Salon) => (await rowsOf(salon.business))["public.businesses"];
    expect([await left(second), await left(third), await left(salons.due)]).toEqual([1, 0, 0]);
    expect(bucket.has(forgotten)).toBe(false);
    expect((await owner.query("SELECT 1 FROM sign_in.throttle WHERE key = 'old'")).rowCount).toBe(0);
    failsAt = undefined;
    expect(await (await run(secret)).json()).toMatchObject({ erasedSalons: 1 });
  });

  it("is refused by the database for a salon that is open or not due, whoever asks", async () => {
    const asApi = new Client({ connectionString: process.env.DATABASE_URL });
    await asApi.connect();
    try {
      for (const salon of [salons.open, salons.closed]) {
        expect((await asApi.query("SELECT erase_salon($1) AS erased", [salon.business])).rows[0].erased).toBe(false);
        expect((await rowsOf(salon.business))["public.appointments"]).toBeGreaterThan(0);
      }
    } finally {
      await asApi.end();
    }
    expect(await salonsToErase()).toEqual([salons.due.business]);
  });
});

describe("forgotten uploads", () => {
  it("go after seven days, unless a record names them or they belong to nobody here", async () => {
    await owner.query("TRUNCATE businesses CASCADE");
    const salon = await seedSalon("uploads", "en");
    const id = () => randomUUID();
    const kept = {
      filed: `${salon.business}/photos/${id()}`,
      recent: `${salon.business}/photos/${id()}`,
      elsewhere: `${id()}/photos/${id()}`,
      other: `backups/${id()}`,
      deeper: `${salon.business}/photos/${id()}/original`,
    };
    const forgotten = [`${salon.business}/photos/${id()}`, `${salon.business}/signatures/${id()}`, `${salon.business}/documents/${id()}`];
    for (const key of [...Object.values(kept), ...forgotten]) bucket.set(key, daysAgo(8));
    bucket.set(kept.recent, daysAgo(6));
    await owner.query("UPDATE photos SET file_key = $2 WHERE business_id = $1", [salon.business, kept.filed]);
    expect(await (await run(secret)).json()).toEqual({ erasedSalons: 0, forgottenFiles: 3 });
    expect([...bucket.keys()].sort()).toEqual(Object.values(kept).sort());
  });
});
