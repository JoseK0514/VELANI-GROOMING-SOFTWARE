import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Membership } from "@/core/account";
import type { ClientDetail, ClientsAPI } from "@/core/clients";
import { ScriptedClients } from "@/core/clientsScripted";
import { liveDesk } from "@/core/desk";
import { PlainMemory } from "@/core/memory";
import { DayMoneyModel } from "@/core/dayMoneyModel";
import { livePayments } from "@/core/payments";
import { PaymentDraft, someoneElse } from "@/core/paymentsDraft";
import { amountText, centsFrom, inCountingOrder, looksLikeCard, mainMethods, type MoneyEntry, noMoney, otherMethods, paymentMethods, refundable, undoOf, undoRule, type VisitMoney } from "@/core/paymentsMoney";
import { isPast } from "@/core/paymentsModel";
import { balanceOf, ScriptedPayments } from "@/core/paymentsScript";
import { aboutDraft, amountNote, doneNotice, editTitle, finishTitle, moneyNotice, needText, readyLine, retryTitle, signedMoney } from "@/core/paymentsWords";
import { PetFaces } from "@/core/petFaces";
import { type DayVisit, liveSalon, type VisitContact, type VisitDetail, type VisitStatus } from "@/core/salon";
import { ScriptedAccount, ScriptedSalon, stepsFrom } from "@/core/scripted";
import { Session } from "@/core/session";
import { VisitModel } from "@/core/visitModel";
import { setLanguage } from "@/core/words";
import * as fx from "./fixtures";

/** Money on a visit and handing the pet over, against a salon that follows the server's rules. */

const ana: VisitContact = { id: "k-1", name: "Ana Rivera", isPrimary: true, mayPickUp: true };
const luis: VisitContact = { id: "k-2", name: "Luis Rivera", isPrimary: false, mayPickUp: false };
const staff = [fx.kiara, fx.sonia, fx.deskOnly];

const line = (id: string, kind: MoneyEntry["kind"], cents: number, some: Partial<MoneyEntry> = {}): MoneyEntry => ({
  id,
  kind,
  cents,
  method: "cash",
  byId: "m-3",
  at: fx.after(10),
  ...some,
});

const moneyOf = (charge: number, entries: MoneyEntry[]): VisitMoney => ({ entries, balance: balanceOf(charge, entries) });

function detail(status: VisitStatus = "ready", entries: MoneyEntry[] = [], some: Partial<VisitDetail> = {}): VisitDetail {
  const money = moneyOf(5500, entries);
  return {
    visit: fx.visit("a-1", status, { isPriceAccepted: true, dueCents: money.balance.dueCents, steps: stepsFrom(status) }),
    contacts: [ana, luis],
    events: [],
    acceptedTotalCents: 5500,
    missingAgreements: [],
    missingDocuments: [],
    services: [],
    money,
    ...some,
  };
}

function setup(start: VisitDetail = detail(), membership: Membership = fx.salon) {
  const salon = new ScriptedSalon({ locations: [fx.sanJuan], staff, visits: [start] });
  const api = new ScriptedPayments(salon, membership.memberId, membership.roles.owner);
  const person = fx.person({ salons: [membership] });
  const session = new Session(new ScriptedAccount(person), salon, new PlainMemory(), { kind: "signedIn", person }, { ...liveDesk, payments: api });
  const clock = new fx.TestClock(fx.after(200));
  const seen: DayVisit[] = [];
  const visit = new VisitModel(session, membership, "a-1", { detail: start, now: clock.read, onChange: (moved) => seen.push(moved) });
  return { visit, model: visit.payments, api, salon, session, clock, seen };
}

type Setup = ReturnType<typeof setup>;

/** Opens the pickup and fills it in: paid in full with cash, and Ana takes the pet. */
function openPickup(s: Setup, fill: (draft: PaymentDraft) => void = () => {}) {
  s.model.open({ kind: "pickUp" }, staff);
  const draft = s.model.draft!;
  draft.choice = draft.dueCents > 0 ? "cash" : undefined;
  draft.taker = "k-1";
  fill(draft);
  s.model.edited();
  return draft;
}

const kindsOf = (s: Setup) => s.api.received.map((one) => ("entry" in one.what ? one.what.entry.kind : "handOver"));
const entriesOf = (s: Setup) => s.model.money.entries.map((entry) => `${entry.kind} ${entry.cents}`);

beforeEach(() => setLanguage("en"));

describe("A price that went down after it was paid", () => {
  test("The owner is offered the difference, from the last payment that can return it", async () => {
    const paid = [line("e-1", "payment", 3000), line("e-2", "payment", 2500, { method: "card" })];
    const lowered = detail("ready", paid, { acceptedTotalCents: 4000, money: moneyOf(4000, paid) });
    const s = setup(lowered);
    expect(s.model.giveBackCents).toBe(1500);
    expect(s.model.giveBackFrom?.id).toBe("e-2");
    s.model.open({ kind: "refund", entryId: "e-2" }, staff);
    expect(s.model.refund?.amount).toBe("15.00");
    expect(await s.model.giveRefund()).toBe("saved");
    expect(s.model.giveBackCents).toBe(0);
    // Everybody sees what is to give back. Only an owner returns it.
    const desk = setup(lowered, fx.frontDesk);
    expect(desk.model.giveBackCents).toBe(1500);
    expect(desk.model.giveBackFrom).toBeUndefined();
    expect(setup(detail("ready", paid)).model.giveBackCents).toBe(0);
  });
});

