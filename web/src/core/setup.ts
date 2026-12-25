import type { components } from "@/api/schema";
import type { Roles } from "./account";
import { APIError } from "./failure";
import { call } from "./http";
import type { Attempt, TwoNames } from "./salon";
import type { Language } from "./words";

/** The salon's own settings. */
export interface SalonSettings {
  name: string;
  /** For a client whose own language is not known yet. */
  language: Language;
  offersWindows: boolean;
  offersExactTimes: boolean;
  largeDogsCountDouble: boolean;
  commissionAfterDiscounts: boolean;
  requiresVaccinationRecord: boolean;
  /** Undefined means no limit. */
  noShowLimit: number | undefined;
  version: number;
}

/** One day the salon opens. 0 is Sunday. Times are "HH:MM" on the salon's clock. */
export interface DayHours {
  weekday: number;
  opensAt: string;
  closesAt: string;
}

/** A window clients can choose to arrive in. The same windows hold every day the salon opens. */
export interface DropOffWindow {
  id: string;
  opensAt: string;
  closesAt: string;
}

export interface SetupLocation {
  id: string;
  name: string;
  timeZone: string;
  /** How many pets it can hold at once. */
  places: number;
  address: string | undefined;
  phone: string | undefined;
  isArchived: boolean;
  version: number;
  hours: DayHours[];
  windows: DropOffWindow[];
}

export type PetSize = "small" | "medium" | "large" | "extra_large";
export const petSizes: readonly PetSize[] = ["small", "medium", "large", "extra_large"];

/** What a service costs for one size of pet. Equal ends are one fixed price. */
export interface SizePrice {
  size: PetSize;
  fromCents: number;
  toCents: number;
}

export type ServiceKind = "main" | "add_on";

export interface SalonService {
  id: string;
  name: TwoNames;
  kind: ServiceKind;
  bathMinutes: number;
  finishMinutes: number;
  /** A size without a price is a size the service is not offered for. */
  prices: SizePrice[];
  isRetired: boolean;
  version: number;
}

export interface ExtraCharge {
  id: string;
  name: TwoNames;
  amountCents: number;
  isRetired: boolean;
  version: number;
}

export const agreementKinds = ["matted_pet_release", "emergency_vet_authorization", "photo_consent", "cancellation_policy", "other"] as const;
export type AgreementKind = (typeof agreementKinds)[number];

export interface SalonAgreement {
  id: string;
  kind: AgreementKind;
  name: TwoNames;
  /** Grooming cannot start until it is signed. */
  isRequired: boolean;
  isRetired: boolean;
  version: number;
  /** The text in force: its id, its number, and the words in both languages. */
  textId: string;
  number: number;
  text: TwoNames;
}

export interface Shift {
  id: string;
  locationId: string;
  weekday: number;
  startsAt: string;
  endsAt: string;
}

export type MemberStatus = "invited" | "active" | "removed";

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  status: MemberStatus;
  /** When the email that says they were invited last went out. */
  invitationSentAt: Date | undefined;
  roles: Roles;
  /** Undefined means no limit. */
  maxPetsPerDay: number | undefined;
  maxPetsAtOnce: number | undefined;
  /** Hundredths of a percent: 4000 is 40%. */
  commissionBps: number | undefined;
  version: number;
  shifts: Shift[];
  serviceIds: string[];
}

/** Whole days a person is away. Days are "YYYY-MM-DD" on the salon's calendar. */
export interface TimeOff {
  id: string;
  memberId: string;
  firstDay: string;
  lastDay: string;
  note: string | undefined;
}

/** Everything the salon has set up, as the server last described it. */
export interface SetupBook {
  salon: SalonSettings;
  locations: SetupLocation[];
  services: SalonService[];
  charges: ExtraCharge[];
  agreements: SalonAgreement[];
  /** The people whose details this person may see: everyone for an owner and front desk, only themselves for a groomer. */
  members: TeamMember[];
  timeOff: TimeOff[];
}

/**
 * One change to what the salon has set up. A change to something that exists
 * carries all of it, with the version it was read at, so the server refuses
 * it when someone else changed the same thing first.
 */
