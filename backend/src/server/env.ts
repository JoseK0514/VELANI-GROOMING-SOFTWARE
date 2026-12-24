import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.url(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Reads and validates the environment on first use, not at import time. */
export function env(): Env {
  cached ??= schema.parse(process.env);
  return cached;
}
