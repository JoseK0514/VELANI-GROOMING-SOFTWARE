import { money, price, serviceNames, timeWindow } from "./dayWords";
import type { DayHours, PetSize, SalonService, TeamMember } from "./setup";
import { type ServiceGap, weekOrder } from "./setupDrafts";
import type { SetupSaved, SetupTrouble, SetupWork } from "./setupModel";
import type { SetupGap, SetupStep } from "./setupProgress";
import { type Notice, refusalText } from "./stepWords";
import { currentLocale, t } from "./words";

const capital = (text: string): string => text.charAt(0).toLocaleUpperCase(currentLocale()) + text.slice(1);

/** A moment that reads as this time of day, for the formatters. Its date means nothing. */
const at = (time: string): Date => new Date(`2026-01-05T${time}:00Z`);

/** "9:00 AM – 5:00 PM" */
export const timesText = (from: string, to: string): string => timeWindow(at(from), at(to), "UTC");

/** "Monday". 0 is Sunday. */
export function dayName(weekday: number): string {
  // January 4, 2026 was a Sunday.
  const date = new Date(Date.UTC(2026, 0, 4 + weekday, 12));
  return new Intl.DateTimeFormat(currentLocale(), { weekday: "long", timeZone: "UTC" }).format(date);
}

/** "Monday, Tuesday and Friday" */
export const daysText = (weekdays: number[]): string => new Intl.ListFormat(currentLocale(), { style: "long", type: "conjunction" }).format(weekdays.map(dayName));

export const namesText = (names: string[]): string => new Intl.ListFormat(currentLocale(), { style: "long", type: "conjunction" }).format(names);

