import { clock, dayInSentence, money } from "./dayWords";
import type { Failure, Refusal } from "./failure";
import type { PriceDraft } from "./priceDraft";
import type { AcceptanceMethod, ServiceOutcome } from "./salon";
import type { Trouble, Work } from "./visitModel";
import { t } from "./words";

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
    case "offline":
      return { head: notDone(trouble.work), detail: t("This device has no connection.") };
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
      return { head: notDone(trouble.work), detail: t("The server did not answer. Trying again cannot save it twice.") };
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

/** The reasons a ready pet goes back. The chosen one stays in the visit's history as written here. */
export function returnReasons(): string[] {
  return [t("Needs more work"), t("Client asked for a change"), t("Marked ready by mistake")];
}

/** What to fix in a discount before it can be saved. A field still empty says nothing yet. */
export function discountText(draft: PriceDraft): string | undefined {
  switch (draft.discountProblem) {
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
