import { amountText, centsFrom } from "./paymentsMoney";
import {
  type AcceptanceMethod,
  type AcceptedPrice,
  type BookedService,
  nameIn,
  type PriceLine,
  type Surcharge,
  type VisitDetail,
} from "./salon";
import type { Language } from "./words";

export interface ServiceLine {
  service: BookedService;
  cents: number;
}

/** Someone who can say yes to the price. */
export interface Accepter {
  /** The contact's id. Missing for the client's name when the household lists no contact. */
  contactId?: string;
  name: string;
}

export type DiscountWay = "dollars" | "percent";

/** What an owner takes off, as typed. */
export interface Discount {
  way: DiscountWay;
  amount: string;
  /** Stays with the price in the visit's history. */
  reason: string;
}

/** Why a discount cannot be saved as it is typed. */
export type DiscountProblem = "notANumber" | "nothing" | "tooMuch" | "notLower" | "noReason";

/** Why a price typed for a service cannot be used. */
export type AmountTypedProblem = "notANumber" | "outsideQuote";

/** The first thing still missing before the price can be sent. */
export type PriceNeed = "amount" | "discount" | "person" | "method";

/** A draft as this device keeps it while the person does something else. */
export interface KeptPrice {
  /** What the draft was made over. A visit that changed since starts a new one. */
  base: string;
  services: ServiceLine[];
  /** The extra charges chosen, with their names and prices, so the total stands before the list is read again. */
  extras: Surcharge[];
  discount?: Discount;
  acceptedBy?: Accepter;
  method?: AcceptanceMethod;
}

/** Where the salon's own lists come from, when someone else reads them. Undefined until they are read. */
export interface PriceSources {
  surcharges?: () => Surcharge[] | undefined;
  /** What this pet can have now, at the salon's price for it. */
  offers?: () => BookedService[] | undefined;
}

/**
 * The price while staff and the client agree on it at the counter.
 *
 * It starts from what was booked, or from what the client accepted before when
 * the price is agreed again. Services can be added and left out until the pet
 * is ready. A service quoted as a range can move inside that range and no
 * further, and an extra charge costs what the salon's price list says. What the
 * client accepted before stands when the list changes. Only an owner takes
 * something off.
 *
 * Who accepts and how is chosen each time. A household with one person has
 * nobody else to choose, so that person is suggested. How they accepted never is.
 *
 * Once the pet is ready the work is done, so the lines stay as they were
 * accepted and the price can only go down.
 */
export class PriceDraft {
  /** How far one press moves a price that was quoted as a range. */
  static readonly step = 500;

  services: ServiceLine[];
  readonly people: Accepter[];
  acceptedBy: Accepter | undefined;
  method: AcceptanceMethod | undefined;
  discount: Discount | undefined;
  /** How many times the button was pressed with something missing. Nothing is asked for before the first. */
  asks = 0;
  /** True while the services are being picked from the salon's list. */
  isChoosing = false;
  /** True once the pet is ready. */
  readonly onlyLowers: boolean;
  /** What the client accepted before. */
  readonly beforeCents: number | undefined;

  private listed: Surcharge[] | undefined;
  /** The extra charges the client accepted before. */
  private readonly agreed: Surcharge[] = [];
  /** Extras chosen before the draft was put away, until the list is read again. */
  private remembered: Surcharge[] = [];
  private readonly chosen = new Set<string>();
  /** The services on the visit, at the price each had when this opened. */
  private readonly booked: readonly ServiceLine[];
  /** What the client already paid and did not get back. */
  private readonly keptCents: number;
  /** What was typed for a service, as typed. */
  private readonly typed = new Map<string, string>();
  private readonly base: string;

  constructor(
    detail: VisitDetail,
    private readonly sources: PriceSources = {},
    kept?: KeptPrice,
  ) {
    const before = detail.acceptedLines ?? [];
    this.booked = detail.services.map((service) => ({
      service,
      cents: before.find((line) => line.kind === "service" && line.id === service.id)?.cents ?? service.fromCents,
    }));
    this.services = this.booked.map((line) => ({ ...line }));
    this.onlyLowers = detail.visit.status === "ready";
    this.beforeCents = detail.acceptedTotalCents;
    const balance = detail.money?.balance;
    this.keptCents = balance ? balance.paidCents - balance.refundedCents : 0;
    for (const line of before) {
      if (line.kind === "surcharge") {
        this.chosen.add(line.id);
        this.agreed.push({ id: line.id, name: { en: line.reason, es: line.reason }, amountCents: line.cents });
      } else if (line.kind === "discount") {
        this.discount = { way: "dollars", amount: amountText(-line.cents), reason: line.reason };
      }
    }
    if (this.onlyLowers) this.discount ??= { way: "dollars", amount: "", reason: "" };
    const contacts = detail.contacts.map((contact) => ({ contactId: contact.id, name: contact.name }));
    this.people = contacts.length > 0 ? contacts : [{ name: detail.visit.customerName }];
    if (this.people.length === 1) this.acceptedBy = this.people[0];
    this.base = JSON.stringify([this.onlyLowers, this.beforeCents, this.booked.map(({ service, cents }) => [service.id, service.fromCents, service.toCents, cents])]);
    if (kept?.base === this.base) this.restore(kept);
  }

