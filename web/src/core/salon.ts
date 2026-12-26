import type { components } from "@/api/schema";
import type { StatusConflict, VisitStatus } from "./failure";
import { call } from "./http";
import { moneyFrom, type VisitMoney } from "./paymentsMoney";
import type { Language } from "./words";

export type { StatusConflict, VisitStatus };

/** One place where the salon works. A day is read for one location. */
export interface SalonLocation {
  id: string;
  name: string;
  /** The IANA name, such as "America/Puerto_Rico". The salon's day follows it, wherever the browser is. */
  timeZone: string;
}

/** A person who works at the salon, as far as Today needs to know them. */
export interface StaffMember {
  id: string;
  name: string;
  isGroomer: boolean;
  /** Owners accept what costs less than was agreed, so the app can say who to ask. */
  isOwner?: boolean;
}

export interface PersonRef {
  id: string;
  name: string;
}

/** A name the salon wrote in both languages, such as a service. */
export interface TwoNames {
  en: string;
  es: string;
}

export const nameIn = (names: TwoNames, language: Language): string => (language === "es" ? names.es : names.en);

export type AlertCode = components["schemas"]["AlertCode"];

/** Something staff must know before they handle the pet. */
export interface PetAlert {
  code: AlertCode;
  /** What the salon wrote, in the language they wrote it. */
  detail?: string;
  detailLanguage?: Language;
  /** The automatic translation of `detail` into the other language. */
  translation?: string;
}

/**
 * The note for a reader of this language: the translation first when the
 * salon wrote it in the other language, with the original under it.
 */
export function alertNote(alert: PetAlert, language: Language): { main: string; original?: string } | undefined {
  return alert.detail ? noteFor(alert.detail, alert.detailLanguage, alert.translation, language) : undefined;
}

/** A text of the salon for a reader of this language, by the same rule. */
export function noteFor(text: string, written: Language | undefined, translation: string | undefined, language: Language): { main: string; original?: string } {
  return !written || written === language || !translation ? { main: text } : { main: translation, original: text };
}

/** What can hurt the pet, another pet or a person, in the order it matters. A row carries these before anyone touches the pet. */
export const criticalCodes: readonly AlertCode[] = ["bites", "aggressive_with_dogs", "escape_risk", "heart_condition", "seizures", "allergies"];

const urgency = (alert: PetAlert): number => {
  const place = criticalCodes.indexOf(alert.code);
  return place < 0 ? criticalCodes.length : place;
};

/** Every alert, the critical ones first. The rest keep the order the salon wrote them in. */
export const inUrgency = (alerts: PetAlert[]): PetAlert[] => [...alerts].sort((one, other) => urgency(one) - urgency(other));

export const criticalAlerts = (visit: { alerts: PetAlert[] }): PetAlert[] => inUrgency(visit.alerts).filter((alert) => criticalCodes.includes(alert.code));

/** A step of a visit, as the server names the ones a person may take. */
export type VisitStep = components["schemas"]["NextAction"];
export type PetSize = components["schemas"]["PetSize"];

/** One pet's visit on one day: a row on Today. */
export interface DayVisit {
  id: string;
  status: VisitStatus;
  /** When the latest status change happened. For a visit nobody has moved yet, when it was booked. */
  statusSince: Date;
  dropOffFrom: Date;
  /** The same as `dropOffFrom` for an exact time; later for a window. */
  dropOffTo: Date;
  expectedPickupAt: Date;
  petId: string;
  petSize: PetSize;
  petName: string;
  breed?: string;
  /** A photo to know the pet by, when it has one. Its file is fetched through a short-lived address. */
  photoId?: string;
  alerts: PetAlert[];
  customerId: string;
  customerName: string;
  groomer?: PersonRef;
  bather?: PersonRef;
  services: TwoNames[];
  quotedFromCents: number;
  quotedToCents: number;
  isConfirmed: boolean;
  isPriceAccepted: boolean;
  dueCents: number;
  /** What the server lets this person do to the visit now. The app offers nothing else. */
  steps: VisitStep[];
}

