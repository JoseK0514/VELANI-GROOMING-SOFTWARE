import type { components } from "@/api/schema";
import { fail } from "./failure";
import { call, whileSignedIn } from "./http";
import { type AlertCode, type Attempt, type DayVisit, type DocumentKind, type PetAlert, type ServiceOutcome, type TwoNames, visitFrom } from "./salon";
import type { Language } from "./words";

type Schemas = components["schemas"];

export type Species = Schemas["Species"];
export const speciesList: readonly Species[] = ["dog", "cat", "other"];

export type PetSize = Schemas["PetSize"];
export const petSizes: readonly PetSize[] = ["small", "medium", "large", "extra_large"];

export type PetStatus = Schemas["PetStatus"];

/** How a contact gets the salon's messages. */
export type ContactChannel = Schemas["ContactChannel"];
export const contactChannels: readonly ContactChannel[] = ["sms", "whatsapp", "email"];

export type ConsentKind = Schemas["ConsentKind"];
export const consentKinds: readonly ConsentKind[] = ["appointment_messages", "marketing_messages", "report_card_photos", "marketing_photos"];

/** How the client gave the answer. */
export type ConsentSource = Schemas["ConsentSource"];
export const consentSources: readonly ConsentSource[] = ["in_person", "phone", "written"];

export type DocumentState = Schemas["DocumentState"];
export type NoteKind = Schemas["NoteKind"];
export const noteKinds: readonly NoteKind[] = ["instructions", "internal", "condition", "incident", "report_card"];
export type PhotoKind = Schemas["PhotoKind"];
export const photoKinds: readonly PhotoKind[] = ["condition", "report_card"];
export type FilePurpose = Schemas["UploadPurpose"];
export type FileType = Schemas["CreateUploadBody"]["contentType"];
export type SignatureMethod = Schemas["SignatureMethod"];

export const alertCodes: readonly AlertCode[] = [
  "bites",
  "nervous",
  "aggressive_with_dogs",
  "escape_risk",
  "sensitive_handling",
  "senior",
  "heart_condition",
  "seizures",
  "allergies",
  "skin_condition",
  "joint_pain",
  "other",
];

/** One page of a list. `next` asks for the page after it. */
export interface ListPage<T> {
  items: T[];
  next?: string;
}

/** A pet as lists show it. */
export interface PetRow {
  id: string;
  name: string;
  species: Species;
  size: PetSize;
  status: PetStatus;
  alerts: AlertCode[];
}

/** A client in the list. */
export interface ClientRow {
  id: string;
  name: string;
  isArchived: boolean;
  phone?: string;
  pets: PetRow[];
}

export interface ClientContact {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  channel?: ContactChannel;
  language: Language;
  isPrimary: boolean;
  mayPickUp: boolean;
  isEmergency: boolean;
  isArchived: boolean;
  version: number;
}

/** The latest answer to one question about messages or photos. */
export interface Consent {
  kind: ConsentKind;
  granted: boolean;
  source: ConsentSource;
  at: Date;
  contactId?: string;
  petId?: string;
}

/** A visit the pet went home from with money still owed. */
export interface UnpaidVisit {
  id: string;
  /** "2026-12-24". */
  serviceDate: string;
  petName: string;
  dueCents: number;
}

/** A household in full. */
export interface ClientDetail {
  id: string;
  name: string;
  isArchived: boolean;
  /** Set when this client was merged into another one, which took over everything. */
  mergedInto?: string;
  version: number;
  contacts: ClientContact[];
  pets: PetRow[];
  noShows: number;
  consents: Consent[];
  /** The oldest first. Not there for a groomer, who does not see what a household owes. */
  unpaid?: UnpaidVisit[];
}

export interface PetFacts {
  id: string;
  clientId: string;
  name: string;
  species: Species;
  size: PetSize;
  breed?: string;
  coat?: string;
  weightGrams?: number;
  /** "2021-04-30". */
  birthDate?: string;
  isBirthDateApproximate: boolean;
  status: PetStatus;
  preferences?: string;
  preferencesLanguage?: Language;
  preferencesTranslation?: string;
  preferredGroomerId?: string;
  intervalWeeks?: number;
  version: number;
}

