import { closeAuth } from "../src/server/auth/auth";
import { closeDatabase } from "../src/server/db/client";
import { env } from "../src/server/env";
import { NotAllowed, resetReviewerSalon } from "../src/server/reviewer-salon";

/**
 * Makes or resets the salon Apple's reviewers use. See docs/reviewer-access.md.
 *
 * REVIEWER_SALON_CONFIRM has to name the database it is about to write to, as
 * `<host>/<database>`, so that it cannot run by accident or in the wrong place.
 */
const { hostname, pathname } = new URL(env().DATABASE_URL);
const database = `${hostname}${pathname}`;
const { REVIEWER_SALON_CONFIRM: confirmed, REVIEWER_EMAIL: email, REVIEWER_PASSWORD: password } = process.env;

if (confirmed !== database) {
  console.error(`Nothing was changed. To make or reset the reviewer salon there, set REVIEWER_SALON_CONFIRM=${database}`);
  process.exitCode = 1;
} else if (!email || !password) {
  console.error("Nothing was changed. Set REVIEWER_EMAIL and REVIEWER_PASSWORD.");
  process.exitCode = 1;
} else {
  try {
    await resetReviewerSalon({ email, password });
    console.log(`The reviewer salon is ready in ${database}.`);
  } catch (error) {
    if (!(error instanceof NotAllowed)) throw error;
    console.error(`Nothing was changed: ${error.message}.`);
    process.exitCode = 1;
  } finally {
    await closeAuth();
    await closeDatabase();
  }
}
