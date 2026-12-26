import { notConfirmed } from "./clientsWords";
import { money, price, serviceDate, serviceNames, timeWindow } from "./dayWords";
import { mayHaveArrived } from "./failure";
import type { DayHours, DropOffWindow, PetSize, SalonService, TeamMember } from "./setup";
import { type ServiceGap, weekOrder, windowDays } from "./setupDrafts";
import type { SetupTrouble, SetupWork } from "./setupModel";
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

/** Where in the week a window is offered, when that is not every day the salon opens. */
export function windowNote(window: DropOffWindow, hours: DayHours[]): string | undefined {
  const days = windowDays(window, hours);
  if (days.length === 0) return t("Outside your opening hours");
  const missed = weekOrder.filter((weekday) => hours.some((day) => day.weekday === weekday) && !days.includes(weekday));
  if (missed.length === 0) return undefined;
  return days.length < missed.length ? t("Only on %@", daysText(days)) : t("Not on %@", daysText(missed));
}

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

/** Where an invitation stands. */
export function invitationText(member: TeamMember, zone: string): string {
  if (!member.invitationSentAt) return t("Invited, but no email was sent");
  return t("Invited on %@, has not joined yet", dayText(serviceDate(member.invitationSentAt, zone)));
}

// ── The steps of a new salon ────────────────────────────────────────────────

export function stepTitle(step: SetupStep): string {
  switch (step) {
    case "hours":
      return t("Set your hours");
    case "services":
      return t("Add services and prices");
    case "team":
      return t("Say who grooms");
  }
}

/** What is left of a step that was started. Nothing for a step whose title already says it all. */
export function gapText(gap: SetupGap): string | undefined {
  switch (gap) {
    case "noHours":
    case "noServices":
    case "noGroomer":
      return undefined;
    case "noWindows":
      return t("Choose how clients arrive.");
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
    case "invitation":
      return t("Sending the email");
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

/**
 * What a save says once the server has confirmed it.
 * @param opensBookings It was the last thing a new salon needed.
 */
export function savedNotice(work: SetupWork, about: string, opensBookings: boolean): Notice {
  return { head: work === "invitation" ? t("Sent.") : t("Saved."), detail: opensBookings ? t("The salon can take bookings now.") : isSoNow(work, about) };
}

function isSoNow(work: SetupWork, about: string): string {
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
    case "invitation":
      return t("An email tells %@ how to join.", about);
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
        : failure.fields.some((field) => field.startsWith("windows."))
          ? t("A window is outside your opening hours.")
          : t("The server did not accept it. Check what you wrote and try again.");
    case "refused":
      return refusalText(failure.reason);
    case "account":
      return t("The rest needs you to confirm it is you.");
    default:
      return notConfirmed().detail;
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
  if (trouble.work === "invitation") return emailNotice(trouble);
  if (trouble.isPartly) return { head: t("Partly saved."), detail: `${reason(trouble)} ${t("Save again to send the rest.")}` };
  if (trouble.failure && mayHaveArrived(trouble.failure)) return notConfirmed();
  return { head: setupNotDone(trouble.work), detail: reason(trouble) };
}

/** The email about an invitation did not go out, or nobody knows whether it did. The person is invited all the same. */
function emailNotice(trouble: SetupTrouble): Notice {
  const kept = t("The invitation is saved.");
  switch (trouble.failure?.kind) {
    case "noAnswer":
      return { head: t("Not confirmed."), detail: `${kept} ${t("The server did not say if the email went out. Trying again cannot send it twice.")}` };
    case "wait":
      return { head: t("The email was not sent."), detail: `${kept} ${t("Several emails went out this hour, so try again later.")}` };
    case "offline":
    case "refused":
    case "account":
      return { head: t("The email was not sent."), detail: `${kept} ${reason(trouble)}` };
    default:
      return { head: t("The email was not sent."), detail: `${kept} ${t("Try again in a moment.")}` };
  }
}