/** An alert on a pet's own page, where it can be removed. */
export interface PetAlertRecord extends PetAlert {
  id: string;
}

/** This pet's own price or time for a service, instead of the catalog's. */
export interface PetPrice {
  serviceId: string;
  priceCents?: number;
  minutes?: number;
}

export interface PetDocument {
  id: string;
  kind: DocumentKind;
  label?: string;
  state: DocumentState;
  /** "2027-04-30". */
  expiresOn?: string;
  rejectionReason?: string;
  addedAt: Date;
}

export interface PetDetail {
  pet: PetFacts;
  alerts: PetAlertRecord[];
  prices: PetPrice[];
  documents: PetDocument[];
  /** One entry for each kind of document the salon requires. */
  required: { kind: DocumentKind; state: DocumentState }[];
}

export interface PetNote {
  id: string;
  kind: NoteKind;
  text: string;
  language: Language;
  translation?: string;
  authorId: string;
  at: Date;
}

export interface PetPhoto {
  id: string;
  kind: PhotoKind;
  at: Date;
}

/** A visit that ended. */
export interface PastVisit {
  visitId: string;
  /** "2026-12-24". */
  serviceDate: string;
  outcome?: ServiceOutcome;
  services: TwoNames[];
}

/** What a groomer reads before grooming: how the last visits went. */
export interface GroomCard {
  latest?: PastVisit & { notes: PetNote[]; photos: PetPhoto[] };
  /** Newest first. */
  earlier: PastVisit[];
}

/** An agreement in the salon's own words, as it reads now. */
export interface SalonAgreement {
  id: string;
  name: TwoNames;
  isRequired: boolean;
  /** Nobody is asked to sign it any more. */
  isRetired: boolean;
  /** Names the text the client reads. A signature is for this text. */
  versionId: string;
  text: TwoNames;
}

/** Somebody's signature under one text of an agreement. */
export interface AgreementSignature {
  id: string;
  agreementId: string;
  versionId: string;
  /** Set when it covers one pet and not the whole household. */
  petId?: string;
  name: string;
  at: Date;
}

export interface SalonService {
  id: string;
  name: TwoNames;
  prices: { size: PetSize; fromCents: number; toCents: number }[];
}

// ── What staff write ────────────────────────────────────────────────────────

export interface ContactFields {
  name: string;
  phone?: string;
  email?: string;
  channel?: ContactChannel;
  language: Language;
  isPrimary: boolean;
  mayPickUp: boolean;
  isEmergency: boolean;
}

export interface NewPet {
  id: string;
  name: string;
  species: Species;
  size: PetSize;
}

export interface NewClient {
  id: string;
  name: string;
  contact: { id: string; phone: string; language: Language; channel?: ContactChannel };
  pet: NewPet;
}

export interface CreatedClient {
  client: ClientDetail;
  /** Other clients with the same phone or email. */
  duplicates: ClientRow[];
}

export interface PetFields {
  name: string;
  species: Species;
  size: PetSize;
  breed?: string;
  coat?: string;
  weightGrams?: number;
  birthDate?: string;
  isBirthDateApproximate: boolean;
  preferences?: string;
  preferencesLanguage?: Language;
  preferredGroomerId?: string;
  intervalWeeks?: number;
}