  // ── Kept while the person does something else ──────────────────────────────

  /** What this device keeps of the draft. */
  get kept(): KeptPrice {
    return {
      base: this.base,
      services: this.services,
      extras: this.surcharges.filter((one) => this.includes(one)),
      discount: this.discount,
      acceptedBy: this.acceptedBy,
      method: this.method,
    };
  }

  private restore(kept: KeptPrice): void {
    this.services = kept.services.map((line) => ({ ...line }));
    this.chosen.clear();
    for (const extra of kept.extras) this.chosen.add(extra.id);
    this.remembered = kept.extras;
    this.discount = kept.discount && { ...kept.discount };
    // Someone may have left the household since.
    this.acceptedBy = this.people.find((person) => person.contactId === kept.acceptedBy?.contactId && person.name === kept.acceptedBy?.name) ?? this.acceptedBy;
    this.method = kept.method;
  }

  // ── Services ──────────────────────────────────────────────────────────────

  /** Every service this pet can have, in the salon's order. One on the visit keeps the quote it was booked at. */
  get offers(): BookedService[] | undefined {
    const offered = this.sources.offers?.();
    if (!offered) return undefined;
    const gone = this.booked.filter((line) => !offered.some((offer) => offer.id === line.service.id));
    return [...gone.map((line) => line.service), ...offered.map((offer) => this.onVisit(offer.id)?.service ?? offer)];
  }

  has(id: string): boolean {
    return this.line(id) !== undefined;
  }

  /** Adds a service or leaves it out. The last one stays: a visit is for something. */
  toggleService(id: string): void {
    const offers = this.offers;
    if (!offers) return;
    if (this.has(id)) {
      this.typed.delete(id);
      if (this.services.length > 1) this.services = this.services.filter((line) => line.service.id !== id);
      return;
    }
    const offer = offers.find((one) => one.id === id);
    if (!offer) return;
    const added = { service: offer, cents: this.onVisit(id)?.cents ?? offer.fromCents };
    const place = (line: ServiceLine) => offers.findIndex((one) => one.id === line.service.id);
    this.services = [...this.services, added].sort((one, other) => place(one) - place(other));
  }

  /**
   * Taking away from what was agreed is the owner's call. Main services may
   * change for others that cost as much together, and anyone may leave out an
   * add-on. Everything else stays for as much or more.
   */
  get needsOwner(): boolean {
    const mains = (lines: readonly ServiceLine[]) =>
      lines.filter((line) => !line.service.isAddOn).reduce((sum, line) => sum + line.cents, 0);
    return (
      mains(this.services) < mains(this.booked) ||
      this.booked.some((line) => (this.line(line.service.id)?.cents ?? line.cents) < line.cents) ||
      this.agreed.some((extra) => !this.chosen.has(extra.id))
    );
  }

  /** A service with one price has nothing to adjust. */
  static isRange(line: ServiceLine): boolean {
    return line.service.toCents > line.service.fromCents;
  }

  canRaise(id: string): boolean {
    const line = this.line(id);
    return line !== undefined && line.cents < line.service.toCents;
  }

  canLower(id: string): boolean {
    const line = this.line(id);
    return line !== undefined && line.cents > line.service.fromCents;
  }

  /** What the field of a service shows: what was typed, or the price it stands at. */
  typedText(id: string): string {
    return this.typed.get(id) ?? amountText(this.line(id)?.cents ?? 0);
  }

  /** The exact price of a service. One outside its quote stays on the field and changes nothing. */
  type(id: string, text: string): void {
    const line = this.line(id);
    if (!line) return;
    this.typed.set(id, text);
    const cents = centsFrom(text);
    if (cents !== undefined && cents >= line.service.fromCents && cents <= line.service.toCents) line.cents = cents;
  }

  amountProblem(id: string): AmountTypedProblem | undefined {
    const line = this.line(id);
    const text = this.typed.get(id);
    if (!line || text === undefined) return undefined;
    const cents = centsFrom(text);
    if (cents === undefined) return "notANumber";
    return cents < line.service.fromCents || cents > line.service.toCents ? "outsideQuote" : undefined;
  }

  raise(id: string): void {
    this.move(id, PriceDraft.step);
  }

  lower(id: string): void {
    this.move(id, -PriceDraft.step);
  }

  // ── Extra charges ─────────────────────────────────────────────────────────