describe("Amounts and references", () => {
  test("An amount is read the way people write it", () => {
    expect(["55", "55.5", "$1,234.56", " 12,50 ", "1,250", ".75", ""].map(centsFrom)).toEqual([5500, 5550, 123456, 1250, 125000, 75, 0]);
    expect(["abc", "5.555", "-5", "1.2.3", ".", "12345678"].map(centsFrom)).toEqual(Array(6).fill(undefined));
    expect([5500, 5, 123456].map(amountText)).toEqual(["55.00", "0.05", "1234.56"]);
  });

  test("A reference that looks like a card number is refused", () => {
    for (const text of ["4111111111111111", "4111 1111 1111 1111", "3782-822463-10005", "Visa 4222222222222", "4111.1111.1111.1111"]) {
      expect(looksLikeCard(text), text).toBe(true);
    }
    for (const text of ["", "1234", "Visa 1111", "787-555-0142", "ATH 20261224-0915", "123456789012"]) {
      expect(looksLikeCard(text), text).toBe(false);
    }
    const draft = new PaymentDraft(detail(), staff, false);
    draft.choice = "card";
    draft.reference = "4111 1111 1111 1111";
    expect(draft.need).toBe("reference");
    draft.reference = "1111";
    expect(draft.need).toBeUndefined();
    expect(draft.payment).toEqual({ kind: "payment", cents: 5500, method: "card", reference: "1111" });
  });
});

describe("The pickup screen", () => {
  test("It starts with all that is owed, the pet's groomer for the tip, and nobody chosen", () => {
    const draft = new PaymentDraft(detail("ready", [line("p-1", "deposit", 2000)]), staff, true);
    expect(draft.chargeCents).toBe(5500);
    expect(draft.dueCents).toBe(3500);
    expect(draft.counted.map((entry) => entry.id)).toEqual(["p-1"]);
    expect(draft.amount).toBe("35.00");
    expect(draft.tipFor).toBe("m-1");
    expect(draft.takers.map((one) => one.name)).toEqual(["Ana Rivera"]);
    expect(draft.taker).toBeUndefined();
    expect(draft.need).toBe("method");
    expect(needText("method", draft)).toBe("Choose how they paid.");
  });

  test("Each answer is asked for in turn", () => {
    const draft = new PaymentDraft(detail(), staff, true);
    draft.choice = "cash";
    draft.amount = "60";
    expect(draft.amountProblem).toBe("moreThanOwed");
    expect(amountNote(draft.amountProblem, draft.dueCents, draft.petName)).toBe("Max's visit owes $55.00. Add anything extra as a tip.");
    draft.amount = "0";
    expect(draft.amountProblem).toBe("nothing");
    draft.amount = "55";
    expect(draft.need).toBe("taker");
    draft.tip = "x";
    expect(draft.need).toBe("tip");
    draft.tip = "5";
    draft.tipFor = undefined;
    expect(draft.need).toBe("tipFor");
    draft.tipFor = "m-2";
    draft.taker = someoneElse;
    expect(draft.need).toBe("takerName");
    draft.takerName = "Marta Cruz";
    expect(draft.need).toBe("authorizedBy");
    draft.authorizedBy = "  ";
    expect(draft.need).toBe("authorizedBy");
    draft.authorizedBy = "Ana Rivera";
    expect(draft.need).toBeUndefined();
    expect(draft.release).toEqual({ name: "Marta Cruz", authorizedBy: "Ana Rivera" });
    expect(draft.tipEntry).toEqual({ kind: "tip", cents: 500, method: "cash", tipForId: "m-2" });
  });

  test("What is missing is said only after the button was pressed, and nothing is sent", async () => {
    const s = setup();
    s.model.open({ kind: "pickUp" }, staff);
    const draft = s.model.draft!;
    expect(draft.missing).toBeUndefined();
    expect(await s.model.finish()).toBe("notSaved");
    expect(s.api.received).toEqual([]);
    expect(s.model.trouble).toBeUndefined();
    expect(draft.missing).toBe("method");
    draft.choice = "cash";
    s.model.edited();
    expect(draft.missing).toBe("taker");
    draft.taker = "k-1";
    s.model.edited();
    expect(draft.missing).toBeUndefined();
    expect(await s.model.finish()).toBe("saved");
  });

  test("A pet can leave with money owed, and the button says how much", () => {
    const draft = new PaymentDraft(detail(), staff, true);
    draft.taker = "k-1";
    draft.choice = "cash";
    expect(finishTitle(draft)).toBe("Hand over Max");
    draft.amount = "30";
    expect(draft.leftCents).toBe(2500);
    expect(finishTitle(draft)).toBe("Hand over with $25.00 owed");
    draft.choice = "later";
    expect(draft.payment).toBeUndefined();
    expect(finishTitle(draft)).toBe("Hand over with $55.00 owed");
    expect(draft.need).toBeUndefined();
  });

  test("A tip with no payment beside it asks how it was paid", () => {
    const draft = new PaymentDraft(detail("ready", [line("p-1", "payment", 5500)]), staff, true);
    draft.taker = "k-1";
    expect(draft.need).toBeUndefined();
    draft.tip = "8";
    expect(draft.need).toBe("tipMethod");
    draft.tipMethod = "ath_movil";
    expect(draft.tipEntry?.method).toBe("ath_movil");
  });

  test("A tip is not offered to a groomer who left the salon", () => {
    expect(new PaymentDraft(detail(), [fx.sonia], true).tipFor).toBeUndefined();
  });
});

