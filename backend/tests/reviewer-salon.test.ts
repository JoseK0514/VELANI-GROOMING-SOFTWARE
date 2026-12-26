import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { daySchema, meSchema, signedInSchema } from "@/contract/schemas";
import { closeAuth } from "@/server/auth/auth";
import { closeDatabase } from "@/server/db/client";
import { NotAllowed, resetReviewerSalon, reviewerId, reviewerSalon } from "@/server/reviewer-salon";
import { api, enter, mailbox } from "./fixtures/app";
import { refusal } from "./fixtures/http";
import { seedSalon } from "./fixtures/salon";

const box = mailbox();
const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const account = { email: "reviewer@pombop.example", password: "cepillo verde 73" };

/** Every row of every table that belongs to no reviewer, as text, so that any change to one shows. */
async function others(): Promise<string> {
  const { rows: tables } = await owner.query(
    "SELECT table_schema || '.' || quote_ident(table_name) AS name FROM information_schema.tables WHERE table_schema IN ('public', 'sign_in') AND table_type = 'BASE TABLE' ORDER BY 1",
  );
  const all: string[] = [];
  for (const { name } of tables) {
    const { rows } = await owner.query(`SELECT to_jsonb(t)::text AS row FROM ${name} t ORDER BY 1`);
    all.push(...rows.map(({ row }) => `${name} ${row}`).filter((row) => !row.includes("0b1a55e5-5a10-4f0b-8e00") && !row.startsWith("sign_in.throttle")));
  }
  return all.join("\n");
}
const signIn = () => api("POST", "/auth/password-sessions", { key: null, body: account });

beforeAll(async () => {
  await owner.connect();
});
beforeEach(async () => {
  await owner.query('TRUNCATE businesses, users, sign_in."user", sign_in.verification, sign_in.shared_device, sign_in.throttle CASCADE');
});
afterAll(async () => {
  await owner.end();
  await closeAuth();
  await closeDatabase();
});

describe("the reviewer salon", () => {
  it("opens with the password and has a full day, and nothing else in the database changes", async () => {
    await seedSalon("real", "es");
    await enter(box);
    const before = await others();
    await resetReviewerSalon(account);
    expect(await others()).toBe(before);

    const { token, me } = signedInSchema.parse(await (await signIn()).json());
    expect(me.memberships).toMatchObject([{ businessId: reviewerSalon, isOwner: true, isFrontDesk: true, isGroomer: true }]);
    const { rows } = await owner.query(
      "SELECT id, (now() AT TIME ZONE time_zone)::date::text AS today FROM locations WHERE business_id = $1",
      [reviewerSalon],
    );
    const day = daySchema.parse(await (await api("GET", `/businesses/${reviewerSalon}/locations/${rows[0].id}/days/${rows[0].today}`, { token })).json());
    expect(day.appointments.map((one) => one.status).sort()).toEqual(["checked_in", "completed", "in_progress", "ready", "scheduled"]);
    expect(day.appointments.filter((one) => one.pet.name === "Luna")).toHaveLength(2);
    expect(day.appointments.map((one) => one.dueCents).filter((due) => due > 0).sort()).toEqual([4500, 6000]);
    const counted = await owner.query(
      "SELECT (SELECT count(*) FROM agreement_signatures)::int AS signatures, (SELECT count(*) FROM memberships WHERE business_id = $1 AND is_owner)::int AS owners",
      [reviewerSalon],
    );
    // The other signature is the real salon's.
    expect(counted.rows[0]).toEqual({ signatures: 2, owners: 2 });
  });

  it("puts everything back, even after the reviewer deleted the account", async () => {
    await resetReviewerSalon(account);
    const first = signedInSchema.parse(await (await signIn()).json());
    // A second owner is there, so the account can be deleted as Apple asks.
    expect((await api("POST", "/me/deletion", { token: first.token })).status).toBe(204);
    await refusal(await signIn(), 401, "invalid_credentials");

    await resetReviewerSalon(account);
    const second = signedInSchema.parse(await (await signIn()).json());
    expect(second.me).toMatchObject({ id: reviewerId, name: "Ana Rivera", memberships: [{ businessId: reviewerSalon }] });
    await resetReviewerSalon({ ...account, email: "another@pombop.example" });
    // The earlier password no longer opens it at the old address, and its sessions ended.
    await refusal(await signIn(), 401, "invalid_credentials");
    await refusal(await api("GET", "/me", { token: second.token }), 401, "unauthorized");
    expect((await owner.query("SELECT 1 FROM businesses")).rowCount).toBe(1);
  });

  it("takes over nobody's account and nobody's salon", async () => {
    const real = await enter(box);
    const before = await others();
    await expect(resetReviewerSalon({ ...account, email: ` ${real.email.toUpperCase()} ` })).rejects.toThrow(NotAllowed);
    // Someone else opened a salon under this id, which is written in a public place.
    expect(
      (
        await api("PATCH", "/me", { token: real.token, body: { version: real.me.version, name: "Real" } })
      ).status,
    ).toBe(200);
    const taken = await api("POST", "/businesses", {
      token: real.token,
      body: { id: reviewerSalon, memberId: randomUUID(), name: "Real salon", language: "es", location: { id: randomUUID(), name: "Main", timeZone: "America/Puerto_Rico", holdingPlaces: 5 } },
    });
    expect(taken.status).toBe(201);
    await expect(resetReviewerSalon(account)).rejects.toThrow(NotAllowed);
    expect((await owner.query("SELECT name FROM businesses")).rows).toEqual([{ name: "Real salon" }]);
    expect(meSchema.parse(await (await api("GET", "/me", { token: real.token })).json()).memberships).toHaveLength(1);
    expect(before).not.toBe("");
    expect((await owner.query("SELECT 1 FROM users WHERE id = $1", [reviewerId])).rowCount).toBe(0);
  });

  it("refuses a password anyone would try", async () => {
    for (const password of ["short", "1234567890", "reviewer@pombop.example"]) {
      await expect(resetReviewerSalon({ ...account, password })).rejects.toThrow(NotAllowed);
    }
    expect((await owner.query("SELECT 1 FROM businesses")).rowCount).toBe(0);
  });

  it("does nothing from the command line until the database is named", async () => {
    const run = (extra: Record<string, string>) =>
      promisify(execFile)("npx", ["tsx", "scripts/reviewer-salon.ts"], {
        env: { ...process.env, REVIEWER_EMAIL: account.email, REVIEWER_PASSWORD: account.password, ...extra } as unknown as NodeJS.ProcessEnv,
      });
    const { hostname, pathname } = new URL(process.env.DATABASE_URL!);
    for (const confirm of ["", "yes", `${hostname}/another`]) {
      await expect(run({ REVIEWER_SALON_CONFIRM: confirm })).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("Nothing was changed") });
    }
    await expect(run({ REVIEWER_SALON_CONFIRM: hostname + pathname, REVIEWER_PASSWORD: "" })).rejects.toMatchObject({ code: 1 });
    expect((await owner.query("SELECT 1 FROM businesses")).rowCount).toBe(0);
    const { stdout, stderr } = await run({ REVIEWER_SALON_CONFIRM: hostname + pathname });
    expect(stdout).toContain("The reviewer salon is ready");
    expect(stdout + stderr).not.toContain(account.password);
    expect((await owner.query("SELECT id FROM businesses")).rows).toEqual([{ id: reviewerSalon }]);
  }, 60_000);
});
