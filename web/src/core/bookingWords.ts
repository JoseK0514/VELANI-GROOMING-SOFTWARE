import type { DropOff, Gap, PriceRange } from "./booking";
import { endOf, startOf } from "./booking";
import { type BookingRefusal, needsAnotherTime } from "./bookingRefusals";
import type { BookingModel, PetBooking, TimeChoice } from "./bookingModel";
import type { ChangeTrouble, ChangeWork } from "./changesModel";
import { clock, dateLine, dayInSentence, price, serviceNames, timeWindow } from "./dayWords";
import type { Failure } from "./failure";
import type { LastGroomer, SinceLast, WeekChoice } from "./returnVisit";
import { type DayVisit, nameIn } from "./salon";
import { type Notice, refusalText } from "./stepWords";
import { currentLanguage, currentLocale, t } from "./words";

// ── Days ────────────────────────────────────────────────────────────────────

const inside = (date: string): Date => new Date(`${date}T12:00:00Z`);
const format = (date: string, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(currentLocale(), { ...options, timeZone: "UTC" }).format(inside(date));
const capital = (text: string): string => text.charAt(0).toLocaleUpperCase(currentLocale()) + text.slice(1);

/** "December 2026" */
export const monthTitle = (date: string): string => capital(format(date, { month: "long", year: "numeric" }));
/** "Thursday, December 24" */
export const dayTitle = (date: string): string => dateLine(inside(date), "UTC");
/** "Thu", for the head of a column. */
export const weekdayShort = (date: string): string => capital(format(date, { weekday: "short" }).replace(".", ""));

/** What a day says to somebody who cannot see its place in the week. */
export function dayLabel(date: string, count: number | undefined, closed: boolean): string {
  if (closed) return t("%@. Closed.", dayTitle(date));
  if (count === undefined) return dayTitle(date);
  return t("%@. Pets booked: %lld.", dayTitle(date), count);
}

// ── Times ───────────────────────────────────────────────────────────────────

/** The browser puts plain spaces in "11:00 a. m.", so a line could end inside it. The iPhone does not. */
export const dropOffTime = (from: Date, to: Date, zone: string): string =>
  timeWindow(from, to, zone).replace(/\s([ap]\.)\s(m\.)/g, "\u00a0$1\u00a0$2");

export const timeOf = (dropOff: DropOff, zone: string): string => dropOffTime(startOf(dropOff), endOf(dropOff), zone);

/** A time that follows a word, such as "Book for 3:30 PM". */
const spokenTime = (dropOff: DropOff, zone: string): string => (dropOff.kind === "exact" ? clock(dropOff.at, zone) : timeOf(dropOff, zone));

/** "Thursday, December 24, 9:00 AM with Kiara Vega" */
export function whenAndWho(visit: DayVisit, zone: string): string {
  const when = `${dateLine(visit.dropOffFrom, zone)}, ${dropOffTime(visit.dropOffFrom, visit.dropOffTo, zone)}`;
  return visit.groomer ? t("%@ with %@", when, visit.groomer.name) : when;
}

/** "9:00 AM with Kiara Vega" */
export const placeText = ({ groomer, dropOff }: TimeChoice, zone: string): string => t("%@ with %@", timeOf(dropOff, zone), groomer.name);

/** "About 2 hours", or "About 1 hour 30 minutes". Past an hour, to the nearest quarter of one. */
export function duration(minutes: number): string {
  const step = minutes < 58 ? 5 : 15;
  const whole = Math.max(step, Math.round(minutes / step) * step);
  const rest = whole % 60;
  if (whole < 60) return t("About %lld minutes", whole);
  const hours = t("%lld hours", Math.floor(whole / 60));
  return rest === 0 ? t("About %@", hours) : t("About %@ %lld minutes", hours, rest);
}

// ── The next visit after the last one ───────────────────────────────────────

export const weeksTitle = (choice: WeekChoice): string => (choice === "soon" ? t("Soon") : t("%lld weeks", choice));

/** Spanish starts a price range with a word: "De $45.00 a $60.00". Inside a sentence that word is in lower case. */
function priceInSentence({ fromCents, toCents }: PriceRange): string {
  const text = price(fromCents, toCents);
  // "From" loses its capital. A currency written with letters, as in US$45.00, keeps it.
  return /^.\p{Ll}/u.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** What is not as it was at the last visit, and what the person can do about it. */
export function sinceLastText(change: SinceLast): string {
  const name = nameIn(change.service, currentLanguage());
  switch (change.kind) {
    case "retired":
      return t("The salon no longer offers %@. You can choose another service.", name);
    case "noPrice":
      return t("%@ has no price for a pet this size. You can choose another service.", name);
    case "price":
      return t("%@ was %@ and is now %@.", name, priceInSentence(change.was), priceInSentence(change.now));
  }
}

export function lastGroomerText({ name, problem }: LastGroomer): string | undefined {
  if (problem === "gone") return t("%@ no longer works here. These dates are with another groomer.", name);
  if (problem === "otherServices") return t("%@ does not do all of these services. These dates are with another groomer.", name);
  return undefined;
}

/** Why there is no date to choose. */
export function noDates(model: BookingModel): string {
  const { suitable, pets } = model;
  if (!suitable) return "";
  const inWords = (day: string) => dayInSentence(inside(day), "UTC");
  const [from, until] = [inWords(suitable.from), inWords(suitable.until)] as const;
  const waiting = pets.filter((entry) => !entry.saved);
  if (waiting.length > 1) return t("No day has room for all of them from %@ to %@.", from, until);
  const [only] = waiting;
  const groomer = only && !model.anyGroomer ? model.groomerOfLast(only) : undefined;
  return groomer && !groomer.problem ? t("%@ has no open time from %@ to %@.", groomer.name, from, until) : t("No groomer has an open time from %@ to %@.", from, until);
}

/** A booking for this pet that was left before it was sent, or before anybody knew what became of it. */
export function keptNotice({ pet, kept }: PetBooking, model: BookingModel): Notice | undefined {
  if (!kept) return undefined;
  const groomer = model.rules?.groomers.find((one) => one.id === kept.time?.groomerId);
  const when = kept.time && groomer ? `${dayTitle(kept.time.serviceDate)}, ${placeText({ groomer, dropOff: kept.time.dropOff }, model.zone)}` : kept.day ? dayTitle(kept.day) : "";
  return { head: t("You left an appointment for %@ unfinished.", pet.name), detail: when };
}

// ── What is missing ─────────────────────────────────────────────────────────

export function gapText(gap: Gap): string {
  switch (gap) {
    case "hours":
      return t("Opening hours");
    case "dropOffTimes":
      return t("Drop-off windows or exact times");
    case "services":
      return t("Services");
    case "prices":
      return t("Prices for the services");
    case "groomers":
      return t("At least one groomer");
    case "groomerServices":
      return t("Which services each groomer does");
    case "shifts":
      return t("The hours each groomer works");
  }
}

// ── What went wrong ─────────────────────────────────────────────────────────

/** Why, and what to do about it. */
export function refusedBecause(reason: BookingRefusal, pet: string): string {
  return [whyRefused(reason, pet), wayOn(reason)].filter(Boolean).join(" ");
}

function whyRefused(reason: BookingRefusal, pet: string): string {
  switch (reason) {
    case "full":
      return t("That time just filled.");
    case "petBusy":
      return t("%@ already has a visit at that time.", pet);
    case "petNotBookable":
      return t("The record of %@ is archived, so it cannot be booked.", pet);
    case "serviceRetired":
      return t("The salon stopped offering one of these services.");
    case "noPrice":
      return t("One of these services has no price for a pet this size.");
    case "cannotDoService":
      return t("That groomer does not do all of these services.");
    case "outsideShift":
      return t("The groomer does not work at that time.");
    case "groomerGone":
      return t("That groomer no longer works here.");
    case "wayNotOffered":
      return t("The salon changed how it takes bookings.");
    case "depositNeeded":
      return t("This client missed too many visits.");
    case "past":
      return t("That day has passed.");
    case "closed":
      return t("The salon is closed that day.");
  }
}

function wayOn(reason: BookingRefusal): string | undefined {
  switch (reason) {
    case "full":
    case "petBusy":
    case "cannotDoService":
    case "outsideShift":
    case "wayNotOffered":
      return t("Choose another time.");
    case "groomerGone":
      return t("Choose another.");
    case "past":
    case "closed":
      return t("Choose another day.");
    case "serviceRetired":
      return t("Choose the services again.");
    case "noPrice":
      return t("Choose another service, or ask an owner to add the price.");
    case "depositNeeded":
      return t("Add a deposit, or ask an owner to book.");
    case "petNotBookable":
      return undefined;
  }
}

/** The reason alone, for anything that is not an answer that got lost. */
function because(failure: Failure, pet: string): string | undefined {
  switch (failure.kind) {
    case "booking":
      return refusedBecause(failure.reason, pet);
    case "refused":
      return refusalText(failure.reason);
    case "offline":
      return t("This device has no connection.");
    case "wait":
      return t("The server is busy. Try again in a moment.");
    case "notFound":
      return t("The salon no longer has this record.");
    case "invalid":
    case "conflict":
      return t("The server did not accept it. Close this and start again.");
    default:
      return undefined;
  }
}

/** Why one pet is not booked, or booked and not checked in. */
export function petTrouble(entry: PetBooking): Notice | undefined {
  const { trouble, pet } = entry;
  if (!trouble) return undefined;
  // The button leads to the times, so the words only say what happened.
  if (trouble.kind === "booking" && !entry.saved && !entry.choice && needsAnotherTime(trouble.reason)) {
    return { head: t("%@ needs a new time.", pet.name), detail: whyRefused(trouble.reason, pet.name) };
  }
  const reason = because(trouble, pet.name);
  const notConfirmed = t("Could not confirm that %@ is booked.", pet.name);
  if (entry.saved) return { head: t("%@ is booked, not checked in.", pet.name), detail: reason ?? t("The server did not answer. Trying again cannot save it twice.") };
  if (reason) return { head: entry.mayBeSaved ? notConfirmed : t("%@ is not booked.", pet.name), detail: reason };
  // The request left and nothing came back, so the visit may exist.
  return { head: notConfirmed, detail: t("The server did not answer. Trying again cannot save it twice.") };
}

/** Where this pet stands once another one of the same booking was saved. */
export function standing({ pet, saved, mayBeSaved }: PetBooking): string {
  if (saved) return t("%@ is booked", pet.name);
  return mayBeSaved ? t("%@ is not confirmed yet", pet.name) : t("%@ is not booked yet", pet.name);
}

/** Why the open times could not be read. */
export function readTrouble(failure: Failure): Notice {
  if (failure.kind === "booking") return { head: t("No times to show."), detail: refusedBecause(failure.reason, "") };
  if (failure.kind === "refused") return { head: t("No times to show."), detail: refusalText(failure.reason) };
  return unread(failure);
}

export function unread(failure: Failure): Notice {
  if (failure.kind === "offline") return { head: t("No connection."), detail: t("This device has no connection.") };
  if (failure.kind === "refused") return { head: t("Not available."), detail: refusalText(failure.reason) };
  return { head: t("The server did not answer."), detail: t("Try again in a moment.") };
}

// ── A booking ───────────────────────────────────────────────────────────────

/** The button that sends the booking. */
export function sendTitle(model: BookingModel): string {
  const waiting = model.pets.filter((entry) => !entry.saved);
  if (model.pets.length > 0 && waiting.length === 0) return t("Check in");
  const later = waiting.filter((entry) => entry.choice?.isLater);
  const [only] = later;
  if (only?.choice && waiting.length === 1) return t("Book for %@", spokenTime(only.choice.dropOff, model.zone));
  if (model.purpose === "walkIn" && later.length === 0 && !model.isForLater) return t("Book and check in");
  // Some of them stay and some come back later.
  if (later.length > 0 && later.length < waiting.length) return t("Book %lld pets, check in %lld", waiting.length, waiting.length - later.length);
  if (waiting.length > 1) return t("Book %lld pets", waiting.length);
  // The others are booked, so the button names the one that is left.
  const [left] = waiting;
  return left && model.pets.length > 1 ? t("Book %@", left.pet.name) : t("Book");
}

export function sendingLine(model: BookingModel): string | undefined {
  if (!model.working) return undefined;
  return model.working.kind === "booking" ? t("Booking %@", model.working.pet) : t("Checking in %@", model.working.pet);
}

// ── A change to a visit ─────────────────────────────────────────────────────

export function changeLine(work: ChangeWork, pet: string): string {
  switch (work) {
    case "move":
      return t("Moving %@", pet);
    case "reassign":
      return t("Changing the groomer");
    case "services":
      return t("Changing the services");
    case "confirm":
      return t("Marking as confirmed");
    case "cancel":
      return t("Cancelling the appointment");
    case "noShow":
      return t("Marking the no-show");
  }
}

function changeNotDone(work: ChangeWork): string {
  switch (work) {
    case "move":
      return t("Not moved.");
    case "reassign":
      return t("The groomer did not change.");
    case "services":
      return t("The services did not change.");
    case "confirm":
      return t("Not marked as confirmed.");
    case "cancel":
      return t("Not cancelled.");
    case "noShow":
      return t("Not marked as a no-show.");
  }
}

export const isOvertakenChange = (trouble: ChangeTrouble): boolean =>
  trouble.failure.kind === "moved" || trouble.failure.kind === "conflict" || trouble.failure.kind === "notFound";

export function changeTrouble(trouble: ChangeTrouble, pet: string, zone: string): Notice {
  const { failure } = trouble;
  if (failure.kind === "notFound") return { head: t("Not found."), detail: t("This visit is no longer in your list.") };
  if (failure.kind === "moved" || failure.kind === "conflict") {
    const by = failure.kind === "moved" ? failure.conflict : undefined;
    return {
      head: t("Already changed."),
      detail:
        by?.byName && by.at
          ? t("%@ changed this visit at %@. This screen shows where it stands now.", by.byName, clock(by.at, zone))
          : t("Someone else changed this visit first. This screen shows where it stands now."),
    };
  }
  const short = trouble.work === "services" && failure.kind === "booking" ? tooLong(failure.reason, pet) : undefined;
  return { head: changeNotDone(trouble.work), detail: short ?? because(failure, pet) ?? t("The server did not answer. Trying again cannot save it twice.") };
}

/** Why the visit cannot hold other services at the time it has. */
function tooLong(reason: BookingRefusal, pet: string): string | undefined {
  switch (reason) {
    case "full":
      return t("They need more time than the groomer has then. Move the appointment first, or choose fewer services.");
    case "petBusy":
      return t("They would run into another visit of %@. Move the appointment first, or choose fewer services.", pet);
    case "cannotDoService":
      return t("The groomer does not do all of these services. Change the groomer first, or choose others.");
    case "outsideShift":
      return t("The groomer's day ends before that. Move the appointment first, or choose fewer services.");
    default:
      return undefined;
  }
}

/** What the server just saved, in words that name it. */
export function changeSaved(work: ChangeWork, visit: DayVisit, zone: string): Notice {
  switch (work) {
    case "move":
      return { head: t("Moved."), detail: whenAndWho(visit, zone) };
    case "reassign":
      return { head: t("Groomer changed."), detail: visit.groomer?.name ?? t("No groomer") };
    case "services":
      return { head: t("Services changed."), detail: serviceNames(visit.services) };
    case "confirm":
      return { head: t("Marked as confirmed."), detail: whenAndWho(visit, zone) };
    case "cancel":
      return { head: t("Appointment cancelled."), detail: t("The place is open for another pet.") };
    case "noShow":
      return { head: t("Marked as a no-show."), detail: t("The place is open for another pet.") };
  }
}

/** The reasons an appointment gets cancelled. The chosen one stays with the visit as written here. */
export function cancelReasons(): string[] {
  return [t("Customer asked"), t("Pet is sick"), t("Salon cannot take it that day")];
}