/** One change to a client, a pet or their records. */
export type ClientsChange =
  | { kind: "renameClient"; clientId: string; version: number; name: string }
  | { kind: "archiveClient"; clientId: string; version: number; archived: boolean }
  /** Everything `clientId` has moves to `intoId`, and `clientId` is gone. */
  | { kind: "mergeClient"; clientId: string; intoId: string }
  | { kind: "addContact"; clientId: string; contact: ContactFields }
  | { kind: "editContact"; clientId: string; contactId: string; version: number; contact: ContactFields }
  | { kind: "removeContact"; clientId: string; contactId: string; version: number }
  | { kind: "recordConsent"; clientId: string; consent: ConsentKind; granted: boolean; source: ConsentSource; contactId?: string }
  | {
      kind: "sign";
      clientId: string;
      versionId: string;
      contactId?: string;
      name: string;
      language: Language;
      method: SignatureMethod;
      uploadId: string;
    }
  | { kind: "editPet"; petId: string; version: number; pet: PetFields }
  | { kind: "setPetStatus"; petId: string; version: number; status: PetStatus }
  | { kind: "addAlert"; petId: string; code: AlertCode; detail?: string; language: Language }
  | { kind: "removeAlert"; petId: string; alertId: string }
  | { kind: "setPrices"; petId: string; prices: PetPrice[] }
  | { kind: "addNote"; petId: string; note: NoteKind; text: string; language: Language }
  | { kind: "addPhoto"; petId: string; photo: PhotoKind; uploadId: string; visitId?: string }
  | { kind: "addDocument"; petId: string; document: DocumentKind; uploadId: string; label?: string; expiresOn?: string }
  | { kind: "acceptDocument"; documentId: string; expiresOn?: string }
  | { kind: "refuseDocument"; documentId: string; reason: string };

/** Where one file goes, and the headers that have to go with it exactly as they are. */
export interface UploadTicket {
  url: string;
  headers: Record<string, string>;
  expiresAt: Date;
}

export type FileRef = { kind: "document" | "photo"; id: string };

/** What the app asks the server about clients, their pets and their files. */
export interface ClientsAPI {
  clients(search: string, cursor: string | undefined, businessId: string): Promise<ListPage<ClientRow>>;
  client(clientId: string, businessId: string): Promise<ClientDetail>;
  /** Every visit of a client or a pet, in drop-off order. */
  visits(of: { clientId: string } | { petId: string }, cursor: string | undefined, businessId: string): Promise<ListPage<DayVisit>>;
  /** Every agreement, with the ones that are no longer signed. */
  agreements(businessId: string): Promise<SalonAgreement[]>;
  /** What a household signed, the newest first. Only the office reads it. */
  signatures(clientId: string, cursor: string | undefined, businessId: string): Promise<ListPage<AgreementSignature>>;
  services(businessId: string): Promise<SalonService[]>;
  pet(petId: string, businessId: string): Promise<PetDetail>;
  groomCard(petId: string, businessId: string): Promise<GroomCard>;
  notes(petId: string, cursor: string | undefined, businessId: string): Promise<ListPage<PetNote>>;
  /** A pet's photos, the newest first. */
  photos(petId: string, cursor: string | undefined, businessId: string): Promise<ListPage<PetPhoto>>;
  /** A private address that opens one file for a few minutes. */
  fileAddress(file: FileRef, businessId: string): Promise<string>;
  createClient(client: NewClient, businessId: string, attempt: Attempt): Promise<CreatedClient>;
  addPet(pet: NewPet, clientId: string, businessId: string, attempt: Attempt): Promise<PetRow>;
  apply(change: ClientsChange, businessId: string, attempt: Attempt): Promise<void>;
  openUpload(uploadId: string, purpose: FilePurpose, type: FileType, size: number, businessId: string): Promise<UploadTicket>;
  /** Sends the file's bytes to the salon's private storage. `onProgress` gets a share from 0 to 1. */
  sendFile(ticket: UploadTicket, file: Blob, onProgress: (share: number) => void): Promise<void>;
}

// ── The server's answers in the app's own types ─────────────────────────────

const petRow = (pet: Schemas["PetSummary"]): PetRow => ({
  id: pet.id,
  name: pet.name,
  species: pet.species,
  size: pet.size,
  status: pet.status,
  alerts: pet.alertCodes,
});

const clientRow = (client: Schemas["CustomerSummary"]): ClientRow => ({
  id: client.id,
  name: client.name,
  isArchived: client.archivedAt !== null,
  phone: client.primaryContact?.phone ?? undefined,
  pets: client.pets.map(petRow),
});

export const unpaidVisits = (client: Schemas["Customer"]): UnpaidVisit[] | undefined =>
  client.unpaidVisits?.map((visit) => ({ id: visit.appointmentId, serviceDate: visit.serviceDate, petName: visit.petName, dueCents: visit.dueCents }));

