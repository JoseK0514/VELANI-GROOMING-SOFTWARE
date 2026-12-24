import { Client } from "pg";
import { runMigrations } from "../src/server/db/migrate";

const ownerUrl =
  process.env.MIGRATION_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/velani_test";

/**
 * Prepares the test database once per run: applies migrations, then makes
 * sure the login role the tests connect with exists. The role is a plain
 * member of app_api, exactly like the role the deployed API uses.
 */
export default async function setup(): Promise<void> {
  await runMigrations(ownerUrl);

  const owner = new Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    await owner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'velani_app') THEN
          CREATE ROLE velani_app LOGIN PASSWORD 'velani_app' IN ROLE app_api;
        END IF;
      END
      $$;
    `);
  } finally {
    await owner.end();
  }
}
