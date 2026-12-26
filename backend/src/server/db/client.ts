import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { z } from "zod";
import { env } from "@/server/env";

let pool: Pool | undefined;
let database: NodePgDatabase | undefined;

function db(): NodePgDatabase {
  if (!database) {
    pool = new Pool({ connectionString: env().DATABASE_URL, max: 5 });
    // An idle connection the pooler closed is replaced on the next query.
    pool.on("error", (error) => console.error("database connection dropped", error.message));
    database = drizzle(pool);
  }
  return database;
}

export type Transaction = Parameters<Parameters<NodePgDatabase["transaction"]>[0]>[0];

const idSchema = z.uuid();

/**
 * Runs `work` in one transaction scoped to a single business.
 *
 * The business id is set for the transaction only, and every table's
 * row-level security policy compares against it. Queries that touch
 * business data must go through this function; outside it they see no rows.
 * Pass `userId` as well when the work reads or writes the person's own
 * user row.
 */
export async function withBusiness<T>(
  businessId: string,
  work: (tx: Transaction) => Promise<T>,
  userId?: string,
): Promise<T> {
  const business = idSchema.parse(businessId);
  const user = userId === undefined ? "" : idSchema.parse(userId);
  return db().transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.business_id', ${business}, true), set_config('app.user_id', ${user}, true)`,
    );
    return work(tx);
  });
}

/**
 * Runs `work` scoped to a signed-in person who has not chosen a salon yet.
 * It can read that person's user row, their memberships and the salons they
 * belong to, and nothing inside any salon.
 */
export async function withUser<T>(
  userId: string,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const user = idSchema.parse(userId);
  return db().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${user}, true)`);
    return work(tx);
  });
}

/** The salons that closed more than 30 days ago. Their ids and nothing else. */
export async function salonsToErase(): Promise<string[]> {
  const { rows } = await db().execute<{ id: string }>(sql`select salons_to_erase() as id`);
  return rows.map((row) => row.id);
}

/** Confirms the database answers. Reads no business data. */
export async function pingDatabase(): Promise<void> {
  await db().execute(sql`select 1`);
}

/** Closes the pool. Used by tests and scripts so the process can exit. */
export async function closeDatabase(): Promise<void> {
  await pool?.end();
  pool = undefined;
  database = undefined;
}
