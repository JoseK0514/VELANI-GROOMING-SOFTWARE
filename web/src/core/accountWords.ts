import type { ClosurePreview, DeletionSalon, Security, SignedInDevice } from "./access";
import type { AccountTrouble } from "./accountErrands";
import type { AccountWork, DevicesWork, PinWork, SharingWork } from "./accountModel";
import type { PinProblem } from "./chooserModel";
import { clock, money, serviceDate } from "./dayWords";
import type { LeavingWork } from "./leavingModel";
import type { SignInProblem, SignInWork } from "./signInModel";
import { minutesFrom } from "./signInModel";
import { type Notice, refusalText } from "./stepWords";
import { currentLocale, t } from "./words";

/** The words for signing in, the person's account, shared devices and leaving. */

// ── Signing in ──────────────────────────────────────────────────────────────

export function signInWorkLine(work: SignInWork): string {
  switch (work) {
    case "checkingPassword":
    case "checkingRecovery":
      return t("Signing in");
    case "sendingCode":
    case "sendingPasswordCode":
      return t("Sending the code");
    case "checkingCode":
      return t("Checking the code");
    case "savingPassword":
      return t("Saving the password");
  }
}

const isSending = (work: SignInWork | undefined): boolean => work === "sendingCode" || work === "sendingPasswordCode";

/** What went wrong with signing in, and what to do about it. */
export function signInNotice(problem: SignInProblem, failed: SignInWork | undefined): Notice {
  const head = isSending(failed) ? t("Not sent.") : t("Not signed in.");
  switch (problem.kind) {
    case "offline":
      return { head, detail: t("Signing in needs a connection.") };
    case "noAnswer":
      return failed === "savingPassword"
        ? { head: t("Not confirmed."), detail: t("The server did not answer. Trying again is safe.") }
        : { head, detail: t("The server did not answer. Try again.") };
    default:
      return typedNotice(problem);
  }
}

/** What was wrong with something that was typed, the same wherever it is asked. */
export function typedNotice(problem: SignInProblem): Notice {
  switch (problem.kind) {
    case "emailMissing":
      return { head: t("Write your email first."), detail: t("The code goes there.") };
    case "emailRefused":
      return { head: t("That email does not look right."), detail: t("Check it and send again.") };
    case "wrongPassword":
      return { head: t("The email and password do not match."), detail: t("Try again, or get a code by email.") };
    case "wrongCode":
      return { head: t("That code did not work."), detail: t("Use the newest one we sent. It lasts 5 minutes and stops after three wrong tries.") };
    case "wrongRecovery":
      return { head: t("That emergency code did not work."), detail: t("Check the email and the code. Only the last code you made works, and only once.") };
    case "tooCommon":
      return { head: t("That password is easy to guess."), detail: t("Choose another one.") };
    case "tooManyTries":
      return { head: t("Too many tries."), detail: t("Send a new code to keep going.") };
    case "wait":
      return { head: t("Too many tries."), detail: waitText(problem.minutes) };
    case "offline":
      return { head: t("No connection."), detail: t("What you wrote is still here.") };
    case "noAnswer":
      return { head: t("The server did not answer."), detail: t("What you wrote is still here. Try again.") };
  }
}

const waitText = (minutes: number | undefined): string => (minutes === undefined ? t("Wait a few minutes and try again.") : t("Try again in %lld minutes.", minutes));

// ── The account ─────────────────────────────────────────────────────────────

export type AnyAccountWork = AccountWork | DevicesWork | PinWork | SharingWork | LeavingWork;

