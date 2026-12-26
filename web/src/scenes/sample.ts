import type { Invitation, Membership, Person, Roles } from "@/core/account";
import { type MoneyEntry, noMoney, type VisitMoney } from "@/core/paymentsMoney";
import { balanceOf } from "@/core/paymentsScript";
import type {
  BookedService,
  DayVisit,
  PetAlert,
  PetSize,
  SalonDay,
  SalonLocation,
  StaffMember,
  Surcharge,
  TwoNames,
  VisitDetail,
  VisitStatus,
} from "@/core/salon";
import type { ClientsScript } from "@/core/clientsScripted";
import { stepsFrom } from "@/core/scripted";
import { drawing } from "./drawing";

/** A made-up day at a made-up salon, for the scenes. Nobody here is real. It is the iPhone app's sample day. */

const zoneOffsetHours = 4; // Puerto Rico is four hours behind UTC all year.

/** A time today on the salon's clock. */
export function at(hour: number, minute = 0, daysAgo = 0): Date {
  const here = new Date(Date.now() - zoneOffsetHours * 3_600_000);
  return new Date(Date.UTC(here.getUTCFullYear(), here.getUTCMonth(), here.getUTCDate() - daysAgo, hour + zoneOffsetHours, minute));
}

/** The time the scenes pretend it is. */
export const now = (): Date => at(10, 50);

export const location: SalonLocation = { id: "scene-location", name: "Salón Patitas", timeZone: "America/Puerto_Rico" };
export const secondLocation: SalonLocation = { id: "scene-location-2", name: "Patitas Bayamón", timeZone: "America/Puerto_Rico" };

export const kiara: StaffMember = { id: "scene-kiara", name: "Kiara Vega", isGroomer: true };
export const sonia: StaffMember = { id: "scene-sonia", name: "Sonia Rosario", isGroomer: true, isOwner: true };
export const andres: StaffMember = { id: "scene-andres", name: "Andrés Colón", isGroomer: false };
export const staff = [kiara, sonia, andres];

const roles = (some: Partial<Roles>): Roles => ({ owner: false, frontDesk: false, groomer: false, ...some });
export const owner: Membership = { businessId: "scene-salon", businessName: "Salón Patitas", memberId: sonia.id, roles: roles({ owner: true, groomer: true }) };
export const frontDesk: Membership = { ...owner, memberId: "scene-andres", roles: roles({ frontDesk: true }) };
export const groomer: Membership = { ...owner, memberId: kiara.id, roles: roles({ groomer: true }) };
const otherSalon: Membership = { businessId: "scene-salon-2", businessName: "Peluquería Canina Luna", memberId: "scene-other", roles: roles({ groomer: true }) };

export const invitation: Invitation = {
  businessId: "scene-salon",
  businessName: "Salón Patitas",
  roles: roles({ groomer: true }),
  inviterName: "Sonia Rosario",
  inviterEmail: "sonia@patitas.example",
  invitedAt: at(9, 0, 1),
};

export function person(some: Partial<Person> = {}): Person {
  return { id: "scene-person", email: "kiara@patitas.example", name: "Kiara Vega", language: "es", version: 1, salons: [], invitations: [], closedSalons: [], session: { id: "scene-session", isStaff: false }, ...some };
}
export const twoSalons = [groomer, otherSalon];

const fullGroom: TwoNames = { en: "Full groom", es: "Grooming completo" };
const bath: TwoNames = { en: "Bath and brush", es: "Baño y cepillado" };
const nails: TwoNames = { en: "Nail trim", es: "Corte de uñas" };

interface Some {
  window?: number;
  groomer?: StaffMember | null;
  services?: TwoNames[];
  confirmed?: boolean;
  priceAccepted?: boolean;
  dueCents?: number;
  since?: Date;
  alerts?: PetAlert[];
  breed?: string;
  size?: PetSize;
  photo?: string;
  /** For a second pet with a name that is taken. */
  id?: string;
}