/** How full the location is. */
export interface Occupancy {
  /** How many pets the location can hold. */
  holdingPlaces: number;
  /** Places taken right now by pets that are checked in and not yet picked up. */
  occupiedPlaces: number;
}

export type OccupancyLevel = "room" | "full" | "over";

export function occupancyLevel(occupancy: Occupancy): OccupancyLevel {
  if (occupancy.occupiedPlaces > occupancy.holdingPlaces) return "over";
  return occupancy.occupiedPlaces === occupancy.holdingPlaces ? "full" : "room";
}

/** Most urgent first. Today lists them in this order. */
export const attentionKinds = ["stillHereAfterClosing", "messageNotSent", "groomerLeft", "changeToReview", "notConfirmed"] as const;
export type AttentionKind = (typeof attentionKinds)[number];

/** One thing on the day that needs a person. */
export interface AttentionItem {
  kind: AttentionKind;
  /** The visit it is about, when there is one. */
  visitId?: string;
  /** The visit itself, for one that can be on a later day. */
  visit?: DayVisit;
}

/** Everything Today shows for one location on one date. */
export interface SalonDay {
  /** The date as the server names it, such as "2026-12-24". */
  serviceDate: string;
  /** In drop-off order. */
  visits: DayVisit[];
  occupancy: Occupancy;
  attention: AttentionItem[];
}

export interface VisitContact {
  id: string;
  name: string;
  phone?: string;
  isPrimary: boolean;
  mayPickUp: boolean;
}

export interface VisitEvent {
  id: string;
  status: VisitStatus;
  /** Where the visit stood before. Missing for the first entry. */
  from?: VisitStatus;
  /** When it happened, which can be earlier than when it was recorded. */
  at: Date;
  /** When the server heard of it. */
  recordedAt?: Date;
  actorId: string;
  /** Set when this entry corrects an earlier one. */
  correctionReason?: string;
}

export type DocumentKind = components["schemas"]["DocumentKind"];

/** One service on a visit and the range it was quoted at when it was booked. */
export interface BookedService {
  id: string;
  name: TwoNames;
  fromCents: number;
  toCents: number;
  isAddOn: boolean;
}

/** An extra charge from the salon's price list, such as matting. */
export interface Surcharge {
  id: string;
  name: TwoNames;
  amountCents: number;
}

/** The price a client said yes to, as the server keeps it. */
export interface Acceptance {
  /** The key of the try that recorded it. */
  id: string;
  by: string;
  method: AcceptanceMethod;
  at: Date;
}

/** How this pet is groomed, whatever the visit. */
export interface GroomPreference {
  text: string;
  language: Language;
  /** The automatic translation of `text` into the other language. */
  translation?: string;
  writtenAt: Date;
}

/** One visit in full: what the visit screen shows. */
export interface VisitDetail {
  visit: DayVisit;
  contacts: VisitContact[];
  /** Every status change, oldest first. */
  events: VisitEvent[];
  /** The total the customer accepted, once they have. */
  acceptedTotalCents?: number;
  /** What that total is made of, so a price agreed again starts from it. */
  acceptedLines?: PriceLine[];
  /** Who accepted the price in force, how and when. */
  acceptance?: Acceptance;
  /** What the pet's groom card says to do, and when it was written. */
  groomPreference?: GroomPreference;
  missingAgreements: TwoNames[];
  missingDocuments: DocumentKind[];
  cancellationReason?: string;
  /** What was booked, each with the range quoted for this pet. */
  services: BookedService[];
  /** What was paid so far, and who took the pet. */
  money?: VisitMoney;
}

/** How the grooming ended. */
export type ServiceOutcome = components["schemas"]["ServiceOutcome"];
export const serviceOutcomes: readonly ServiceOutcome[] = ["complete", "partial", "not_performed"];