describe("Finishing a pickup", () => {
  test("The payment, the tip and the pet go in that order, and Today hears of each", async () => {
    const s = setup();
    openPickup(s, (draft) => (draft.tip = "8"));
    expect(await s.model.finish()).toBe("saved");
    expect(kindsOf(s)).toEqual(["payment", "tip", "handOver"]);
    expect(s.visit.visit?.status).toBe("completed");
    expect(s.visit.visit?.dueCents).toBe(0);
    expect(s.model.money.release).toEqual({ name: "Ana Rivera", authorizedBy: undefined });
    expect(s.model.money.balance.tipCents).toBe(800);
    expect(s.seen.map((visit) => `${visit.status} ${visit.dueCents}`)).toEqual(["ready 0", "completed 0"]);
    expect(s.model.sheet).toBeUndefined();
    expect(s.model.step).toBeUndefined();
    expect(doneNotice(s.model.done!, "Max")).toEqual({
      head: "Max handed over.",
      detail: "Payment of $55.00 saved. Tip of $8.00 saved. Nothing is owed.",
    });
  });

  test("Nothing is said to be saved while the server has not answered", async () => {
    const s = setup();
    openPickup(s);
    const release = s.api.hold();
    const pending = s.model.finish();
    await vi.waitFor(() => expect(s.api.received).toHaveLength(1));
    expect(s.model.working).toBe("payment");
    expect(s.model.done).toBeUndefined();
    expect(s.model.money.entries).toEqual([]);
    // A second press changes nothing.
    expect(await s.model.finish()).toBe("notSaved");
    release();
    expect(await pending).toBe("saved");
    expect(kindsOf(s)).toEqual(["payment", "handOver"]);
  });

  test("The line over the button says what is missing before anyone presses, then what it will save", () => {
    const draft = new PaymentDraft(detail(), staff, true);
    draft.taker = undefined;
    expect(readyLine(draft)).toBe("Choose how they paid and who takes Max.");
    // Once it was pressed the field itself asks, so nothing is said twice.
    draft.asks = 1;
    expect(draft.missing).toBe("method");
    expect(readyLine(draft)).toBeUndefined();
    draft.asks = 0;
    draft.choice = "cash";
    expect(readyLine(draft)).toBe("Choose who takes Max.");
    draft.taker = someoneElse;
    expect(readyLine(draft)).toBe("Write who takes Max.");
    draft.takerName = "Marta Cruz";
    draft.authorizedBy = "Ana Rivera";
    expect(readyLine(draft)).toBe("Collect $55.00. Marta Cruz takes Max.");
    draft.choice = "later";
    expect(readyLine(draft)).toBe("Marta Cruz takes Max.");
  });

  test("Money that was saved is never sent again when the hand-over fails", async () => {
    const s = setup();
    openPickup(s);
    s.api.fail("handOver", { kind: "noAnswer" });
    expect(await s.model.finish()).toBe("notSaved");
    expect(s.model.stuck?.parts.map((one) => one.state)).toEqual(["saved", "notConfirmed"]);
    expect(entriesOf(s)).toEqual(["payment 5500"]);
    expect(s.seen.at(-1)?.dueCents).toBe(0);
    expect(moneyNotice(s.model.trouble!, 0, "Max", "UTC")).toEqual({
      head: "Payment saved. Pickup not confirmed.",
      detail: "The server did not answer. Trying again sends only the pickup. Nothing is recorded twice.",
    });
    expect([retryTitle(s.model.stuck!), editTitle(s.model.stuck!)]).toEqual(["Retry pickup", "Edit pickup details"]);

    s.api.succeed("handOver");
    expect(await s.model.retry()).toBe("saved");
    expect(kindsOf(s)).toEqual(["payment", "handOver", "handOver"]);
    const tries = s.api.received.map((one) => one.attempt.key);
    expect(tries[2]).toBe(tries[1]);
    expect(entriesOf(s)).toEqual(["payment 5500"]);
    expect(s.visit.visit?.status).toBe("completed");
  });

  test("A payment that is saved stays when the tip fails, and the rest is finished later", async () => {
    const s = setup();
    openPickup(s, (draft) => (draft.tip = "8"));
    s.api.loseAnswers("record", 0);
    const record = s.api.record.bind(s.api);
    let down = true;
    s.api.record = (entry, ...rest) => {
      if (entry.kind === "tip" && down) s.api.fail("record", { kind: "noAnswer" });
      else s.api.succeed("record");
      return record(entry, ...rest);
    };
    expect(await s.model.finish()).toBe("notSaved");
    expect(s.model.stuck?.parts.map((one) => one.state)).toEqual(["saved", "notConfirmed", "waiting"]);
    expect(moneyNotice(s.model.trouble!, 0, "Max", "UTC")).toEqual({
      head: "Payment saved. Tip not confirmed.",
      detail: "The server did not answer. Trying again sends only what is not saved yet. Nothing is recorded twice.",
    });
    expect([retryTitle(s.model.stuck!), editTitle(s.model.stuck!)]).toEqual(["Try again", "Change what is not saved"]);
    expect(s.visit.visit?.status).toBe("ready");
    down = false;
    expect(await s.model.retry()).toBe("saved");
    expect(entriesOf(s)).toEqual(["payment 5500", "tip 800"]);
    expect(s.visit.visit?.status).toBe("completed");
  });

  test("A payment whose answer was lost is found on the visit and not recorded twice", async () => {
    const s = setup();
    openPickup(s);
    s.api.loseAnswers("record");
    expect(await s.model.finish()).toBe("notSaved");
    expect(s.model.trouble?.isUnconfirmed).toBe(true);
    expect(moneyNotice(s.model.trouble!, 0, "Max", "UTC")).toEqual({
      head: "Payment not confirmed.",
      detail: "The server did not answer. Trying again cannot save it twice.",
    });
    expect(await s.model.retry()).toBe("saved");
    expect(kindsOf(s)).toEqual(["payment", "handOver"]);
    expect(entriesOf(s)).toEqual(["payment 5500"]);
  });

  test("A hand-over whose answer was lost is found on the visit", async () => {
    const s = setup();
    openPickup(s);
    s.api.loseAnswers("handOver");
    expect(await s.model.finish()).toBe("notSaved");
    await s.model.close();
    expect(s.visit.visit?.status).toBe("completed");
    expect(s.model.stuck).toBeUndefined();
    expect(s.model.done?.parts.map((part) => part.kind)).toEqual(["payment", "handOver"]);
  });

  test("Going back to the answers never offers saved money again", async () => {
    const s = setup();
    openPickup(s, (draft) => {
      draft.amount = "30";
      draft.tip = "8";
    });
    s.api.fail("handOver", { kind: "noAnswer" });
    expect(await s.model.finish()).toBe("notSaved");
    await s.model.edit();
    expect(s.model.stuck).toBeUndefined();
    const draft = s.model.draft!;
    expect(draft.dueCents).toBe(2500);
    expect(draft.choice).toBe("later");
    expect(draft.payment).toBeUndefined();
    expect(draft.tipEntry).toBeUndefined();
    expect(draft.release?.name).toBe("Ana Rivera");
    s.api.succeed("handOver");
    expect(await s.model.finish()).toBe("saved");
    expect(entriesOf(s)).toEqual(["payment 3000", "tip 800"]);
  });

  test("Checking an unanswered payment after the session ended goes to sign-in", async () => {
    for (const check of ["edit", "close"] as const) {
      const s = setup();
      openPickup(s);
      s.api.fail("record", { kind: "noAnswer" });
      expect(await s.model.finish()).toBe("notSaved");
      s.salon.fail("visit", { kind: "signedOut" });
      await s.model[check]();
      expect(s.session.phase).toEqual({ kind: "signedOut" });
    }
  });

  test("A payment that did not arrive can be changed once the visit was read", async () => {
    const s = setup();
    openPickup(s);
    s.api.fail("record", { kind: "noAnswer" });
    expect(await s.model.finish()).toBe("notSaved");
    s.salon.fail("visit", { kind: "offline" });
    await s.model.edit();
    expect(s.model.stuck).toBeDefined();
    s.salon.succeed("visit");
    await s.model.edit();
    expect(s.model.stuck).toBeUndefined();
    expect(s.model.draft?.choice).toBe("cash");
    s.model.draft!.choice = "ath_movil";
    s.api.succeed("record");
    expect(await s.model.finish()).toBe("saved");
    expect(s.model.money.entries.map((entry) => entry.method)).toEqual(["ath_movil"]);
  });

  test("With no connection nothing is sent, and the answers stay", async () => {
    const s = setup();
    const draft = openPickup(s);
    s.salon.fail("visit", { kind: "offline" });
    expect(await s.model.finish()).toBe("notSaved");
    expect(s.api.received).toEqual([]);
    expect(s.model.stuck).toBeUndefined();
    expect(s.model.draft).toBe(draft);
    expect(moneyNotice(s.model.trouble!, 5500, "Max", "UTC")).toEqual({ head: "Payment not saved.", detail: "This device has no connection." });
  });

  test("Money someone else recorded first stops the press, and the new balance shows", async () => {
    const s = setup();
    openPickup(s, (draft) => (draft.tip = "8"));
    s.api.addFromElsewhere("a-1", line("p-9", "payment", 2000));
    expect(await s.model.finish()).toBe("notSaved");
    expect(s.api.received).toEqual([]);
    expect(moneyNotice(s.model.trouble!, s.model.dueCents, "Max", "UTC")).toEqual({
      head: "Nothing was saved.",
      detail: "The payments on this visit changed while this was open. It now owes $35.00.",
    });
    expect(s.model.draft?.dueCents).toBe(3500);
    expect(s.model.draft?.choice).toBeUndefined();
    expect(s.model.draft?.tip).toBe("8");
    expect(s.model.draft?.taker).toBe("k-1");
  });

  test("A payment above what is owed is refused, and the visit's money is read again", async () => {
    const s = setup();
    openPickup(s, (draft) => (draft.tip = "8"));
    const release = s.api.hold();
    const pending = s.model.finish();
    await vi.waitFor(() => expect(s.api.received).toHaveLength(1));
    s.api.addFromElsewhere("a-1", line("p-9", "payment", 2000));
    release();
    expect(await pending).toBe("notSaved");
    expect(kindsOf(s)).toEqual(["payment"]);
    expect(entriesOf(s)).toEqual(["payment 2000"]);
    expect(s.model.stuck).toBeUndefined();
    expect(moneyNotice(s.model.trouble!, s.model.dueCents, "Max", "UTC")).toEqual({
      head: "Nothing was saved.",
      detail: "The payments on this visit changed while this was open. It now owes $35.00.",
    });
    expect(s.model.draft?.amount).toBe("35.00");
    expect(s.model.draft?.tip).toBe("8");
    s.model.draft!.choice = "cash";
    expect(await s.model.finish()).toBe("saved");
    expect(entriesOf(s)).toEqual(["payment 2000", "payment 3500", "tip 800"]);
  });

  test("A refused amount is explained when the visit still owes the same, and the answers stay", async () => {
    const s = setup();
    const draft = openPickup(s);
    s.api.fail("record", { kind: "invalid", fields: ["amountCents"] });
    expect(await s.model.finish()).toBe("notSaved");
    expect(s.model.draft).toBe(draft);
    expect(s.model.stuck).toBeUndefined();
    expect(moneyNotice(s.model.trouble!, s.model.dueCents, "Max", "UTC")).toEqual({
      head: "Payment not saved.",
      detail: "Max's visit owes $55.00. Add anything extra as a tip.",
    });
  });

  test("Before a price is accepted the server takes any deposit, and after it no more than is owed", async () => {
    const attempt = { key: "try-1", at: fx.after(200) };
    const unpriced = setup(detail("scheduled", [], { acceptedTotalCents: undefined }));
    await unpriced.api.record({ kind: "deposit", cents: 9000, method: "cash" }, "a-1", "b-1", attempt);
    expect(unpriced.api.received).toHaveLength(1);
    const priced = setup();
    const above = priced.api.record({ kind: "deposit", cents: 5501, method: "cash" }, "a-1", "b-1", attempt);
    await expect(above).rejects.toMatchObject({ failure: { kind: "invalid", fields: ["amountCents"] } });
  });

  test("A pet that someone else already handed over is not paid for twice", async () => {
    const s = setup();
    openPickup(s);
    s.salon.setVisit(detail("completed", [line("p-9", "payment", 5500)]));
    expect(await s.model.finish()).toBe("overtaken");
    expect(s.api.received).toEqual([]);
    expect(s.model.sheet).toBeUndefined();
    expect(isPast(s.model.trouble!)).toBe(true);
    expect(s.visit.visit?.status).toBe("completed");
  });

  test("When the pet leaves between the payment and the hand-over, the saved payment is named", async () => {
    const s = setup();
    openPickup(s);
    s.api.fail("handOver", { kind: "moved", conflict: { status: "completed", byName: "Sonia Rosario", at: fx.after(200) } });
    expect(await s.model.finish()).toBe("overtaken");
    expect(moneyNotice(s.model.trouble!, 0, "Max", "America/Puerto_Rico").detail).toBe(
      "Payment of $55.00 saved. Sonia Rosario changed this visit at 12:20\u00a0PM. This screen shows where it stands now.",
    );
    expect(entriesOf(s)).toEqual(["payment 5500"]);
  });

  test("A role the server refuses is told why", async () => {
    const s = setup();
    openPickup(s);
    s.api.fail("record", { kind: "refused", reason: "notAllowed" });
    expect(await s.model.finish()).toBe("notSaved");
    expect(s.model.stuck).toBeUndefined();
    expect(moneyNotice(s.model.trouble!, 5500, "Max", "UTC")).toEqual({
      head: "Payment not saved.",
      detail: "Your role at this salon does not include this step.",
    });
  });

  test("An old answer about the visit does not hide money that was saved after it", async () => {
    const s = setup();
    const release = s.salon.hold();
    const old = s.visit.load();
    s.visit.take(detail("ready", [line("p-1", "payment", 5500)]));
    release();
    await old;
    expect(entriesOf(s)).toEqual(["payment 5500"]);
  });
});

