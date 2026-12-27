import { clock, dayInSentence, moment, money, serviceNames } from "./dayWords";
import type { Failure, Refusal } from "./failure";
import type { PriceDraft } from "./priceDraft";
import type { Acceptance, AcceptanceMethod, ServiceOutcome, StaffMember } from "./salon";
import { isUnconfirmed, type Trouble, type Work } from "./visitModel";
import { currentLocale, t } from "./words";

/** A short head and the sentence under it, for a step that did not go through. */
export interface Notice {
  head: string;
  detail: string;
}

/** Shown where the button was until the server answers. */
export function workLine(work: Work, pet: string): string {
  switch (work) {
    case "checkingIn":
      return t("Checking in %@", pet);
    case "undoingCheckIn":
      return t("Undoing the check-in");
    case "savingPrice":
      return t("Saving the price");
    case "loweringPrice":
      return t("Lowering the price");
    case "returning":
      return t("Returning %@ to grooming", pet);
    case "starting":
      return t("Starting grooming");
    case "markingReady":
      return t("Marking %@ ready", pet);
  }
}

/** Shown once the server has confirmed it. */
export function doneLine(work: Work, pet: string): string {
  switch (work) {
    case "checkingIn":
      return t("%@ is checked in", pet);
    case "undoingCheckIn":
      return t("Check-in undone");
    case "savingPrice":
      return t("Price accepted");
    case "loweringPrice":
      return t("Price lowered");
    case "returning":
      return t("%@ is back in grooming", pet);
    case "starting":
      return t("Grooming started");
    case "markingReady":
      return t("%@ is ready for pickup", pet);
  }
}

/** What did not happen, in front of the reason. */
export function notDone(work: Work): string {
  switch (work) {
    case "checkingIn":
      return t("Not checked in.");
    case "undoingCheckIn":
      return t("Check-in not undone.");
    case "savingPrice":
      return t("Price not saved.");
    case "loweringPrice":
      return t("Price not lowered.");
    case "returning":
      return t("Not returned to grooming.");
    case "starting":
      return t("Not started.");
    case "markingReady":
      return t("Not marked ready.");
  }
}

/** The step may be saved or not, because its answer was lost. Never said as "not saved". */
export function notConfirmed(work: Work): string {
  switch (work) {
    case "checkingIn":
      return t("Check-in not confirmed.");
    case "undoingCheckIn":
      return t("Undo not confirmed.");
    case "savingPrice":
    case "loweringPrice":
      return t("Price not confirmed.");
    case "returning":
      return t("Return to grooming not confirmed.");
    case "starting":
      return t("Start not confirmed.");
    case "markingReady":
      return t("Ready for pickup not confirmed.");
  }
}

/** Why an answer was lost, for every step and every payment. */
export const lostText = (failure: { kind: string }): string =>
  failure.kind === "offline"
    ? t("The connection dropped. Trying again cannot save it twice.")
    : t("The server did not answer. Trying again cannot save it twice.");

/** The same without what trying again does, for a screen that says more about it. */
export const lostWhy = (failure: { kind: string }): string => (failure.kind === "offline" ? t("The connection dropped.") : t("The server did not answer."));

/** The button that reads the visit to find out. */
export const checkTitle = (work: Work): string => (work === "savingPrice" || work === "loweringPrice" ? t("Check price") : t("Check the visit"));

/**
 * True when someone else changed the visit first. Nothing failed in this
 * browser, so the screen asks the person to look and offers no second try.
 */
export function isOvertaken(trouble: Trouble): boolean {
  const { failure } = trouble;
  return failure.kind === "moved" || failure.kind === "conflict" || failure.kind === "notFound" || (failure.kind === "refused" && failure.reason === "notToday");
}

export function troubleNotice(trouble: Trouble, zone: string): Notice {
  const failure: Failure = trouble.failure;
  const changedFirst: Notice = {
    head: t("Already changed."),
    detail: t("Someone else changed this visit first. This screen shows where it stands now."),
  };
  if (trouble.checked === "notThere") return { head: notDone(trouble.work), detail: t("The visit was checked and does not show it. What you chose is still here.") };
  if (isUnconfirmed(trouble)) {
    if (trouble.checked === "notRead") return { head: notConfirmed(trouble.work), detail: t("The visit could not be checked. What you chose is still here.") };
    return { head: notConfirmed(trouble.work), detail: lostText(failure) };
  }
  switch (failure.kind) {
    case "moved":
      if (failure.conflict.byName && failure.conflict.at) {
        return {
          head: t("Already changed."),
          detail: t(
            "%@ changed this visit at %@. This screen shows where it stands now.",
            failure.conflict.byName,
            clock(failure.conflict.at, zone),
          ),
        };
      }
      return changedFirst;
    case "conflict":
      return changedFirst;
    case "notFound":
      return { head: t("Not found."), detail: t("This visit is no longer in your list.") };
    case "wait":
      return { head: notDone(trouble.work), detail: t("The server is busy. Try again in a moment.") };
    case "invalid":
      return { head: notDone(trouble.work), detail: t("The server did not accept it. Reload the page, then try.") };
    case "refused":
      if (failure.reason === "notToday" && trouble.day) {
        return { head: notDone(trouble.work), detail: t("This appointment is for %@. Move it to today first.", dayInSentence(trouble.day, zone)) };
      }
      return { head: notDone(trouble.work), detail: refusalText(failure.reason) };
    default:
      return { head: notDone(trouble.work), detail: t("Try again in a moment.") };
  }
}

