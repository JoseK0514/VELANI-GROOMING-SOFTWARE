import type { Membership } from "./account";
import type { ClientContact, ClientDetail, ClientRow, ClientsChange, Consent, ConsentKind, ConsentSource, ContactFields, SalonAgreement } from "./clients";
import { isOffice, type SalonFacts, samePhone } from "./clientsList";
import { ClientsSender, type ClientsWork, PageReader } from "./clientsSend";
import { type Failure, failureOf } from "./failure";
import { Model } from "./model";
import type { DayVisit } from "./salon";
import type { Session } from "./session";

/** Every visit of a client or a pet, read page by page. The server lists them oldest first and in no other order. */
export async function everyVisit(session: Session, businessId: string, of: { clientId: string } | { petId: string }): Promise<DayVisit[]> {
  const all: DayVisit[] = [];
  let cursor: string | undefined;
  do {
    const page = await session.desk.clients.visits(of, cursor, businessId);
    all.push(...page.items);
    cursor = page.next;
  } while (cursor !== undefined);
  return all;
}

export interface ClientStart {
  /** For scenes: a change that is on its way. */
  working?: ClientsWork;
  client?: ClientDetail;
  visits?: DayVisit[];
  now?: () => Date;
  /** Tells the list that something it shows changed. */
  onChange?: () => void;
}

/** One household: its people, pets, answers, agreements and visits. */
export class ClientModel extends Model {
  client: ClientDetail | undefined;
  failure: Failure | undefined;
  isLoading = false;
  visits: DayVisit[] | undefined;
  agreements: SalonAgreement[] | undefined;
  /** Why the visits or the agreements could not be read, while the client could. */
  restFailure: Failure | undefined;
  /** Who signed which agreement on this screen. The server has no list of earlier signatures. */
  readonly signed = new Map<string, string>();
  readonly sender: ClientsSender;

  private readonly reader = new PageReader(() => this.read());
  private readonly now: () => Date;
  private readonly onChange: () => void;

  constructor(
    readonly session: Session,
    readonly salon: Membership,
    readonly clientId: string,
    readonly facts: SalonFacts,
    start: ClientStart = {},
  ) {
    super();
    this.client = start.client;
    this.visits = start.visits;
    this.now = start.now ?? (() => new Date());
    this.onChange = start.onChange ?? (() => {});
    this.sender = new ClientsSender(session, this.now, () => this.changed());
    this.sender.working = start.working;
  }

  get canEdit(): boolean {
    return isOffice(this.salon) && this.client !== undefined && this.client.mergedInto === undefined;
  }

  load(): Promise<void> {
    return this.reader.load();
  }

  /** The read that follows a change. A test waits for it. */
  get afterChange(): Promise<void> | undefined {
    return this.reader.afterChange;
  }

  private async read(): Promise<void> {
    this.isLoading = true;
    this.changed();
    const read = await this.readClient();
    this.changed();
    if (read) await this.readRest();
    this.isLoading = false;
    this.changed();
  }

  private async readClient(): Promise<boolean> {
    try {
      this.client = await this.session.desk.clients.client(this.clientId, this.salon.businessId);
      this.failure = undefined;
      return true;
    } catch (error) {
      this.failure = this.fell(error);
      return false;
    }
  }

  private async readRest(): Promise<void> {
    try {
      await this.facts.read();
      const [visits, agreements] = await Promise.all([
        everyVisit(this.session, this.salon.businessId, { clientId: this.clientId }),
        this.session.desk.clients.agreements(this.salon.businessId),
      ]);
      this.visits = visits;
      this.agreements = agreements;
      this.restFailure = undefined;
    } catch (error) {
      this.restFailure = this.fell(error);
    }
  }

  private fell(error: unknown): Failure | undefined {
    const failure = failureOf(error);
    if (failure.kind !== "signedOut") return failure;
    this.session.expire();
    return undefined;
  }

  /** Visits to come and pets in the salon now, the next one first. */
  get coming(): DayVisit[] {
    return (this.visits ?? []).filter((visit) => this.isComing(visit));
  }