const clientDetail = (client: Schemas["Customer"]): ClientDetail => ({
  id: client.id,
  name: client.name,
  isArchived: client.archivedAt !== null,
  mergedInto: client.mergedIntoId ?? undefined,
  version: client.version,
  contacts: client.contacts.map((contact) => ({
    id: contact.id,
    name: contact.name,
    phone: contact.phone ?? undefined,
    email: contact.email ?? undefined,
    channel: contact.channel ?? undefined,
    language: contact.language,
    isPrimary: contact.isPrimary,
    mayPickUp: contact.mayPickUp,
    isEmergency: contact.isEmergency,
    isArchived: contact.archivedAt !== null,
    version: contact.version,
  })),
  pets: client.pets.map(petRow),
  noShows: client.noShowCount,
  consents: client.consents.map((consent) => ({
    kind: consent.kind,
    granted: consent.granted,
    source: consent.source,
    at: new Date(consent.recordedAt),
    contactId: consent.contactId ?? undefined,
    petId: consent.petId ?? undefined,
  })),
  unpaid: unpaidVisits(client),
});

const note = (one: Schemas["Note"]): PetNote => ({
  id: one.id,
  kind: one.kind,
  text: one.body,
  language: one.language,
  translation: one.translation ?? undefined,
  authorId: one.authorId,
  at: new Date(one.writtenAt),
});

const photo = (one: Schemas["Photo"]): PetPhoto => ({ id: one.id, kind: one.kind, at: new Date(one.takenAt) });

const pastVisit = (visit: Schemas["VisitSummary"]): PastVisit => ({
  visitId: visit.appointmentId,
  serviceDate: visit.serviceDate,
  outcome: visit.outcome ?? undefined,
  services: visit.serviceNames.map((name) => ({ en: name.nameEn, es: name.nameEs })),
});

const petDetail = (profile: Schemas["PetProfile"]): PetDetail => ({
  pet: {
    id: profile.pet.id,
    clientId: profile.pet.customerId,
    name: profile.pet.name,
    species: profile.pet.species,
    size: profile.pet.size,
    breed: profile.pet.breed ?? undefined,
    coat: profile.pet.coatType ?? undefined,
    weightGrams: profile.pet.weightGrams ?? undefined,
    birthDate: profile.pet.birthDate ?? undefined,
    isBirthDateApproximate: profile.pet.birthDateIsApproximate,
    status: profile.pet.status,
    preferences: profile.pet.preferences ?? undefined,
    preferencesLanguage: profile.pet.preferencesLanguage ?? undefined,
    preferencesTranslation: profile.pet.preferencesTranslation ?? undefined,
    preferredGroomerId: profile.pet.preferredGroomerId ?? undefined,
    intervalWeeks: profile.pet.usualIntervalWeeks ?? undefined,
    version: profile.pet.version,
  },
  alerts: profile.alerts.map((alert) => ({
    id: alert.id,
    code: alert.code,
    detail: alert.detail ?? undefined,
    detailLanguage: alert.detailLanguage ?? undefined,
    translation: alert.detailTranslation ?? undefined,
  })),
  prices: profile.servicePrices.map((price) => ({
    serviceId: price.serviceId,
    priceCents: price.priceCents ?? undefined,
    minutes: price.durationMinutes ?? undefined,
  })),
  documents: profile.documents.map((document) => ({
    id: document.id,
    kind: document.kind,
    label: document.label ?? undefined,
    state: document.state,
    expiresOn: document.expiresOn ?? undefined,
    rejectionReason: document.rejectionReason ?? undefined,
    addedAt: new Date(document.createdAt),
  })),
  required: profile.requiredDocuments,
});

const query = (values: Record<string, string | undefined>): string => {
  const filled = Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== "");
  return filled.length > 0 ? `?${new URLSearchParams(filled).toString()}` : "";
};

/** A field that holds something, or null to say it is empty now. */
const orNull = <T>(value: T | undefined): T | null => value ?? null;

