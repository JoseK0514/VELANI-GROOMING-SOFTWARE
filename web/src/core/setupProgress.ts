import type { SetupBook, SetupLocation, TeamMember } from "./setup";
import { groomersOf, hasWindows, servicesInUse } from "./setupDrafts";

/** The three things a new salon needs before it can take a booking. */
export type SetupStep = "hours" | "services" | "team";

/** What a step still lacks. */
export type SetupGap =
  | "noHours"
  /** The salon offers drop-off windows and has none that fits its hours. */
  | "noWindows"
  | "noServices"
  | "noGroomer"
  /** Groomers exist, but none works while the salon is open. */
  | "noShifts"
  /** Groomers work, but none does a service the salon offers. */
  | "noServicesDone"
  /** Everything the groomers can say is said. They need a service to do. */
  | "waitsForServices";

export interface SetupProgress {
  /** What each step lacks. A step that lacks nothing is done. */
  gaps: { step: SetupStep; gap: SetupGap | undefined }[];
  /** True when a booking can be made: every step is done. */
  isDone: boolean;
}

const canArrive = (book: SetupBook, location: SetupLocation): boolean => !book.salon.offersWindows || hasWindows(location);

/** True when a person has a shift that overlaps the hours of a location that is in use. */
function worksWhileOpen(member: TeamMember, locations: SetupLocation[]): boolean {
  return member.shifts.some((shift) => {
    const location = locations.find((one) => one.id === shift.locationId);
    if (!location) return false;
    if (location.hours.length === 0) return true;
    const day = location.hours.find((one) => one.weekday === shift.weekday);
    return day !== undefined && shift.startsAt < day.closesAt && shift.endsAt > day.opensAt;
  });
}

/**
 * Reads from what the server has whether the salon can take a booking.
 *
 * A booking needs a location with hours and a way to arrive, a service with a
 * price, and a groomer who works while it is open and does that service. One
 * location that has all of it is enough.
 */
export function setupProgress(book: SetupBook): SetupProgress {
  const locations = book.locations.filter((location) => !location.isArchived);
  const open = locations.filter((location) => location.hours.length > 0);
  const ready = open.filter((location) => canArrive(book, location));
  const hours: SetupGap | undefined = open.length === 0 ? "noHours" : ready.length === 0 ? "noWindows" : undefined;

  const offered = servicesInUse(book).filter((service) => service.kind === "main" && service.prices.length > 0);
  const services: SetupGap | undefined = offered.length === 0 ? "noServices" : undefined;

  const groomers = groomersOf(book);
  // While no location is ready, any location in use counts, so the steps can be done in any order.
  const working = groomers.filter((member) => worksWhileOpen(member, ready.length > 0 ? ready : locations));
  let team: SetupGap | undefined;
  if (groomers.length === 0) team = "noGroomer";
  else if (working.length === 0) team = "noShifts";
  else if (offered.length === 0) team = "waitsForServices";
  else if (!working.some((member) => offered.some((service) => member.serviceIds.includes(service.id)))) team = "noServicesDone";

  const gaps: SetupProgress["gaps"] = [
    { step: "hours", gap: hours },
    { step: "services", gap: services },
    { step: "team", gap: team },
  ];
  return { gaps, isDone: gaps.every((one) => one.gap === undefined) };
}
