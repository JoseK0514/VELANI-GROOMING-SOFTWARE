import type { Membership } from "@/core/account";
import type { BookableService, BookedVisit, BookingGroomer, BookingLocation, BookingRules, DropOff, Household } from "@/core/booking";
import { BookingModel, type BookingStart } from "@/core/bookingModel";
import { liveDesk } from "@/core/desk";
import { PlainMemory } from "@/core/memory";
import type { DayVisit, VisitDetail } from "@/core/salon";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { type BookingScript, ScriptedBooking } from "@/core/scriptedBooking";
import { Session } from "@/core/session";
import { morning, person, salon as ownersSalon, TestClock, visit } from "./fixtures";

/** Tuesday to Saturday, 8:00 to 17:00. December 24, 2026 is a Thursday. */
export const place: BookingLocation = {
  id: "l-1",
  name: "Salón Patitas",
  timeZone: "America/Puerto_Rico",
  holdingPlaces: 8,
  dropOffWindows: [{ id: "w-1", opensAt: "09:00", closesAt: "11:00" }],
  hours: [2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: "08:00", closesAt: "17:00" })),
};

const everySize = (fromCents: number, toCents: number) => {
  const price = { fromCents, toCents };
  return { small: price, medium: price, large: price, extra_large: price };
};
export const groom: BookableService = { id: "s-1", name: { en: "Full groom", es: "Grooming completo" }, isAddOn: false, prices: everySize(4500, 6000) };
export const bath: BookableService = { id: "s-2", name: { en: "Bath and brush", es: "Baño y cepillado" }, isAddOn: false, prices: everySize(3000, 3500) };
export const nails: BookableService = { id: "s-3", name: { en: "Nail trim", es: "Corte de uñas" }, isAddOn: true, prices: { small: { fromCents: 1000, toCents: 1000 } } };

const everyDay = [2, 3, 4, 5, 6].map((weekday) => ({ locationId: "l-1", weekday, startsAt: "08:00", endsAt: "17:00" }));
export const kiaraBooks: BookingGroomer = { id: "m-1", name: "Kiara Vega", serviceIds: ["s-1", "s-2", "s-3"], shifts: everyDay };
export const soniaBooks: BookingGroomer = { id: "m-2", name: "Sonia Rosario", serviceIds: ["s-1", "s-2", "s-3"], shifts: everyDay };

export const rules: BookingRules = {
  offersWindows: true,
  offersExactTimes: true,
  locations: [place],
  services: [groom, bath, nails],
  groomers: [kiaraBooks, soniaBooks],
};

export const rivera: Household = {
  id: "c-1",
  name: "Rivera",
  phone: "+17875550123",
  pets: [
    { id: "p-max", name: "Max", size: "small", isActive: true },
    { id: "p-coco", name: "Coco", size: "large", isActive: true },
    { id: "p-old", name: "Lola", size: "small", isActive: false },
  ],
};
export const ortiz: Household = { id: "c-2", name: "Ortiz", pets: [{ id: "p-nala", name: "Nala", size: "small", isActive: true }] };

/** A time on the salon's clock. Puerto Rico is four hours behind UTC all year. */
export const at = (day: string, hour: number, minute = 0): Date => new Date(Date.parse(`${day}T00:00:00Z`) + ((hour + 4) * 60 + minute) * 60_000);
export const window = (day: string): DropOff => ({ kind: "window", id: "w-1", from: at(day, 9), to: at(day, 11) });
export const exact = (day: string, hour: number, minute = 0): DropOff => ({ kind: "exact", at: at(day, hour, minute) });

export const thursday = "2026-12-24";
export const friday = "2026-12-25";

export function calendar(script: Partial<BookingScript> = {}, membership: Membership = ownersSalon) {
  const salon = new ScriptedSalon();
  const booking = new ScriptedBooking({
    rules,
    households: [rivera, ortiz],
    files: { "p-max": { usualGroomerId: "m-2", agreedCents: { "s-2": 2500 } } },
    dropOffs: (day) => [window(day), exact(day, 9, 30), exact(day, 13)],
    salon,
    ...script,
  });
  const memory = new PlainMemory();
  const account = new ScriptedAccount(person({ salons: [membership] }));
  const session = new Session(account, salon, memory, { kind: "signedIn", person: account.person }, { ...liveDesk, booking });
  return { session, booking, salon, memory, clock: new TestClock(morning) };
}

/** A booking that is ready to choose a household, and what the screens behind it were told. */
export async function newBooking(start: BookingStart = {}, script: Partial<BookingScript> = {}, membership: Membership = ownersSalon) {
  const made = calendar(script, membership);
  const saved: DayVisit[] = [];
  const model = new BookingModel(made.session, membership, {
    now: made.clock.read,
    pause: () => Promise.resolve(),
    onSaved: (one) => saved.push(one),
    ...start,
  });
  await model.load();
  return { ...made, model, saved };
}

/** Max's visit on Thursday at 9:00 with Kiara, booked and waiting. */
export function booked(some: Partial<DayVisit> = {}): BookedVisit {
  const detail: VisitDetail = {
    visit: { ...visit("a-1"), dropOffTo: at(thursday, 11), steps: ["check_in", "cancel", "mark_no_show", "reschedule", "change_services"], ...some },
    contacts: [],
    events: [],
    missingAgreements: [],
    missingDocuments: [],
    services: [{ id: "s-1", name: groom.name, fromCents: 4500, toCents: 6000, isAddOn: false }],
  };
  return { detail, locationId: "l-1", serviceDate: thursday, petId: "p-max" };
}

/** A visit that is over: Max's on Thursday, December 3 at 9:00 with Kiara, for a groom and nails, unless told otherwise. */
export function finished(some: { id?: string; petId?: string; petName?: string; day?: string; hour?: number; groomer?: { id: string; name: string }; services?: BookedVisit["detail"]["services"] } = {}): BookedVisit {
  const day = some.day ?? "2026-12-03";
  const from = at(day, some.hour ?? 9);
  const services = some.services ?? [
    { id: "s-1", name: groom.name, fromCents: 4500, toCents: 6000, isAddOn: false },
    { id: "s-3", name: nails.name, fromCents: 1000, toCents: 1000, isAddOn: true },
  ];
  const id = some.id ?? "a-last";
  const petId = some.petId ?? "p-max";
  return {
    detail: {
      ...booked().detail,
      visit: {
        ...visit(id),
        petId,
        petName: some.petName ?? "Max",
        customerId: "c-1",
        status: "completed",
        groomer: some.groomer ?? { id: "m-1", name: "Kiara Vega" },
        dropOffFrom: from,
        dropOffTo: from,
        steps: [],
      },
      services,
      acceptedTotalCents: 9900,
      acceptedLines: [
        { kind: "service", id: "s-1", cents: 9000 },
        { kind: "discount", cents: 500, reason: "Birthday" },
      ],
    },
    locationId: "l-1",
    serviceDate: day,
    petId,
  };
}
