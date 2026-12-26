import type { BookableService, BookedVisit, BookingGroomer, BookingRules, CalendarVisit, DropOff, Household, PetFile } from "@/core/booking";
import { addDays, weekdayOf } from "@/core/bookingDates";
import type { BookedService } from "@/core/salon";
import type { DayVisit, TwoNames, VisitDetail, VisitStatus } from "@/core/salon";
import { stepsFrom } from "@/core/scripted";
import * as sample from "./sample";

/** A made-up calendar. It is the iPhone app's, on the same fixed days, so the pictures of both can be compared. */

/** A Thursday. The salon is open from Tuesday to Saturday. */
export const today = "2026-12-24";
export const friday = "2026-12-25";
export const at = (day: string, hour: number, minute = 0): Date => new Date(Date.parse(`${day}T00:00:00Z`) + ((hour + 4) * 60 + minute) * 60_000);
export const now = (): Date => at(today, 10, 50);

const every = (small: [number, number], large: [number, number]): BookableService["prices"] => {
  const price = ([fromCents, toCents]: [number, number]) => ({ fromCents, toCents });
  return { small: price(small), medium: price(small), large: price(large), extra_large: price(large) };
};
const groom: BookableService = { id: "scene-groom", name: { en: "Full groom", es: "Grooming completo" }, isAddOn: false, prices: every([4500, 6000], [7000, 9000]) };
const bath: BookableService = { id: "scene-bath", name: { en: "Bath and brush", es: "Baño y cepillado" }, isAddOn: false, prices: every([3000, 3500], [4500, 5500]) };
const nails: BookableService = { id: "scene-nails", name: { en: "Nail trim", es: "Corte de uñas" }, isAddOn: true, prices: every([1000, 1000], [1000, 1000]) };

const openDays = [2, 3, 4, 5, 6];
const works = (person: { id: string; name: string }, days = openDays): BookingGroomer => ({
  id: person.id,
  name: person.name,
  serviceIds: [groom.id, bath.id, nails.id],
  shifts: days.map((weekday) => ({ locationId: sample.location.id, weekday, startsAt: "08:00", endsAt: "17:00" })),
});

export const rules: BookingRules = {
  offersWindows: true,
  offersExactTimes: true,
  locations: [
    {
      ...sample.location,
      holdingPlaces: 8,
      dropOffWindows: [
        { id: "scene-morning", opensAt: "08:00", closesAt: "10:00" },
        { id: "scene-midday", opensAt: "11:00", closesAt: "13:00" },
      ],
      hours: openDays.map((weekday) => ({ weekday, opensAt: "08:00", closesAt: "17:00" })),
    },
  ],
  services: [groom, bath, nails],
  groomers: [works(sample.kiara), works(sample.sonia)],
};

/** The same services as a visit offers them to a small dog. */
export const offers: BookedService[] = rules.services.map(({ id, name, isAddOn, prices }) => ({ id, name, ...prices.small!, isAddOn }));

/** A salon somebody just created. */
export const emptyRules: BookingRules = {
  offersWindows: true,
  offersExactTimes: false,
  locations: [{ ...sample.location, holdingPlaces: 8, dropOffWindows: [], hours: [] }],
  services: [],
  groomers: [],
};

export const rivera: Household = {
  id: "scene-rivera",
  name: "Ana Rivera",
  phone: "+17875550163",
  pets: [
    { id: "scene-pet-coco", name: "Coco", size: "small", isActive: true },
    { id: "scene-pet-canela", name: "Canela", size: "large", isActive: true },
  ],
};
const santiago: Household = { id: "scene-santiago", name: "María Santiago", phone: "+17875550142", pets: [{ id: "scene-pet-max", name: "Max", size: "small", isActive: true }] };
const ortiz: Household = { id: "scene-ortiz", name: "Luis Ortiz", phone: "+17875550127", pets: [{ id: "scene-pet-nala", name: "Nala", size: "medium", isActive: true }] };
const morales: Household = { id: "scene-morales", name: "Pedro Morales", phone: "+17875550118", pets: [{ id: "scene-pet-bella", name: "Bella", size: "large", isActive: true }] };
export const households = [rivera, ortiz, santiago, morales];
export const santiagoOnly = santiago;
/** The same household with two visits still to pay. */
export const santiagoOwes: Household = {
  ...santiago,
  unpaid: [
    { id: "scene-v3", serviceDate: "2026-08-26", petName: "Lola", dueCents: 1500 },
    { id: "scene-v6", serviceDate: "2026-10-29", petName: "Max", dueCents: 3000 },
  ],
};

