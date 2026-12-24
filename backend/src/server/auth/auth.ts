import { betterAuth } from "better-auth";
import { bearer, emailOTP } from "better-auth/plugins";
import { Pool } from "pg";
import { env } from "@/server/env";
import { Refusal } from "@/server/http/problem";

const DAY = 60 * 60 * 24;

/**
 * Sign-in runs inside this backend through Better Auth, and only through its
 * server functions. Its own HTTP handler is never mounted, so the routes
 * under /api/v1/auth are the only way in, and their limits cannot be passed.
 */
function build(pool: Pool, secret: string) {
  return betterAuth({
    // Required by the library. Unused, because its handler is not mounted.
    baseURL: "http://localhost",
    secret,
    database: pool,
    // No passwords: a person is whoever can read the code sent to an email.
    emailAndPassword: { enabled: false },
    // A session ends 30 days after its last use. Using it renews it, at most
    // once a day so that most requests only read.
    session: { expiresIn: 30 * DAY, updateAge: DAY },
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
      // The phone sends the session token as `Authorization: Bearer`.
      bearer(),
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

export interface SignedIn {
  userId: string;
  email: string;
  /** The caller's token, in the form the library's functions take. */
  headers: Headers;
}

/** The person a request's token belongs to. Refuses anything else. */
export async function signedIn(request: Request): Promise<SignedIn> {
  const token = request.headers.get("authorization");
  if (!token) throw new Refusal(401, "unauthorized");
  const headers = new Headers({ authorization: token });
  const found = await auth().api.getSession({ headers });
  if (!found?.user.emailVerified) throw new Refusal(401, "unauthorized");
  return { userId: found.user.id, email: found.user.email, headers };
}

/** Closes the pool. Used by tests so the process can exit. */
export async function closeAuth(): Promise<void> {
  await pool?.end();
  pool = undefined;
  instance = undefined;
}