/** How the client said yes to the price. */
export type AcceptanceMethod = components["schemas"]["AcceptanceMethod"];
export const acceptanceMethods: readonly AcceptanceMethod[] = ["in_person", "phone", "message"];

/** A step that moves a visit forward, or takes one back. */
export type VisitChange =
  | { kind: "checkIn" }
  /** The reason stays in the visit's history. */
  | { kind: "undoCheckIn"; reason: string }
  /** An owner gives a reason to start while something required is missing. */
  | { kind: "start"; exceptionReason?: string }
  | { kind: "markReady"; outcome: ServiceOutcome; reason?: string }
  /** A ready pet needs more work. The reason stays in the visit's history. */
  | { kind: "returnToGrooming"; reason: string };

export type PriceLine =
  | { kind: "service"; id: string; cents: number }
  /** The server keeps a reason with every extra charge. The app sends the charge's name. */
  | { kind: "surcharge"; id: string; cents: number; reason: string }
  /** What an owner takes off, as cents below zero. */
  | { kind: "discount"; cents: number; reason: string };

/** The price a client accepted, line by line. */
export interface AcceptedPrice {
  lines: PriceLine[];
  /** The listed contact who accepted, when it was one. */
  contactId?: string;
  acceptedBy: string;
  method: AcceptanceMethod;
}

/**
 * One try at a change. The server applies a try once, however often it
 * arrives, so a try that got no answer can be sent again as it is.
 */
export interface Attempt {
  /** A UUID. It names the try to the server. */
  key: string;
  /** When the person did it, which can be before the server hears of it. */
  at: Date;
}

/** The groups Today sorts the day into, in the order it shows them. */
export const dayGroups = ["arriving", "inSalon", "ready", "done", "noShows", "cancelled"] as const;
export type DayGroup = (typeof dayGroups)[number];

export function groupOf(status: VisitStatus): DayGroup {
  switch (status) {
    case "scheduled":
      return "arriving";
    case "checked_in":
    case "in_progress":
      return "inSalon";
    case "ready":
      return "ready";
    case "completed":
      return "done";
    case "no_show":
      return "noShows";
    case "cancelled":
      return "cancelled";
  }
}

/** The salon's day and its visits, in the app's own types. The live version calls the server; tests and scenes pass their own. */
export interface SalonAPI {
  locations(businessId: string): Promise<SalonLocation[]>;
  staff(businessId: string): Promise<StaffMember[]>;
  day(serviceDate: string, locationId: string, businessId: string): Promise<SalonDay>;
  visit(visitId: string, businessId: string): Promise<VisitDetail>;
  surcharges(businessId: string): Promise<Surcharge[]>;
  apply(change: VisitChange, visitId: string, businessId: string, attempt: Attempt): Promise<VisitDetail>;
  /** Answers with the total the client accepted. */
  accept(price: AcceptedPrice, visitId: string, businessId: string, attempt: Attempt): Promise<number>;
}

type Schemas = components["schemas"];

const attentionFrom: Record<Schemas["AttentionKind"], AttentionKind> = {
  unconfirmed_appointment: "notConfirmed",
  failed_message: "messageNotSent",
  flagged_change: "changeToReview",
  pet_on_site_after_closing: "stillHereAfterClosing",
  groomer_left: "groomerLeft",
};

