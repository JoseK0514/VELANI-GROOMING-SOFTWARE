import type { NewEntry, NewRelease } from "./payments";
import { amountText, centsFrom, looksLikeCard, type MoneyEntry, noMoney, otherMethods, type PaymentMethod, standing } from "./paymentsMoney";
import type { StaffMember, VisitDetail } from "./salon";

/** What a person answers to "How they paid". A pet can also go home with the money still owed. */
export type PayChoice = PaymentMethod | "later";

/** Stands for anyone the household did not list for pickup. */
export const someoneElse = "someone-else";

export type AmountProblem = "notAnAmount" | "nothing" | "moreThanOwed";

/** The first thing still missing before anything can be saved. */
export type Need = "method" | "amount" | "reference" | "tip" | "tipFor" | "tipMethod" | "taker" | "takerName" | "authorizedBy";

/**
 * The pickup screen while staff fill it in: what is owed, how it was paid,
 * the tip and who takes the pet. The same draft takes a payment on a visit
 * that was already picked up, without the part about who takes the pet.
 */
export class PaymentDraft {
  choice: PayChoice | undefined;
  amount: string;
  reference = "";
  tip = "";
  tipFor: string | undefined;
  /** How the tip was paid, when it was not paid the way the rest was. */
  tipMethod: PaymentMethod | undefined;
  /** The id of a listed contact, or `someoneElse`. */
  taker: string | undefined;
  takerName = "";
  authorizedBy = "";
  /** How many times staff pressed the button with something missing. Nothing is asked for before the first. */
  asks = 0;
  /** Staff opened the ways to pay that few clients use. */
  hasOtherWaysOpen = false;

  readonly petName: string;
  readonly chargeCents: number;
  readonly dueCents: number;
  /** What the amount owed is made of, as it stood when the screen opened. A refund is in it only when that money is owed again. */
  readonly counted: MoneyEntry[];
  readonly takers: { id: string; name: string }[];

  constructor(
    detail: VisitDetail,
    readonly staff: StaffMember[],
    readonly handsOver: boolean,
  ) {
    const money = detail.money ?? noMoney;
    this.petName = detail.visit.petName;
    this.dueCents = detail.visit.dueCents;
    this.chargeCents = detail.money?.balance.chargeCents ?? detail.acceptedTotalCents ?? this.dueCents;
    const owesRefund = this.dueCents > Math.max(0, this.chargeCents - money.balance.paidCents);
    this.counted = standing(money.entries).filter((entry) => entry.kind !== "tip" && (entry.kind !== "refund" || owesRefund));
    this.amount = amountText(this.dueCents);
    this.takers = detail.contacts.filter((contact) => contact.mayPickUp).map((contact) => ({ id: contact.id, name: contact.name }));
    if (this.takers.length === 0) this.taker = someoneElse;
    // A tip goes to the pet's groomer. Someone who left the salon can no longer receive one.
    const groomer = detail.visit.groomer?.id;
    this.tipFor = groomer !== undefined && (staff.length === 0 || staff.some((member) => member.id === groomer)) ? groomer : undefined;
  }

  /** The same answers over a visit that was read again. What was typed about money starts over from what is owed now. */
  over(detail: VisitDetail): PaymentDraft {
    const next = new PaymentDraft(detail, this.staff, this.handsOver);
    next.tip = this.tip;
    next.tipFor = this.tipFor;
    next.tipMethod = this.tipMethod;
    next.taker = this.taker ?? next.taker;
    next.takerName = this.takerName;
    next.authorizedBy = this.authorizedBy;
    return next;
  }

  /** True once staff said the client pays something now. */
  get paysNow(): boolean {
    return this.dueCents > 0 && this.choice !== undefined && this.choice !== "later";
  }

  get amountCents(): number {
    return this.paysNow ? (centsFrom(this.amount) ?? 0) : 0;
  }

  get amountProblem(): AmountProblem | undefined {
    if (!this.paysNow) return undefined;
    const cents = centsFrom(this.amount);
    if (cents === undefined) return "notAnAmount";
    if (cents === 0) return "nothing";
    return cents > this.dueCents ? "moreThanOwed" : undefined;
  }

