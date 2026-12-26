import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { Pool, type PoolClient } from "pg";
import { env } from "@/server/env";
import { Refusal } from "@/server/http/problem";

/**
 * Sign-in runs inside this backend through Better Auth, and only through its
 * server functions. Its own HTTP handler is never mounted, so the routes
 * under /api/v1/auth are the only way in, and their limits cannot be passed.
 *
 * The library makes the emailed codes, creates the person on a first sign-in
 * and hashes passwords. How long a session lasts, and everything else about
 * passwords, PINs and devices, is in the files beside this one, which write
 * to the library's tables.
 */
function build(pool: Pool, secret: string) {
  return betterAuth({
    // Required by the library. Unused, because its handler is not mounted.
    baseURL: "http://localhost",
    secret,
    database: pool,
    // Passwords are checked in passwords.ts, not by the library's own routes.
    emailAndPassword: { enabled: false },
    advanced: { database: { generateId: "uuid" } },
    plugins: [
      emailOTP({
        otpLength: 8,
        expiresIn: 5 * 60,
        allowedAttempts: 3,
        storeOTP: "hashed",
        async sendVerificationOTP() {
          // Codes are created with createVerificationOTP and sent by the route.
          throw new Error("sign-in codes are sent by the route, not the library");
        },
      }),
    ],
  });
}

let pool: Pool | undefined;
let instance: ReturnType<typeof build> | undefined;

/** The connection for the sign-in tables. Its role sees nothing else. */
export function authPool(): Pool {
  if (!pool) {
    const url = env().AUTH_DATABASE_URL;
    if (!url) throw new Refusal(503, "service_unavailable", { detail: "sign-in is not configured" });
    pool = new Pool({ connectionString: url, max: 3 });
    // An idle connection the pooler closed is replaced on the next query.
    pool.on("error", (error) => console.error("sign-in database connection dropped", error.message));
  }
  return pool;
}

export function auth(): ReturnType<typeof build> {
  if (!instance) {
    const secret = env().AUTH_SECRET;
    if (!secret) throw new Refusal(503, "service_unavailable", { detail: "sign-in is not configured" });
    instance = build(authPool(), secret);
  }
  return instance;
}

/**
 * Runs `work` in one transaction on the sign-in tables. It is written when
 * `work` returns, and undone when it throws. A refusal that has to leave a
 * trace, such as a wrong try that is counted, is returned and thrown after.
 */
export async function authTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await authPool().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Closes the pool. Used by tests so the process can exit. */
export async function closeAuth(): Promise<void> {
  await pool?.end();
  pool = undefined;
  instance = undefined;
}
