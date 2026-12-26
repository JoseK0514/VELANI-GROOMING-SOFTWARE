import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.url(),
  /** A separate login role that reaches the sign-in tables and nothing else. */
  AUTH_DATABASE_URL: z.url().optional(),
  /** Signs session tokens. At least 32 characters. */
  AUTH_SECRET: z.string().min(32).optional(),
  /**
   * Shared with the web app's server and nobody else. A request that carries
   * it may say which browser it is calling for. At least 32 characters.
   */
  WEB_PROXY_SECRET: z.string().min(32).optional(),
  /** Sends the sign-in codes. Without these two, no code can be sent. */
  RESEND_API_KEY: z.string().min(1).optional(),
  SIGN_IN_EMAIL_FROM: z.string().min(3).optional(),
  /** Where the web app is, for the link in an invitation. Without it the email carries no link. */
  WEB_APP_URL: z.url().optional(),
  /** Opens the daily job, which the host's scheduler calls. Without it the job has no address. */
  CRON_SECRET: z.string().min(32).optional(),
  /** The private bucket for documents, photos and signatures. Without all five, no file is stored or fetched. */
  FILES_ENDPOINT: z.url().optional(),
  FILES_REGION: z.string().min(1).optional(),
  FILES_BUCKET: z.string().min(1).optional(),
  FILES_ACCESS_KEY_ID: z.string().min(1).optional(),
  FILES_SECRET_ACCESS_KEY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Reads and validates the environment on first use, not at import time. */
export function env(): Env {
  cached ??= schema.parse(process.env);
  return cached;
}