export type SetupChange =
  | { kind: "salon"; salon: SalonSettings }
  | { kind: "location"; location: SetupLocation }
  /** The full week. A day that is left out is a day the salon is closed. */
  | { kind: "hours"; locationId: string; version: number; hours: DayHours[] }
  | { kind: "windows"; locationId: string; version: number; windows: DropOffWindow[] }
  | { kind: "newService"; service: SalonService }
  | { kind: "service"; service: SalonService }
  | { kind: "newCharge"; charge: ExtraCharge }
  | { kind: "charge"; charge: ExtraCharge }
  | { kind: "newAgreement"; agreement: SalonAgreement }
  | { kind: "agreement"; agreement: SalonAgreement }
  /** A new text. Copies signed before keep the text they were signed with. */
  | { kind: "agreementText"; agreementId: string; textId: string; text: TwoNames }
  | { kind: "invite"; member: TeamMember }
  /** Emails an invited person that their invitation is waiting. */
  | { kind: "invitation"; memberId: string }
  | { kind: "member"; member: TeamMember }
  /** The person's full week, at every location. */
  | { kind: "shifts"; memberId: string; version: number; shifts: Shift[] }
  | { kind: "performs"; memberId: string; version: number; serviceIds: string[] }
  | { kind: "timeOff"; timeOff: TimeOff }
  | { kind: "endTimeOff"; id: string };

/** The location or person whose version a change raises. */
export function holderOf(change: SetupChange): string | undefined {
  switch (change.kind) {
    case "hours":
    case "windows":
      return change.locationId;
    case "invite":
    case "member":
      return change.member.id;
    case "shifts":
    case "performs":
      return change.memberId;
    default:
      return undefined;
  }
}

/** Visits that still name a person, which keep them from being removed. */
export interface ComingVisits {
  count: number;
  /** The day of the first one. */
  nextDay: string;
}

/** What the app asks the server about the salon's settings, services and staff. */
export interface SetupAPI {
  /** @param today The day in each salon's zone from which days off are read, given a location's zone. */
  book(businessId: string, today: (zone: string) => string): Promise<SetupBook>;
  /** Answers with the version of what the change left behind, for the next change to the same thing. */
  apply(change: SetupChange, businessId: string, attempt: Attempt): Promise<number | undefined>;
  /** Takes a person off the team. Answers with the visits that stand in the way, or nothing when they are removed. */
  remove(memberId: string, businessId: string, attempt: Attempt): Promise<ComingVisits | undefined>;
}

type Schemas = components["schemas"];

const settingsFrom = (wire: Schemas["Business"]): SalonSettings => ({
  name: wire.name,
  language: wire.language,
  offersWindows: wire.offersDropOffWindows,
  offersExactTimes: wire.offersExactTimes,
  largeDogsCountDouble: wire.largeDogsCountDouble,
  commissionAfterDiscounts: wire.commissionAfterDiscounts,
  requiresVaccinationRecord: wire.requiresVaccinationRecord,
  noShowLimit: wire.noShowLimit ?? undefined,
  version: wire.version,
});

const locationFrom = (wire: Schemas["Location"]): SetupLocation => ({
  id: wire.id,
  name: wire.name,
  timeZone: wire.timeZone,
  places: wire.holdingPlaces,
  address: wire.address ?? undefined,
  phone: wire.phone ?? undefined,
  isArchived: wire.archivedAt !== null,
  version: wire.version,
  hours: wire.hours.map(({ weekday, opensAt, closesAt }) => ({ weekday, opensAt, closesAt })),
  windows: wire.dropOffWindows.map(({ id, opensAt, closesAt }) => ({ id, opensAt, closesAt })),
});

const serviceFrom = (wire: Schemas["Service"]): SalonService => ({
  id: wire.id,
  name: { en: wire.nameEn, es: wire.nameEs },
  kind: wire.kind,
  bathMinutes: wire.bathMinutes,
  finishMinutes: wire.finishMinutes,
  prices: wire.prices.map((price) => ({ size: price.size, fromCents: price.priceFromCents, toCents: price.priceToCents })),
  isRetired: wire.retiredAt !== null,
  version: wire.version,
});

const chargeFrom = (wire: Schemas["Surcharge"]): ExtraCharge => ({
  id: wire.id,
  name: { en: wire.nameEn, es: wire.nameEs },
  amountCents: wire.amountCents,
  isRetired: wire.retiredAt !== null,
  version: wire.version,
});

