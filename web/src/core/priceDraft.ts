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

/** A service this pet can have now, at the salon's price for it. */
export interface OfferedService {
  service: BookedService;
  isAddOn: boolean;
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

/** Where the salon's own lists come from, when someone else reads them. Undefined until they are read. */
export interface PriceSources {
  surcharges?: () => Surcharge[] | undefined;
  offers?: () => OfferedService[] | undefined;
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
 * Once the pet is ready the work is done, so the lines stay as they were
 * accepted and the price can only go down.
 */
export class PriceDraft {
  /** How far one press moves a price that was quoted as a range. */
  static readonly step = 500;

  services: ServiceLine[];
  readonly people: Accepter[];
  acceptedBy: Accepter;
  method: AcceptanceMethod = "in_person";
  discount: Discount | undefined;
  /** True while the services are being picked from the salon's list. */
  isChoosing = false;
  /** True once the pet is ready. */
  readonly onlyLowers: boolean;
  /** What the client accepted before. */
  readonly beforeCents: number | undefined;

  private listed: Surcharge[] | undefined;
  /** The extra charges the client accepted before. */
  private readonly agreed: Surcharge[] = [];
  private readonly chosen = new Set<string>();
  /** The services on the visit, at the price each had when this opened. */
  private readonly booked: readonly ServiceLine[];
  /** What the client already paid and did not get back. */
  private readonly keptCents: number;

  constructor(
    detail: VisitDetail,
    private readonly sources: PriceSources = {},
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
    const main = detail.contacts.find((contact) => contact.isPrimary);
    this.acceptedBy = (main && this.people.find((person) => person.contactId === main.id)) ?? this.people[0]!;
  }

  // ── Services ──────────────────────────────────────────────────────────────

  /** Every service this pet can have, in the salon's order. One on the visit keeps the quote it was booked at. */
  get offers(): OfferedService[] | undefined {
    const offered = this.sources.offers?.();
    if (!offered) return undefined;
    const gone = this.booked.filter((line) => !offered.some((offer) => offer.service.id === line.service.id));
    return [
      ...gone.map((line) => ({ service: line.service, isAddOn: false })),
      ...offered.map((offer) => ({ ...offer, service: this.onVisit(offer.service.id)?.service ?? offer.service })),
    ];
  }

  has(id: string): boolean {
    return this.line(id) !== undefined;
  }

  /** Adds a service or leaves it out. The last one stays: a visit is for something. */
  toggleService(id: string): void {
    const offers = this.offers;
    if (!offers) return;
    if (this.has(id)) {
      if (this.services.length > 1) this.services = this.services.filter((line) => line.service.id !== id);
      return;
    }
    const offer = offers.find((one) => one.service.id === id);
    if (!offer) return;
    const added = { service: offer.service, cents: this.onVisit(id)?.cents ?? offer.service.fromCents };
    const place = (line: ServiceLine) => offers.findIndex((one) => one.service.id === line.service.id);
    this.services = [...this.services, added].sort((one, other) => place(one) - place(other));
  }

  /**
   * Taking away from what was agreed is the owner's call. Main services may
   * change for others that cost as much together, and anyone may leave out an
   * add-on. Everything else stays for as much or more.
   */
  get needsOwner(): boolean {
    const offers = this.offers;
    const isMain = (line: ServiceLine) => !offers?.find((offer) => offer.service.id === line.service.id)?.isAddOn;
    const mains = (lines: readonly ServiceLine[]) => lines.filter(isMain).reduce((sum, line) => sum + line.cents, 0);
    return (
      mains(this.services) < mains(this.booked) ||
      this.booked.some((line) => !isMain(line) && (this.line(line.service.id)?.cents ?? line.cents) < line.cents) ||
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
    const list = this.sources.surcharges?.() ?? this.listed ?? [];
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

  /** What goes to the server: the services, the chosen extras in the price list's order, then the discount. */
  accepted(language: Language): AcceptedPrice {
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
    return { lines, contactId: this.acceptedBy.contactId, acceptedBy: this.acceptedBy.name, method: this.method };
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
    line.cents = Math.min(line.service.toCents, Math.max(line.service.fromCents, line.cents + cents));
  }
}