/** "Dec 24, 2026", from a day the way the server writes it. */
export const dayText = (day: string): string =>
  new Intl.DateTimeFormat(currentLocale(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

/** One day, or the first and the last. */
export const daysOffText = (first: string, last: string): string => (first === last ? dayText(first) : t("%@ to %@", dayText(first), dayText(last)));

/** The week in as few lines as it takes: days in a row with the same times share one. */
export function weekLines(week: { weekday: number; from: string; to: string }[]): { days: string; times: string }[] {
  const lines: { first: number; last: number; times: string }[] = [];
  for (const weekday of weekOrder) {
    const spans = week.filter((one) => one.weekday === weekday);
    const times = spans.length === 0 ? t("Closed") : spans.map((span) => timesText(span.from, span.to)).join(", ");
    const last = lines.at(-1);
    if (last?.times === times) last.last = weekday;
    else lines.push({ first: weekday, last: weekday, times });
  }
  return lines.map((line) => ({
    days: line.first === line.last ? capital(dayName(line.first)) : t("%@ to %@", dayName(line.first), dayName(line.last)),
    times: line.times,
  }));
}

export const hoursLines = (hours: DayHours[]) => weekLines(hours.map((day) => ({ weekday: day.weekday, from: day.opensAt, to: day.closesAt })));

/** The sizes the salon and its clients talk about, with the weights they stand for. */
export function sizeName(size: PetSize): string {
  switch (size) {
    case "small":
      return t("Small, up to 20 lb");
    case "medium":
      return t("Medium, 21 to 50 lb");
    case "large":
      return t("Large, 51 to 90 lb");
    case "extra_large":
      return t("Extra large, over 90 lb");
  }
}

/** "Puerto Rico", from "America/Puerto_Rico". */
export const zoneText = (zone: string): string => (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");

/** The lowest and the highest price of a service. */
export function priceRange(service: SalonService): string {
  if (service.prices.length === 0) return t("No price");
  return price(Math.min(...service.prices.map((one) => one.fromCents)), Math.max(...service.prices.map((one) => one.toCents)));
}

export const centsText = money;

export const minutesText = (service: SalonService): string => t("%lld min", service.bathMinutes + service.finishMinutes);

/** "40%", or "37.5%" */
export const shareText = (bps: number): string =>
  new Intl.NumberFormat(currentLocale(), { style: "percent", maximumFractionDigits: 2 }).format(bps / 10_000);

export const servicesText = (member: TeamMember, services: SalonService[]): string =>
  serviceNames(services.filter((service) => member.serviceIds.includes(service.id)).map((service) => service.name));

// ── The steps of a new salon ────────────────────────────────────────────────

export function stepTitle(step: SetupStep): string {
  switch (step) {
    case "hours":
      return t("Hours");
    case "services":
      return t("Services and prices");
    case "team":
      return t("Team");
  }
}

export function gapText(gap: SetupGap): string {
  switch (gap) {
    case "noHours":
      return t("Say when you open and how clients arrive.");
    case "noWindows":
      return t("Choose how clients arrive.");
    case "noServices":
      return t("Pick what you offer and set your prices.");
    case "noGroomer":
      return t("Say who grooms, even if it is only you.");
    case "noShifts":
      return t("No groomer works while the salon is open.");
    case "noServicesDone":
      return t("Choose the services each groomer does.");
    case "waitsForServices":
      return t("Ready once you add a service.");
  }
}

export function serviceGapText(gap: ServiceGap): string {
  switch (gap) {
    case "names":
      return t("Give it a name in both languages.");
    case "price":
      return t("Set the price of at least one size.");
    case "minutes":
      return t("Say how many minutes it takes.");
  }
}

// ── Saving ──────────────────────────────────────────────────────────────────

/** Shown where the button was until the server answers. */
export function setupWorkLine(work: SetupWork, about: string): string {
  switch (work) {
    case "salon":
      return t("Saving the salon's details");
    case "hours":
      return t("Saving the hours");
    case "arrival":
      return t("Saving how clients arrive");
    case "rules":
      return t("Saving the rules");
    case "service":
    case "charge":
    case "agreement":
      return t("Saving %@", about);
    case "serviceRetired":
    case "chargeRetired":
    case "agreementRetired":
      return t("Taking %@ off the list", about);
    case "serviceBack":
    case "chargeBack":
    case "agreementBack":
      return t("Bringing back %@", about);
    case "invite":
      return t("Inviting %@", about);
    case "removal":
      return t("Removing %@", about);
    case "groomer":
    case "roles":
    case "shifts":
    case "performs":
    case "pay":
    case "timeOff":
    case "timeOffEnded":
      return t("Saving the changes");
  }
}

/** What the server confirmed. */
export function savedNotice(saved: SetupSaved): Notice {
  return { head: t("Saved."), detail: saved.opensBookings ? t("The salon can take bookings now.") : savedText(saved.work, saved.about) };
}

function savedText(work: SetupWork, about: string): string {
  switch (work) {
    case "salon":
      return t("These are the salon's details now.");
    case "hours":
      return t("These are the salon's hours now.");
    case "arrival":
      return t("Clients arrive this way now.");
    case "rules":
      return t("These rules apply from now on.");
    case "service":
      return t("%@ is on your list of services.", about);
    case "charge":
      return t("%@ is on your list of extra charges.", about);
    case "agreement":
    case "agreementBack":
      return t("Clients can sign %@ now.", about);
    case "serviceRetired":
    case "chargeRetired":
      return t("%@ is no longer offered.", about);
    case "agreementRetired":
      return t("Clients are no longer asked to sign %@.", about);
    case "serviceBack":
    case "chargeBack":
      return t("%@ is offered again.", about);
    case "invite":
      return t("%@ joins after signing in with that email and accepting.", about);
    case "groomer":
      return t("%@ can take pets once the salon is ready.", about);
    case "roles":
      return t("This is what %@ can do now.", about);
    case "shifts":
      return t("%@ works these shifts now.", about);
    case "performs":
      return t("%@ does these services now.", about);
    case "pay":
      return t("This applies to %@ from now on.", about);
    case "timeOff":
      return t("%@ is away on those days.", about);
    case "timeOffEnded":
      return t("%@ works those days again.", about);
    case "removal":
      return t("%@ is no longer on the team.", about);
  }
}

/** True when someone else changed it first. Nothing failed here, so the screen asks the person to look and offers no second try. */
export const isSetupOvertaken = (trouble: SetupTrouble): boolean => trouble.failure?.kind === "conflict" || trouble.failure?.kind === "notFound";

function setupNotDone(work: SetupWork): string {
  if (work === "removal") return t("Not removed.");
  if (work === "invite") return t("Not invited.");
  return t("Not saved.");
}

function reason(trouble: SetupTrouble): string {
  const failure = trouble.failure;
  switch (failure?.kind) {
    case "offline":
      return t("This device has no connection.");
    case "wait":
      return t("The server is busy. Try again in a moment.");
    case "invalid":
      return trouble.work === "invite" && failure.fields.includes("email")
        ? t("The server did not accept that email. Check it and try again.")
        : t("The server did not accept it. Check what you wrote and try again.");
    case "refused":
      return refusalText(failure.reason);
    default:
      return t("The server did not answer. Trying again cannot save it twice.");
  }
}

export function setupNotice(trouble: SetupTrouble): Notice {
  if (trouble.visits) {
    return {
      head: t("Not removed."),
      detail: t("Visits still to come: %lld, the first on %@. Give them to another groomer first.", trouble.visits.count, dayText(trouble.visits.nextDay)),
    };
  }
  if (isSetupOvertaken(trouble)) {
    return { head: t("Already changed."), detail: t("Someone else changed this first. This screen shows what the salon has now.") };
  }
  if (trouble.isPartly) return { head: t("Partly saved."), detail: `${reason(trouble)} ${t("Save again to send the rest.")}` };
  return { head: setupNotDone(trouble.work), detail: reason(trouble) };
}