export const files: Record<string, PetFile> = {
  "scene-pet-coco": { usualGroomerId: sample.sonia.id, agreedCents: {} },
  "scene-pet-max": { usualGroomerId: sample.kiara.id, agreedCents: {} },
};

export const window = (day: string): DropOff => ({ kind: "window", id: "scene-midday", from: at(day, 11), to: at(day, 13) });
export const exact = (day: string, hour: number, minute = 0): DropOff => ({ kind: "exact", at: at(day, hour, minute) });

export function dropOffs(day: string): DropOff[] {
  const morning: DropOff = { kind: "window", id: "scene-morning", from: at(day, 8), to: at(day, 10) };
  const later = [exact(day, 11), exact(day, 11, 30), exact(day, 13), exact(day, 14, 30)];
  return day === today ? [window(day), ...later] : [morning, window(day), exact(day, 9), exact(day, 9, 30), ...later];
}

const alsoKiara = { id: sample.kiara.id, name: sample.kiara.name };
const alsoSonia = { id: sample.sonia.id, name: sample.sonia.name };

interface Some {
  id?: string;
  lasts?: number;
  groomer?: { id: string; name: string };
  service?: TwoNames;
  confirmed?: boolean;
}

function visit(pet: string, client: string, status: VisitStatus, from: Date, some: Some = {}): DayVisit {
  const minutes = (count: number) => new Date(from.getTime() + count * 60_000);
  return {
    id: some.id ?? `scene-booked-${pet.toLowerCase()}`,
    status,
    statusSince: status === "scheduled" ? minutes(-60) : minutes(status === "ready" ? 150 : 20),
    dropOffFrom: from,
    dropOffTo: minutes(some.lasts ?? 0),
    expectedPickupAt: minutes(180),
    petId: `scene-pet-${pet.toLowerCase()}`,
    petSize: "small",
    petName: pet,
    alerts: [],
    customerId: `scene-client-${pet.toLowerCase()}`,
    customerName: client,
    groomer: some.groomer ?? alsoKiara,
    services: [some.service ?? groom.name],
    quotedFromCents: 4500,
    quotedToCents: 6000,
    isConfirmed: some.confirmed ?? true,
    isPriceAccepted: status !== "scheduled",
    dueCents: 0,
    steps: stepsFrom(status, from >= at(today, 0) && from < at(addDays(today, 1), 0)),
  };
}

export const coco = visit("Coco", "Ana Rivera", "scheduled", at(today, 11), { lasts: 120, confirmed: false });

/** Three weeks of visits, thicker on the days before the holiday. */
export const visits: CalendarVisit[] = [
  { serviceDate: today, visit: visit("Toby", "Elena Cruz", "in_progress", at(today, 8)) },
  { serviceDate: today, visit: visit("Bella", "Pedro Morales", "ready", at(today, 8), { groomer: alsoSonia }) },
  { serviceDate: today, visit: coco },
  { serviceDate: today, visit: visit("Nala", "Luis Ortiz", "scheduled", at(today, 13), { groomer: alsoSonia, service: bath.name }) },
  { serviceDate: today, visit: visit("Kira", "Ángel Torres", "no_show", at(today, 8, 30), { groomer: alsoSonia }) },
  { serviceDate: friday, visit: visit("Rocky", "Carmen Díaz", "scheduled", at(friday, 9), { confirmed: false }) },
  ...[-16, -15, -14, -13, -9, -8, -7, -6, -2, -1, 5, 6, 8].flatMap((days, index) => {
    const day = addDays(today, days);
    if (!openDays.includes(weekdayOf(day))) return [];
    return Array.from({ length: (index % 5) + 1 }, (_, one) => ({
      serviceDate: day,
      visit: visit("Simba", "Rosa Vélez", days < 0 ? "completed" : "scheduled", at(day, 9 + one), { id: `scene-booked-${days}-${one}`, groomer: one % 2 ? alsoSonia : alsoKiara, service: bath.name }),
    }));
  }),
];

