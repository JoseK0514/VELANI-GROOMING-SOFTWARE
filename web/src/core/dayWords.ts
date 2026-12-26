import type { Roles } from "./account";
import {
  type AlertCode,
  type AttentionKind,
  type DayGroup,
  type DayVisit,
  type DocumentKind,
  nameIn,
  type PetSize,
  type Occupancy,
  occupancyLevel,
  type TwoNames,
  type VisitEvent,
} from "./salon";
import { currentLanguage, currentLocale, t } from "./words";

/** How much a line should stand out. The screen turns it into a color. */
export type Tone = "quiet" | "good" | "warning" | "bad";

export interface Line {
  text: string;
  tone: Tone;
}

/** Keeps a time whole at the end of a line. Spanish writes "8:20 a. m.", which has two spaces to break at. */
const whole = (text: string) => text.replace(/\s/g, "\u00a0");

/** "9:00 AM", in the salon's time zone. */
export function time(date: Date, zone: string): string {
  return whole(new Intl.DateTimeFormat(currentLocale(), { hour: "numeric", minute: "2-digit", timeZone: zone }).format(date));
}

/**
 * A time that follows a word, such as "since 9:12 AM". Spanish needs its
 * article, "las 9:12 a. m.", which is "la" for one o'clock.
 */
export function clock(date: Date, zone: string): string {
  const text = time(date, zone);
  if (currentLanguage() !== "es") return text;
  return (text.startsWith("1:") ? "la\u00a0" : "las\u00a0") + text;
}

/** "9:00 – 9:30 AM", or one time when the salon gave an exact one. */
export function timeWindow(from: Date, to: Date, zone: string): string {
  if (to <= from) return time(from, zone);
  const both = new Intl.DateTimeFormat(currentLocale(), { hour: "numeric", minute: "2-digit", timeZone: zone }).formatRange(from, to);
  // Where there is no room for both, the second time goes under the first.
  return whole(both).replace(/\u2013\u00a0?/, "\u2013 ");
}

/** "Thursday, December 24" */
export function dateLine(date: Date, zone: string): string {
  const line = new Intl.DateTimeFormat(currentLocale(), { weekday: "long", month: "long", day: "numeric", timeZone: zone }).format(date);
  // Spanish writes days in lower case. This line starts a screen.
  return line.charAt(0).toLocaleUpperCase(currentLocale()) + line.slice(1);
}

/** The same day inside a sentence, where Spanish keeps its lower case. */
export function dayInSentence(date: Date, zone: string): string {
  const line = dateLine(date, zone);
  return currentLanguage() === "es" ? line.charAt(0).toLowerCase() + line.slice(1) : line;
}

/** "December 3, 2026", for something written on any day. */
export function dayInYear(date: Date, zone: string): string {
  return new Intl.DateTimeFormat(currentLocale(), { year: "numeric", month: "long", day: "numeric", timeZone: zone }).format(date);
}

/** The salon's date at this moment, the way the server names dates: "2026-12-24". */
export function serviceDate(moment: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone }).formatToParts(moment);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The time alone for something that happened on the day of the visit, the date too for any other day. */
export function moment(date: Date, visitDay: Date, zone: string): string {
  if (serviceDate(date, zone) === serviceDate(visitDay, zone)) return time(date, zone);
  return new Intl.DateTimeFormat(currentLocale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
  })
    .format(date)
    .replace(/\d\s[ap]\.?\s?m/i, whole);
}

/** "$55.00". Every salon charges in US dollars. */
export function money(cents: number): string {
  return new Intl.NumberFormat(currentLocale(), { style: "currency", currency: "USD" }).format(cents / 100);
}

/** One price, or the two ends of an estimate. */
export function price(from: number, to: number): string {
  return to > from ? t("%@ to %@", money(from), money(to)) : money(from);
}

export function serviceNames(names: TwoNames[]): string {
  return names.map((name) => nameIn(name, currentLanguage())).join(", ");
}

/** A phone number as people in Puerto Rico and the mainland write it. Any other number shows as it was saved. */
export function phone(number: string): string {
  const digits = number.replace(/\D/g, "");
  if (!number.startsWith("+1") || digits.length !== 11) return number;
  return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
}

/** "4 of 8" stays on one line, so the last number never stands alone. */
const together = (text: string) => text.replace(/(\d) (\p{L}+) (\d)/u, "$1\u00a0$2\u00a0$3");

export function places(occupancy: Occupancy): Line {
  const taken = occupancy.occupiedPlaces;
  const all = occupancy.holdingPlaces;
  switch (occupancyLevel(occupancy)) {
    case "room":
      return { text: together(t("Places taken: %lld of %lld", taken, all)), tone: "quiet" };
    case "full":
      return { text: together(t("Places taken: %lld of %lld. Full.", taken, all)), tone: "warning" };
    case "over":
      return { text: together(t("Places taken: %lld of %lld. Over the limit.", taken, all)), tone: "bad" };
  }
}