/** The request that makes one change: its method, its address under the salon, and its body. */
export function requestFor(change: ClientsChange, attempt: Attempt): { method: string; path: string; body?: object } {
  // The try's key names the new record, so one try can never make two.
  const id = attempt.key;
  switch (change.kind) {
    case "renameClient":
      return {
        method: "PATCH",
        path: `/customers/${change.clientId}`,
        body: { version: change.version, name: change.name } satisfies Schemas["UpdateCustomerBody"],
      };
    case "archiveClient":
      return {
        method: "PATCH",
        path: `/customers/${change.clientId}`,
        body: { version: change.version, archived: change.archived } satisfies Schemas["UpdateCustomerBody"],
      };
    case "mergeClient":
      return {
        method: "POST",
        path: `/customers/${change.clientId}/merge`,
        body: { intoCustomerId: change.intoId } satisfies Schemas["MergeCustomersBody"],
      };
    case "addContact":
      return {
        method: "POST",
        path: `/customers/${change.clientId}/contacts`,
        body: { id, ...change.contact } satisfies Schemas["CreateContactBody"],
      };
    case "editContact":
      return {
        method: "PATCH",
        path: `/customers/${change.clientId}/contacts/${change.contactId}`,
        body: {
          version: change.version,
          ...change.contact,
          phone: orNull(change.contact.phone),
          email: orNull(change.contact.email),
          channel: orNull(change.contact.channel),
        } satisfies Schemas["UpdateContactBody"],
      };
    case "removeContact":
      return {
        method: "PATCH",
        path: `/customers/${change.clientId}/contacts/${change.contactId}`,
        body: { version: change.version, archived: true } satisfies Schemas["UpdateContactBody"],
      };
    case "recordConsent":
      return {
        method: "POST",
        path: `/customers/${change.clientId}/consents`,
        body: {
          id,
          kind: change.consent,
          granted: change.granted,
          source: change.source,
          contactId: change.contactId,
        } satisfies Schemas["RecordConsentBody"],
      };
    case "sign":
      return {
        method: "POST",
        path: `/customers/${change.clientId}/signatures`,
        body: {
          id,
          agreementVersionId: change.versionId,
          contactId: change.contactId,
          signedName: change.name,
          language: change.language,
          method: change.method,
          uploadId: change.uploadId,
          signedAt: attempt.at.toISOString(),
        } satisfies Schemas["SignAgreementBody"],
      };
    case "editPet":
      return {
        method: "PATCH",
        path: `/pets/${change.petId}`,
        body: {
          version: change.version,
          name: change.pet.name,
          species: change.pet.species,
          size: change.pet.size,
          breed: orNull(change.pet.breed),
          coatType: orNull(change.pet.coat),
          weightGrams: orNull(change.pet.weightGrams),
          birthDate: orNull(change.pet.birthDate),
          birthDateIsApproximate: change.pet.isBirthDateApproximate,
          preferences: orNull(change.pet.preferences),
          preferencesLanguage: change.pet.preferences ? change.pet.preferencesLanguage : undefined,
          preferredGroomerId: orNull(change.pet.preferredGroomerId),
          usualIntervalWeeks: orNull(change.pet.intervalWeeks),
        } satisfies Schemas["UpdatePetBody"],
      };
    case "setPetStatus":
      return {
        method: "PATCH",
        path: `/pets/${change.petId}`,
        body: { version: change.version, status: change.status } satisfies Schemas["UpdatePetBody"],
      };
    case "addAlert":
      return {
        method: "POST",
        path: `/pets/${change.petId}/alerts`,
        body: {
          id,
          code: change.code,
          detail: change.detail,
          detailLanguage: change.detail ? change.language : undefined,
        } satisfies Schemas["AddPetAlertBody"],
      };
    case "removeAlert":
      return { method: "POST", path: `/pets/${change.petId}/alerts/${change.alertId}/remove` };
    case "setPrices":
      return {
        method: "PUT",
        path: `/pets/${change.petId}/service-prices`,
        body: {
          prices: change.prices.map((price) => ({
            serviceId: price.serviceId,
            priceCents: orNull(price.priceCents),
            durationMinutes: orNull(price.minutes),
          })),
        } satisfies Schemas["ReplacePetServicePricesBody"],
      };
    case "addNote":
      return {
        method: "POST",
        path: `/pets/${change.petId}/notes`,
        body: {
          id,
          kind: change.note,
          body: change.text,
          language: change.language,
          writtenAt: attempt.at.toISOString(),
        } satisfies Schemas["AddNoteBody"],
      };
    case "addPhoto":
      return {
        method: "POST",
        path: `/pets/${change.petId}/photos`,
        body: {
          id,
          kind: change.photo,
          uploadId: change.uploadId,
          takenAt: attempt.at.toISOString(),
          appointmentId: change.visitId,
        } satisfies Schemas["AddPhotoBody"],
      };
    case "addDocument":
      return {
        method: "POST",
        path: `/pets/${change.petId}/documents`,
        body: {
          id,
          kind: change.document,
          uploadId: change.uploadId,
          label: change.label,
          expiresOn: change.expiresOn,
        } satisfies Schemas["CreateDocumentBody"],
      };
    case "acceptDocument":
      return {
        method: "POST",
        path: `/documents/${change.documentId}/review`,
        body: { decision: "accepted", expiresOn: change.expiresOn } satisfies Schemas["ReviewDocumentBody"],
      };
    case "refuseDocument":
      return {
        method: "POST",
        path: `/documents/${change.documentId}/review`,
        body: { decision: "rejected", rejectionReason: change.reason } satisfies Schemas["ReviewDocumentBody"],
      };
  }
}

