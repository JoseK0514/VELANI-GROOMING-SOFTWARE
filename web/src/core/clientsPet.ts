import type { Membership } from "./account";
import type { ClientDetail, ClientsChange, ConsentKind, GroomCard, NoteKind, PetDetail, PetFacts, PetFields, PetNote, PetPhoto, PetPrice, PetRow, PetStatus, SalonService } from "./clients";
import { isOffice, type SalonFacts } from "./clientsList";
import { everyVisit } from "./clientsPage";
import { ClientsSender, type ClientsWork, PageReader } from "./clientsSend";
import { serviceDate } from "./dayWords";
import { type Failure, failureOf } from "./failure";
import { Model } from "./model";
import type { AlertCode, DayVisit } from "./salon";
import type { Session } from "./session";
import type { Language } from "./words";

export interface PetStart {
  /** For scenes: a change that is on its way. */
  working?: ClientsWork;
  known?: PetRow;
  detail?: PetDetail;
  now?: () => Date;
  /** Tells the client's page that something it shows changed. */
  onChange?: () => void;
}

/** One pet: what staff must know, how the last grooms went, and its papers. */
export class PetModel extends Model {
  /** What the row on the client's page knew, shown until the rest is read. */
  readonly known: PetRow | undefined;
  detail: PetDetail | undefined;
  failure: Failure | undefined;
  isLoading = false;
  client: ClientDetail | undefined;
  card: GroomCard | undefined;
  notes: PetNote[] | undefined;
  services: SalonService[] | undefined;
  /** The newest first. */
  photos: PetPhoto[] | undefined;
  /** The latest visit that has begun. New photos belong to it. Undefined when there is none. */
  latestVisit: { visitId: string; at: Date } | undefined;
  restFailure: Failure | undefined;
  isLoadingNotes = false;
  isLoadingPhotos = false;
  readonly sender: ClientsSender;

  private nextNotes: string | undefined;
  private nextPhotos: string | undefined;
  private readonly reader = new PageReader(() => this.read());
  private readonly now: () => Date;
  private readonly onChange: () => void;

  constructor(
    readonly session: Session,
    readonly salon: Membership,
    readonly petId: string,
    readonly facts: SalonFacts,
    start: PetStart = {},
  ) {
    super();
    this.known = start.known;
    this.detail = start.detail;
    this.now = start.now ?? (() => new Date());
    this.onChange = start.onChange ?? (() => {});
    this.sender = new ClientsSender(session, this.now, () => this.changed());
    this.sender.working = start.working;
  }

  get canEdit(): boolean {
    return isOffice(this.salon) && this.detail !== undefined;
  }

  get canSetPrices(): boolean {
    return this.salon.roles.owner && this.detail !== undefined;
  }

  /** The salon's date now. Undefined until its clock is known. */
  get today(): string | undefined {
    return this.facts.zone ? serviceDate(this.now(), this.facts.zone) : undefined;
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
    const { businessId } = this.salon;
    const { clients } = this.session.desk;
    try {
      this.detail = await clients.pet(this.petId, businessId);
      this.failure = undefined;
      this.changed();
      await this.readRest(this.detail.pet);
    } catch (error) {
      this.failure = this.fell(error);
    }
    this.isLoading = false;
    this.changed();
  }