function visit(pet: string, client: string, status: VisitStatus, from: Date, some: Some = {}): DayVisit {
  const minutes = (count: number) => new Date(from.getTime() + count * 60_000);
  const id = some.id ?? pet.toLowerCase();
  const who = some.groomer === null ? undefined : (some.groomer ?? kiara);
  return {
    id: `scene-${id}`,
    status,
    statusSince: some.since ?? minutes(12),
    dropOffFrom: from,
    dropOffTo: minutes(some.window ?? 30),
    expectedPickupAt: minutes(240),
    petId: `scene-pet-${id}`,
    petSize: some.size ?? "small",
    petName: pet,
    ...(some.breed ? { breed: some.breed } : {}),
    ...(some.photo ? { photoId: some.photo } : {}),
    alerts: some.alerts ?? [],
    customerId: `scene-client-${id}`,
    customerName: client,
    groomer: who ? { id: who.id, name: who.name } : undefined,
    services: some.services ?? [fullGroom],
    quotedFromCents: 4500,
    quotedToCents: 6000,
    isConfirmed: some.confirmed ?? true,
    isPriceAccepted: some.priceAccepted ?? (status !== "scheduled" && status !== "checked_in"),
    dueCents: some.dueCents ?? 0,
    steps: stepsFrom(status),
  };
}

export const max = visit("Max", "María Santiago", "checked_in", at(9), {
  breed: "Beagle",
  photo: "scene-face-max",
  since: at(9, 12),
  alerts: [{ code: "bites", detail: "Muerde al cortar las uñas", detailLanguage: "es", translation: "Bites during nail trims" }, { code: "senior" }],
});
export const coco = visit("Coco", "Ana Rivera", "scheduled", at(10), { confirmed: false, breed: "Poodle", photo: "scene-face-coco" });
const nala = visit("Nala", "Luis Ortiz", "scheduled", at(10, 30), { window: 0, groomer: sonia, services: [bath, nails], breed: "Golden retriever", size: "large", alerts: [{ code: "escape_risk" }, { code: "aggressive_with_dogs" }] });
const rocky = visit("Rocky", "Carmen Díaz", "scheduled", at(11), { confirmed: false });
export const luna = visit("Luna", "Javier Rivera", "checked_in", at(8, 30), { groomer: sonia, priceAccepted: true, dueCents: 4800, breed: "Shih tzu", photo: "scene-face-luna" });
/** Another pet named Luna, of another household. */
export const otherLuna = visit("Luna", "Marta Peña", "scheduled", at(10, 45), {
  id: "other-luna",
  breed: "Pastor alemán",
  size: "large",
  alerts: [{ code: "heart_condition", detail: "Toma su pastilla a las 12", detailLanguage: "es", translation: "Takes a pill at 12" }, { code: "seizures" }, { code: "senior" }],
});
export const toby = visit("Toby", "Elena Cruz", "in_progress", at(8), { dueCents: 5500, since: at(8, 35), breed: "Schnauzer" });
export const bella = visit("Bella", "Pedro Morales", "ready", at(8), { groomer: sonia, dueCents: 5500, since: at(10, 42), breed: "Yorkie", photo: "scene-face-bella" });
const simba = visit("Simba", "Rosa Vélez", "completed", at(8), { services: [bath], since: at(10, 5) });
const kira = visit("Kira", "Ángel Torres", "no_show", at(8, 30), { groomer: sonia });

/** What owners and front desk see on a normal morning. */
export const busyDay: SalonDay = {
  serviceDate: "",
  visits: [toby, bella, simba, luna, kira, max, coco, nala, rocky],
  occupancy: { holdingPlaces: 8, occupiedPlaces: 4 },
  attention: [
    { kind: "notConfirmed", visitId: coco.id },
    { kind: "notConfirmed", visitId: rocky.id },
    { kind: "messageNotSent", visitId: bella.id },
  ],
};

/** A day with two pets named Luna. */
export const twoLunas: SalonDay = { ...busyDay, visits: [toby, bella, luna, max, coco, nala, otherLuna] };

/** A groomer left: two of the pets they had are here today and one comes next week. */
const inAWeek = (one: DayVisit): DayVisit => {
  const later = (moment: Date) => new Date(moment.getTime() + 7 * 24 * 60 * 60_000);
  return { ...one, id: `${one.id}-later`, dropOffFrom: later(one.dropOffFrom), dropOffTo: later(one.dropOffTo), expectedPickupAt: later(one.expectedPickupAt) };
};
export const groomerLeft: SalonDay = {
  ...busyDay,
  attention: [luna, nala, inAWeek(nala)].map((visit) => ({ kind: "groomerLeft", visitId: visit.id, visit })),
};

/** What a groomer sees: their own pets. */
export const ownDay: SalonDay = { serviceDate: "", visits: [toby, simba, max, coco, rocky], occupancy: { holdingPlaces: 8, occupiedPlaces: 4 }, attention: [] };