const agreementFrom = (wire: Schemas["Agreement"]): SalonAgreement => ({
  id: wire.id,
  kind: wire.kind,
  name: { en: wire.nameEn, es: wire.nameEs },
  isRequired: wire.required,
  isRetired: wire.retiredAt !== null,
  version: wire.version,
  textId: wire.currentVersion.id,
  number: wire.currentVersion.number,
  text: { en: wire.currentVersion.textEn, es: wire.currentVersion.textEs },
});

const memberFrom = (wire: Schemas["Member"]): TeamMember => ({
  id: wire.id,
  name: wire.name,
  email: wire.email,
  status: wire.status,
  invitationSentAt: wire.invitationSentAt === null ? undefined : new Date(wire.invitationSentAt),
  roles: { owner: wire.isOwner, frontDesk: wire.isFrontDesk, groomer: wire.isGroomer },
  maxPetsPerDay: wire.maxPetsPerDay ?? undefined,
  maxPetsAtOnce: wire.maxPetsAtOnce ?? undefined,
  commissionBps: wire.commissionBps ?? undefined,
  version: wire.version,
  shifts: wire.shifts.map(({ id, locationId, weekday, startsAt, endsAt }) => ({ id, locationId, weekday, startsAt, endsAt })),
  serviceIds: wire.serviceIds,
});

const timeOffFrom = (wire: Schemas["TimeOff"]): TimeOff => ({
  id: wire.id,
  memberId: wire.memberId,
  firstDay: wire.firstDay,
  lastDay: wire.lastDay,
  note: wire.note ?? undefined,
});

const pricesOf = (service: SalonService) =>
  service.prices.map((price) => ({ size: price.size, priceFromCents: price.fromCents, priceToCents: price.toCents }));

const rolesOf = (roles: Roles) => ({ isOwner: roles.owner, isFrontDesk: roles.frontDesk, isGroomer: roles.groomer });

/** The request each change becomes. */
function requestFor(change: SetupChange): { method: string; path: string; body?: unknown } {
  switch (change.kind) {
    case "salon": {
      const { offersWindows, noShowLimit, ...rest } = change.salon;
      return { method: "PATCH", path: "", body: { ...rest, offersDropOffWindows: offersWindows, noShowLimit: noShowLimit ?? null } };
    }
    case "location": {
      const { id, name, timeZone, places, address, phone, isArchived, version } = change.location;
      return {
        method: "PATCH",
        path: `/locations/${id}`,
        body: { version, name, timeZone, holdingPlaces: places, address: address ?? null, phone: phone ?? null, archived: isArchived },
      };
    }
    case "hours":
      return { method: "PUT", path: `/locations/${change.locationId}/hours`, body: { version: change.version, hours: change.hours } };
    case "windows":
      return { method: "PUT", path: `/locations/${change.locationId}/drop-off-windows`, body: { version: change.version, windows: change.windows } };
    case "newService": {
      const { id, name, kind, bathMinutes, finishMinutes } = change.service;
      return { method: "POST", path: "/services", body: { id, nameEn: name.en, nameEs: name.es, kind, bathMinutes, finishMinutes, prices: pricesOf(change.service) } };
    }
    case "service": {
      const { id, name, kind, bathMinutes, finishMinutes, isRetired, version } = change.service;
      return {
        method: "PATCH",
        path: `/services/${id}`,
        body: { version, nameEn: name.en, nameEs: name.es, kind, bathMinutes, finishMinutes, prices: pricesOf(change.service), retired: isRetired },
      };
    }
    case "newCharge": {
      const { id, name, amountCents } = change.charge;
      return { method: "POST", path: "/surcharges", body: { id, nameEn: name.en, nameEs: name.es, amountCents } };
    }
    case "charge": {
      const { id, name, amountCents, isRetired, version } = change.charge;
      return { method: "PATCH", path: `/surcharges/${id}`, body: { version, nameEn: name.en, nameEs: name.es, amountCents, retired: isRetired } };
    }
    case "newAgreement": {
      const { id, kind, name, isRequired, textId, text } = change.agreement;
      return {
        method: "POST",
        path: "/agreements",
        body: { id, kind, nameEn: name.en, nameEs: name.es, required: isRequired, firstVersion: { id: textId, textEn: text.en, textEs: text.es } },
      };
    }
    case "agreement": {
      const { id, name, isRequired, isRetired, version } = change.agreement;
      return { method: "PATCH", path: `/agreements/${id}`, body: { version, nameEn: name.en, nameEs: name.es, required: isRequired, retired: isRetired } };
    }
    case "agreementText":
      return {
        method: "POST",
        path: `/agreements/${change.agreementId}/versions`,
        body: { id: change.textId, textEn: change.text.en, textEs: change.text.es },
      };
    case "invite": {
      const { id, email, name, roles, maxPetsPerDay, maxPetsAtOnce, commissionBps } = change.member;
      return { method: "POST", path: "/members", body: { id, email, name, ...rolesOf(roles), maxPetsPerDay, maxPetsAtOnce, commissionBps } };
    }
    case "invitation":
      return { method: "POST", path: `/members/${change.memberId}/invitation` };
    case "member": {
      const { id, name, roles, maxPetsPerDay, maxPetsAtOnce, commissionBps, version } = change.member;
      return {
        method: "PATCH",
        path: `/members/${id}`,
        body: {
          version,
          name,
          ...rolesOf(roles),
          maxPetsPerDay: maxPetsPerDay ?? null,
          maxPetsAtOnce: maxPetsAtOnce ?? null,
          commissionBps: commissionBps ?? null,
        },
      };
    }
    case "shifts":
      return { method: "PUT", path: `/members/${change.memberId}/shifts`, body: { version: change.version, shifts: change.shifts } };
    case "performs":
      return { method: "PUT", path: `/members/${change.memberId}/services`, body: { version: change.version, serviceIds: change.serviceIds } };
    case "timeOff":
      return { method: "POST", path: "/time-off", body: change.timeOff };
    case "endTimeOff":
      return { method: "DELETE", path: `/time-off/${change.id}` };
  }
}

