import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.url(),
  /** A separate login role that reaches the sign-in tables and nothing else. */
  AUTH_DATABASE_URL: z.url().optional(),
  /** Signs session tokens. At least 32 characters. */
  AUTH_SECRET: z.string().min(32).optional(),
  /** Sends the sign-in codes. Without these two, no code can be sent. */
  RESEND_API_KEY: z.string().min(1).optional(),
  SIGN_IN_EMAIL_FROM: z.string().min(3).optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Reads and validates the environment on first use, not at import time. */
export function env(): Env {
  cached ??= schema.parse(process.env);
  return cached;
}