describe("Paying in parts", () => {
  test("Another payment saves the first, shows what is left and keeps the other answers", async () => {
    const s = setup();
    const first = openPickup(s, (draft) => (draft.tip = "8"));
    expect(first.canAddAnother).toBe(false);
    first.amount = "30";
    expect(first.canAddAnother).toBe(true);
    expect(await s.model.addAnother()).toBe("saved");
    expect(s.model.sheet?.kind).toBe("pickUp");
    const second = s.model.draft!;
    expect(second.dueCents).toBe(2500);
    expect(second.amount).toBe("25.00");
    expect(second.choice).toBeUndefined();
    expect(second.tip).toBe("8");
    expect(second.taker).toBe("k-1");
    second.choice = "ath_movil";
    expect(await s.model.finish()).toBe("saved");
    expect(entriesOf(s)).toEqual(["payment 3000", "payment 2500", "tip 800"]);
    expect(s.visit.visit?.dueCents).toBe(0);
  });

  test("A payment the open sheet confirmed is not confirmed again when the sheet closes", async () => {
    const s = setup();
    openPickup(s, (draft) => (draft.amount = "30"));
    expect(await s.model.addAnother()).toBe("saved");
    expect(s.model.done?.parts.map((part) => part.kind)).toEqual(["payment"]);
    await s.model.close();
    expect(s.model.sheet).toBeUndefined();
    expect(s.model.done).toBeUndefined();
    expect(entriesOf(s)).toEqual(["payment 3000"]);
    // What the last press saves is still said on the visit.
    openPickup(s, (draft) => (draft.choice = "cash"));
    expect(await s.model.finish()).toBe("saved");
    expect(s.model.done?.parts.map((part) => part.kind)).toEqual(["payment", "handOver"]);
  });

  test("A lost answer on the first part is settled before the next one", async () => {
    const s = setup();
    openPickup(s, (draft) => (draft.amount = "30"));
    s.api.loseAnswers("record");
    expect(await s.model.addAnother()).toBe("notSaved");
    expect(await s.model.finish()).toBe("notSaved");
    expect(await s.model.retry()).toBe("saved");
    expect(s.model.sheet?.kind).toBe("pickUp");
    expect(s.model.draft?.dueCents).toBe(2500);
    expect(entriesOf(s)).toEqual(["payment 3000"]);
  });
});

