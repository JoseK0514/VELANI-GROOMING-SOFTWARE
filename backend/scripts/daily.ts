import { daily } from "../src/server/daily";
import { closeAuth } from "../src/server/auth/auth";
import { closeDatabase } from "../src/server/db/client";

/** Runs the daily job once, with the environment of the running app. See docs/environments.md. */
try {
  const { erasedSalons, forgottenFiles } = await daily();
  console.log(`Erased ${erasedSalons} closed salons and removed ${forgottenFiles} forgotten files.`);
} finally {
  await closeAuth();
  await closeDatabase();
}