export function visitFrom(row: Schemas["AppointmentRow"]): DayVisit {
  return {
    id: row.id,
    status: row.status,
    statusSince: new Date(row.statusSince),
    dropOffFrom: new Date(row.dropOffFrom),
    dropOffTo: new Date(row.dropOffTo),
    expectedPickupAt: new Date(row.expectedPickupAt),
    petId: row.pet.id,
    petSize: row.pet.size,
    petName: row.pet.name,
    ...(row.pet.breed ? { breed: row.pet.breed } : {}),
    ...(row.pet.photoId ? { photoId: row.pet.photoId } : {}),
    alerts: row.pet.alerts.map((alert) => ({
      code: alert.code,
      detail: alert.detail ?? undefined,
      detailLanguage: alert.detailLanguage ?? undefined,
      translation: alert.detailTranslation ?? undefined,
    })),
    customerId: row.customer.id,
    customerName: row.customer.name,
    groomer: row.groomer ?? undefined,
    bather: row.bather ?? undefined,
    services: row.serviceNames.map((name) => ({ en: name.nameEn, es: name.nameEs })),
    quotedFromCents: row.quotedFromCents,
    quotedToCents: row.quotedToCents,
    isConfirmed: row.confirmed,
    isPriceAccepted: row.priceAccepted,
    dueCents: row.dueCents,
    steps: row.nextActions,
  };
}

export function detailFrom(appointment: Schemas["Appointment"]): VisitDetail {
  const accepted = appointment.priceAcceptances.at(-1);
  const card = appointment.groomPreference;
  return {
    visit: visitFrom(appointment),
    contacts: appointment.contacts.map((contact) => ({
      id: contact.id,
      name: contact.name,
      phone: contact.phone ?? undefined,
      isPrimary: contact.isPrimary,
      mayPickUp: contact.mayPickUp,
    })),
    events: appointment.events.map((event) => ({
      id: event.id,
      status: event.toStatus,
      from: event.fromStatus ?? undefined,
      at: new Date(event.occurredAt),
      recordedAt: new Date(event.recordedAt),
      actorId: event.actorId,
      correctionReason: event.correctionReason ?? undefined,
    })),
    acceptedTotalCents: accepted?.totalCents,
    acceptedLines: accepted?.lines.flatMap((line): PriceLine[] => {
      if (line.kind === "service" && line.serviceId) return [{ kind: "service", id: line.serviceId, cents: line.amountCents }];
      if (line.kind === "discount") return [{ kind: "discount", cents: line.amountCents, reason: line.reason ?? line.labelEn }];
      if (line.kind !== "surcharge" || !line.surchargeId) return [];
      return [{ kind: "surcharge", id: line.surchargeId, cents: line.amountCents, reason: line.reason ?? line.labelEn }];
    }),
    acceptance: accepted && { id: accepted.id, by: accepted.acceptedByName, method: accepted.method, at: new Date(accepted.acceptedAt) },
    groomPreference: card && { text: card.text, language: card.language, translation: card.translation ?? undefined, writtenAt: new Date(card.writtenAt) },
    missingAgreements: appointment.requirements.missingAgreements.map((name) => ({ en: name.nameEn, es: name.nameEs })),
    missingDocuments: appointment.requirements.missingDocuments,
    cancellationReason: appointment.cancellationReason ?? undefined,
    services: appointment.services.map((service) => ({
      id: service.serviceId,
      name: { en: service.nameEn, es: service.nameEs },
      fromCents: service.quotedFromCents,
      toCents: service.quotedToCents,
      isAddOn: service.kind === "add_on",
    })),
    money: moneyFrom(appointment),
  };
}