export function booked(shown: DayVisit, some: Partial<VisitDetail> = {}, petId = "scene-pet-coco"): BookedVisit {
  return {
    detail: {
      visit: shown,
      contacts: [{ id: "scene-contact-4", name: shown.customerName, phone: "(787) 555-0163", isPrimary: true, mayPickUp: true }],
      events: [{ id: "scene-event-7", status: "scheduled", at: at(addDays(today, -3), 11, 20), actorId: sample.andres.id }],
      missingAgreements: [],
      missingDocuments: [],
      services: [{ id: groom.id, name: groom.name, fromCents: 4500, toCents: 6000, isAddOn: false }],
      ...some,
    },
    locationId: sample.location.id,
    serviceDate: today,
    petId,
  };
}

/** A visit that is over, for the next one to start from. */
export function finished(pet: "Max" | "Coco" | "Canela", client: string, day: string, from: Date, service: BookableService, groomer = alsoKiara): BookedVisit {
  const petId = `scene-pet-${pet.toLowerCase()}`;
  const size = pet === "Canela" ? "large" : "small";
  const customerId = households.find((one) => one.name === client)?.id ?? "";
  const shown = { ...visit(pet, client, "completed", from, { id: `scene-last-${pet.toLowerCase()}`, groomer, service: service.name }), customerId };
  return { ...booked(shown, { services: [{ id: service.id, name: service.name, ...service.prices[size]!, isAddOn: false }] }, petId), serviceDate: day };
}
/** Max was here this morning. Coco and Canela came together two weeks ago. */
export const maxToday = finished("Max", "María Santiago", today, at(today, 9), groom);
export const lastVisits: Record<string, BookedVisit> = {
  "scene-pet-max": maxToday,
  "scene-pet-coco": finished("Coco", "Ana Rivera", "2026-12-10", at("2026-12-10", 9), groom, alsoSonia),
  "scene-pet-canela": finished("Canela", "Ana Rivera", "2026-12-10", at("2026-12-10", 9, 30), bath),
};
/** Since Max's last visit the bath went up, nails are gone, and Kiara left. */
export const changedRules: BookingRules = {
  ...rules,
  services: [{ ...groom, prices: every([5000, 6500], [7500, 9500]) }, bath],
  groomers: [works(sample.sonia)],
};
export const withNails: BookedVisit = { ...maxToday, detail: { ...maxToday.detail, services: [...maxToday.detail.services, { id: nails.id, name: nails.name, fromCents: 1000, toCents: 1000, isAddOn: true }] } };

// ── Names that are as long as names get ─────────────────────────────────────

const longPet = "Princesa Canela de los Ángeles Maximiliana";
const longGroomer = { id: sample.kiara.id, name: "Kiara Alejandra Vega-Montalvo de Santiago" };
const longService: BookableService = {
  ...groom,
  name: { en: "Full groom with de-shedding, hand scissoring and conditioning", es: "Grooming completo con deslanado, tijera a mano y acondicionamiento" },
  prices: every([123456, 234567], [123456, 234567]),
};
export const longHousehold: Household = {
  id: "scene-long",
  name: "María de los Ángeles Santiago-Montalvo Rodríguez",
  phone: "+17875550199",
  pets: [
    { id: "scene-pet-long", name: longPet, size: "small", isActive: true },
    { id: "scene-pet-long-2", name: "Maximiliano Bartolomé Segundo", size: "small", isActive: true },
  ],
};
export const longRules: BookingRules = {
  ...rules,
  locations: rules.locations.map((place) => ({ ...place, name: "Salón Patitas de Santa María de Bayamón" })),
  services: [longService, bath],
  groomers: [works(longGroomer), works(sample.sonia)],
};
export const longVisit: DayVisit = {
  ...visit(longPet, longHousehold.name, "scheduled", at(today, 11), { id: "scene-booked-long", lasts: 120, groomer: longGroomer, service: longService.name, confirmed: false }),
  quotedFromCents: 123456,
  quotedToCents: 234567,
};

/** A booking whose answer was lost, that the server had saved. */
export const savedUnseen: BookedVisit = {
  ...booked(visit("Max", "María Santiago", "scheduled", at(friday, 9, 30), { id: "scene-unseen", confirmed: false }), {}, "scene-pet-max"),
  serviceDate: friday,
};
