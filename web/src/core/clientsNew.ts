import type { Membership } from "./account";
import type { ClientDetail, ClientRow, ConsentKind, PetRow } from "./clients";
import { type Answer, type ClientDraft, emptyPet, newClient, newPet, type PetDraft, phoneNumber } from "./clientsForms";
import { emptyClient } from "./clientsForms";
import { samePhone } from "./clientsList";
import { ClientsSender } from "./clientsSend";
import { failureOf } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import type { Session } from "./session";

export interface NewClientStart {
  draft?: ClientDraft;
  matches?: ClientRow[];
  now?: () => Date;
}

/**
 * The new-client form: the client with one pet, then the answers about
 * messages and photos.
 *
 * The client is saved first. When an answer does not go through after that,
 * the client stays saved and only the answers are sent again.
 */
export class NewClientModel extends Model {
  draft: ClientDraft;
  /** Clients who already have the phone number in the form. */
  matches: ClientRow[];
  /** The client, once the server confirmed it. */
  created: { client: ClientDetail; pet: PetRow } | undefined;
  readonly sender: ClientsSender;
  /** One client per form. A second try after a lost answer cannot make another. */
  private readonly ids = { client: newId(), contact: newId(), pet: newId() };
  private checked: string | undefined;
  private readonly answered = new Set<ConsentKind>();

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    start: NewClientStart = {},
  ) {
    super();
    this.draft = start.draft ?? emptyClient;
    this.matches = start.matches ?? [];
    if (start.matches) this.checked = phoneNumber(this.draft.phone);
    this.sender = new ClientsSender(session, start.now ?? (() => new Date()), () => this.changed());
  }

  change(some: Partial<ClientDraft>): void {
    this.draft = { ...this.draft, ...some };
    const phone = phoneNumber(this.draft.phone);
    if (phone !== this.checked) this.matches = [];
    this.changed();
  }

  /** A number is on the way but not whole yet, or not a number. */
  get isPhoneWrong(): boolean {
    return this.draft.phone.trim() !== "" && phoneNumber(this.draft.phone) === undefined;
  }

  get canSave(): boolean {
    return this.created !== undefined || newClient(this.draft, this.ids) !== undefined;
  }

  /**
   * Looks for clients with this phone number. A check that fails says
   * nothing: the server compares again when the client is saved.
   */
  async checkPhone(): Promise<void> {
    const phone = phoneNumber(this.draft.phone);
    if (phone === this.checked) return;
    this.checked = phone;
    if (!phone) return;
    try {
      const found = await samePhone(this.session, this.salon.businessId, phone);
      if (this.checked !== phone) return;
      this.matches = found.filter((row) => row.id !== this.ids.client);
      this.changed();
    } catch (error) {
      if (this.checked === phone) this.checked = undefined;
      if (failureOf(error).kind === "signedOut") this.session.expire();
    }
  }

  /** True once the client and every answer are saved. */
  async save(): Promise<boolean> {
    if (!this.created && !(await this.saveClient())) return false;
    return this.saveAnswers();
  }

  private async saveClient(): Promise<boolean> {
    const wanted = newClient(this.draft, this.ids);
    if (!wanted) return false;
    const { businessId } = this.salon;
    const sent = await this.sender.send("addingClient", wanted, async (attempt) => {
      try {
        return (await this.session.desk.clients.createClient(wanted, businessId, attempt)).client;
      } catch (error) {
        const failure = failureOf(error);
        // An earlier try did arrive, and its answer was lost. That client is this one.
        if (failure.kind === "invalid" && failure.fields.includes("id")) return this.session.desk.clients.client(this.ids.client, businessId);
        throw error;
      }
    });
    if (typeof sent === "string") return false;
    const pet = sent.saved.pets.find((one) => one.id === this.ids.pet) ?? sent.saved.pets[0];
    if (!pet) return false;
    this.created = { client: sent.saved, pet };
    this.changed();
    return true;
  }

  /** The answers that are left to save. The photo question covers the report card and the salon's own posts. */
  private get consents(): { consent: ConsentKind; granted: boolean; contactId?: string }[] {
    const said = (answer: Answer) => answer !== "notAsked";
    return [
      ...(said(this.draft.messages)
        ? [{ consent: "appointment_messages" as const, granted: this.draft.messages === "yes", contactId: this.ids.contact }]
        : []),
      ...(said(this.draft.photos)
        ? (["report_card_photos", "marketing_photos"] as const).map((consent) => ({ consent, granted: this.draft.photos === "yes" }))
        : []),
    ].filter((one) => !this.answered.has(one.consent));
  }

  private async saveAnswers(): Promise<boolean> {
    for (const answer of this.consents) {
      const change = { kind: "recordConsent" as const, clientId: this.ids.client, source: "in_person" as const, ...answer };
      const sent = await this.sender.send("savingAnswers", change, (attempt) => this.session.desk.clients.apply(change, this.salon.businessId, attempt));
      if (typeof sent === "string") return false;
      this.answered.add(answer.consent);
    }
    return true;
  }
}

/** The form that adds a pet to a client. */
export class NewPetModel extends Model {
  draft: PetDraft;
  created: PetRow | undefined;
  readonly sender: ClientsSender;
  private readonly petId = newId();

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    readonly clientId: string,
    start: { draft?: PetDraft; now?: () => Date } = {},
  ) {
    super();
    this.draft = start.draft ?? emptyPet;
    this.sender = new ClientsSender(session, start.now ?? (() => new Date()), () => this.changed());
  }

  change(some: Partial<PetDraft>): void {
    this.draft = { ...this.draft, ...some };
    this.changed();
  }

  get canSave(): boolean {
    return newPet(this.draft, this.petId) !== undefined;
  }

  async save(): Promise<boolean> {
    const wanted = newPet(this.draft, this.petId);
    if (!wanted) return false;
    const { businessId } = this.salon;
    const sent = await this.sender.send("addingPet", wanted, async (attempt) => {
      try {
        return await this.session.desk.clients.addPet(wanted, this.clientId, businessId, attempt);
      } catch (error) {
        const failure = failureOf(error);
        if (failure.kind !== "invalid" || !failure.fields.includes("id")) throw error;
        const { pet } = await this.session.desk.clients.pet(this.petId, businessId);
        return { id: pet.id, name: pet.name, species: pet.species, size: pet.size, status: pet.status, alerts: [] };
      }
    });
    if (typeof sent === "string") return false;
    this.created = sent.saved;
    this.changed();
    return true;
  }
}