  /**
   * The extra charges on the salon's price list. Those accepted before stay at their price,
   * also when the salon stopped using one. Once the pet is ready they are the only ones.
   */
  get surcharges(): Surcharge[] {
    const list = this.sources.surcharges?.() ?? this.listed ?? this.remembered.filter((one) => !this.agreed.some((other) => other.id === one.id));
    const agreedOn = (id: string) => this.agreed.find((one) => one.id === id);
    if (this.onlyLowers) return this.agreed.map((one) => ({ ...one, name: list.find((other) => other.id === one.id)?.name ?? one.name }));
    return [
      ...list.map((one) => ({ ...one, amountCents: agreedOn(one.id)?.amountCents ?? one.amountCents })),
      ...this.agreed.filter((one) => !list.some((other) => other.id === one.id)),
    ];
  }
  set surcharges(list: Surcharge[]) {
    this.listed = list;
  }

  includes(surcharge: Surcharge): boolean {
    return this.chosen.has(surcharge.id);
  }

  toggle(surcharge: Surcharge): void {
    if (!this.chosen.delete(surcharge.id)) this.chosen.add(surcharge.id);
  }

  // ── The total ─────────────────────────────────────────────────────────────

  private get servicesCents(): number {
    return this.services.reduce((sum, line) => sum + line.cents, 0);
  }

  /** The price before anything is taken off. */
  get subtotalCents(): number {
    return this.surcharges.filter((one) => this.includes(one)).reduce((sum, extra) => sum + extra.amountCents, this.servicesCents);
  }

  /** What the discount takes off, in cents. One that is more than the price takes nothing off until it is corrected. */
  get discountCents(): number {
    return this.typedCents > this.subtotalCents ? 0 : this.typedCents;
  }

  /** The discount as typed, in cents. A percent is of the services and the extra charges together. */
  private get typedCents(): number {
    const typed = this.discount && centsFrom(this.discount.amount);
    if (!this.discount || typed === undefined) return 0;
    // "12.5" percent is read the way "12.50" dollars is, as hundredths.
    return this.discount.way === "dollars" ? typed : Math.round((this.subtotalCents * typed) / 10_000);
  }

  get discountProblem(): DiscountProblem | undefined {
    if (!this.discount) return undefined;
    const typed = centsFrom(this.discount.amount);
    if (typed === undefined) return "notANumber";
    if (this.typedCents === 0) return "nothing";
    if (this.typedCents > this.subtotalCents) return "tooMuch";
    if (this.onlyLowers && this.beforeCents !== undefined && this.totalCents >= this.beforeCents) return "notLower";
    return this.discount.reason.trim() === "" ? "noReason" : undefined;
  }

  get totalCents(): number {
    return this.subtotalCents - this.discountCents;
  }

  /** What the client gets back when they already paid more than this. */
  get giveBackCents(): number {
    return Math.max(0, this.keptCents - this.totalCents);
  }

  /** What stands between this draft and the button, the first thing first. */
  get need(): PriceNeed | undefined {
    if (this.services.some((line) => this.amountProblem(line.service.id))) return "amount";
    if (this.discountProblem) return "discount";
    if (!this.acceptedBy) return "person";
    return this.method ? undefined : "method";
  }

  /** What the screen asks for, beside the field it is about. */
  get missing(): PriceNeed | undefined {
    return this.asks > 0 ? this.need : undefined;
  }

  /** What goes to the server: the services, the chosen extras in the price list's order, then the discount. Nothing while something is missing. */
  accepted(language: Language): AcceptedPrice | undefined {
    const { acceptedBy, method } = this;
    if (this.need || !acceptedBy || !method) return undefined;
    const lines: PriceLine[] = [
      ...this.services.map((line) => ({ kind: "service" as const, id: line.service.id, cents: line.cents })),
      ...this.surcharges
        .filter((surcharge) => this.includes(surcharge))
        .map((surcharge) => ({
          kind: "surcharge" as const,
          id: surcharge.id,
          cents: surcharge.amountCents,
          reason: nameIn(surcharge.name, language),
        })),
    ];
    if (this.discount && this.discountCents > 0) lines.push({ kind: "discount", cents: -this.discountCents, reason: this.discount.reason.trim() });
    return { lines, contactId: acceptedBy.contactId, acceptedBy: acceptedBy.name, method };
  }

  private line(id: string): ServiceLine | undefined {
    return this.services.find((line) => line.service.id === id);
  }

  private onVisit(id: string): ServiceLine | undefined {
    return this.booked.find((line) => line.service.id === id);
  }

  private move(id: string, cents: number): void {
    const line = this.line(id);
    if (!line) return;
    this.typed.delete(id);
    line.cents = Math.min(line.service.toCents, Math.max(line.service.fromCents, line.cents + cents));
  }
}