describe("A pickup that was not finished", () => {
  /** The app is closed and the same visit opened again on this device. */
  const reopened = (s: Setup) => new VisitModel(s.session, fx.salon, "a-1", { now: s.clock.read });

  test("The payment that was saved is known after the app was closed, and only the pet is handed over", async () => {
    const s = setup();
    openPickup(s);
    s.api.fail("handOver", { kind: "noAnswer" });
    expect(await s.model.finish()).toBe("notSaved");
    s.api.succeed("handOver");

    const visit = reopened(s);
    expect(visit.payments.stuck?.parts.map((one) => one.state)).toEqual(["saved", "notConfirmed"]);
    expect(moneyNotice(visit.payments.trouble!, 0, "Max", "UTC").head).toBe("Payment saved. Pickup not confirmed.");
    await visit.load();
    // The visit was read: the money is there and the pet is still here.
    expect(visit.payments.stuck?.parts.map((one) => one.state)).toEqual(["saved", "waiting"]);
    expect(moneyNotice(visit.payments.trouble!, 0, "Max", "UTC")).toEqual({
      head: "Payment saved. Not handed over.",
      detail: "The app closed before this was finished. Trying again sends only the pickup. Nothing is recorded twice.",
    });
    visit.payments.open({ kind: "pickUp" }, staff);
    expect(await visit.payments.retry()).toBe("saved");
    expect(entriesOf(s)).toEqual(["payment 5500"]);
    expect(visit.visit?.status).toBe("completed");
    expect(reopened(s).payments.stuck).toBeUndefined();
  });

  test("The app closed while the pet was handed over: the visit shows it, and it is said once", async () => {
    const s = setup();
    openPickup(s);
    s.api.loseAnswers("handOver");
    expect(await s.model.finish()).toBe("notSaved");
    const visit = reopened(s);
    await visit.load();
    expect(visit.payments.stuck).toBeUndefined();
    expect(doneNotice(visit.payments.done!, "Max").head).toBe("Max handed over.");
    expect(reopened(s).payments.stuck).toBeUndefined();
  });

  test("Going back to the answers after the app was closed brings them back", async () => {
    const s = setup();
    openPickup(s, (draft) => {
      draft.choice = "ath_movil";
      draft.amount = "30";
      draft.tip = "8";
      draft.taker = someoneElse;
      draft.takerName = "Carla Nieves";
      draft.authorizedBy = "Ana Rivera";
    });
    s.api.fail("record", { kind: "noAnswer" });
    expect(await s.model.finish()).toBe("notSaved");
    s.api.succeed("record");
    const visit = reopened(s);
    await visit.load();
    visit.payments.open({ kind: "pickUp" }, staff);
    await visit.payments.edit();
    const draft = visit.payments.draft!;
    expect([draft.choice, draft.amount, draft.tip, draft.tipFor]).toEqual(["ath_movil", "30.00", "8.00", "m-1"]);
    expect(draft.release).toEqual({ name: "Carla Nieves", authorizedBy: "Ana Rivera" });
  });

  test("Checking says what the visit has, and sends nothing", async () => {
    const s = setup();
    openPickup(s);
    s.api.fail("record", { kind: "noAnswer" });
    await s.model.finish();
    s.salon.fail("visit", { kind: "offline" });
    await s.model.check();
    expect(s.model.trouble?.isUnconfirmed).toBe(true);
    s.salon.succeed("visit");
    await s.model.check();
    expect(moneyNotice(s.model.trouble!, 5500, "Max", "UTC")).toEqual({
      head: "Payment not saved.",
      detail: "The visit was checked and does not show it. What you chose is still here.",
    });
    expect(entriesOf(s)).toEqual([]);
    s.api.succeed("record");
    s.api.loseAnswers("record");
    expect(await s.model.retry()).toBe("notSaved");
    await s.model.check();
    expect(s.model.stuck?.parts.map((one) => one.state)).toEqual(["saved", "waiting"]);
    expect(entriesOf(s)).toEqual(["payment 5500"]);
    expect(await s.model.retry()).toBe("saved");
    expect(entriesOf(s)).toEqual(["payment 5500"]);
  });
});