  get hasCardNumber(): boolean {
    return this.asksReference && looksLikeCard(this.reference);
  }

  /** The ways few clients use show once they are asked for, or when one of them is chosen. */
  get showsOtherWays(): boolean {
    return this.hasOtherWaysOpen || otherMethods.some((method) => method === this.choice);
  }

  /** Cash has no reference to write down. */
  get asksReference(): boolean {
    return this.paysNow && this.choice !== "cash";
  }

  get tipCents(): number {
    return centsFrom(this.tip) ?? 0;
  }

  get isTipWrong(): boolean {
    return centsFrom(this.tip) === undefined;
  }

  /** A tip is paid the way the rest was, until staff say otherwise. */
  get tipPaidWith(): PaymentMethod | undefined {
    return this.tipMethod ?? (this.paysNow ? (this.choice as PaymentMethod) : undefined);
  }

  /** What the client still owes once this payment is saved. */
  get leftCents(): number {
    return Math.max(0, this.dueCents - this.amountCents);
  }

  get collectCents(): number {
    return this.amountCents + this.tipCents;
  }

  private get moneyNeed(): Need | undefined {
    if (this.dueCents > 0 && this.choice === undefined) return "method";
    if (this.amountProblem) return "amount";
    if (this.hasCardNumber) return "reference";
    return undefined;
  }

  get need(): Need | undefined {
    const money = this.moneyNeed;
    if (money) return money;
    if (this.isTipWrong) return "tip";
    if (this.tipCents > 0) {
      if (!this.tipFor) return "tipFor";
      if (!this.tipPaidWith) return "tipMethod";
    }
    if (!this.handsOver) return this.collectCents > 0 ? undefined : "tip";
    if (this.taker === undefined) return "taker";
    if (this.taker === someoneElse) {
      if (this.takerName.trim() === "") return "takerName";
      if (this.authorizedBy.trim() === "") return "authorizedBy";
    }
    return undefined;
  }

  /** What the screen asks for, beside the field it is about. */
  get missing(): Need | undefined {
    return this.asks > 0 ? this.need : undefined;
  }

  /** Part of what is owed can be saved first, and the rest paid another way. */
  get canAddAnother(): boolean {
    return this.handsOver && this.paysNow && this.moneyNeed === undefined && this.leftCents > 0;
  }

  get payment(): NewEntry | undefined {
    if (!this.paysNow || this.amountProblem) return undefined;
    const reference = this.asksReference ? this.reference.trim() : "";
    return { kind: "payment", cents: this.amountCents, method: this.choice as PaymentMethod, ...(reference ? { reference } : {}) };
  }

  get tipEntry(): NewEntry | undefined {
    const method = this.tipPaidWith;
    if (this.tipCents === 0 || !method || !this.tipFor) return undefined;
    return { kind: "tip", cents: this.tipCents, method, tipForId: this.tipFor };
  }

  get release(): NewRelease | undefined {
    if (!this.handsOver) return undefined;
    if (this.taker === someoneElse) return { name: this.takerName.trim(), authorizedBy: this.authorizedBy.trim() };
    const contact = this.takers.find((one) => one.id === this.taker);
    return contact ? { contactId: contact.id, name: contact.name } : undefined;
  }
}

/** A refund while the owner writes it. It returns money from one entry. */
export class RefundDraft {
  amount: string;
  method: PaymentMethod;
  /** How many times the button was pressed with an amount that cannot be returned. */
  asks = 0;

  constructor(
    readonly entry: MoneyEntry,
    readonly mostCents: number,
    startCents = mostCents,
  ) {
    this.amount = amountText(startCents);
    this.method = entry.method;
  }

  get cents(): number {
    return centsFrom(this.amount) ?? 0;
  }

  get problem(): AmountProblem | undefined {
    const cents = centsFrom(this.amount);
    if (cents === undefined) return "notAnAmount";
    if (cents === 0) return "nothing";
    return cents > this.mostCents ? "moreThanOwed" : undefined;
  }

  get refund(): NewEntry {
    return { kind: "refund", cents: this.cents, method: this.method, answersId: this.entry.id };
  }
}
