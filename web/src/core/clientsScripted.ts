import type {
  AgreementSignature,
  ClientContact,
  ClientDetail,
  ClientRow,
  ClientsAPI,
  ClientsChange,
  CreatedClient,
  FileRef,
  FilePurpose,
  FileType,
  GroomCard,
  ListPage,
  NewClient,
  NewPet,
  PetDetail,
  PetNote,
  PetPhoto,
  PetRow,
  SalonAgreement,
  SalonService,
  UploadTicket,
} from "./clients";
import { phoneDigits } from "./clientsForms";
import { type Failure, fail } from "./failure";
import type { Attempt, DayVisit } from "./salon";
import type { ScriptedSalon } from "./scripted";

/**
 * Clients that answer from a script instead of the server, by the server's
 * own rules. Tests and the scenes use them. The app itself never does.
 */

export type ClientsCall =
  | "clients"
  | "client"
  | "visits"
  | "agreements"
  | "services"
  | "pet"
  | "groomCard"
  | "notes"
  | "signatures"
  | "photos"
  | "fileAddress"
  | "createClient"
  | "addPet"
  | "apply"
  | "openUpload"
  | "sendFile";

export interface ClientsScript {
  clients?: ClientDetail[];
  pets?: PetDetail[];
  /** Visits by the client they belong to. */
  visits?: Record<string, DayVisit[]>;
  cards?: Record<string, GroomCard>;
  notes?: Record<string, PetNote[]>;
  /** Photos by pet, the newest first. */
  photos?: Record<string, PetPhoto[]>;
  /** Signatures by client, the newest first. */
  signatures?: Record<string, AgreementSignature[]>;
  agreements?: SalonAgreement[];
  services?: SalonService[];
  /** The address each file opens at. */
  addresses?: Record<string, string>;
  /** How many clients, notes, photos or signatures one page holds. */
  pageSize?: number;
  /** The salon's own script, so money recorded on a visit is no longer owed here. */
  salon?: ScriptedSalon;
}

/** A name the way the server compares it: without capitals or accents. */
const plain = (text: string): string => text.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();

export class ScriptedClients implements ClientsAPI {
  readonly calls: ClientsCall[] = [];
  readonly searches: string[] = [];
  /** Every change that arrived, in order, whether or not it was a repeat. */
  readonly received: { change: ClientsChange | { kind: "createClient"; client: NewClient } | { kind: "addPet"; pet: NewPet }; attempt: Attempt }[] = [];
  /** The uploads that were asked for, and those whose bytes arrived. */
  readonly opened: string[] = [];
  readonly stored = new Set<string>();

  readonly allClients: Map<string, ClientDetail>;
  readonly allPets: Map<string, PetDetail>;
  readonly script: ClientsScript;
  private readonly notesByPet: Map<string, PetNote[]>;
  private readonly photosByPet: Map<string, PetPhoto[]>;
  private readonly signaturesByClient: Map<string, AgreementSignature[]>;
  private readonly failures = new Map<ClientsCall, Failure>();
  private readonly holds = new Map<ClientsCall, Promise<void>>();
  private readonly applied = new Set<string>();
  private lostAnswers = 0;

  constructor(script: ClientsScript = {}) {
    this.script = script;
    this.allClients = new Map((script.clients ?? []).map((client) => [client.id, client]));
    this.allPets = new Map((script.pets ?? []).map((pet) => [pet.pet.id, pet]));
    this.notesByPet = new Map(Object.entries(script.notes ?? {}));
    this.photosByPet = new Map(Object.entries(script.photos ?? {}));
    this.signaturesByClient = new Map(Object.entries(script.signatures ?? {}));
  }

  /** Makes every later call of this kind fail, until `succeed` undoes it. */
  fail(call: ClientsCall, failure: Failure): void {
    this.failures.set(call, failure);
  }

  succeed(call: ClientsCall): void {
    this.failures.delete(call);
  }

  /** Applies the next changes and then loses the answer. */
  loseAnswers(count: number): void {
    this.lostAnswers = count;
  }

  /** Keeps this kind of answer back until the returned function is called. */
  hold(call: ClientsCall): () => void {
    let release = () => {};
    this.holds.set(
      call,
      new Promise((resolve) => {
        release = () => {
          this.holds.delete(call);
          resolve();
        };
      }),
    );
    return release;
  }

  private async run<T>(call: ClientsCall, answer: () => T | undefined): Promise<T> {
    await Promise.resolve();
    await this.holds.get(call);
    this.calls.push(call);
    const failure = this.failures.get(call);
    if (failure) throw fail(failure);
    const value = answer();
    if (value === undefined) throw fail({ kind: "notFound" });
    return value;
  }

