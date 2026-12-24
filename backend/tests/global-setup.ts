import { Client } from "pg";
import { runMigrations } from "../src/server/db/migrate";

const ownerUrl =
  process.env.MIGRATION_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/velani_test";

/**
 * Prepares the test database once per run: applies migrations, then makes
 * sure the two login roles the tests connect with exist. Each is a plain
 * member of its group role, exactly like the roles the deployed API uses:
 * velani_app for salon data, velani_auth for the sign-in tables.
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
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'velani_auth') THEN
          CREATE ROLE velani_auth LOGIN PASSWORD 'velani_auth' IN ROLE app_auth;
        END IF;
        -- Set on the role, not the connection, so it also holds behind a pooler.
        ALTER ROLE velani_auth SET search_path = sign_in;
      END
      $$;
    `);
  } finally {
    await owner.end();
  }
}