export function groupTitle(group: DayGroup): string {
  switch (group) {
    case "arriving":
      return t("Arriving");
    case "inSalon":
      return t("In the salon");
    case "ready":
      return t("Ready for pickup");
    case "done":
      return t("Done");
    case "noShows":
      return t("No-shows");
    case "cancelled":
      return t("Cancellations");
  }
}

export function attentionTitle(kind: AttentionKind): string {
  switch (kind) {
    case "stillHereAfterClosing":
      return t("In the salon after closing");
    case "messageNotSent":
      return t("Messages not sent");
    case "groomerLeft":
      return t("Another groomer needed");
    case "changeToReview":
      return t("Changes to review");
    case "notConfirmed":
      return t("Not confirmed");
  }
}

/** Where the visit stands and since when, for its row and its screen. */
export function statusLine(visit: DayVisit, zone: string): Line {
  const since = clock(visit.statusSince, zone);
  switch (visit.status) {
    case "scheduled":
      return { text: t("Arriving"), tone: "quiet" };
    case "checked_in":
      // Accepting the price does not change the status, so no time goes with it.
      return { text: visit.isPriceAccepted ? t("Price accepted") : t("Checked in %@", since), tone: "quiet" };
    case "in_progress":
      return { text: t("Grooming since %@", since), tone: "quiet" };
    case "ready":
      return { text: t("Ready since %@", since), tone: "good" };
    case "completed":
      return { text: t("Picked up %@", since), tone: "quiet" };
    case "no_show":
      return { text: t("Did not come"), tone: "quiet" };
    case "cancelled":
      return { text: t("Cancelled"), tone: "quiet" };
  }
}

/** The third line of a row on Today. A pet that has not arrived shows what it comes for. */
export function rowLine(visit: DayVisit, zone: string): Line {
  return visit.status === "scheduled" ? { text: serviceNames(visit.services), tone: "quiet" } : statusLine(visit, zone);
}

/** Under a title that already says it, a pet that has left shows only when, and one that never came shows nothing more. */
export function isSaidByItsTitle(visit: DayVisit): boolean {
  return visit.status === "no_show" || visit.status === "cancelled" || (visit.status === "completed" && owedCents(visit) === undefined);
}

/** What the client still owes, for a pet that is ready or already gone. */
export function owedCents(visit: DayVisit): number | undefined {
  return visit.dueCents > 0 && (visit.status === "ready" || visit.status === "completed") ? visit.dueCents : undefined;
}

/** What happened, for the history of a visit. */
export function eventTitle(event: VisitEvent): string {
  switch (event.status) {
    case "scheduled":
      return event.from === undefined ? t("Booked") : t("Check-in undone");
    case "checked_in":
      return t("Checked in");
    case "in_progress":
      return event.from === "ready" ? t("Returned to grooming") : t("Grooming started");
    case "ready":
      return t("Marked ready");
    case "completed":
      return t("Picked up");
    case "cancelled":
      return t("Cancelled");
    case "no_show":
      return t("Marked as a no-show");
  }
}

export function alertName(code: AlertCode): string {
  switch (code) {
    case "bites":
      return t("Bites");
    case "nervous":
      return t("Nervous");
    case "aggressive_with_dogs":
      return t("Aggressive with dogs");
    case "escape_risk":
      return t("Escape risk");
    case "sensitive_handling":
      return t("Sensitive to handling");
    case "senior":
      return t("Senior");
    case "heart_condition":
      return t("Heart condition");
    case "seizures":
      return t("Seizures");
    case "allergies":
      return t("Allergies");
    case "skin_condition":
      return t("Skin condition");
    case "joint_pain":
      return t("Joint pain");
    case "other":
      return t("Other");
  }
}

export function sizeName(size: PetSize): string {
  switch (size) {
    case "small":
      return t("Small");
    case "medium":
      return t("Medium");
    case "large":
      return t("Large");
    case "extra_large":
      return t("Extra large");
  }
}

/** What tells two pets with one name apart: the breed, or the size when the salon did not write one. */
export const kindName = (visit: Pick<DayVisit, "breed" | "petSize">): string => visit.breed ?? sizeName(visit.petSize);

/** A word of the pet's name is too long to stand beside the photo on a phone. The name then goes under it. */
export const hasLongWord = (name: string): boolean => name.split(/\s+/).some((word) => [...word].length > 7);

export function documentName(kind: DocumentKind): string {
  return kind === "vaccination_record" ? t("Vaccination record") : t("Another document");
}

/** The roles as one phrase, such as "Front desk and groomer". */
export function rolesText(roles: Roles): string {
  const names: string[] = [];
  if (roles.owner) names.push(t("Owner"));
  if (roles.frontDesk) names.push(t("Front desk"));
  if (roles.groomer) names.push(t("Groomer"));
  const [first, ...rest] = names;
  if (first === undefined) return t("Member");
  const list = [first, ...rest.map((name) => name.toLocaleLowerCase(currentLocale()))];
  return new Intl.ListFormat(currentLocale(), { style: "long", type: "conjunction" }).format(list);
}