export function accountWorkLine(work: AnyAccountWork): string {
  switch (work) {
    case "savingName":
      return t("Saving your name");
    case "savingPassword":
      return t("Saving the password");
    case "makingCode":
      return t("Making the code");
    case "sendingEmailCode":
      return t("Sending the code");
    case "changingEmail":
      return t("Changing the email");
    case "reopening":
      return t("Opening the salon again");
    case "endingOne":
    case "endingOthers":
      return t("Signing out");
    case "savingPin":
      return t("Saving the PIN");
    case "sharing":
      return t("Sharing this device");
    case "removing":
      return t("Removing it");
    case "readingPeople":
      return t("Reading the team");
    case "makingOwner":
      return t("Making the change");
    case "readingClosure":
      return t("Reading what is open");
    case "closing":
      return t("Closing the salon");
    case "leaving":
      return t("Leaving the salon");
    case "deleting":
      return t("Deleting your account");
  }
}

/** Under "New password": what saving it does to the person's other ways in. The code is named only when there is one. */
/** What an arrival says, and that the PIN went too when there was one. */
export const withLostPin = (text: string, lostPin: boolean): string => (lostPin ? `${text} ${t("Your PIN no longer works either.")}` : text);

export function codeEndsText(security: Security | undefined): string {
  const hasCode = security?.recoveryCodeAt !== undefined;
  if (security?.hasPassword) {
    return hasCode ? t("Your other devices are signed out and your emergency code stops working.") : t("Your other devices are signed out when it changes.");
  }
  return hasCode ? t("Your emergency code stops working when you save it.") : t("It is quicker than waiting for a code. Codes keep working.");
}

function notDone(work: AnyAccountWork): string {
  switch (work) {
    case "sendingEmailCode":
      return t("Not sent.");
    case "endingOne":
    case "endingOthers":
      return t("Not signed out.");
    case "removing":
      return t("Not removed.");
    case "sharing":
      return t("Not shared.");
    case "closing":
      return t("Not closed.");
    case "leaving":
      return t("You are still in the salon.");
    case "deleting":
      return t("Your account is still here.");
    case "reopening":
      return t("Not opened.");
    case "readingPeople":
    case "readingClosure":
      return t("Not read.");
    default:
      return t("Not saved.");
  }
}

const isReading = (work: AnyAccountWork): boolean => work === "readingPeople" || work === "readingClosure";

/** What went wrong with a change to the account. A lost answer is never called a failure or a success. */
export function accountNotice({ work, failure }: AccountTrouble<AnyAccountWork>): Notice {
  const head = notDone(work);
  switch (failure.kind) {
    case "offline":
      return { head, detail: t("This needs a connection.") };
    case "wrongCode":
      return typedNotice({ kind: "wrongCode" });
    case "tooManyTries":
      return typedNotice({ kind: "tooManyTries" });
    case "wait":
      return typedNotice({ kind: "wait", minutes: minutesFrom(failure.seconds) });
    case "invalid":
      if (work === "sendingEmailCode") return typedNotice({ kind: "emailRefused" });
      if (work === "closing") return { head, detail: t("That is not the salon's name.") };
      return { head, detail: t("The server did not accept it. Check what you wrote and try again.") };
    case "account":
      switch (failure.reason) {
        case "tooCommon":
          return work === "savingPin" || work === "sharing" ? { head: t("That PIN is easy to guess."), detail: t("Choose another one.") } : typedNotice({ kind: "tooCommon" });
        case "emailTaken":
          return { head: t("That email already has an account."), detail: t("Use another one.") };
        case "onlyOwner":
          return { head, detail: t("You are its only owner. Make someone else an owner first, or close the salon.") };
        default:
          return { head, detail: t("The server did not accept it. Try again.") };
      }
    case "conflict":
    case "moved":
      return work === "closing" ? { head, detail: t("A pet is still in the salon. Finish that visit first.") } : { head, detail: t("It changed somewhere else first. Check it and try again.") };
    case "notFound":
      return { head, detail: t("It is no longer there.") };
    case "refused":
      return { head, detail: refusalText(failure.reason) };
    default:
      if (isReading(work)) return { head, detail: t("The server did not answer. Try again.") };
      if (work === "endingOne" || work === "endingOthers") return { head: t("Not confirmed."), detail: t("The server did not answer. Check the list to see who is still signed in.") };
      return { head: t("Not confirmed."), detail: t("The server did not answer. Trying again is safe.") };
  }
}

