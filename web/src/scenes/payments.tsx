"use client";

import { type ReactNode, useEffect } from "react";
import type { Membership } from "@/core/account";
import { PaymentDraft, RefundDraft, someoneElse } from "@/core/paymentsDraft";
import { type MoneyEntry, noMoney, type Release } from "@/core/paymentsMoney";
import type { MoneyTrouble, Part, PartKind, PaymentsStart, Plan, PlannedPart } from "@/core/paymentsModel";
import { balanceOf, ScriptedPayments } from "@/core/paymentsScript";
import { serviceDate } from "@/core/dayWords";
import type { Failure } from "@/core/failure";
import type { StaffMember, VisitDetail } from "@/core/salon";
import * as sample from "./sample";
import { DayMoney } from "@/ui/dayMoney";
import { Router } from "@/ui/router";
import { Shell } from "@/ui/shell";
import { today, visitPath, world } from "./stage";

const frontDesk: Membership = { ...sample.owner, memberId: sample.andres.id, roles: { owner: false, frontDesk: true, groomer: false } };

const entry = (id: string, kind: MoneyEntry["kind"], cents: number, some: Partial<MoneyEntry> = {}): MoneyEntry => ({
  id: `scene-money-${id}`,
  kind,
  cents,
  method: "cash",
  byId: sample.andres.id,
  at: sample.at(10, 46),
  ...some,
});
const deposit = entry("deposit", "deposit", 2000, { method: "ath_movil", reference: "ATH 48210", at: sample.at(16, 40, 6) });
const inFull = entry("payment", "payment", 5500);
const half = entry("half", "payment", 3000);
const tip = entry("tip", "tip", 800, { tipForId: sample.sonia.id });

const marta = { id: "scene-contact-8", name: "Marta Morales", phone: "(787) 555-0136", isPrimary: false, mayPickUp: true };

/** Bella, ready or already gone, with this money on the visit. */
function bella(entries: MoneyEntry[] = [], release?: Release): VisitDetail {
  const base = sample.bellaInFull;
  const balance = balanceOf(5500, entries);
  const done = release !== undefined;
  return {
    ...base,
    contacts: [...base.contacts, marta],
    visit: {
      ...base.visit,
      dueCents: balance.dueCents,
      ...(done ? { status: "completed", statusSince: sample.at(10, 48), steps: [] } : {}),
    },
    events: done
      ? [...base.events, { id: "scene-event-gone", status: "completed", from: "ready", at: sample.at(10, 48), actorId: sample.andres.id }]
      : base.events,
    money: { ...noMoney, entries, balance, release },
  };
}
const pedro: Release = { name: "Pedro Morales" };

function draftOf(detail: VisitDetail, fill: (draft: PaymentDraft) => void = () => {}, handsOver = true, staff: StaffMember[] = sample.staff): PaymentDraft {
  const draft = new PaymentDraft(detail, staff, handsOver);
  fill(draft);
  return draft;
}
const cash = (draft: PaymentDraft) => {
  draft.choice = "cash";
  draft.tip = "8";
  draft.taker = "scene-contact-3";
};

const paid: Part = { kind: "payment", entry: { kind: "payment", cents: 5500, method: "cash" } };
const tipped: Part = { kind: "tip", entry: { kind: "tip", cents: 800, method: "cash", tipForId: sample.sonia.id } };
const handOver: Part = { kind: "handOver", release: { contactId: "scene-contact-3", name: "Pedro Morales" } };
const planned = (part: Part, state: PlannedPart["state"], id = `scene-try-${part.kind}`): PlannedPart => ({ part, state, attempt: { key: id, at: sample.at(10, 48) } });
const stopped = (part: PartKind, saved: Part[] = []): MoneyTrouble => ({ part, cause: { kind: "noAnswer" }, isUnconfirmed: true, saved });

const pickUp = { kind: "pickUp" } as const;
const take = { kind: "takePayment" } as const;

const scene = (detail: VisitDetail, payments: PaymentsStart = {}, as: Membership = sample.owner) => () =>
  today({ as, visit: detail, path: visitPath(detail), visitStart: { detail, payments } });

/** The pet is ready and this press is under way or has stopped. */
const pickup = (entries: MoneyEntry[], fill: (draft: PaymentDraft) => void, start: PaymentsStart = {}) => {
  const detail = bella(entries);
  return scene(detail, { sheet: pickUp, draft: draftOf(detail, fill), ...start });
};

