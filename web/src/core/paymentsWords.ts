import { clock, moment, money } from "./dayWords";
import type { AmountProblem, Need, PayChoice, PaymentDraft } from "./paymentsDraft";
import type { MoneyEntry, PaymentMethod } from "./paymentsMoney";
import type { Confirmation, Job, MoneyTrouble, Part, PartKind, Plan, PlannedPart } from "./paymentsModel";
import type { StaffMember } from "./salon";
import { lostText, lostWhy, type Notice, refusalText } from "./stepWords";
import { t } from "./words";

/** The words of payments and pickup. */

/** An amount that can be below zero, with the real minus sign. */
export const signedMoney = (cents: number): string => (cents < 0 ? `−${money(-cents)}` : money(cents));

export function payMethodName(method: PayChoice): string {
  switch (method) {
    case "cash":
      return t("Cash");
    case "ath_movil":
      return t("ATH Móvil");
    case "card":
      return t("Card");
    case "bank_transfer":
      return t("Bank transfer");
    case "check":
      return t("Check");
    case "other":
      return t("Other method");
    case "later":
      return t("Not paying now");
  }
}

/** An entry on one line with how it was paid, such as "Payment, cash". */
export function entryLine(entry: MoneyEntry, staff: StaffMember[]): string {
  const method = payMethodName(entry.method);
  return `${entryTitle(entry, staff)}, ${entry.method === "ath_movil" ? method : method.toLowerCase()}`;
}

/** What an entry is, such as "Tip for Sonia Rosario". */
export function entryTitle(entry: MoneyEntry, staff: StaffMember[]): string {
  switch (entry.kind) {
    case "deposit":
      return t("Deposit");
    case "tip": {
      const who = staff.find((member) => member.id === entry.tipForId)?.name;
      return who ? t("Tip for %@", who) : t("Tip");
    }
    case "refund":
      return t("Refund");
    default:
      return t("Payment");
  }
}

/** "Payment of $55.00" */
export function amountTitle(kind: MoneyEntry["kind"], cents: number): string {
  switch (kind) {
    case "deposit":
      return t("Deposit of %@", money(cents));
    case "tip":
      return t("Tip of %@", money(cents));
    case "refund":
      return t("Refund of %@", money(cents));
    default:
      return t("Payment of %@", money(cents));
  }
}

/** "Recorded by Andrés Colón, 10:46 AM". */
export function recordedLine(entry: MoneyEntry, staff: StaffMember[], visitDay: Date, zone: string): string {
  const who = staff.find((member) => member.id === entry.byId)?.name;
  const when = moment(entry.at, visitDay, zone);
  return who ? t("Recorded by %@, %@", who, when) : when;
}

/** Who undid an entry and when. */
export function undoneLine(undo: MoneyEntry, staff: StaffMember[], visitDay: Date, zone: string): string {
  const who = staff.find((member) => member.id === undo.byId)?.name;
  const when = moment(undo.at, visitDay, zone);
  return who ? t("Undone by %@, %@", who, when) : t("Undone, %@", when);
}

export function moneyWorkLine(part: PartKind, pet: string): string {
  switch (part) {
    case "payment":
      return t("Saving the payment");
    case "tip":
      return t("Saving the tip");
    case "undo":
      return t("Undoing it");
    case "refund":
      return t("Saving the refund");
    case "handOver":
      return t("Handing over %@", pet);
  }
}

/** One part of a press, in the list of what is saved and what is not. */
export function partTitle(part: Part): string {
  if (part.kind === "handOver") return t("Pickup by %@", part.release.name);
  if (part.kind === "undo") return t("Undo the entry of %@", money(part.entry.cents));
  return amountTitle(part.entry.kind, part.entry.cents);
}

export function partState(state: PlannedPart["state"]): string {
  switch (state) {
    case "saved":
      return t("Saved");
    case "notConfirmed":
      return t("No answer");
    case "waiting":
      return t("Not saved");
  }
}

function notSavedHead(trouble: MoneyTrouble): string {
  if (trouble.isUnconfirmed) {
    switch (trouble.part) {
      case "payment":
        return t("Payment not confirmed.");
      case "tip":
        return t("Tip not confirmed.");
      case "undo":
        return t("Undo not confirmed.");
      case "refund":
        return t("Refund not confirmed.");
      case "handOver":
        return t("Pickup not confirmed.");
    }
  }
  switch (trouble.part) {
    case "payment":
      return t("Payment not saved.");
    case "tip":
      return t("Tip not saved.");
    case "undo":
      return t("Not undone.");
    case "refund":
      return t("Refund not saved.");
    case "handOver":
      return t("Not handed over.");
  }
}

