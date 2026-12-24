import { runMigrations } from "../src/server/db/migrate";

const url = process.env.MIGRATION_DATABASE_URL;

if (!url) {
  // Preview deployments have no database until each one gets its own branch.
  // Everywhere else a missing owner connection is a mistake and stops the build.
  if (process.env.VERCEL_ENV === "preview") {
    console.log("No database for this preview deployment. Migrations skipped.");
    process.exit(0);
  }
  console.error("MIGRATION_DATABASE_URL is not set.");
  process.exit(1);
}

await runMigrations(url);
console.log("Migrations applied.");