const partSaved: Plan = { job: "pickUp", parts: [planned(paid, "saved", inFull.id), planned(tipped, "saved", tip.id), planned(handOver, "notConfirmed")] };
const noAnswer: Plan = { job: "pickUp", parts: [planned(paid, "notConfirmed"), planned(tipped, "waiting"), planned(handOver, "waiting")] };

const undone = [
  deposit,
  entry("wrong", "payment", 5500, { method: "card", reference: "1111", at: sample.at(10, 40) }),
  entry("undo", "reversal", 5500, { method: "card", answersId: "scene-money-wrong", byId: sample.sonia.id, at: sample.at(10, 44) }),
  entry("right", "payment", 3500, { method: "card", reference: "1111" }),
  tip,
];
const refunded = [inFull, tip, entry("refund", "refund", 1500, { answersId: inFull.id, byId: sample.sonia.id, at: sample.at(10, 49) })];

const longPet = "Princesa Valentina de la Caridad";
const longPerson = "María de los Ángeles Santiago-Betancourt de Rodríguez";
function long(entries: MoneyEntry[], release?: Release): VisitDetail {
  const detail = bella(entries, release);
  return {
    ...detail,
    visit: { ...detail.visit, petName: longPet, customerName: longPerson, dueCents: 123_456, groomer: { id: sample.sonia.id, name: "Sonia Alejandra Rosario Maldonado" } },
    contacts: detail.contacts.map((contact, index) => (index === 0 ? { ...contact, name: longPerson } : contact)),
    acceptedTotalCents: 246_912,
    money: { ...detail.money!, balance: { ...detail.money!.balance, chargeCents: 246_912, dueCents: 123_456 } },
  };
}
const longPaid = entry("long", "payment", 123_456, { method: "bank_transfer", reference: "Transferencia Banco Popular, cuenta terminada en 0042, enviada por su hermana" });

// The money of a day, spread over two visits.
const busyMoney: VisitDetail[] = [
  bella([entry("drawer-1", "payment", 5500), entry("drawer-2", "tip", 800), entry("drawer-3", "refund", 1500, { answersId: "scene-money-drawer-1" }), deposit], pedro),
  withMoney("scene-money-visit", [
    entry("ath", "payment", 6500, { method: "ath_movil" }),
    entry("ath-deposit", "deposit", 2000, { method: "ath_movil" }),
    entry("card", "payment", 4000, { method: "card" }),
    entry("card-tip", "tip", 600, { method: "card" }),
    entry("wrong-way", "payment", 4000, { method: "check" }),
    entry("wrong-way-undone", "reversal", 4000, { method: "check", answersId: "scene-money-wrong-way" }),
    entry("yesterday", "refund", 3500, { at: sample.at(11, 5, 1) }),
    entry("yesterday-tip", "tip", 500, { at: sample.at(11, 5, 1) }),
  ]),
];
const longMoney = (["cash", "ath_movil", "card", "bank_transfer", "check", "other"] as const).flatMap((method, index) => [
  entry(`${method}-paid`, "payment", 1_234_567 + index, { method }),
  entry(`${method}-tip`, "tip", 123_456, { method }),
  entry(`${method}-refund`, "refund", 23_456, { method }),
]);

function withMoney(id: string, entries: MoneyEntry[]): VisitDetail {
  const detail = bella(entries);
  return { ...detail, visit: { ...detail.visit, id } };
}

interface MoneyScene {
  visits?: VisitDetail[];
  daysAgo?: number;
  first?: Failure | "waiting";
  /** The totals are on screen and reading them again fails. */
  stale?: Failure;
  twoLocations?: boolean;
}

/** The day's money page, read from the visits of the made-up salon. */
function dayMoney({ visits = busyMoney, daysAgo = 0, first, stale, twoLocations = false }: MoneyScene = {}): ReactNode {
  const made = world(sample.person({ name: "Sonia Rosario", email: "sonia@patitas.example", salons: [sample.owner] }), undefined, sample.busyDay, visits);
  if (twoLocations) made.salon.setSalon({ locations: [sample.location, sample.secondLocation], staff: sample.staff });
  const payments = made.session.desk.payments as ScriptedPayments;
  if (first === "waiting") payments.hold();
  else if (first) made.salon.fail("locations", first);
  const router = new Router("/more/money");
  const day = daysAgo > 0 ? serviceDate(sample.at(12, 0, daysAgo), sample.location.timeZone) : undefined;
  return (
    <Shell session={made.session} salon={sample.owner} router={router} memory={made.memory}>
      <DayMoney session={made.session} salon={sample.owner} router={router} memory={made.memory} start={{ now: sample.now, day }} />
      {stale ? <FailsLater payments={payments} failure={stale} /> : null}
    </Shell>
  );
}