describe("At pickup", () => {
  test("ATH Móvil, cash and card come first, and the rest open when asked for or chosen", () => {
    expect([...mainMethods, ...otherMethods].sort()).toEqual([...paymentMethods].sort());
    expect(mainMethods).toEqual(["ath_movil", "cash", "card"]);
    const draft = new PaymentDraft(detail(), staff, true);
    expect(draft.showsOtherWays).toBe(false);
    draft.choice = "check";
    expect(draft.showsOtherWays).toBe(true);
    draft.choice = "cash";
    draft.hasOtherWaysOpen = true;
    expect(draft.showsOtherWays).toBe(true);
    expect(aboutDraft(draft)?.items[0]).toEqual({ head: "ATH Móvil", text: "Check that the transfer shows in the salon's own ATH Móvil. The app does not verify it." });
  });

  test("Who takes the pet is chosen, also when one person is listed", async () => {
    const s = setup();
    const draft = openPickup(s, (one) => (one.taker = undefined));
    expect(draft.takers.map((one) => one.name)).toEqual(["Ana Rivera"]);
    expect(await s.model.finish()).toBe("notSaved");
    expect(draft.missing).toBe("taker");
    expect(entriesOf(s)).toEqual([]);
  });

  test("What the client owes from other visits is for owners and front desk", async () => {
    const owed = [
      { id: "a-1", serviceDate: "2026-12-24", petName: "Max", dueCents: 5500 },
      { id: "a-0", serviceDate: "2026-11-02", petName: "Max", dueCents: 2000 },
    ];
    const client = { id: "c-1", unpaid: owed } as ClientDetail;
    for (const [membership, expected] of [
      [fx.salon, ["a-0"]],
      [fx.frontDesk, ["a-0"]],
      [fx.groomer, undefined],
    ] as const) {
      const clients = new ScriptedClients({ clients: [client] });
      const { session } = fx.session(new ScriptedAccount(fx.person({ salons: [membership] })), new ScriptedSalon({ visits: [detail()] }), true, { clients });
      const { payments } = new VisitModel(session, membership, "a-1", { detail: detail() });
      await payments.loadEarlier();
      expect(payments.earlier?.map((one) => one.id)).toEqual(expected);
      expect(clients.calls).toHaveLength(expected ? 1 : 0);
    }
  });
});

describe("The small photos of the list", () => {
  test("An address is asked for once while it works, a few at a time, and again when it failed or grew old", async () => {
    let now = 0;
    let open = 0;
    let most = 0;
    const asked: string[] = [];
    const clients = {
      fileAddress: async ({ id }: { id: string }) => {
        asked.push(id);
        open += 1;
        most = Math.max(most, open);
        await new Promise((resolve) => setTimeout(resolve));
        open -= 1;
        if (id === "bad") throw new Error("no answer");
        return `https://files.example/${id}`;
      },
    } as unknown as ClientsAPI;
    const faces = new PetFaces(clients, "b-1", () => now);
    const all = await Promise.all(["1", "2", "3", "4", "5", "1"].map((id) => faces.address(id)));
    expect(all.at(-1)).toBe("https://files.example/1");
    expect(asked).toEqual(["1", "2", "3", "4", "5"]);
    expect(most).toBe(3);
    await expect(faces.address("bad")).rejects.toThrow();
    await expect(faces.address("bad")).rejects.toThrow();
    now = 5 * 60_000;
    await faces.address("1");
    expect(asked.slice(5)).toEqual(["bad", "bad", "1"]);
  });
});

describe("After pickup and before it", () => {
  test("A visit that was picked up owing can still be paid, and stays picked up", async () => {
    const s = setup(detail("completed"));
    expect(s.model.step).toBe("takePayment");
    s.model.open({ kind: "takePayment" }, staff);
    const draft = s.model.draft!;
    draft.choice = "check";
    draft.reference = "1042";
    expect(finishTitle(draft)).toBe("Record $55.00");
    expect(await s.model.finish()).toBe("saved");
    expect(kindsOf(s)).toEqual(["payment"]);
    expect(s.visit.visit?.status).toBe("completed");
    expect(s.seen.at(-1)?.dueCents).toBe(0);
    expect(s.model.step).toBeUndefined();
    expect(s.model.quietStep).toBe("addTip");
  });

  test("What is owed can be paid while the pet is still being groomed", () => {
    expect(setup(detail("in_progress")).model.quietStep).toBe("takePayment");
    expect(setup(detail("in_progress")).model.step).toBeUndefined();
    expect(setup(detail("scheduled", [], { acceptedTotalCents: undefined, money: noMoney, visit: fx.visit("a-1") })).model.quietStep).toBeUndefined();
  });
});

