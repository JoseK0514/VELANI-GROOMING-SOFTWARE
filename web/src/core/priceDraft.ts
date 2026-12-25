import {
  type AcceptanceMethod,
  type AcceptedPrice,
  type BookedService,
  nameIn,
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

/**
 * The price while staff and the client agree on it at the counter.
 *
 * It starts from what was booked, or from what the client accepted before when
 * the price is agreed again. A service quoted as a range can move inside
 * that range and no further, and an extra charge costs what the salon's price
 * list says, so nothing here needs an owner's approval.
 */
export class PriceDraft {
  /** How far one press moves a price that was quoted as a range. */
  static readonly step = 500;

  readonly services: ServiceLine[];
  private listed: Surcharge[] = [];
  readonly people: Accepter[];
  acceptedBy: Accepter;
  method: AcceptanceMethod = "in_person";
  private readonly chosen = new Set<string>();

  /**
   * @param offered Where the salon's extra charges come from, when someone else reads them. Without it they are set here.
   * Until they are read, the extras accepted before stand in for them.
   */
  constructor(
    detail: VisitDetail,
    private readonly offered?: () => Surcharge[] | undefined,
  ) {
    const before = detail.acceptedLines ?? [];
    this.services = detail.services.map((service) => ({
      service,
      cents: before.find((line) => line.kind === "service" && line.id === service.id)?.cents ?? service.fromCents,
    }));
    for (const line of before) {
      if (line.kind !== "surcharge") continue;
      this.chosen.add(line.id);
      this.listed.push({ id: line.id, name: { en: line.reason, es: line.reason }, amountCents: line.cents });
    }
    const contacts = detail.contacts.map((contact) => ({ contactId: contact.id, name: contact.name }));
    this.people = contacts.length > 0 ? contacts : [{ name: detail.visit.customerName }];
    const main = detail.contacts.find((contact) => contact.isPrimary);
    this.acceptedBy = (main && this.people.find((person) => person.contactId === main.id)) ?? this.people[0]!;
  }

  /** The extra charges on the salon's price list. Until they are read, those accepted before. */
  get surcharges(): Surcharge[] {
    return this.offered?.() ?? this.listed;
  }
  set surcharges(list: Surcharge[]) {
    this.listed = list;
  }

  get totalCents(): number {
    const extras = this.surcharges.filter((surcharge) => this.chosen.has(surcharge.id));
    return this.services.reduce((sum, line) => sum + line.cents, 0) + extras.reduce((sum, extra) => sum + extra.amountCents, 0);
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

  includes(surcharge: Surcharge): boolean {
    return this.chosen.has(surcharge.id);
  }

  toggle(surcharge: Surcharge): void {
    if (!this.chosen.delete(surcharge.id)) this.chosen.add(surcharge.id);
  }

  /** What goes to the server: every booked service, then the chosen extras in the price list's order. */
  accepted(language: Language): AcceptedPrice {
    return {
      lines: [
        ...this.services.map((line) => ({ kind: "service" as const, id: line.service.id, cents: line.cents })),
        ...this.surcharges
          .filter((surcharge) => this.chosen.has(surcharge.id))
          .map((surcharge) => ({
            kind: "surcharge" as const,
            id: surcharge.id,
            cents: surcharge.amountCents,
            reason: nameIn(surcharge.name, language),
          })),
      ],
      contactId: this.acceptedBy.contactId,
      acceptedBy: this.acceptedBy.name,
      method: this.method,
    };
  }

  private line(id: string): ServiceLine | undefined {
    return this.services.find((line) => line.service.id === id);
  }

  private move(id: string, cents: number): void {
    const line = this.line(id);
    if (!line) return;
    line.cents = Math.min(line.service.toCents, Math.max(line.service.fromCents, line.cents + cents));
  }
}