function reasonText(trouble: MoneyTrouble, dueCents: number, pet: string, zone: string): string {
  const cause = trouble.cause;
  switch (cause.kind) {
    case "moved":
      if (cause.conflict.byName && cause.conflict.at) {
        return t("%@ changed this visit at %@. This screen shows where it stands now.", cause.conflict.byName, clock(cause.conflict.at, zone));
      }
      return t("Someone else changed this visit first. This screen shows where it stands now.");
    case "conflict":
      return t("Someone else changed this visit first. This screen shows where it stands now.");
    case "notFound":
      return t("This visit is no longer in your list.");
    case "offline":
      return trouble.isUnconfirmed ? lost(trouble) : t("This device has no connection.");
    case "interrupted":
      return t("The app closed before this was finished.");
    case "notThere":
      return t("The visit was checked and does not show it. What you chose is still here.");
    case "wait":
      return t("The server is busy. Try again in a moment.");
    case "invalid":
      if (trouble.part === "payment" && cause.fields.includes("amountCents")) return aboveOwed(pet, dueCents);
      return t("The server did not accept it. Reload the page, then try.");
    case "refused":
      return refusalText(cause.reason);
    default:
      return trouble.isUnconfirmed ? lost(trouble) : t("The server did not answer. Try again.");
  }
}

/** Once a part was saved, what trying again does is said on its own. */
const lost = ({ cause, saved }: MoneyTrouble): string => (saved.length > 0 ? lostWhy(cause) : lostText(cause));

/** What the same press had already saved, and then what it had not. */
function stoppedHead(trouble: MoneyTrouble): string {
  const saved = (kind: PartKind) => trouble.saved.some((part) => part.kind === kind);
  const before =
    saved("payment") && saved("tip") ? t("Payment and tip saved.") : saved("payment") ? t("Payment saved.") : saved("tip") ? t("Tip saved.") : undefined;
  return [before, notSavedHead(trouble)].filter(Boolean).join(" ");
}

/** Exactly what the button sends, once a part of the press was saved. */
function nextTry({ saved, part }: MoneyTrouble): string[] {
  if (saved.length === 0) return [];
  return [part === "handOver" ? t("Trying again sends only the pickup.") : t("Trying again sends only what is not saved yet."), t("Nothing is recorded twice.")];
}

/** True when the money is saved and only the pickup is left. */
const onlyPickupLeft = ({ parts }: Plan): boolean => {
  const left = parts.filter((one) => one.state !== "saved");
  return left.length === 1 && left[0]?.part.kind === "handOver";
};

/** The button that goes on with a press that stopped. */
export const retryTitle = (plan: Plan): string => (onlyPickupLeft(plan) ? t("Retry pickup") : t("Try again"));

export const editTitle = (plan: Plan): string => (onlyPickupLeft(plan) ? t("Edit pickup details") : t("Change what is not saved"));

export function moneyNotice(trouble: MoneyTrouble, dueCents: number, pet: string, zone: string): Notice {
  if (trouble.cause.kind === "paymentsChanged") {
    return {
      head: t("Nothing was saved."),
      detail: t("The payments on this visit changed while this was open. It now owes %@.", money(dueCents)),
    };
  }
  const reason = reasonText(trouble, dueCents, pet, zone);
  if (trouble.cause.kind === "notFound") return { head: t("Not found."), detail: reason };
  if (trouble.cause.kind === "moved" || trouble.cause.kind === "conflict") {
    return { head: t("Already changed."), detail: [...trouble.saved.map((part) => savedSentence(part, pet)), reason].join(" ") };
  }
  return { head: stoppedHead(trouble), detail: [reason, ...nextTry(trouble)].join(" ") };
}

function savedSentence(part: Part, pet: string): string {
  if (part.kind === "handOver") return t("%@ handed over.", pet);
  const cents = money(part.entry.cents);
  switch (part.kind) {
    case "payment":
      return t("Payment of %@ saved.", cents);
    case "tip":
      return t("Tip of %@ saved.", cents);
    case "undo":
      return t("Entry of %@ undone.", cents);
    case "refund":
      return t("Refund of %@ saved.", cents);
  }
}