/** A year on from a day written "YYYY-MM-DD". */
export function yearAfter(day: string): string {
  const next = `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
  return next.endsWith("-02-29") ? `${next.slice(0, 5)}02-28` : next;
}

const noAnswer = () => Promise.reject(new APIError({ kind: "noAnswer" }));

/** Stands in where none of it is needed. Every call fails. */
export const noSetup: SetupAPI = { book: noAnswer, apply: noAnswer, remove: noAnswer };

export const liveSetup: SetupAPI = {
  async book(businessId, today) {
    const base = `/businesses/${businessId}`;
    const [salon, locations, services, charges, agreements, members] = await Promise.all([
      call<Schemas["Business"]>("GET", base),
      call<Schemas["LocationList"]>("GET", `${base}/locations`),
      call<Schemas["ServiceList"]>("GET", `${base}/services?includeRetired=true`),
      call<Schemas["SurchargeList"]>("GET", `${base}/surcharges?includeRetired=true`),
      call<Schemas["AgreementList"]>("GET", `${base}/agreements`),
      call<Schemas["MemberList"]>("GET", `${base}/members`),
    ]);
    const from = today(locations.body.items[0]?.timeZone ?? "UTC");
    const timeOff = await call<Schemas["TimeOffList"]>("GET", `${base}/time-off?from=${from}&to=${yearAfter(from)}`);
    return {
      salon: settingsFrom(salon.body),
      locations: locations.body.items.map(locationFrom),
      services: services.body.items.map(serviceFrom),
      charges: charges.body.items.map(chargeFrom),
      agreements: agreements.body.items.map(agreementFrom),
      // A groomer receives only a name for everyone else.
      members: members.body.items.filter((item): item is Schemas["Member"] => "email" in item).map(memberFrom),
      timeOff: timeOff.body.items.map(timeOffFrom),
    };
  },
  async apply(change, businessId, attempt) {
    const { method, path, body } = requestFor(change);
    const answer = await call<{ version?: number } | undefined>(method, `/businesses/${businessId}${path}`, { body, idempotencyKey: attempt.key });
    return answer.body?.version;
  },
  async remove(memberId, businessId, attempt) {
    try {
      await call("POST", `/businesses/${businessId}/members/${memberId}/remove`, { idempotencyKey: attempt.key });
      return undefined;
    } catch (error) {
      const data = error instanceof APIError ? error.data : undefined;
      if (typeof data?.openAppointments === "number" && typeof data.nextServiceDate === "string") {
        return { count: data.openAppointments, nextDay: data.nextServiceDate };
      }
      throw error;
    }
  },
};