/** Loses the connection once the totals were seen, and has the page read them again, as coming back to it does. */
function FailsLater({ payments, failure }: { payments: ScriptedPayments; failure: Failure }) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      payments.fail("dayMoney", failure);
      window.dispatchEvent(new Event("online"));
    }, 100);
    return () => window.clearTimeout(timer);
  }, [payments, failure]);
  return null;
}

/** Pictures of money at pickup and handing a pet over. List each name in scripts/scenes/payments.txt too. */
export const paymentsScenes: Record<string, () => ReactNode> = {
  paymentsReady: scene(bella([deposit])),
  paymentsPickup: pickup([], () => {}),
  paymentsPickupMissing: pickup([], (draft) => (draft.asks = 1)),
  paymentsPickupFilled: pickup([deposit], cash),
  paymentsPickupOwes: pickup([], (draft) => {
    cash(draft);
    draft.amount = "30.00";
    draft.tip = "";
  }),
  paymentsPickupTooMuch: pickup([], (draft) => {
    cash(draft);
    draft.amount = "60.00";
  }),
  paymentsPickupLater: pickup([], (draft) => {
    draft.choice = "later";
    draft.taker = "scene-contact-3";
  }),
  paymentsPickupSomeoneElse: pickup([inFull], (draft) => {
    draft.taker = someoneElse;
    draft.takerName = "Carla Nieves";
  }),
  paymentsPickupCardNumber: pickup([], (draft) => {
    draft.choice = "card";
    draft.reference = "4111 1111 1111 1111";
  }),
  paymentsPickupSplit: pickup([half], () => {}, { done: { parts: [{ kind: "payment", entry: half }], entryIds: [half.id], dueCents: 2500 } }),
  paymentsPickupSaving: pickup([], cash, { working: "payment" }),
  paymentsPickupOffline: pickup([], cash, { trouble: { part: "payment", cause: { kind: "offline" }, isUnconfirmed: false, saved: [] } }),
  paymentsPickupRefused: pickup([], cash, { trouble: { part: "payment", cause: { kind: "refused", reason: "salonSuspended" }, isUnconfirmed: false, saved: [] } }),
  paymentsPickupChanged: pickup([half], (draft) => (draft.tip = "8"), { trouble: { part: "payment", cause: { kind: "paymentsChanged" }, isUnconfirmed: false, saved: [] } }),
  paymentsPickupAth: pickup([], (draft) => {
    draft.choice = "ath_movil";
    draft.taker = "scene-contact-3";
  }),
  paymentsPickupOtherWays: pickup([], (draft) => (draft.hasOtherWaysOpen = true)),
  /** The client owes for two earlier visits. */
  paymentsPickupEarlier: pickup([deposit], cash, {
    earlier: [
      { id: "scene-old-1", serviceDate: "2026-10-02", petName: "Bella", dueCents: 2000 },
      { id: "scene-old-2", serviceDate: "2026-11-14", petName: "Bella", dueCents: 3500 },
    ],
  }),
  /** The app closed after the payment was saved. Only the pet is left to hand over. */
  paymentsPickupInterrupted: scene(bella([inFull, tip]), {
    stuck: { ...partSaved, parts: partSaved.parts.map((one) => (one.state === "notConfirmed" ? { ...one, state: "waiting" } : one)) },
    trouble: { part: "handOver", cause: { kind: "interrupted" }, isUnconfirmed: false, saved: [paid, tipped] },
  }),
  paymentsPickupNotThere: pickup([], cash, {
    stuck: { ...noAnswer, parts: noAnswer.parts.map((one) => ({ ...one, state: "waiting" })) },
    trouble: { part: "payment", cause: { kind: "notThere" }, isUnconfirmed: false, saved: [] },
  }),
  paymentsPickupNotConfirmed: pickup([], cash, { stuck: noAnswer, trouble: stopped("payment") }),
  paymentsPickupPartSaved: pickup([inFull, tip], cash, { stuck: partSaved, trouble: stopped("handOver", [paid, tipped]) }),
  paymentsPickupRetrying: pickup([inFull, tip], cash, { stuck: partSaved, working: "handOver" }),
  paymentsPickupDone: scene(bella([inFull, tip], pedro), { done: { parts: [paid, tipped, handOver], entryIds: [inFull.id, tip.id], dueCents: 0 } }),
  paymentsPickupOvertaken: scene(bella([inFull], pedro), {
    trouble: { part: "handOver", cause: { kind: "moved", conflict: { status: "completed", byName: "Andrés Colón", at: sample.at(10, 48) } }, isUnconfirmed: false, saved: [paid] },
  }),
  paymentsOwesAfter: scene(bella([half], pedro), {}, frontDesk),
  paymentsTake: (() => {
    const detail = bella([half], pedro);
    return scene(detail, { sheet: take, draft: draftOf(detail, (draft) => (draft.choice = "ath_movil"), false) });
  })(),
  paymentsTakeSaving: (() => {
    const detail = bella([half], pedro);
    return scene(detail, { sheet: take, draft: draftOf(detail, (draft) => (draft.choice = "ath_movil"), false), working: "payment" });
  })(),
  paymentsTakeDone: scene(bella([half, entry("rest", "payment", 2500, { method: "ath_movil" })], pedro), {
    done: { parts: [{ kind: "payment", entry: { kind: "payment", cents: 2500, method: "ath_movil" } }], entryIds: ["scene-money-rest"], dueCents: 0 },
  }),
  paymentsAddTip: (() => {
    const detail = bella([inFull], pedro);
    return scene(detail, { sheet: take, draft: draftOf(detail, (draft) => (draft.tip = "8"), false) });
  })(),
  paymentsUndone: scene(bella(undone, { name: "Carla Nieves", authorizedBy: "Pedro Morales" })),
  paymentsEntry: scene(bella([inFull, tip], pedro), { sheet: { kind: "entry", entryId: inFull.id } }),
  paymentsEntryRefunded: scene(bella(refunded, pedro), { sheet: { kind: "entry", entryId: inFull.id } }),
  paymentsUndoSaving: scene(bella([inFull, tip], pedro), { sheet: { kind: "entry", entryId: inFull.id }, working: "undo" }),
  paymentsUndoDone: scene(bella(undone.slice(0, 3)), {
    done: { parts: [{ kind: "undo", entry: { kind: "reversal", cents: 5500, method: "card" } }], entryIds: ["scene-money-undo"], dueCents: 3500 },
  }),
  paymentsRefund: (() => {
    const detail = bella([inFull, tip], pedro);
    const refund = new RefundDraft(inFull, 5500);
    refund.amount = "15.00";
    return scene(detail, { sheet: { kind: "refund", entryId: inFull.id }, refund });
  })(),
  paymentsRefundSaving: (() => {
    const detail = bella([inFull, tip], pedro);
    return scene(detail, { sheet: { kind: "refund", entryId: inFull.id }, refund: new RefundDraft(inFull, 5500), working: "refund" });
  })(),
  paymentsRefundDone: scene(bella(refunded, pedro), {
    done: { parts: [{ kind: "refund", entry: { kind: "refund", cents: 1500, method: "cash", answersId: inFull.id } }], entryIds: ["scene-money-refund"], dueCents: 0 },
  }),
  moneyDay: () => dayMoney(),
  moneyDayRefunds: () => dayMoney({ daysAgo: 1 }),
  moneyDayEmpty: () => dayMoney({ visits: [] }),
  moneyDayEmptyBefore: () => dayMoney({ daysAgo: 3 }),
  moneyDayWaiting: () => dayMoney({ first: "waiting" }),
  moneyDayOffline: () => dayMoney({ first: { kind: "offline" } }),
  moneyDayStale: () => dayMoney({ stale: { kind: "noAnswer" } }),
  moneyDayLong: () => dayMoney({ visits: [withMoney("scene-money-long", longMoney)], twoLocations: true }),
  paymentsLongNames: scene(long([longPaid], { name: longPerson, authorizedBy: "Sonia Alejandra Rosario Maldonado" })),
  paymentsLongNamesPickup: (() => {
    const detail = long([longPaid]);
    return scene(detail, {
      sheet: pickUp,
      draft: draftOf(detail, (draft) => {
        draft.choice = "bank_transfer";
        draft.amount = "1,000.00";
        draft.tip = "234.56";
        draft.taker = "scene-contact-3";
      }),
    });
  })(),
};
