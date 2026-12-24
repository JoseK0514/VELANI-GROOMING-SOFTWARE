import type { CapacityFullData } from "@/contract/schemas";

/**
 * The capacity rules, with no database in them.
 *
 * A pet holds a place at the location from the start of its drop-off to its
 * expected pickup. The same time counts against the groomer, unless a bather
 * is assigned: then the bath part counts against the bather and the rest
 * against the groomer. A large dog can take two places.
 *
 * With a drop-off window nobody knows when in the window the pet arrives, so
 * each part is counted from its earliest possible start to its latest
 * possible end.
 */

const minute = 60_000;

/** An appointment as it counts against the limits. */
export interface Load {
  id: string;
  locationId: string;
  serviceDate: string;
  groomerId: string;
  batherId: string | null;
  units: number;
  from: Date;
  to: Date;
  bathMinutes: number;
  finishMinutes: number;
  /** When the pet was picked up. A pet that has left holds no place after that. */
  leftAt: Date | null;
}

/** The two limits an owner sets for one person. Null means no limit. */
export interface Limits {
  perDay: number | null;
  atOnce: number | null;
}

export type Limit = CapacityFullData["limit"];

interface Span {
  start: number;
  end: number;
  units: number;
}

export const pickupOf = (load: Pick<Load, "to" | "bathMinutes" | "finishMinutes">): Date =>
  new Date(load.to.getTime() + (load.bathMinutes + load.finishMinutes) * minute);

/** The time a pet holds a place at its location. */
function stay(load: Load): Span {
  const planned = pickupOf(load).getTime();
  return { start: load.from.getTime(), end: Math.min(planned, load.leftAt?.getTime() ?? planned), units: load.units };
}

/** Who has the pet in care, and when. A part with no minutes takes no place. */
export function parts(load: Load): (Span & { person: string })[] {
  const whole = stay(load);
  if (!load.batherId) return [{ ...whole, person: load.groomerId }];
  const bath = load.bathMinutes * minute;
  return [
    ...(load.bathMinutes > 0
      ? [{ ...whole, end: Math.min(whole.end, load.to.getTime() + bath), person: load.batherId }]
      : []),
    ...(load.finishMinutes > 0 ? [{ ...whole, start: load.from.getTime() + bath, person: load.groomerId }] : []),
  ];
}

/** The most places taken at any one moment inside a span. */
function peak(spans: Span[], within: Span): number {
  const moments = [within.start, ...spans.map((span) => span.start).filter((at) => at > within.start && at < within.end)];
  return Math.max(
    ...moments.map((at) => spans.reduce((sum, span) => (span.start <= at && at < span.end ? sum + span.units : sum), 0)),
  );
}

/** The most places taken at one location at any one moment. */
export const peakPlaces = (loads: Load[]): number =>
  Math.max(0, ...loads.map((load) => peak(loads.map(stay), stay(load))));

/** Places a person has booked on one day, as groomer or as bather. */
export const bookedPlaces = (loads: Load[], person: string, serviceDate: string): number =>
  loads
    .filter((load) => load.serviceDate === serviceDate && parts(load).some((part) => part.person === person))
    .reduce((sum, load) => sum + load.units, 0);

/**
 * The places still free for a new appointment under the tightest limit that
 * applies to it, and which limit that is. `others` must not include it.
 */
export function room(
  candidate: Load,
  others: Load[],
  limits: Map<string, Limits>,
  holdingPlaces: number,
): { left: number; limit: Limit } {
  const found: { left: number; limit: Limit }[] = [];
  for (const part of parts(candidate)) {
    const limit = limits.get(part.person);
    if (limit?.perDay != null) {
      found.push({ left: limit.perDay - bookedPlaces(others, part.person, candidate.serviceDate), limit: "groomer_day" });
    }
    if (limit?.atOnce != null) {
      const theirs = others.flatMap(parts).filter((other) => other.person === part.person);
      found.push({ left: limit.atOnce - peak(theirs, part), limit: "groomer_at_once" });
    }
  }
  const here = others.filter((other) => other.locationId === candidate.locationId).map(stay);
  found.push({ left: holdingPlaces - peak(here, stay(candidate)), limit: "location_places" });
  // The first of the tightest, in the order above, so the answer does not depend on chance.
  return found.reduce((tightest, next) => (next.left < tightest.left ? next : tightest));
}
