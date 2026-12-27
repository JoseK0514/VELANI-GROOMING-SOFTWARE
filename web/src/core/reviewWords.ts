import { addDays } from "./bookingDates";
import { clock, dateLine, eventTitle, moment, money, serviceDate, statusLine } from "./dayWords";
import type { ReviewEntry, ReviewModel } from "./reviewModel";
import type { FlaggedStep } from "./review";
import type { VisitEvent, VisitStatus } from "./salon";
import { outcomeName } from "./stepWords";
import { t } from "./words";

/** A step that took this long to arrive was taken without a connection. */
const lateMs = 5 * 60_000;

/** Beside the row in More: how many wait, or that nobody could count them. */
export function countText({ waiting, countFailure }: Pick<ReviewModel, "waiting" | "countFailure">): string {
  if (countFailure) return t("Check changes");
  if (!waiting) return "";
  return waiting.count === 0 ? t("None") : `${waiting.count}${waiting.hasMore ? "+" : ""}`;
}

/** "Today", "Yesterday" or the date, over the steps taken that day. */
export function reviewDayTitle(entry: ReviewEntry, now: Date, zone: string): string {
  const date = serviceDate(entry.change.at, zone);
  if (date === serviceDate(now, zone)) return t("Today");
  if (date === addDays(serviceDate(now, zone), -1)) return t("Yesterday");
  return dateLine(entry.change.at, zone);
}

/** What the salon has to know first: the step is not on the visit. */
export function notApplied({ change, detail }: ReviewEntry): string {
  const pet = detail?.visit.petName ?? t("a pet");
  const words = () => {
    switch (change.step) {
      case "checkIn":
        return t("%@'s check-in was not applied", pet);
      case "startGrooming":
        return t("The start of %@'s grooming was not applied", pet);
      case "markReady":
        return t("Marking %@ ready was not applied", pet);
      case "completePickup":
        return t("%@'s pickup was not applied", pet);
      case "acceptPrice":
        return t("%@'s price was not applied", pet);
      case undefined:
        return t("A change to %@'s visit was not applied", pet);
    }
  };
  // A visit that could not be read has "a pet" in front.
  const said = words();
  return said.slice(0, 1).toLocaleUpperCase() + said.slice(1);
}

/** "Rosa checked Luna in at 2:15 PM" */
export function attempted({ change, by, detail }: ReviewEntry, zone: string): string {
  const who = by ?? t("Someone who left the salon");
  const pet = detail?.visit.petName ?? t("a pet");
  const when = clock(change.at, zone);
  switch (change.step) {
    case "checkIn":
      return t("%@ checked %@ in at %@", who, pet, when);
    case "startGrooming":
      return t("%@ started grooming %@ at %@", who, pet, when);
    case "markReady":
      return t("%@ marked %@ ready at %@", who, pet, when);
    case "completePickup":
      return t("%@ recorded the pickup of %@ at %@", who, pet, when);
    case "acceptPrice":
      return t("%@ recorded a price for %@ at %@", who, pet, when);
    case undefined:
      return t("%@ changed the visit of %@ at %@", who, pet, when);
  }
}

/** The last thing that had happened to the visit when the step arrived. */
export function lastBefore({ change, detail }: ReviewEntry): VisitEvent | undefined {
  const known = (event: VisitEvent) => (event.recordedAt ?? event.at).getTime();
  return detail?.events
    .filter((event) => known(event) <= change.receivedAt.getTime())
    .reduce<VisitEvent | undefined>((last, event) => (last && known(last) > known(event) ? last : event), undefined);
}

/** Why the step was not applied: where the visit stood when it arrived. */
export function whyNot(entry: ReviewEntry): string {
  return whyFrom(entry.change.step, lastBefore(entry)?.status);
}

function whyFrom(step: FlaggedStep | undefined, status: VisitStatus | undefined): string {
  switch (status) {
    case "cancelled":
      return t("The appointment had been cancelled.");
    case "no_show":
      return t("The visit had been marked as a no-show.");
    case "scheduled":
      return t("The pet was not checked in.");
    case "checked_in":
    case "in_progress":
      return step === "completePickup" ? t("The pet was not ready for pickup.") : status === "checked_in" ? t("Grooming had not started.") : t("The visit had already changed.");
    case "ready":
      return step === "acceptPrice" ? t("The pet was already ready for pickup.") : t("The visit had already changed.");
    case "completed":
      return t("The pet had already been picked up.");
    case undefined:
      return t("The visit had already changed.");
  }
}

export interface ReviewFact {
  label: string;
  value: string;
  note?: string;
}

/** What was written with the step, who changed the visit first and where it stands now. */
export function reviewFacts(entry: ReviewEntry, nameOf: (memberId: string) => string | undefined, zone: string): ReviewFact[] {
  const { change, detail } = entry;
  const { written } = change;
  const facts: ReviewFact[] = [];
  if (written.totalCents !== undefined) facts.push({ label: t("Price"), value: money(written.totalCents) });
  if (written.acceptedBy) facts.push({ label: t("Accepted by"), value: written.acceptedBy });
  if (written.pickedUpBy) facts.push({ label: t("Picked up by"), value: written.pickedUpBy });
  if (written.authorizedBy) facts.push({ label: t("Authorized by"), value: written.authorizedBy });
  if (written.outcome) facts.push({ label: t("Service"), value: outcomeName(written.outcome) });
  if (written.reason) facts.push({ label: t("Reason"), value: written.reason });
  const before = lastBefore(entry);
  if (before?.from) {
    facts.push({ label: eventTitle(before), value: nameOf(before.actorId) ?? t("Someone who left the salon"), note: moment(before.at, change.at, zone) });
  }
  if (detail && detail.visit.status !== before?.status) facts.push({ label: t("Visit now"), value: statusLine(detail.visit, zone).text });
  if (change.receivedAt.getTime() - change.at.getTime() > lateMs) facts.push({ label: t("Sent"), value: moment(change.receivedAt, change.at, zone) });
  return facts;
}