describe("Corrections", () => {
  test("An undone entry stays on the visit, marked by who undid it", async () => {
    const s = setup(detail("ready", [line("p-1", "payment", 5500)]));
    s.model.open({ kind: "entry", entryId: "p-1" }, staff);
    expect(await s.model.undo(s.model.entry!)).toBe("saved");
    const entries = s.model.money.entries;
    expect(entries.map((entry) => entry.kind)).toEqual(["payment", "reversal"]);
    expect(undoOf(entries[0]!, entries)?.byId).toBe("m-1");
    expect(s.visit.visit?.dueCents).toBe(5500);
    expect(s.model.undoRule(entries[0]!)).toBe("no");
    expect(doneNotice(s.model.done!, "Max")).toEqual({ head: "Entry of $55.00 undone.", detail: "$55.00 still owed." });
  });

  test("Only the owner records a refund, and never more than what came in", async () => {
    const paid = detail("completed", [line("p-1", "payment", 5500)]);
    const desk = setup(paid, fx.frontDesk);
    expect(desk.model.refundableCents(desk.model.money.entries[0]!)).toBe(0);
    const s = setup(paid);
    s.model.open({ kind: "refund", entryId: "p-1" }, staff);
    const draft = s.model.refund!;
    expect(draft.amount).toBe("55.00");
    draft.amount = "60";
    expect(draft.problem).toBe("moreThanOwed");
    draft.amount = "15";
    expect(await s.model.giveRefund()).toBe("saved");
    expect(entriesOf(s)).toEqual(["payment 5500", "refund 1500"]);
    expect(refundable(s.model.money.entries[0]!, s.model.money)).toBe(4000);
    // Money that went back is not owed again.
    expect(s.visit.visit?.dueCents).toBe(0);
  });

  test("A refund is undone before the payment it came from, and only by the owner", () => {
    const entries = [line("p-1", "payment", 5500), line("r-1", "refund", 1500, { answersId: "p-1" }), line("t-1", "tip", 500, { tipForId: "m-1" })];
    const money = moneyOf(5500, entries);
    expect(entries.map((entry) => undoRule(entry, money, true))).toEqual(["refundFirst", "yes", "yes"]);
    expect(entries.map((entry) => undoRule(entry, money, false))).toEqual(["refundFirst", "no", "yes"]);
    const after = moneyOf(5500, [...entries, line("x-1", "reversal", 1500, { answersId: "r-1" })]);
    expect(undoRule(entries[0]!, after, false)).toBe("yes");
  });
});

describe("Payment calls", () => {
  const answer = (status: number, body: unknown) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })));
  const sent = () => {
    const [url, init] = vi.mocked(fetch).mock.calls[0]! as [string, RequestInit];
    return { url, body: JSON.parse(init.body as string) as Record<string, unknown>, headers: init.headers as Record<string, string> };
  };
  const attempt = { key: "0b7f6c1e-2d4a-4a57-9f0e-6f0f3a2f1c11", at: new Date("2026-12-24T13:05:00.000Z") };

  test("An entry is sent under the id of its try, and comes back with the balance", async () => {
    answer(201, {
      payment: {
        id: attempt.key, appointmentId: "a-1", kind: "tip", amountCents: 800, method: "ath_movil", reference: "A77", tipForId: "m-1", answersId: null,
        note: null, recordedBy: "m-3", receivedAt: "2026-12-24T13:05:00.000Z", recordedAt: "2026-12-24T13:05:01.000Z",
      },
      balance: { chargeCents: 5500, paidCents: 5500, tipCents: 800, refundedCents: 0, dueCents: 0, paymentStatus: "paid" },
    });
    const saved = await livePayments.record({ kind: "tip", cents: 800, method: "ath_movil", reference: "A77", tipForId: "m-1" }, "a-1", "b-1", attempt);
    expect(sent().url).toBe("/api/v1/businesses/b-1/appointments/a-1/payments");
    expect(sent().headers["idempotency-key"]).toBe(attempt.key);
    expect(sent().body).toEqual({
      id: attempt.key, kind: "tip", amountCents: 800, method: "ath_movil", reference: "A77", tipForId: "m-1", receivedAt: "2026-12-24T13:05:00.000Z",
    });
    expect(saved.entry).toEqual({ id: attempt.key, kind: "tip", cents: 800, method: "ath_movil", reference: "A77", tipForId: "m-1", answersId: undefined, byId: "m-3", at: attempt.at });
    expect(saved.balance.dueCents).toBe(0);
    vi.unstubAllGlobals();
  });

  test("Someone who is not listed is sent with who authorized it", async () => {
    answer(409, { code: "invalid_transition", status: 409, data: { currentStatus: "completed", changedBy: null, changedAt: null, flagged: false } });
    await expect(livePayments.handOver({ name: "Marta Cruz", authorizedBy: "Ana Rivera" }, "a-1", "b-1", attempt)).rejects.toMatchObject({
      failure: { kind: "moved", conflict: { status: "completed" } },
    });
    expect(sent().url).toBe("/api/v1/businesses/b-1/appointments/a-1/pickup");
    expect(sent().body).toEqual({ occurredAt: "2026-12-24T13:05:00.000Z", releasedToName: "Marta Cruz", releaseAuthorizedBy: "Ana Rivera" });
    vi.unstubAllGlobals();
  });
});