/** How long a file may stand still on its way before the app calls it lost. */
const stalledMs = 30_000;

export const liveClients: ClientsAPI = {
  async clients(search, cursor, businessId) {
    const answer = await call<Schemas["CustomerPage"]>("GET", `/businesses/${businessId}/customers${query({ search, cursor })}`);
    return { items: answer.body.items.map(clientRow), next: answer.body.nextCursor ?? undefined };
  },
  async client(clientId, businessId) {
    return clientDetail((await call<Schemas["Customer"]>("GET", `/businesses/${businessId}/customers/${clientId}`)).body);
  },
  async visits(of, cursor, businessId) {
    const whose = "petId" in of ? { petId: of.petId } : { customerId: of.clientId };
    const answer = await call<Schemas["AppointmentRowPage"]>("GET", `/businesses/${businessId}/appointments${query({ ...whose, cursor, limit: "100" })}`);
    return { items: answer.body.items.map(visitFrom), next: answer.body.nextCursor ?? undefined };
  },
  async agreements(businessId) {
    const answer = await call<Schemas["AgreementList"]>("GET", `/businesses/${businessId}/agreements`);
    return answer.body.items.map((agreement) => ({
      id: agreement.id,
      name: { en: agreement.nameEn, es: agreement.nameEs },
      isRequired: agreement.required,
      isRetired: agreement.retiredAt !== null,
      versionId: agreement.currentVersion.id,
      text: { en: agreement.currentVersion.textEn, es: agreement.currentVersion.textEs },
    }));
  },
  async signatures(clientId, cursor, businessId) {
    const answer = await call<Schemas["AgreementSignaturePage"]>("GET", `/businesses/${businessId}/customers/${clientId}/signatures${query({ cursor, limit: "100" })}`);
    return {
      items: answer.body.items.map((signature) => ({
        id: signature.id,
        agreementId: signature.agreementId,
        versionId: signature.agreementVersionId,
        petId: signature.petId ?? undefined,
        name: signature.signedName,
        at: new Date(signature.signedAt),
      })),
      next: answer.body.nextCursor ?? undefined,
    };
  },
  async services(businessId) {
    const answer = await call<Schemas["ServiceList"]>("GET", `/businesses/${businessId}/services`);
    return answer.body.items.map((service) => ({
      id: service.id,
      name: { en: service.nameEn, es: service.nameEs },
      prices: service.prices.map((price) => ({ size: price.size, fromCents: price.priceFromCents, toCents: price.priceToCents })),
    }));
  },
  async pet(petId, businessId) {
    return petDetail((await call<Schemas["PetProfile"]>("GET", `/businesses/${businessId}/pets/${petId}`)).body);
  },
  async groomCard(petId, businessId) {
    const card = (await call<Schemas["GroomCard"]>("GET", `/businesses/${businessId}/pets/${petId}/groom-card`)).body;
    return {
      latest: card.latestVisit
        ? { ...pastVisit(card.latestVisit), notes: card.latestVisit.notes.map(note), photos: card.latestVisit.photos.map(photo) }
        : undefined,
      earlier: card.earlierVisits.map(pastVisit),
    };
  },
  async notes(petId, cursor, businessId) {
    const answer = await call<Schemas["NotePage"]>("GET", `/businesses/${businessId}/pets/${petId}/notes${query({ cursor, limit: "20" })}`);
    return { items: answer.body.items.map(note), next: answer.body.nextCursor ?? undefined };
  },
  async photos(petId, cursor, businessId) {
    const answer = await call<Schemas["PhotoPage"]>("GET", `/businesses/${businessId}/pets/${petId}/photos${query({ cursor, limit: "12" })}`);
    return { items: answer.body.items.map(photo), next: answer.body.nextCursor ?? undefined };
  },
  async fileAddress(file, businessId) {
    return (await call<Schemas["FileUrl"]>("GET", `/businesses/${businessId}/${file.kind}s/${file.id}/url`)).body.url;
  },
  async createClient(client, businessId, attempt) {
    const body: Schemas["CreateCustomerBody"] = {
      id: client.id,
      name: client.name,
      contacts: [
        {
          id: client.contact.id,
          name: client.name,
          phone: client.contact.phone,
          language: client.contact.language,
          channel: client.contact.channel,
          mayPickUp: true,
          isEmergency: false,
        },
      ],
      pets: [{ ...client.pet, birthDateIsApproximate: false }],
    };
    const answer = await call<Schemas["CreatedCustomer"]>("POST", `/businesses/${businessId}/customers`, { body, idempotencyKey: attempt.key });
    return { client: clientDetail(answer.body.customer), duplicates: answer.body.possibleDuplicates.map(clientRow) };
  },
  async addPet(pet, clientId, businessId, attempt) {
    const body: Schemas["NewPet"] = { ...pet, birthDateIsApproximate: false };
    const made = (await call<Schemas["Pet"]>("POST", `/businesses/${businessId}/customers/${clientId}/pets`, { body, idempotencyKey: attempt.key })).body;
    return { id: made.id, name: made.name, species: made.species, size: made.size, status: made.status, alerts: [] };
  },
  async apply(change, businessId, attempt) {
    const { method, path, body } = requestFor(change, attempt);
    await call(method, `/businesses/${businessId}${path}`, { body, idempotencyKey: attempt.key });
  },
  async openUpload(uploadId, purpose, type, size, businessId) {
    const body: Schemas["CreateUploadBody"] = { id: uploadId, purpose, contentType: type, byteSize: size };
    // The upload's own id already names it. Each ask is new, because an old answer holds an address that may have expired.
    const answer = await call<Schemas["Upload"]>("POST", `/businesses/${businessId}/uploads`, { body, idempotencyKey: crypto.randomUUID() });
    return { url: answer.body.uploadUrl, headers: answer.body.headers as Record<string, string>, expiresAt: new Date(answer.body.expiresAt) };
  },
  sendFile(ticket, file, onProgress) {
    // fetch cannot say how much of a body has left, and a person on a slow connection needs to see it move.
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      let watch: ReturnType<typeof setTimeout>;
      const wait = () => {
        clearTimeout(watch);
        watch = setTimeout(() => request.abort(), stalledMs);
      };
      request.upload.onprogress = (event) => {
        wait();
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
      };
      request.onload = () => {
        clearTimeout(watch);
        // 412 says this file is already there: an earlier try arrived and its answer was lost.
        if ((request.status >= 200 && request.status < 300) || request.status === 412) resolve();
        else reject(fail({ kind: "unexpected", status: request.status }));
      };
      request.onerror = request.onabort = () => {
        clearTimeout(watch);
        reject(fail(navigator.onLine === false ? { kind: "offline" } : { kind: "noAnswer" }));
      };
      whileSignedIn().addEventListener("abort", () => request.abort(), { once: true });
      request.open("PUT", ticket.url);
      for (const [name, value] of Object.entries(ticket.headers)) request.setRequestHeader(name, value);
      wait();
      request.send(file);
    });
  },
};
