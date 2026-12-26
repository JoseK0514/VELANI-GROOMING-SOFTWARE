import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  createLocationBodySchema,
  type locationSchema,
  replaceDropOffWindowsBodySchema,
  replaceLocationHoursBodySchema,
  updateLocationBodySchema,
} from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { clock, difference, invalid, knownTimeZone, notFound, salonRoute, taken } from "./scope";

type Location = z.infer<typeof locationSchema>;
type Row = typeof s.locations.$inferSelect;

const fields = ["name", "timeZone", "holdingPlaces", "address", "phone", "archivedAt"] as const;

/** The locations as the contract shows them, each with its windows and hours. */
async function shown(tx: Transaction, businessId: string, rows: Row[]): Promise<Location[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const windows = await tx
    .select()
    .from(s.dropOffWindows)
    .where(and(eq(s.dropOffWindows.businessId, businessId), inArray(s.dropOffWindows.locationId, ids)))
    .orderBy(asc(s.dropOffWindows.opensAt), asc(s.dropOffWindows.id));
  const hours = await tx
    .select()
    .from(s.locationHours)
    .where(and(eq(s.locationHours.businessId, businessId), inArray(s.locationHours.locationId, ids)))
    .orderBy(asc(s.locationHours.weekday));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    timeZone: row.timeZone,
    holdingPlaces: row.holdingPlaces,
    address: row.address,
    phone: row.phone,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    version: row.version,
    dropOffWindows: windows
      .filter((window) => window.locationId === row.id)
      .map((window) => ({ id: window.id, opensAt: clock(window.opensAt), closesAt: clock(window.closesAt) })),
    hours: hours
      .filter((day) => day.locationId === row.id)
      .map((day) => ({ weekday: day.weekday, opensAt: clock(day.opensAt), closesAt: clock(day.closesAt) })),
  }));
}

interface Span {
  opensAt: string;
  closesAt: string;
}
/** Whether a drop-off window falls inside the hours of a day. */
export const fits = (window: Span, day: Span): boolean =>
  clock(day.opensAt) <= clock(window.opensAt) && clock(window.closesAt) <= clock(day.closesAt);

const one = (businessId: string, id: string) => and(eq(s.locations.businessId, businessId), eq(s.locations.id, id));

/** Holds a location for the rest of the transaction. */
async function held(tx: Transaction, businessId: string, id: string): Promise<Row> {
  const [row] = await tx.select().from(s.locations).where(one(businessId, id)).for("no key update");
  if (!row) throw notFound();
  return row;
}

/** A held location, for someone who saw it as it is now. */
async function heldAt(tx: Transaction, businessId: string, id: string, version: number): Promise<Row> {
  const row = await held(tx, businessId, id);
  if (row.version !== version) throw new Refusal(409, "version_conflict");
  return row;
}

/** Raises the location's version, because its hours or windows changed. The database does the counting. */
async function touched(tx: Transaction, businessId: string, id: string): Promise<Row> {
  const [row] = await tx.update(s.locations).set({ updatedAt: sql`now()` }).where(one(businessId, id)).returning();
  return row!;
}

export const listLocations = salonRoute("listLocations", {}, async ({ tx, businessId }) => {
  const rows = await tx
    .select()
    .from(s.locations)
    .where(eq(s.locations.businessId, businessId))
    .orderBy(asc(s.locations.createdAt), asc(s.locations.id));
  return { items: await shown(tx, businessId, rows) };
});

export const createLocation = salonRoute(
  "createLocation",
  { body: createLocationBodySchema },
  async ({ tx, businessId, body, audit }) => {
    const [existing] = await tx.select({ id: s.locations.id }).from(s.locations).where(one(businessId, body.id));
    if (existing) throw taken("id");
    const timeZone = await knownTimeZone(tx, body.timeZone, "timeZone");
    const [row] = await tx
      .insert(s.locations)
      .values({
        businessId,
        id: body.id,
        name: body.name,
        timeZone,
        holdingPlaces: body.holdingPlaces,
        address: body.address ?? null,
        phone: body.phone ?? null,
      })
      .returning();
    await audit({ action: "created", entity: "location", entityId: body.id });
    return (await shown(tx, businessId, [row!]))[0];
  },
);