describe("who a tip can go to", () => {
  test("a groomer who was invited and has not signed in yet, and not one who left", async () => {
    const member = (id: string, name: string, status: string) => ({ id, name, status, isGroomer: true });
    vi.stubGlobal("fetch", async () =>
      Response.json({ items: [member("m-1", "Kiara Vega", "invited"), member("m-2", "Sonia Rosario", "active"), member("m-9", "Luis", "removed")] }),
    );
    try {
      const people = await liveSalon.staff("b-1");
      expect(people.map((person) => person.id)).toEqual(["m-1", "m-2"]);
      // The pet's own groomer is the one a tip starts with.
      expect(new PaymentDraft(detail(), people, true).tipFor).toBe("m-1");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("The day's money", () => {
  /** The visits' money, read on `today` at the counter. */
  function counter(entries: MoneyEntry[], membership: Membership = fx.salon, locations = [fx.sanJuan]) {
    const salon = new ScriptedSalon({ locations, staff, visits: [detail("completed", entries)] });
    const { roles } = membership;
    const api = new ScriptedPayments(salon, membership.memberId, roles.owner, roles.owner || roles.frontDesk);
    const person = fx.person({ salons: [membership] });
    const memory = new PlainMemory();
    const session = new Session(new ScriptedAccount(person), salon, memory, { kind: "signedIn", person }, { ...liveDesk, payments: api });
    const clock = new fx.TestClock(fx.after(200));
    return { salon, api, memory, session, clock, model: new DayMoneyModel(session, membership, memory, { now: clock.read }) };
  }
  const dayMinutes = 24 * 60;
  const today = "2026-12-24";

  test("Each way of paying has its payments, tips and refunds, and cash comes first", async () => {
    const { model } = counter([
      line("p-1", "deposit", 2000, { method: "ath_movil" }),
      line("p-2", "payment", 3500, { method: "ath_movil" }),
      line("p-3", "payment", 5500),
      line("p-4", "tip", 800),
      line("p-5", "refund", 1500, { answersId: "p-3" }),
    ]);
    await model.load();
    expect(model.day).toBe(today);
    expect(inCountingOrder(model.money!.methods)).toEqual([
      { method: "cash", paymentCents: 5500, tipCents: 800, refundCents: 1500, netCents: 4800 },
      { method: "ath_movil", paymentCents: 5500, tipCents: 0, refundCents: 0, netCents: 5500 },
    ]);
    expect(model.money?.netCents).toBe(10_300);
  });

  test("Money counts on the day it was received, and what was undone counts nowhere", async () => {
    const { model } = counter([
      line("p-1", "payment", 5500, { at: fx.after(-dayMinutes) }),
      line("p-2", "refund", 1000, { answersId: "p-1" }),
      line("p-3", "payment", 900, { method: "check", at: fx.after(-dayMinutes) }),
      line("p-4", "reversal", 900, { method: "check", answersId: "p-3" }),
    ]);
    await model.load();
    expect(model.money).toEqual({ methods: [{ method: "cash", paymentCents: 0, tipCents: 0, refundCents: 1000, netCents: -1000 }], netCents: -1000 });
    expect(signedMoney(model.money!.netCents)).toBe("−$10.00");
    await model.move(-1);
    expect(model.day).toBe("2026-12-23");
    expect(model.money).toEqual({ methods: [{ method: "cash", paymentCents: 5500, tipCents: 0, refundCents: 0, netCents: 5500 }], netCents: 5500 });
  });

  test("It goes back a day at a time and never past today", async () => {
    const { model, api } = counter([]);
    await model.load();
    expect(model.isToday).toBe(true);
    expect(model.canGoForward).toBe(false);
    await model.move(1);
    expect(model.day).toBe(today);
    await model.move(-1);
    expect(model.money?.methods).toEqual([]);
    expect(model.canGoForward).toBe(true);
    await model.move(1);
    expect(model.isToday).toBe(true);
    expect(api.askedDays).toEqual([today, "2026-12-23", today].map((day) => `${fx.sanJuan.id}/${day}`));
  });

  test("A late answer about another day changes nothing on screen", async () => {
    const { model, api } = counter([line("p-1", "payment", 5500)]);
    const release = api.hold();
    const first = model.load();
    await vi.waitFor(() => expect(model.day).toBe(today));
    const second = model.move(-1);
    release();
    await Promise.all([first, second]);
    expect(model.day).toBe("2026-12-23");
    expect(model.money?.methods).toEqual([]);
  });

  test("The totals stay when reading them again fails, and a day never read says why", async () => {
    const { model, api } = counter([line("p-1", "payment", 5500)]);
    await model.load();
    api.fail("dayMoney", { kind: "offline" });
    await model.load();
    expect(model.failure).toEqual({ kind: "offline" });
    expect(model.money?.netCents).toBe(5500);
    await model.move(-1);
    expect(model.money).toBeUndefined();
    expect(model.failure).toEqual({ kind: "offline" });
    api.succeed("dayMoney");
    await model.load();
    expect(model.failure).toBeUndefined();
    expect(model.money?.methods).toEqual([]);
  });

  test("A groomer is refused", async () => {
    const { model } = counter([line("p-1", "payment", 5500)], { ...fx.salon, roles: { owner: false, frontDesk: false, groomer: true } });
    await model.load();
    expect(model.failure).toEqual({ kind: "refused", reason: "notAllowed" });
    expect(model.money).toBeUndefined();
  });

  test("The location is the one chosen elsewhere, and another choice is remembered", async () => {
    const other = { ...fx.sanJuan, id: "other-location", name: "Bayamón" };
    const { model, memory, api } = counter([], fx.salon, [fx.sanJuan, other]);
    const key = `chosenLocationId.${fx.salon.businessId}`;
    memory.write(key, other.id);
    await model.load();
    expect(model.location?.id).toBe(other.id);
    await model.choose(fx.sanJuan.id);
    expect(memory.read(key)).toBe(fx.sanJuan.id);
    expect(api.askedDays.at(-1)).toBe(`${fx.sanJuan.id}/${today}`);
  });

  test("The server is asked for the day at the location", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(String(url));
      return new Response(
        JSON.stringify({ locationId: "l-1", serviceDate: today, methods: [{ method: "cash", paymentCents: 5500, tipCents: 0, refundCents: 500, netCents: 5000 }], paymentCents: 5500, tipCents: 0, refundCents: 500, netCents: 5000 }),
        { status: 200 },
      );
    });
    const day = await livePayments.dayMoney(today, "l-1", "b-1");
    vi.unstubAllGlobals();
    expect(asked[0]).toContain("/businesses/b-1/locations/l-1/days/2026-12-24/money");
    expect(day).toEqual({ methods: [{ method: "cash", paymentCents: 5500, tipCents: 0, refundCents: 500, netCents: 5000 }], netCents: 5000 });
  });
});