/** Every place taken, one pet with no groomer, one cancelled. */
export const fullDay: SalonDay = {
  serviceDate: "",
  visits: [
    toby,
    bella,
    luna,
    max,
    visit("Milo", "Sara Nieves", "scheduled", at(11, 30), { groomer: null, services: [bath] }),
    visit("Chispa", "Iván Meléndez", "cancelled", at(12), { groomer: sonia }),
  ],
  occupancy: { holdingPlaces: 4, occupiedPlaces: 4 },
  attention: [{ kind: "stillHereAfterClosing", visitId: bella.id }],
};

/** The busy morning a moment later: Toby is ready. */
export const tobyIsReady: SalonDay = { ...busyDay, visits: busyDay.visits.map((one) => (one.id === toby.id ? { ...toby, status: "ready", statusSince: now(), steps: stepsFrom("ready") } : one)) };

/** Bella is the last one here, and then she has gone too. */
export const lastPet: SalonDay = { serviceDate: "", visits: [bella, simba, kira], occupancy: { holdingPlaces: 8, occupiedPlaces: 1 }, attention: [] };
export const allGone: SalonDay = {
  ...lastPet,
  visits: [{ ...bella, status: "completed", statusSince: now(), dueCents: 0, steps: [] }, simba, kira],
  occupancy: { holdingPlaces: 8, occupiedPlaces: 0 },
};

export const emptyDay: SalonDay = { serviceDate: "", visits: [], occupancy: { holdingPlaces: 8, occupiedPlaces: 0 }, attention: [] };

const groomService: BookedService = { id: "scene-groom", name: fullGroom, fromCents: 4500, toCents: 6000, isAddOn: false };

export const surcharges: Surcharge[] = [
  { id: "scene-extra-1", name: { en: "Matting", es: "Nudos" }, amountCents: 1500 },
  { id: "scene-extra-2", name: { en: "De-shedding", es: "Deslanado" }, amountCents: 1000 },
];

export const maxInFull: VisitDetail = {
  visit: max,
  contacts: [
    { id: "scene-contact-1", name: "María Santiago", phone: "(787) 555-0142", isPrimary: true, mayPickUp: true },
    { id: "scene-contact-2", name: "Carlos Santiago", phone: "(787) 555-0177", isPrimary: false, mayPickUp: true },
  ],
  groomPreference: { text: "Cuerpo a máquina con peine 3. La cara redonda y las orejas largas.", language: "es", translation: "Body with a number 3 comb. Round face and long ears.", writtenAt: at(15, 10, 41) },
  events: [
    { id: "scene-event-1", status: "scheduled", at: at(14, 15, 4), actorId: andres.id },
    { id: "scene-event-2", status: "checked_in", from: "scheduled", at: at(9, 12), actorId: kiara.id },
  ],
  missingAgreements: [],
  missingDocuments: ["vaccination_record"],
  services: [groomService],
};

const byMaria = { id: "scene-try", by: "María Santiago", method: "in_person", at: at(9, 20) } as const;

/** Max with the price accepted and the vaccination record still missing: only an owner can start. */
export const maxAccepted: VisitDetail = { ...maxInFull, visit: { ...max, isPriceAccepted: true, dueCents: 6000 }, acceptedTotalCents: 6000, acceptance: byMaria };

/** Max while an agreement still has to be signed. */
export const maxUnsigned: VisitDetail = { ...maxInFull, missingAgreements: [{ en: "Grooming agreement", es: "Acuerdo de grooming" }], missingDocuments: [] };

export const cocoInFull: VisitDetail = {
  visit: coco,
  contacts: [{ id: "scene-contact-4", name: "Ana Rivera", phone: "(787) 555-0163", isPrimary: true, mayPickUp: true }],
  events: [{ id: "scene-event-7", status: "scheduled", at: at(11, 20, 3), actorId: andres.id }],
  missingAgreements: [],
  missingDocuments: [],
  services: [groomService],
};

/** The other Luna, who has not arrived. */
export const otherLunaInFull: VisitDetail = {
  visit: otherLuna,
  contacts: [{ id: "scene-contact-9", name: "Marta Peña", phone: "(787) 555-0190", isPrimary: true, mayPickUp: true }],
  groomPreference: { text: "Solo tijera. No le gusta la secadora.", language: "es", translation: "Scissors only. Dislikes the dryer.", writtenAt: at(11, 0, 63) },
  events: [{ id: "scene-event-13", status: "scheduled", at: at(13, 5, 2), actorId: andres.id }],
  missingAgreements: [],
  missingDocuments: [],
  services: [groomService],
};