export const liveSalon: SalonAPI = {
  async locations(businessId) {
    const answer = await call<Schemas["LocationList"]>("GET", `/businesses/${businessId}/locations`);
    return answer.body.items
      .filter((location) => location.archivedAt === null)
      .map((location) => ({ id: location.id, name: location.name, timeZone: location.timeZone }));
  },
  async staff(businessId) {
    const answer = await call<Schemas["MemberList"]>("GET", `/businesses/${businessId}/members`);
    return answer.body.items
      // Someone invited who has not signed in yet already takes pets, and tips.
      .filter((member) => member.status !== "removed")
      .map((member) => ({ id: member.id, name: member.name, isGroomer: member.isGroomer, isOwner: member.isOwner }));
  },
  async day(serviceDate, locationId, businessId) {
    const answer = await call<Schemas["Day"]>("GET", `/businesses/${businessId}/locations/${locationId}/days/${serviceDate}`);
    return {
      serviceDate: answer.body.serviceDate,
      visits: answer.body.appointments.map(visitFrom),
      occupancy: { holdingPlaces: answer.body.occupancy.holdingPlaces, occupiedPlaces: answer.body.occupancy.occupiedPlaces },
      attention: answer.body.attention.map((item) => ({
        kind: attentionFrom[item.kind],
        visitId: item.appointmentId ?? undefined,
        ...(item.appointment ? { visit: visitFrom(item.appointment) } : {}),
      })),
    };
  },
  async visit(visitId, businessId) {
    return detailFrom((await call<Schemas["Appointment"]>("GET", `/businesses/${businessId}/appointments/${visitId}`)).body);
  },
  async surcharges(businessId) {
    const answer = await call<Schemas["SurchargeList"]>("GET", `/businesses/${businessId}/surcharges`);
    return answer.body.items
      .filter((surcharge) => surcharge.retiredAt === null)
      .map((surcharge) => ({
        id: surcharge.id,
        name: { en: surcharge.nameEn, es: surcharge.nameEs },
        amountCents: surcharge.amountCents,
      }));
  },
  async apply(change, visitId, businessId, attempt) {
    const occurredAt = attempt.at.toISOString();
    const base = `/businesses/${businessId}/appointments/${visitId}`;
    const send = (path: string, body: object) =>
      call<Schemas["Appointment"]>("POST", base + path, { body, idempotencyKey: attempt.key });
    let answer;
    switch (change.kind) {
      case "checkIn":
        answer = await send("/check-in", { occurredAt } satisfies Schemas["CheckInBody"]);
        break;
      case "undoCheckIn":
        answer = await send("/check-in/undo", { occurredAt, reason: change.reason } satisfies Schemas["UndoCheckInBody"]);
        break;
      case "start":
        answer = await send("/start", {
          occurredAt,
          ...(change.exceptionReason ? { exceptionReason: change.exceptionReason } : {}),
        } satisfies Schemas["StartGroomingBody"]);
        break;
      case "markReady":
        answer = await send("/ready", {
          occurredAt,
          outcome: change.outcome,
          ...(change.reason ? { outcomeReason: change.reason } : {}),
          // Nothing sends messages yet, so the app never asks for one.
          notifyCustomer: false,
        } satisfies Schemas["MarkReadyBody"]);
        break;
      case "returnToGrooming":
        answer = await send("/return-to-grooming", { occurredAt, reason: change.reason, notifyCustomer: false } satisfies Schemas["ReturnToGroomingBody"]);
        break;
    }
    return detailFrom(answer.body);
  },
  async accept(price, visitId, businessId, attempt) {
    const body: Schemas["AcceptPriceBody"] = {
      // The try's key names the acceptance, so one try can never record two.
      id: attempt.key,
      lines: price.lines.map((line): Schemas["NewPriceLine"] => {
        switch (line.kind) {
          case "service":
            return { kind: "service", serviceId: line.id, amountCents: line.cents };
          case "surcharge":
            return { kind: "surcharge", surchargeId: line.id, amountCents: line.cents, reason: line.reason };
          case "discount":
            return { kind: "discount", amountCents: line.cents, reason: line.reason };
        }
      }),
      ...(price.contactId ? { acceptedByContactId: price.contactId } : {}),
      acceptedByName: price.acceptedBy,
      method: price.method,
      acceptedAt: attempt.at.toISOString(),
    };
    const answer = await call<Schemas["PriceAcceptance"]>(
      "POST",
      `/businesses/${businessId}/appointments/${visitId}/price-acceptances`,
      { body, idempotencyKey: attempt.key },
    );
    return answer.body.totalCents;
  },
};