export const updateLocation = salonRoute(
  "updateLocation",
  { ids: ["locationId"], body: updateLocationBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const { version, archived, ...changes } = body;
    const before = await heldAt(tx, businessId, ids.locationId, version);
    if (changes.timeZone) changes.timeZone = await knownTimeZone(tx, changes.timeZone, "timeZone");
    const set = {
      ...changes,
      ...(archived === undefined || archived === (before.archivedAt !== null)
        ? {}
        : { archivedAt: archived ? new Date() : null }),
    };
    const changed = difference(before, { ...before, ...set }, fields);
    if (Object.keys(changed).length === 0) return (await shown(tx, businessId, [before]))[0];
    const [after] = await tx.update(s.locations).set(set).where(one(businessId, ids.locationId)).returning();
    await audit({ action: "updated", entity: "location", entityId: ids.locationId, changes: changed });
    return (await shown(tx, businessId, [after!]))[0];
  },
);

export const replaceDropOffWindows = salonRoute(
  "replaceDropOffWindows",
  { ids: ["locationId"], body: replaceDropOffWindowsBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const location = await heldAt(tx, businessId, ids.locationId, body.version);
    const seen = new Set<string>();
    body.windows.forEach((window, index) => {
      if (window.closesAt <= window.opensAt) throw invalid(`windows.${index}.closesAt`);
      if (seen.has(window.id)) throw taken(`windows.${index}.id`);
      seen.add(window.id);
    });
    if (body.windows.length > 0) {
      // A window that fits inside no day's hours could never be booked. One
      // that fits some days and not others is offered on the days it fits.
      const hours = await tx
        .select()
        .from(s.locationHours)
        .where(and(eq(s.locationHours.businessId, businessId), eq(s.locationHours.locationId, location.id)));
      const outside = body.windows.findIndex((window) => !hours.some((day) => fits(window, day)));
      if (outside >= 0) throw invalid(`windows.${outside}`, "outside_hours");
      // An id that already names a window of another location stays there.
      const elsewhere = await tx
        .select({ id: s.dropOffWindows.id, locationId: s.dropOffWindows.locationId })
        .from(s.dropOffWindows)
        .where(and(eq(s.dropOffWindows.businessId, businessId), inArray(s.dropOffWindows.id, [...seen])));
      const other = elsewhere.find((window) => window.locationId !== location.id);
      if (other) throw taken(`windows.${body.windows.findIndex((window) => window.id === other.id)}.id`);
    }
    await tx
      .delete(s.dropOffWindows)
      .where(and(eq(s.dropOffWindows.businessId, businessId), eq(s.dropOffWindows.locationId, location.id)));
    if (body.windows.length > 0) {
      await tx
        .insert(s.dropOffWindows)
        .values(body.windows.map((window) => ({ businessId, locationId: location.id, ...window })));
    }
    await audit({
      action: "drop_off_windows_replaced",
      entity: "location",
      entityId: location.id,
      changes: { windows: body.windows.map(({ opensAt, closesAt }) => ({ opensAt, closesAt })) },
    });
    return (await shown(tx, businessId, [await touched(tx, businessId, location.id)]))[0];
  },
);

export const replaceLocationHours = salonRoute(
  "replaceLocationHours",
  { ids: ["locationId"], body: replaceLocationHoursBodySchema },
  async ({ tx, businessId, ids, body, audit }) => {
    const location = await heldAt(tx, businessId, ids.locationId, body.version);
    const seen = new Set<number>();
    body.hours.forEach((day, index) => {
      if (day.closesAt <= day.opensAt) throw invalid(`hours.${index}.closesAt`);
      if (seen.has(day.weekday)) throw taken(`hours.${index}.weekday`);
      seen.add(day.weekday);
    });
    await tx
      .delete(s.locationHours)
      .where(and(eq(s.locationHours.businessId, businessId), eq(s.locationHours.locationId, location.id)));
    if (body.hours.length > 0) {
      await tx.insert(s.locationHours).values(body.hours.map((day) => ({ businessId, locationId: location.id, ...day })));
    }
    await audit({
      action: "hours_replaced",
      entity: "location",
      entityId: location.id,
      changes: { hours: body.hours },
    });
    return (await shown(tx, businessId, [await touched(tx, businessId, location.id)]))[0];
  },
);