/** What the server confirmed: the last thing first, then the money, then what is still owed. */
export function doneNotice(done: Confirmation, pet: string): Notice {
  const handedOver = done.parts.find((part) => part.kind === "handOver");
  const others = done.parts.filter((part) => part !== handedOver).map((part) => savedSentence(part, pet));
  const [head = "", ...rest] = handedOver ? [savedSentence(handedOver, pet), ...others] : others;
  const owed = done.dueCents > 0 ? t("%@ still owed.", money(done.dueCents)) : t("Nothing is owed.");
  return { head, detail: [...rest, owed].join(" ") };
}

export function finishTitle(draft: PaymentDraft): string {
  if (!draft.handsOver) return draft.collectCents > 0 ? t("Record %@", money(draft.collectCents)) : t("Record");
  const leaves = draft.choice !== undefined && draft.leftCents > 0;
  return leaves ? t("Hand over with %@ owed", money(draft.leftCents)) : t("Hand over %@", draft.petName);
}

export function sheetTitle(draft: PaymentDraft): string {
  if (draft.handsOver) return t("Hand over %@", draft.petName);
  return draft.dueCents > 0 ? t("Take payment") : t("Add a tip");
}

/** The title over a press that stopped. */
export function stuckTitle(job: Job, pet: string): string {
  switch (job) {
    case "pickUp":
    case "addPayment":
      return t("Hand over %@", pet);
    case "takePayment":
      return t("Take payment");
    case "undo":
      return t("Undo this entry");
    case "refund":
      return t("Record a refund");
  }
}

const aboveOwed = (pet: string, dueCents: number): string => t("%@'s visit owes %@. Add anything extra as a tip.", pet, money(dueCents));

/** Says what is wrong with a typed amount. An empty one is asked for only after the button was pressed. */
export function amountNote(problem: AmountProblem | undefined, mostCents = 0, pet?: string): string | undefined {
  switch (problem) {
    case "notAnAmount":
      return t("Write an amount, such as 25.50.");
    case "nothing":
      return t("Write how much.");
    case "moreThanOwed":
      return pet ? aboveOwed(pet, mostCents) : t("No more than %@ can be returned.", money(mostCents));
    default:
      return undefined;
  }
}

/**
 * What the button is about to save, or what it still needs, said over it
 * before anyone presses. Once it was pressed, the field itself asks.
 */
export function readyLine(draft: PaymentDraft): string | undefined {
  const { need, petName } = draft;
  if (!draft.handsOver || draft.missing) return undefined;
  if (need === "method" && draft.taker === undefined) return t("Choose how they paid and who takes %@.", petName);
  if (need === "amount" || need === "reference") return t("Correct the payment first.");
  if (need === "tip") return t("Correct the tip first.");
  if (need) return needText(need, draft);
  const name = draft.release?.name;
  if (!name) return undefined;
  const who = t("%@ takes %@.", name, petName);
  return draft.collectCents > 0 ? `${t("Collect %@.", money(draft.collectCents))} ${who}` : who;
}

/** What is still missing, said beside the field it is about. */
export function needText(need: Need, draft: PaymentDraft): string | undefined {
  switch (need) {
    case "method":
      return t("Choose how they paid.");
    case "taker":
      return t("Choose who takes %@.", draft.petName);
    case "takerName":
      return t("Write who takes %@.", draft.petName);
    case "authorizedBy":
      return t("Write who authorized it.");
    case "tipFor":
      return t("Choose who gets the tip.");
    case "tipMethod":
      return t("Choose how the tip was paid.");
    case "tip":
      return draft.isTipWrong ? undefined : t("Write how much.");
    default:
      // The field itself says what is wrong with it.
      return undefined;
  }
}

/** The app writes down a transfer and never sees it. */
export const athText = (): string => t("Check that the transfer shows in the salon's own ATH Móvil. The app does not verify it.");

/** What the (i) of the pickup or payment screen explains. */
export function aboutDraft(draft: PaymentDraft): { title: string; items: { head?: string; text: string }[] } | undefined {
  if (draft.dueCents === 0) return undefined;
  const card = { head: payMethodName("card"), text: t("Charge the card on your terminal. The app only records it.") };
  const items = [{ head: payMethodName("ath_movil"), text: athText() }, card];
  if (!draft.handsOver) return { title: t("About this payment"), items };
  const later = { head: payMethodName("later"), text: t("%@ can go home. The balance stays on this visit to collect later.", draft.petName) };
  return { title: t("About this pickup"), items: [...items, later] };
}

export const methodOptions = (methods: readonly PaymentMethod[]): { id: PaymentMethod; title: string }[] =>
  methods.map((method) => ({ id: method, title: payMethodName(method) }));