  /** Everything else, the latest first. */
  get past(): DayVisit[] {
    return (this.visits ?? []).filter((visit) => !this.isComing(visit)).reverse();
  }

  private isComing(visit: DayVisit): boolean {
    switch (visit.status) {
      case "scheduled":
        return visit.dropOffTo.getTime() >= this.now().getTime() - 12 * 3_600_000;
      case "checked_in":
      case "in_progress":
      case "ready":
        return true;
      default:
        return false;
    }
  }

  get contacts(): ClientContact[] {
    return (this.client?.contacts ?? []).filter((contact) => !contact.isArchived).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  }

  get primary(): ClientContact | undefined {
    return this.contacts.find((contact) => contact.isPrimary);
  }

  /** The answer in force. Messages go to the main contact, so theirs is the one that counts. */
  consent(kind: ConsentKind): Consent | undefined {
    const forMessages = kind === "appointment_messages" || kind === "marketing_messages";
    return (this.client?.consents ?? [])
      .filter((consent) => consent.kind === kind && (forMessages ? consent.contactId === this.primary?.id : consent.petId === undefined))
      .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  }

  // ── Changes ───────────────────────────────────────────────────────────────

  rename(name: string): Promise<boolean> {
    return this.change("savingClient", (client) => ({ kind: "renameClient", clientId: client.id, version: client.version, name: name.trim() }));
  }

  setArchived(archived: boolean): Promise<boolean> {
    return this.change("savingClient", (client) => ({ kind: "archiveClient", clientId: client.id, version: client.version, archived }));
  }

  saveContact(contact: ContactFields, before: ClientContact | undefined): Promise<boolean> {
    return this.change("savingContact", (client) =>
      before
        ? { kind: "editContact", clientId: client.id, contactId: before.id, version: before.version, contact }
        : { kind: "addContact", clientId: client.id, contact },
    );
  }

  removeContact(contact: ClientContact): Promise<boolean> {
    return this.change("savingContact", (client) => ({ kind: "removeContact", clientId: client.id, contactId: contact.id, version: contact.version }));
  }

  answer(consent: ConsentKind, granted: boolean, source: ConsentSource): Promise<boolean> {
    const forMessages = consent === "appointment_messages" || consent === "marketing_messages";
    return this.change("savingAnswers", (client) => ({
      kind: "recordConsent",
      clientId: client.id,
      consent,
      granted,
      source,
      contactId: forMessages ? this.primary?.id : undefined,
    }));
  }

  /** Moves everything the other client has to this one. The other client is gone. */
  takeOver(other: ClientRow): Promise<boolean> {
    return this.change("merging", (client) => ({ kind: "mergeClient", clientId: other.id, intoId: client.id }));
  }

  /** Clients who have a phone number of this one. */
  async duplicates(): Promise<ClientRow[]> {
    const phone = this.primary?.phone;
    return phone ? this.others(await samePhone(this.session, this.salon.businessId, phone)) : [];
  }

  async find(search: string): Promise<ClientRow[]> {
    return this.others((await this.session.desk.clients.clients(search.trim(), undefined, this.salon.businessId)).items);
  }

  private others(rows: ClientRow[]): ClientRow[] {
    return rows.filter((row) => row.id !== this.clientId && !row.isArchived);
  }

  noteSigned(agreementId: string, name: string): void {
    this.signed.set(agreementId, name);
    this.changed();
  }

  private async change(work: ClientsWork, make: (client: ClientDetail) => ClientsChange): Promise<boolean> {
    await this.sender.waitFor(work, this.reader.afterChange);
    if (!this.client) return false;
    const change = make(this.client);
    const sent = await this.sender.send(work, change, (attempt) => this.session.desk.clients.apply(change, this.salon.businessId, attempt));
    if (sent === "notSaved") return false;
    // Saved, or changed first by someone else. Either way the page shows what the server has now.
    const reading = this.reader.again();
    if (sent === "overtaken") {
      await reading;
      return false;
    }
    this.onChange();
    return true;
  }
}