/** Names as long as people really have them. */
export const longInFull: VisitDetail = {
  ...cocoInFull,
  visit: { ...coco, petName: "Maximiliano Fernando de la Vega", customerName: "María de los Ángeles Rodríguez Maldonado", dueCents: 5500, status: "checked_in", steps: stepsFrom("checked_in") },
};

export const lunaInFull: VisitDetail = {
  visit: luna,
  contacts: [
    { id: "scene-contact-5", name: "Javier Rivera", phone: "(787) 555-0129", isPrimary: true, mayPickUp: true },
    { id: "scene-contact-6", name: "Marta Rivera", phone: "(787) 555-0151", isPrimary: false, mayPickUp: true },
  ],
  events: [
    { id: "scene-event-8", status: "scheduled", at: at(9, 5, 8), actorId: andres.id },
    { id: "scene-event-9", status: "checked_in", from: "scheduled", at: at(8, 42), actorId: andres.id },
  ],
  acceptedTotalCents: 4800,
  acceptance: { id: "scene-try-luna", by: "Marta Rivera", method: "phone", at: at(8, 50) },
  missingAgreements: [],
  missingDocuments: [],
  services: [groomService],
};

export const tobyInFull: VisitDetail = {
  visit: toby,
  contacts: [{ id: "scene-contact-7", name: "Elena Cruz", phone: "(787) 555-0184", isPrimary: true, mayPickUp: true }],
  events: [
    { id: "scene-event-10", status: "scheduled", at: at(15, 30, 5), actorId: andres.id },
    { id: "scene-event-11", status: "checked_in", from: "scheduled", at: at(8, 6), actorId: andres.id },
    { id: "scene-event-12", status: "in_progress", from: "checked_in", at: at(8, 35), actorId: kiara.id },
  ],
  acceptedTotalCents: 5500,
  missingAgreements: [],
  missingDocuments: [],
  services: [groomService],
};

export const bellaInFull: VisitDetail = {
  visit: bella,
  contacts: [{ id: "scene-contact-3", name: "Pedro Morales", phone: "(787) 555-0118", isPrimary: true, mayPickUp: true }],
  events: [
    { id: "scene-event-3", status: "scheduled", at: at(16, 40, 6), actorId: andres.id },
    { id: "scene-event-4", status: "checked_in", from: "scheduled", at: at(8, 4), actorId: andres.id },
    { id: "scene-event-5", status: "in_progress", from: "checked_in", at: at(8, 20), actorId: sonia.id },
    { id: "scene-event-6", status: "ready", from: "in_progress", at: at(10, 42), actorId: sonia.id },
  ],
  acceptedTotalCents: 5500,
  missingAgreements: [],
  missingDocuments: [],
  services: [groomService],
};

const matting = { kind: "surcharge", id: "scene-extra-1", cents: 1500, reason: "Matting" } as const;
const paid = (cents: number): VisitMoney => {
  const entries: MoneyEntry[] = [{ id: "scene-paid", kind: "payment", cents, method: "card", byId: andres.id, at: at(10, 46) }];
  return { ...noMoney, entries, balance: balanceOf(7000, entries) };
};

/** Bella with an extra charge on her price, and all of it paid before the owner lowers it. */
export const bellaPaid: VisitDetail = {
  ...bellaInFull,
  visit: { ...bella, dueCents: 0 },
  acceptedTotalCents: 7000,
  acceptedLines: [{ kind: "service", id: groomService.id, cents: 5500 }, matting],
  money: paid(7000),
};

/** Toby, whose owner already took something off. */
export const tobyDiscounted: VisitDetail = {
  ...tobyInFull,
  visit: { ...toby, dueCents: 5000 },
  acceptedTotalCents: 5000,
  acceptedLines: [{ kind: "service", id: groomService.id, cents: 5500 }, { kind: "discount", cents: -500, reason: "Décima visita" }],
};

/** The clients of the day, for the photos of their pets and what each owes from before. */
export const clients: ClientsScript = {
  clients: [...busyDay.visits, otherLuna].map((one) => ({ id: one.customerId, name: one.customerName, isArchived: false, version: 1, contacts: [], pets: [], noShows: 0, consents: [], unpaid: [] })),
  addresses: {
    "scene-face-max": drawing("#b98a5a", "#5b3a22"),
    "scene-face-coco": drawing("#e9e2d6", "#cbbfa9"),
    "scene-face-luna": drawing("#8d8f94", "#e4e4e6"),
    "scene-face-bella": drawing("#c08a4a", "#3c4654"),
  },
};

export const everyVisit = [maxInFull, cocoInFull, lunaInFull, tobyInFull, bellaInFull, otherLunaInFull];
