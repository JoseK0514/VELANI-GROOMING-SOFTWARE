import { sql } from "drizzle-orm";
import type { Transaction } from "@/server/db/client";

/**
 * Times at a location. The database does the arithmetic, because it is the
 * one place that knows every time zone a location can be saved with.
 */

const list = (values: (string | number)[]) => sql`unnest(string_to_array(${values.join(",")}, ',')) with ordinality as u(v, n)`;

/** The moments that clock times name on one calendar day at a location. */
export async function instantsAt(tx: Transaction, timeZone: string, day: string, times: string[]): Promise<Date[]> {
  if (times.length === 0) return [];
  const { rows } = await tx.execute(sql`
    select (extract(epoch from ((${day}::date + v::time) at time zone ${timeZone})) * 1000)::bigint as ms
    from ${list(times)} order by n
  `);
  return rows.map((row) => new Date(Number(row.ms)));
}

export interface LocalTime {
  day: string;
  /** HH:MM. */
  time: string;
}

/** The calendar day and the clock time of moments, as a location sees them. */
export async function localTimes(tx: Transaction, timeZone: string, instants: Date[]): Promise<LocalTime[]> {
  if (instants.length === 0) return [];
  const { rows } = await tx.execute(sql`
    select to_char(to_timestamp(v::double precision / 1000) at time zone ${timeZone}, 'YYYY-MM-DD') as day,
           to_char(to_timestamp(v::double precision / 1000) at time zone ${timeZone}, 'HH24:MI') as time
    from ${list(instants.map((instant) => instant.getTime()))} order by n
  `);
  return rows.map((row) => ({ day: String(row.day), time: String(row.time) }));
}

/** The moment it is now, and what day and time that is at a location. */
export async function nowAt(tx: Transaction, timeZone: string): Promise<LocalTime & { instant: Date }> {
  const { rows } = await tx.execute(sql`select (extract(epoch from now()) * 1000)::bigint as ms`);
  const instant = new Date(Number(rows[0]!.ms));
  return { instant, ...(await localTimes(tx, timeZone, [instant]))[0]! };
}

/** The database's clock, which every request shares. */
export async function clockNow(tx: Transaction): Promise<Date> {
  const { rows } = await tx.execute(sql`select (extract(epoch from now()) * 1000)::bigint as ms`);
  return new Date(Number(rows[0]!.ms));
}

/** The calendar day after this one. */
export const dayAfter = (day: string): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** 0 is Sunday, 6 is Saturday. */
export const weekdayOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();

/**
 * A device's time for something that happened. A device can be late telling
 * the server, never early, so a time ahead of the server's clock is the
 * device's clock running fast and is read as now.
 */
export const noLater = (deviceTime: string, now: Date): Date => new Date(Math.min(Date.parse(deviceTime), now.getTime()));