  private row(client: ClientDetail): ClientRow {
    return { id: client.id, name: client.name, isArchived: client.isArchived, phone: client.contacts.find((one) => one.isPrimary)?.phone, pets: client.pets };
  }

  private page<T>(all: T[], cursor: string | undefined): ListPage<T> {
    const from = Number(cursor ?? 0);
    const to = from + (this.script.pageSize ?? 50);
    return { items: all.slice(from, to), next: all.length > to ? String(to) : undefined };
  }

  clients(search: string, cursor: string | undefined): Promise<ListPage<ClientRow>> {
    return this.run("clients", () => {
      this.searches.push(search);
      const text = plain(search);
      const digits = /^[\d\s()+.-]+$/.test(search) ? search.replace(/\D/g, "") : "";
      const found = [...this.allClients.values()]
        .filter((client) => client.mergedInto === undefined)
        .filter(
          (client) =>
            text === "" ||
            [client.name, ...client.contacts.map((one) => one.name), ...client.pets.map((pet) => pet.name)].some((name) => plain(name).includes(text)) ||
            (digits.length >= 3 && client.contacts.some((one) => one.phone?.includes(digits))),
        )
        .sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));
      return this.page(found.map((client) => this.row(client)), cursor);
    });
  }

  client(clientId: string): Promise<ClientDetail> {
    return this.run("client", () => {
      const client = this.allClients.get(clientId);
      return client && { ...client, unpaid: this.script.salon?.stillUnpaid(client.unpaid) ?? client.unpaid };
    });
  }

  visits(of: { clientId: string } | { petId: string }): Promise<ListPage<DayVisit>> {
    return this.run("visits", () => {
      if ("clientId" in of) return { items: this.script.visits?.[of.clientId] ?? [] };
      const pet = this.allPets.get(of.petId)?.pet;
      return { items: (this.script.visits?.[pet?.clientId ?? ""] ?? []).filter((visit) => visit.petName === pet?.name) };
    });
  }

  agreements(): Promise<SalonAgreement[]> {
    return this.run("agreements", () => this.script.agreements ?? []);
  }

  signatures(clientId: string, cursor: string | undefined): Promise<ListPage<AgreementSignature>> {
    return this.run("signatures", () => this.page(this.signaturesByClient.get(clientId) ?? [], cursor));
  }

  services(): Promise<SalonService[]> {
    return this.run("services", () => this.script.services ?? []);
  }

  pet(petId: string): Promise<PetDetail> {
    return this.run("pet", () => this.allPets.get(petId));
  }

  groomCard(petId: string): Promise<GroomCard> {
    return this.run("groomCard", () => this.script.cards?.[petId] ?? { earlier: [] });
  }

  notes(petId: string, cursor: string | undefined): Promise<ListPage<PetNote>> {
    return this.run("notes", () => this.page(this.notesByPet.get(petId) ?? [], cursor));
  }

  photos(petId: string, cursor: string | undefined): Promise<ListPage<PetPhoto>> {
    return this.run("photos", () => this.page(this.photosByPet.get(petId) ?? [], cursor));
  }

  fileAddress(file: FileRef): Promise<string> {
    return this.run("fileAddress", () => this.script.addresses?.[file.id]);
  }

  createClient(client: NewClient, _businessId: string, attempt: Attempt): Promise<CreatedClient> {
    return this.run("createClient", () => {
      this.received.push({ change: { kind: "createClient", client }, attempt });
      if (!this.applied.has(attempt.key)) {
        if (this.allClients.has(client.id)) throw fail({ kind: "invalid", fields: ["id"] });
        this.applied.add(attempt.key);
        const contact: ClientContact = {
          id: client.contact.id,
          name: client.name,
          phone: client.contact.phone,
          channel: client.contact.channel,
          language: client.contact.language,
          isPrimary: true,
          mayPickUp: true,
          isEmergency: false,
          isArchived: false,
          version: 1,
        };
        const pet = this.newPet(client.pet, client.id);
        this.allClients.set(client.id, { id: client.id, name: client.name, isArchived: false, version: 1, contacts: [contact], pets: [pet], noShows: 0, consents: [] });
      }
      this.maybeLose();
      const made = this.allClients.get(client.id);
      const digits = phoneDigits(client.contact.phone);
      const duplicates = [...this.allClients.values()].filter((one) => one.id !== client.id && one.contacts.some((contact) => contact.phone?.includes(digits)));
      return made ? { client: made, duplicates: duplicates.map((one) => this.row(one)) } : undefined;
    });
  }

  addPet(pet: NewPet, clientId: string, _businessId: string, attempt: Attempt): Promise<PetRow> {
    return this.run("addPet", () => {
      this.received.push({ change: { kind: "addPet", pet }, attempt });
      const client = this.allClients.get(clientId);
      if (!client) return undefined;
      if (!this.applied.has(attempt.key)) {
        if (this.allPets.has(pet.id)) throw fail({ kind: "invalid", fields: ["id"] });
        this.applied.add(attempt.key);
        this.allClients.set(clientId, { ...client, pets: [...client.pets, this.newPet(pet, clientId)] });
      }
      this.maybeLose();
      return this.allClients.get(clientId)?.pets.find((one) => one.id === pet.id);
    });
  }

  private newPet(pet: NewPet, clientId: string): PetRow {
    this.allPets.set(pet.id, { pet: { ...pet, clientId, isBirthDateApproximate: false, status: "active", version: 1 }, alerts: [], prices: [], documents: [], required: [] });
    return { ...pet, status: "active", alerts: [] };
  }

  apply(change: ClientsChange, _businessId: string, attempt: Attempt): Promise<void> {
    return this.run("apply", () => {
      this.received.push({ change, attempt });
      if (!this.applied.has(attempt.key)) {
        this.make(change, attempt);
        this.applied.add(attempt.key);
      }
      this.maybeLose();
      return null;
    }).then(() => undefined);
  }

  openUpload(uploadId: string, _purpose: FilePurpose, type: FileType): Promise<UploadTicket> {
    return this.run("openUpload", () => {
      this.opened.push(uploadId);
      return { url: uploadId, headers: { "Content-Type": type }, expiresAt: new Date(Date.now() + 600_000) };
    });
  }

  async sendFile(ticket: UploadTicket, _file: Blob, onProgress: (share: number) => void): Promise<void> {
    onProgress(0.5);
    await this.run("sendFile", () => {
      this.stored.add(ticket.url);
      return null;
    });
    onProgress(1);
  }

  private maybeLose(): void {
    if (this.lostAnswers > 0) {
      this.lostAnswers -= 1;
      throw fail({ kind: "noAnswer" });
    }
  }

  // ── What each change does ─────────────────────────────────────────────────

  private editClient(clientId: string, edit: (client: ClientDetail) => ClientDetail): void {
    const client = this.allClients.get(clientId);
    if (!client) throw fail({ kind: "notFound" });
    this.allClients.set(clientId, edit(client));
  }

  private editPet(petId: string, edit: (pet: PetDetail) => PetDetail): void {
    const pet = this.allPets.get(petId);
    if (!pet) throw fail({ kind: "notFound" });
    const after = edit(pet);
    this.allPets.set(petId, after);
    const row: PetRow = { ...after.pet, alerts: after.alerts.map((alert) => alert.code) };
    this.editClient(after.pet.clientId, (client) => ({ ...client, pets: client.pets.map((one) => (one.id === petId ? row : one)) }));
  }

  private same(version: number, asked: number): void {
    if (version !== asked) throw fail({ kind: "conflict" });
  }

  private keep(uploadId: string): void {
    if (!this.stored.has(uploadId)) throw fail({ kind: "invalid", fields: ["uploadId"] });
  }

  private make(change: ClientsChange, attempt: Attempt): void {
    switch (change.kind) {
      case "renameClient":
      case "archiveClient":
        return this.editClient(change.clientId, (client) => {
          this.same(client.version, change.version);
          const version = client.version + 1;
          return change.kind === "renameClient" ? { ...client, version, name: change.name } : { ...client, version, isArchived: change.archived };
        });
      case "mergeClient": {
        const gone = this.allClients.get(change.clientId);
        const stays = this.allClients.get(change.intoId);
        if (!gone || !stays) throw fail({ kind: "notFound" });
        if (stays.isArchived || stays.mergedInto) throw fail({ kind: "invalid", fields: ["intoCustomerId"] });
        this.allClients.set(gone.id, { ...gone, mergedInto: stays.id, contacts: [], pets: [], unpaid: gone.unpaid && [] });
        this.allClients.set(stays.id, {
          ...stays,
          version: stays.version + 1,
          contacts: [...stays.contacts, ...gone.contacts.map((contact) => ({ ...contact, isPrimary: false }))],
          pets: [...stays.pets, ...gone.pets],
          unpaid: stays.unpaid && [...stays.unpaid, ...(gone.unpaid ?? [])].sort((a, b) => (a.serviceDate < b.serviceDate ? -1 : 1)),
        });
        return;
      }
      case "addContact":
        return this.editClient(change.clientId, (client) => ({
          ...client,
          contacts: [
            ...client.contacts.map((contact) => (change.contact.isPrimary ? { ...contact, isPrimary: false } : contact)),
            { ...change.contact, id: attempt.key, isArchived: false, version: 1 },
          ],
        }));
      case "editContact":
      case "removeContact":
        return this.editClient(change.clientId, (client) => {
          const before = client.contacts.find((contact) => contact.id === change.contactId);
          if (!before) throw fail({ kind: "notFound" });
          this.same(before.version, change.version);
          const after: ClientContact =
            change.kind === "editContact" ? { ...before, ...change.contact, version: before.version + 1 } : { ...before, isArchived: true, version: before.version + 1 };
          if (before.isPrimary && !after.isPrimary) throw fail({ kind: "invalid", fields: ["isPrimary"] });
          if (before.isPrimary && after.isArchived) throw fail({ kind: "invalid", fields: ["archived"] });
          return {
            ...client,
            contacts: client.contacts.map((contact) =>
              contact.id === after.id ? after : after.isPrimary ? { ...contact, isPrimary: false } : contact,
            ),
          };
        });
      case "recordConsent":
        return this.editClient(change.clientId, (client) => ({
          ...client,
          consents: [...client.consents, { kind: change.consent, granted: change.granted, source: change.source, at: attempt.at, contactId: change.contactId }],
        }));
      case "sign": {
        this.keep(change.uploadId);
        const agreement = this.script.agreements?.find((one) => one.versionId === change.versionId);
        if (!agreement) throw fail({ kind: "invalid", fields: ["agreementVersionId"] });
        const signature: AgreementSignature = { id: attempt.key, agreementId: agreement.id, versionId: change.versionId, name: change.name, at: attempt.at };
        this.signaturesByClient.set(change.clientId, [signature, ...(this.signaturesByClient.get(change.clientId) ?? [])]);
        return;
      }
      case "editPet":
      case "setPetStatus":
        return this.editPet(change.petId, (detail) => {
          this.same(detail.pet.version, change.version);
          const version = detail.pet.version + 1;
          return { ...detail, pet: change.kind === "editPet" ? { ...detail.pet, ...change.pet, version } : { ...detail.pet, status: change.status, version } };
        });
      case "addAlert":
        return this.editPet(change.petId, (detail) => {
          if (change.code !== "other" && detail.alerts.some((alert) => alert.code === change.code)) throw fail({ kind: "invalid", fields: ["code"] });
          const alert = { id: attempt.key, code: change.code, detail: change.detail, detailLanguage: change.detail ? change.language : undefined };
          return { ...detail, alerts: [...detail.alerts, alert] };
        });
      case "removeAlert":
        return this.editPet(change.petId, (detail) => ({ ...detail, alerts: detail.alerts.filter((alert) => alert.id !== change.alertId) }));
      case "setPrices":
        return this.editPet(change.petId, (detail) => ({ ...detail, prices: change.prices }));
      case "addNote": {
        const note: PetNote = { id: attempt.key, kind: change.note, text: change.text, language: change.language, authorId: "", at: attempt.at };
        this.notesByPet.set(change.petId, [note, ...(this.notesByPet.get(change.petId) ?? [])]);
        return;
      }
      case "addPhoto": {
        this.keep(change.uploadId);
        this.photosByPet.set(change.petId, [{ id: attempt.key, kind: change.photo, at: attempt.at }, ...(this.photosByPet.get(change.petId) ?? [])]);
        return;
      }
      case "addDocument":
        this.keep(change.uploadId);
        return this.editPet(change.petId, (detail) => ({
          ...detail,
          documents: [
            { id: attempt.key, kind: change.document, label: change.label, state: "submitted", expiresOn: change.expiresOn, addedAt: attempt.at },
            ...detail.documents,
          ],
          required: detail.required.map((one) => (one.kind === change.document && one.state !== "accepted" ? { ...one, state: "submitted" } : one)),
        }));
      case "acceptDocument":
      case "refuseDocument": {
        const pet = [...this.allPets.values()].find((one) => one.documents.some((document) => document.id === change.documentId));
        if (!pet) throw fail({ kind: "notFound" });
        return this.editPet(pet.pet.id, (detail) => {
          const state = change.kind === "acceptDocument" ? ("accepted" as const) : ("rejected" as const);
          const documents = detail.documents.map((document) => {
            if (document.id !== change.documentId) return document;
            if (change.kind === "refuseDocument") return { ...document, state, rejectionReason: change.reason };
            const expiresOn = change.expiresOn ?? document.expiresOn;
            if (document.kind === "vaccination_record" && !expiresOn) throw fail({ kind: "invalid", fields: ["expiresOn"] });
            return { ...document, state, expiresOn, rejectionReason: undefined };
          });
          const kind = documents.find((document) => document.id === change.documentId)?.kind;
          return { ...detail, documents, required: detail.required.map((one) => (one.kind === kind ? { ...one, state } : one)) };
        });
      }
    }
  }
}