// ── Dates on this device's own clock ────────────────────────────────────────

export const hereZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** "December 24", with the year when it is another one. */
export function plainDay(date: Date, now: Date, zone = hereZone()): string {
  const year = serviceDate(date, zone).slice(0, 4) === serviceDate(now, zone).slice(0, 4) ? undefined : "numeric";
  return new Intl.DateTimeFormat(currentLocale(), { month: "long", day: "numeric", year, timeZone: zone }).format(date);
}

/** A day on the salon's calendar, such as "2026-12-28". */
export const calendarDay = (day: string, now: Date): string => plainDay(new Date(`${day}T12:00:00Z`), now, "UTC");

const dayMs = 24 * 60 * 60 * 1000;

/** When a device was last used, as a person would say it. The server knows it to the hour. */
export function lastUsed(date: Date, now: Date, zone = hereZone()): string {
  if (now.getTime() - date.getTime() < 2 * 60 * 60 * 1000) return t("Used a short while ago");
  const day = serviceDate(date, zone);
  if (day === serviceDate(now, zone)) return t("Used today");
  if (day === serviceDate(new Date(now.getTime() - dayMs), zone)) return t("Used yesterday");
  return t("Last used on %@", plainDay(date, now, zone));
}

export const sharedPin = (device: SignedInDevice): string => (device.isShared ? t("With your PIN, on a shared device") : "");

/** What ended, by the server's own count. */
export function endedNotice(count: number): Notice {
  return count === 0 ? { head: t("Done."), detail: t("You were not signed in anywhere else.") } : { head: t("Done."), detail: t("%lld sessions ended.", count) };
}

// ── A shared device ─────────────────────────────────────────────────────────

export function pinNotice(problem: PinProblem, now: Date, zone = hereZone()): Notice {
  switch (problem.kind) {
    case "wrongPin":
      return { head: t("That PIN is not right."), detail: t("Five wrong tries in a row lock it for 15 minutes.") };
    case "locked":
      return problem.until && problem.until > now
        ? { head: t("Too many tries."), detail: t("Try again at %@.", clock(problem.until, zone)) }
        : { head: t("Too many tries."), detail: t("Wait a few minutes and try again.") };
    case "offline":
      return { head: t("No connection."), detail: t("The PIN needs one.") };
    case "noAnswer":
      return { head: t("The server did not answer."), detail: t("Write the PIN again.") };
  }
}

// ── Leaving ─────────────────────────────────────────────────────────────────

/** What happens to the visits that name the person who leaves. */
export function namedVisits(salon: DeletionSalon, now: Date): string | undefined {
  if (salon.openAppointments === 0) return undefined;
  return salon.nextDay
    ? t("%lld appointments name you, the first on %@. They stay, and the salon chooses who takes them.", salon.openAppointments, calendarDay(salon.nextDay, now))
    : t("%lld appointments name you. They stay, and the salon chooses who takes them.", salon.openAppointments);
}

/** What closing ends, one line for each thing there is. */
export function closureLines(closure: ClosurePreview, now: Date): string[] {
  const lines: string[] = [];
  if (closure.openAppointments > 0) {
    lines.push(
      closure.nextDay
        ? t("%lld appointments are cancelled, the first on %@. Clients are not told, so call them.", closure.openAppointments, calendarDay(closure.nextDay, now))
        : t("%lld appointments are cancelled. Clients are not told, so call them.", closure.openAppointments),
    );
  }
  if (closure.owedCents > 0) lines.push(t("Clients still owe %@.", money(closure.owedCents)));
  if (closure.otherMembers > 0) lines.push(t("%lld other people lose access at once.", closure.otherMembers));
  return lines;
}