  private async readRest(pet: PetFacts): Promise<void> {
    const { businessId } = this.salon;
    const { clients } = this.session.desk;
    try {
      await this.facts.read();
      const [client, card, notes, photos, services, visits] = await Promise.all([
        clients.client(pet.clientId, businessId),
        clients.groomCard(pet.id, businessId),
        clients.notes(pet.id, undefined, businessId),
        clients.photos(pet.id, undefined, businessId),
        clients.services(businessId),
        everyVisit(this.session, businessId, { petId: pet.id }),
      ]);
      this.client = client;
      this.card = card;
      this.notes = notes.items;
      this.nextNotes = notes.next;
      this.photos = photos.items;
      this.nextPhotos = photos.next;
      this.services = services;
      const begun = visits.filter(hasBegun).at(-1);
      this.latestVisit = begun ? { visitId: begun.id, at: begun.dropOffFrom } : undefined;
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

  get hasMoreNotes(): boolean {
    return this.nextNotes !== undefined;
  }

  async loadMoreNotes(): Promise<void> {
    if (!this.nextNotes || this.isLoadingNotes || this.isLoading) return;
    this.isLoadingNotes = true;
    this.changed();
    try {
      const page = await this.session.desk.clients.notes(this.petId, this.nextNotes, this.salon.businessId);
      this.notes = [...(this.notes ?? []), ...page.items];
      this.nextNotes = page.next;
      this.restFailure = undefined;
    } catch (error) {
      this.restFailure = this.fell(error);
    }
    this.isLoadingNotes = false;
    this.changed();
  }

  get hasMorePhotos(): boolean {
    return this.nextPhotos !== undefined;
  }

  async loadMorePhotos(): Promise<void> {
    if (!this.nextPhotos || this.isLoadingPhotos || this.isLoading) return;
    this.isLoadingPhotos = true;
    this.changed();
    try {
      const page = await this.session.desk.clients.photos(this.petId, this.nextPhotos, this.salon.businessId);
      this.photos = [...(this.photos ?? []), ...page.items];
      this.nextPhotos = page.next;
      this.restFailure = undefined;
    } catch (error) {
      this.restFailure = this.fell(error);
    }
    this.isLoadingPhotos = false;
    this.changed();
  }

  /** Whether the client said yes to photos of this pet for this use. A later answer about this pet counts over one for all. */
  allows(kind: ConsentKind): boolean {
    const given = (this.client?.consents ?? []).filter((consent) => consent.kind === kind && (consent.petId === undefined || consent.petId === this.petId));
    return given.sort((a, b) => b.at.getTime() - a.at.getTime())[0]?.granted ?? false;
  }

  /** The alerts this pet does not have yet. Only "other" can be there more than once. */
  get codesLeft(): (code: AlertCode) => boolean {
    const there = new Set(this.detail?.alerts.map((alert) => alert.code));
    return (code) => code === "other" || !there.has(code);
  }

  // ── Changes ───────────────────────────────────────────────────────────────

  save(pet: PetFields): Promise<boolean> {
    return this.change("savingPet", (before) => ({ kind: "editPet", petId: before.id, version: before.version, pet }));
  }

  setStatus(status: PetStatus): Promise<boolean> {
    return this.change("savingPet", (before) => ({ kind: "setPetStatus", petId: before.id, version: before.version, status }));
  }

  addAlert(code: AlertCode, detail: string, language: Language): Promise<boolean> {
    return this.change("addingAlert", (pet) => ({ kind: "addAlert", petId: pet.id, code, detail: detail.trim() || undefined, language }));
  }

  removeAlert(alertId: string): Promise<boolean> {
    return this.change("removingAlert", (pet) => ({ kind: "removeAlert", petId: pet.id, alertId }));
  }

  setPrices(prices: PetPrice[]): Promise<boolean> {
    return this.change("savingPrices", (pet) => ({ kind: "setPrices", petId: pet.id, prices }));
  }

  addNote(note: NoteKind, text: string, language: Language): Promise<boolean> {
    return this.change("savingNote", (pet) => ({ kind: "addNote", petId: pet.id, note, text: text.trim(), language }));
  }

  acceptDocument(documentId: string, expiresOn: string | undefined): Promise<boolean> {
    return this.change("reviewing", () => ({ kind: "acceptDocument", documentId, expiresOn }));
  }

  refuseDocument(documentId: string, reason: string): Promise<boolean> {
    return this.change("reviewing", () => ({ kind: "refuseDocument", documentId, reason: reason.trim() }));
  }

  /** A photo or a document was saved. The page reads itself again to show it. */
  tookFile(): void {
    void this.reader.again();
  }

  private async change(work: ClientsWork, make: (pet: PetFacts) => ClientsChange): Promise<boolean> {
    await this.sender.waitFor(work, this.reader.afterChange);
    if (!this.detail) return false;
    const change = make(this.detail.pet);
    const sent = await this.sender.send(work, change, (attempt) => this.session.desk.clients.apply(change, this.salon.businessId, attempt));
    if (sent === "notSaved") return false;
    const reading = this.reader.again();
    if (sent === "overtaken") {
      await reading;
      return false;
    }
    this.onChange();
    return true;
  }
}

function hasBegun(visit: DayVisit): boolean {
  return visit.status === "checked_in" || visit.status === "in_progress" || visit.status === "ready" || visit.status === "completed";
}