export function refusalText(reason: Refusal): string {
  switch (reason) {
    case "priceNotAccepted":
      return t("Confirm the price first.");
    case "agreementMissing":
      return t("A required agreement is not signed.");
    case "documentMissing":
      return t("A required document is missing.");
    case "ownerNeeded":
      return t("This needs an owner.");
    case "notAllowed":
      return t("Your role at this salon does not include this step.");
    case "salonSuspended":
      return t("This salon's subscription is paused. Ask an owner.");
    case "notToday":
      return t("This appointment is for another day. Move it to today first.");
    case "salonClosed":
      return t("This salon is closed. Nothing was saved.");
    case "personalNeeded":
      return t("This needs your own sign-in, not a PIN. Do it on your own phone or computer.");
  }
}

export function outcomeName(outcome: ServiceOutcome): string {
  switch (outcome) {
    case "complete":
      return t("Completed");
    case "partial":
      return t("Partly completed");
    case "not_performed":
      return t("Not performed");
  }
}

export function methodName(method: AcceptanceMethod): string {
  switch (method) {
    case "in_person":
      return t("In person");
    case "phone":
      return t("By phone");
    case "message":
      return t("By message");
  }
}

/** Who said yes to the price in force, how and when: "Ana Rivera, by phone, 9:20 AM". */
export function acceptanceLine(one: Acceptance, visitDay: Date, zone: string): string {
  return [one.by, methodName(one.method).toLocaleLowerCase(currentLocale()), moment(one.at, visitDay, zone)].join(", ");
}

/** The agreement in one sentence, beside the button that records it. */
export function agreementLine(draft: PriceDraft): string | undefined {
  // Once the button was pressed, the field that misses something asks for it.
  if (draft.missing === "person" || draft.missing === "method") return undefined;
  const who = draft.acceptedBy?.name;
  if (!who) return draft.method ? t("Choose who accepts the price.") : t("Choose who accepts the price and how.");
  if (draft.need === "amount" || draft.need === "discount") return t("Correct the price first.");
  const total = money(draft.totalCents);
  switch (draft.method) {
    case undefined:
      return t("Choose how %@ accepts.", who);
    case "in_person":
      return t("%@ accepts %@ in person.", who, total);
    case "phone":
      return t("%@ accepts %@ by phone.", who, total);
    case "message":
      return t("%@ accepts %@ by message.", who, total);
  }
}

/** Says a price cannot be used as typed, beside its field. */
export function typedPriceText(draft: PriceDraft, id: string): string | undefined {
  const line = draft.services.find((one) => one.service.id === id);
  switch (draft.amountProblem(id)) {
    case "notANumber":
      return t("Write an amount, such as 25.50.");
    case "outsideQuote":
      return line && t("It was quoted from %@ to %@.", money(line.service.fromCents), money(line.service.toCents));
    default:
      return undefined;
  }
}

/** The owners by name, as "Sonia Rosario or Luis Vega". "An owner" when the list is not here yet. */
export function ownersText(staff: StaffMember[]): string {
  const names = staff.filter((member) => member.isOwner).map((member) => member.name);
  return names.length === 0 ? t("An owner") : new Intl.ListFormat(currentLocale(), { style: "long", type: "disjunction" }).format(names);
}

/** Who can accept a price that costs less, where, and what to tell them. The rule itself is the server's. */
export function ownerNotice(draft: PriceDraft, staff: StaffMember[]): Notice {
  const services = serviceNames(draft.services.map((line) => line.service.name));
  return {
    head: t("An owner has to accept this."),
    detail: [
      t("Part of it costs less than what was agreed."),
      t("%@ can open this visit on their phone or on a shared device.", ownersText(staff)),
      t("Tell them: %@, total %@.", services, money(draft.totalCents)),
      t("Your choices stay here until you sign out."),
    ].join(" "),
  };
}

/** The reasons a ready pet goes back. The chosen one stays in the visit's history as written here. */
export function returnReasons(): string[] {
  return [t("Needs more work"), t("Client asked for a change"), t("Marked ready by mistake")];
}

/** What to fix in a discount before it can be saved. A field still empty is asked for only after the button was pressed. */
export function discountText(draft: PriceDraft): string | undefined {
  switch (draft.discountProblem) {
    case "nothing":
      return draft.asks > 0 ? t("Write how much.") : undefined;
    case "notANumber":
      return draft.discount?.way === "percent" ? t("Write a percent, such as 10.") : t("Write an amount, such as 25.50.");
    case "tooMuch":
      return t("The most you can take off is %@.", money(draft.subtotalCents));
    case "notLower":
      return t("The new price has to be lower than %@.", money(draft.beforeCents ?? 0));
    default:
      return undefined;
  }
}

/** The reasons a check-in gets undone. The chosen one stays in the visit's history as written here. */
export function undoReasons(): string[] {
  return [t("Wrong pet"), t("Client left before drop-off"), t("Checked in by mistake")];
}
