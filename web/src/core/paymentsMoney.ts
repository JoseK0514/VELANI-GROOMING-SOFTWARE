import type { components } from "@/api/schema";

/** Money recorded on a visit. The app writes down what was paid. It never charges anyone. */

type Schemas = components["schemas"];

export type PaymentKind = Schemas["PaymentKind"];
export type PaymentMethod = Schemas["PaymentMethod"];
/** The ways most clients pay here, shown first and large. */
export const mainMethods: readonly PaymentMethod[] = ["ath_movil", "cash", "card"];
export const otherMethods: readonly PaymentMethod[] = ["bank_transfer", "check", "other"];
export const paymentMethods: readonly PaymentMethod[] = ["cash", "ath_movil", "card", "bank_transfer", "check", "other"];

/** One line of money on a visit. Lines are added and never changed. */
export interface MoneyEntry {
  id: string;
  kind: PaymentKind;
  cents: number;
  method: PaymentMethod;
  reference?: string;
  /** For a tip: the staff member it belongs to. */
  tipForId?: string;
  /** For a refund or a reversal: the entry it answers. */
  answersId?: string;
  byId: string;
  at: Date;
}

/** The totals as the server works them out. */
export interface Balance {
  chargeCents: number;
  paidCents: number;
  tipCents: number;
  refundedCents: number;
  dueCents: number;
}

/** Who took the pet. */
export interface Release {
  name: string;
  /** Set when the household's list did not already allow this person. */
  authorizedBy?: string;
}

export interface VisitMoney {
  /** Oldest first, undone ones included. */
  entries: MoneyEntry[];
  balance: Balance;
  release?: Release;
}

/** Money received in one way on one day. The net is payments and tips less refunds, so it can be below zero. */
export interface DayMethod {
  method: PaymentMethod;
  paymentCents: number;
  tipCents: number;
  refundCents: number;
  netCents: number;
}

/** What a location received on one day, by the way it was paid. */
export interface DayMoney {
  /** Only the ways of paying that were used. */
  methods: DayMethod[];
  netCents: number;
}

export function dayMoneyFrom(day: Schemas["DayMoney"]): DayMoney {
  return {
    methods: day.methods.map(({ method, paymentCents, tipCents, refundCents, netCents }) => ({ method, paymentCents, tipCents, refundCents, netCents })),
    netCents: day.netCents,
  };
}

/** Cash first, because the drawer is what a person counts. */
export const inCountingOrder = (methods: DayMethod[]): DayMethod[] => [...methods].sort((one, other) => paymentMethods.indexOf(one.method) - paymentMethods.indexOf(other.method));

export const noMoney: VisitMoney = {
  entries: [],
  balance: { chargeCents: 0, paidCents: 0, tipCents: 0, refundedCents: 0, dueCents: 0 },
};

export function entryFrom(payment: Schemas["Payment"]): MoneyEntry {
  return {
    id: payment.id,
    kind: payment.kind,
    cents: payment.amountCents,
    method: payment.method,
    reference: payment.reference ?? undefined,
    tipForId: payment.tipForId ?? undefined,
    answersId: payment.answersId ?? undefined,
    byId: payment.recordedBy,
    at: new Date(payment.receivedAt),
  };
}

export function balanceFrom(balance: Schemas["Balance"]): Balance {
  return {
    chargeCents: balance.chargeCents,
    paidCents: balance.paidCents,
    tipCents: balance.tipCents,
    refundedCents: balance.refundedCents,
    dueCents: balance.dueCents,
  };
}

export function moneyFrom(appointment: Schemas["Appointment"]): VisitMoney {
  return {
    entries: appointment.payments.map(entryFrom),
    balance: balanceFrom(appointment.balance),
    release: appointment.release
      ? { name: appointment.release.releasedToName, authorizedBy: appointment.release.releaseAuthorizedBy ?? undefined }
      : undefined,
  };
}

/** The entry that undid this one, when there is one. */
export function undoOf(entry: MoneyEntry, entries: MoneyEntry[]): MoneyEntry | undefined {
  return entries.find((other) => other.kind === "reversal" && other.answersId === entry.id);
}

/** What the visit lists: every entry but the reversals, which show on the entry they undid. */
export const listed = (entries: MoneyEntry[]): MoneyEntry[] => entries.filter((entry) => entry.kind !== "reversal");

/** The entries that count. */
export const standing = (entries: MoneyEntry[]): MoneyEntry[] => listed(entries).filter((entry) => !undoOf(entry, entries));

/** What the client paid beyond a price that went down, and has not got back. */
export const overpaidCents = ({ balance }: VisitMoney): number => Math.max(0, balance.paidCents - balance.refundedCents - balance.chargeCents);

/** How much of a payment or a deposit can still go back to the client. */
export function refundable(entry: MoneyEntry, money: VisitMoney): number {
  if ((entry.kind !== "payment" && entry.kind !== "deposit") || undoOf(entry, money.entries)) return 0;
  const returned = standing(money.entries)
    .filter((other) => other.kind === "refund" && other.answersId === entry.id)
    .reduce((sum, other) => sum + other.cents, 0);
  return Math.max(0, Math.min(entry.cents - returned, money.balance.paidCents - money.balance.refundedCents));
}

/** Whether this person can undo an entry now. Money that was given back must be undone first, refund before payment. */
export function undoRule(entry: MoneyEntry, money: VisitMoney, isOwner: boolean): "yes" | "no" | "refundFirst" {
  if (entry.kind === "reversal" || undoOf(entry, money.entries)) return "no";
  if (entry.kind === "refund") return isOwner ? "yes" : "no";
  if (entry.kind === "tip") return "yes";
  const named = standing(money.entries).some((other) => other.kind === "refund" && other.answersId === entry.id);
  return named || money.balance.paidCents - entry.cents < money.balance.refundedCents ? "refundFirst" : "yes";
}

/**
 * The cents a person typed. Nothing typed is nothing, and text that is not an
 * amount is undefined. A comma is read the way people write it: "1,250" is
 * thousands and "12,50" is cents.
 */
export function centsFrom(text: string): number | undefined {
  let plain = text.replace(/[\s$]/g, "");
  if (plain === "") return 0;
  if (/^\d+,\d{1,2}$/.test(plain)) plain = plain.replace(",", ".");
  else if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(plain)) plain = plain.replaceAll(",", "");
  const parts = /^(\d{0,7})(?:\.(\d{0,2}))?$/.exec(plain);
  if (!parts || plain === ".") return undefined;
  return Number(parts[1] || "0") * 100 + Number((parts[2] ?? "").padEnd(2, "0"));
}

/** "55.00", ready to be typed over. */
export const amountText = (cents: number): string => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/**
 * Card numbers are never kept. A card has 13 digits or more, so that many in
 * a row, with spaces, dots or dashes between them or not, is refused.
 */
export const looksLikeCard = (text: string): boolean => /(?:\d[\s.\-\u2010-\u2015]*){13}/.test(text);
