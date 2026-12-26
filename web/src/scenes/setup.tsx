"use client";

import type { ReactNode } from "react";
import type { Membership } from "@/core/account";
import { nameIn, type SalonDay } from "@/core/salon";
import type { ExtraCharge, SalonAgreement, SalonService, SetupBook, Shift, TeamMember } from "@/core/setup";
import { serviceIdeas } from "@/core/setupDrafts";
import type { IdentityGate } from "@/core/accountErrands";
import { type SetupStart, setupOf } from "@/core/setupModel";
import { ScriptedSetup } from "@/core/setupScripted";
import { TodayModel } from "@/core/todayModel";
import { currentLanguage } from "@/core/words";
import { Router } from "@/ui/router";
import { Setup } from "@/ui/setup";
import type { SetupSheetName } from "@/ui/setupSheets";
import { Shell } from "@/ui/shell";
import * as sample from "./sample";
import { place, world } from "./stage";

/** Pictures of the salon's settings, services and staff. List each name in scripts/scenes/setup.txt too. */

const week = [1, 2, 3, 4, 5];
const shiftsFor = (member: string, from = "09:00", to = "17:00", days = week): Shift[] =>
  days.map((weekday) => ({ id: `scene-shift-${member}-${weekday}`, locationId: sample.location.id, weekday, startsAt: from, endsAt: to }));

const service = (id: string, en: string, es: string, some: Partial<SalonService> = {}): SalonService => ({
  id,
  name: { en, es },
  kind: "main",
  bathMinutes: 45,
  finishMinutes: 75,
  prices: [
    { size: "small", fromCents: 4500, toCents: 6000 },
    { size: "medium", fromCents: 6000, toCents: 7500 },
    { size: "large", fromCents: 8000, toCents: 11000 },
  ],
  isRetired: false,
  version: 1,
  ...some,
});

const charge = (id: string, en: string, es: string, amountCents: number, isRetired = false): ExtraCharge => ({ id, name: { en, es }, amountCents, isRetired, version: 1 });

const agreement = (id: string, en: string, es: string, some: Partial<SalonAgreement> = {}): SalonAgreement => ({
  id,
  kind: "other",
  name: { en, es },
  isRequired: false,
  isRetired: false,
  version: 1,
  textId: `${id}-text`,
  number: 1,
  text: { en: "Sample text written by the salon.", es: "Texto de muestra escrito por el salón." },
  ...some,
});

const member = (id: string, name: string, email: string, some: Partial<TeamMember> = {}): TeamMember => ({
  id,
  name,
  email,
  status: "active",
  invitationSentAt: undefined,
  roles: { owner: false, frontDesk: false, groomer: true },
  maxPetsPerDay: undefined,
  maxPetsAtOnce: undefined,
  commissionBps: undefined,
  version: 1,
  shifts: [],
  serviceIds: [],
  ...some,
});

/** A salon that was just created: its owner and one place, and nothing else. */
const fresh: SetupBook = {
  salon: {
    name: "Salón Patitas",
    language: "es",
    offersWindows: true,
    offersExactTimes: true,
    largeDogsCountDouble: false,
    commissionAfterDiscounts: true,
    requiresVaccinationRecord: false,
    noShowLimit: undefined,
    version: 1,
  },
  locations: [{ ...sample.location, places: 8, address: undefined, phone: undefined, isArchived: false, version: 1, hours: [], windows: [] }],
  services: [],
  charges: [],
  agreements: [],
  members: [member(sample.sonia.id, sample.sonia.name, "sonia@patitas.example", { roles: { owner: true, frontDesk: false, groomer: false } })],
  timeOff: [],
};

const everyService = ["scene-groom", "scene-bath", "scene-nails"];

/** The same salon once it works. */
export const working: SetupBook = {
  salon: { ...fresh.salon, offersExactTimes: false, noShowLimit: 2 },
  locations: fresh.locations.map((location) => ({
    ...location,
    address: "Calle Loíza 1750, San Juan",
    phone: "+17875550142",
    hours: [...week.map((weekday) => ({ weekday, opensAt: "09:00", closesAt: "17:00" })), { weekday: 6, opensAt: "09:00", closesAt: "13:00" }],
    windows: [
      { id: "scene-window-1", opensAt: "09:00", closesAt: "11:00" },
      { id: "scene-window-2", opensAt: "11:00", closesAt: "13:00" },
    ],
  })),
  services: [
    service("scene-groom", "Full groom", "Grooming completo"),
    service("scene-bath", "Bath and brush", "Baño y cepillado", { finishMinutes: 15, prices: [{ size: "small", fromCents: 3000, toCents: 3000 }] }),
    service("scene-nails", "Nail trim", "Corte de uñas", { kind: "add_on", bathMinutes: 0, finishMinutes: 10, prices: [{ size: "small", fromCents: 1200, toCents: 1200 }] }),
    service("scene-teeth", "Teeth brushing", "Cepillado de dientes", { kind: "add_on", bathMinutes: 0, finishMinutes: 10, prices: [{ size: "small", fromCents: 1000, toCents: 1000 }], isRetired: true }),
  ],
  charges: [charge("scene-matting", "Matting", "Nudos", 1500), charge("scene-handling", "Extra handling", "Manejo especial", 1000), charge("scene-late", "Late pickup", "Recogido tarde", 500, true)],
  agreements: [
    agreement("scene-mat", "Matted coat release", "Relevo por pelo enredado", { kind: "matted_pet_release", isRequired: true, number: 2 }),
    agreement("scene-photos", "Photo permission", "Permiso para fotos", { kind: "photo_consent" }),
  ],
  members: [
    member(sample.sonia.id, sample.sonia.name, "sonia@patitas.example", { roles: { owner: true, frontDesk: false, groomer: true }, shifts: shiftsFor("sonia", "09:00", "13:00"), serviceIds: everyService }),
    member(sample.kiara.id, sample.kiara.name, "kiara@patitas.example", { commissionBps: 4500, maxPetsPerDay: 6, shifts: shiftsFor("kiara"), serviceIds: ["scene-groom", "scene-nails"] }),
    member(sample.andres.id, sample.andres.name, "andres@patitas.example", { roles: { owner: false, frontDesk: true, groomer: false } }),
    member("scene-luis", "Luis Ortiz", "luis@patitas.example", { status: "invited", invitationSentAt: sample.at(9, 12) }),
  ],
  timeOff: [{ id: "scene-off", memberId: sample.kiara.id, firstDay: "2027-01-04", lastDay: "2027-01-08", note: "Vacaciones" }],
};

/** A shorter day than the windows were made for: one fits no day any more, and one fits only some. */
const shorterDays: SetupBook = {
  ...working,
  locations: working.locations.map((location) => ({
    ...location,
    hours: [...week.map((weekday) => ({ weekday, opensAt: "09:00", closesAt: "15:00" })), { weekday: 6, opensAt: "09:00", closesAt: "11:00" }],
    windows: [...location.windows, { id: "scene-window-3", opensAt: "14:00", closesAt: "16:00" }],
  })),
};

/** Luis was invited, and no email has gone out to him. */
const luis = "scene-luis";
const notEmailed: SetupBook = { ...working, members: working.members.map((one) => (one.id === luis ? { ...one, invitationSentAt: undefined } : one)) };

const longName = "Baño medicado con cepillado profundo y deslanado para perros de pelo doble";

/** Every name as long as people really write them. */
const longNames: SetupBook = {
  ...working,
  salon: { ...working.salon, name: "Peluquería Canina y Felina Las Patitas Felices de Hato Rey" },
  services: [service("scene-groom", "Medicated bath with deep brushing and de-shedding for double-coated dogs", longName, { prices: [{ size: "extra_large", fromCents: 123456, toCents: 234567 }] })],
  members: [
    working.members[0]!,
    member(sample.kiara.id, "María de los Ángeles Santiago-Rodríguez de la Concepción", "maria.de.los.angeles.santiago@peluqueriacaninalaspatitas.example", {
      roles: { owner: true, frontDesk: true, groomer: true },
      shifts: week.flatMap((weekday) => shiftsFor(`long-${weekday}`, `0${weekday + 5}:30`.slice(-5), "16:45", [weekday])),
      serviceIds: ["scene-groom"],
      commissionBps: 4575,
      maxPetsPerDay: 12,
      maxPetsAtOnce: 3,
    }),
  ],
};

const soloOwner: Membership = { ...sample.owner, roles: { owner: true, frontDesk: false, groomer: false } };

interface SetupScene {
  book?: SetupBook;
  as?: Membership;
  start?: SetupStart;
  sheet?: SetupSheetName;
  /** The setup has not been read, and never answers or does not answer. */
  first?: "waiting" | "noAnswer";
  /** A PIN opened the salon on a shared device. */
  byPin?: boolean;
  /** "Confirm it is you" is open over the page. */
  gate?: Partial<IdentityGate>;
}

/** One setup page, with nothing left to read, so the picture is the state itself. */
function page(path: string, { book = working, as = sample.owner, start = {}, sheet, first, byPin, gate }: SetupScene = {}): ReactNode {
  const setup = new ScriptedSetup(book);
  const person = sample.person({ salons: [as], ...(byPin ? { email: "", session: { id: "staff-session", isStaff: true, businessId: as.businessId } } : {}) });
  const made = world(person, undefined, sample.busyDay, sample.everyVisit, { setup });
  if (byPin) made.session.memory.write("device.shared", "yes");
  if (first === "waiting") setup.hold();
  if (first === "noAnswer") setup.fail("book", { kind: "noAnswer" });
  const router = new Router(`/more/${path}`);
  if (gate) Object.assign(setupOf(made.session, as, { now: sample.now, book, ...start }).gate, { isOpen: true, hasPassword: true, ...gate });
  return (
    <Shell session={made.session} salon={as} router={router} memory={made.memory}>
      <Setup session={made.session} salon={as} router={router} memory={made.memory} start={{ now: sample.now, ...(first ? {} : { book }), ...start }} opening={sheet} />
    </Shell>
  );
}

const emptyDay: SalonDay = { ...sample.busyDay, visits: [], attention: [], occupancy: { ...sample.busyDay.occupancy, occupiedPlaces: 0 } };

/** Today at a salon that is not ready yet. The rest of the app is behind it, so the steps can be taken. */
function steps(book: SetupBook): ReactNode {
  const sonia = sample.person({ name: sample.sonia.name, email: "sonia@patitas.example", salons: [soloOwner] });
  const made = world(sonia, undefined, emptyDay, [], { setup: new ScriptedSetup(book) });
  const day = new TodayModel(made.session, soloOwner, made.memory, { now: sample.now, location: sample.location, day: emptyDay, staff: sample.staff, loadedAt: sample.at(10, 48) });
  return <Shell session={made.session} salon={soloOwner} router={new Router("/today")} memory={made.memory} today={day} />;
}

const groomName = () => nameIn(working.services[0]!.name, currentLanguage());
const newGroom: SetupSheetName = { kind: "service", id: "scene-groom" };

export const setupScenes: Record<string, () => ReactNode> = {
  setupSteps: () => steps(fresh),
  setupStepsSome: () => steps({ ...fresh, locations: working.locations, services: [working.services[0]!] }),
  setupMore: () => place("/more", sample.owner, [sample.owner], { setup: new ScriptedSetup(working) }),
  setupMoreGroomer: () => place("/more", sample.groomer, [sample.groomer], { setup: new ScriptedSetup(working) }),
  setupWaiting: () => page("services", { first: "waiting" }),
  setupNoAnswer: () => page("services", { first: "noAnswer" }),
  setupSalon: () => page("salon"),
  setupHoursNone: () => page("hours", { book: fresh }),
  setupOpening: () => page("hours", { book: fresh, sheet: { kind: "opening" } }),
  setupHours: () => page("hours"),
  setupArrival: () => page("hours", { sheet: { kind: "arrival" } }),
  setupHoursOutside: () => page("hours", { book: shorterDays }),
  setupArrivalOutside: () => page("hours", { book: shorterDays, sheet: { kind: "arrival" } }),
  setupHoursOvertaken: () => page("hours", { start: { trouble: { work: "hours", failure: { kind: "conflict" }, isPartly: false } } }),
  setupServicesNone: () => page("services", { book: fresh }),
  setupServices: () => page("services"),
  setupServiceNew: () => page("services", { book: { ...fresh, members: working.members }, sheet: { kind: "service", idea: serviceIdeas[0] } }),
  setupServiceTried: () => page("services", { book: { ...fresh, members: working.members }, sheet: { kind: "service", idea: serviceIdeas[0], showing: "missing" } }),
  setupServiceInfo: () => page("services", { book: { ...fresh, members: working.members }, sheet: { kind: "service", idea: serviceIdeas[0], showing: "info" } }),
  setupServiceSaving: () => page("services", { sheet: newGroom, start: { working: "service", about: groomName() } }),
  setupServiceSaved: () => page("services", { sheet: newGroom, start: { about: groomName(), saved: { work: "service", about: groomName(), opensBookings: false, count: 1 } } }),
  setupServiceNotSaved: () => page("services", { sheet: newGroom, start: { about: groomName(), trouble: { work: "service", failure: { kind: "noAnswer" }, isPartly: false } } }),
  setupOvertaken: () => page("services", { start: { about: groomName(), trouble: { work: "service", failure: { kind: "conflict" }, isPartly: false } } }),
  setupGone: () => page("services", { sheet: { kind: "service", id: "gone" } }),
  setupCharges: () => page("charges"),
  setupChargeNew: () => page("charges", { sheet: { kind: "charge", idea: 0 }, book: fresh }),
  setupTeamAlone: () => page("team", { book: { ...fresh, locations: working.locations, services: working.services }, as: soloOwner }),
  setupGroomer: () => page("team", { book: { ...fresh, locations: working.locations, services: working.services }, as: soloOwner, sheet: { kind: "groomer", memberId: sample.sonia.id } }),
  setupBookable: () =>
    page("team", {
      book: { ...fresh, locations: working.locations, services: working.services },
      as: soloOwner,
      sheet: { kind: "groomer", memberId: sample.sonia.id },
      start: { about: sample.sonia.name, saved: { work: "groomer", about: sample.sonia.name, opensBookings: true, count: 1 } },
    }),
  setupTeam: () => page("team"),
  setupMember: () => page(`team/${sample.kiara.id}`),
  setupMemberVisits: () =>
    page(`team/${sample.kiara.id}`, { start: { about: sample.kiara.name, trouble: { work: "removal", failure: undefined, isPartly: false, visits: { count: 3, nextDay: "2026-12-28" } } } }),
  setupMemberLeaving: () => page(`team/${sample.kiara.id}`, { start: { about: sample.kiara.name, working: "removal" } }),
  setupTeamByPin: () => page("team", { byPin: true }),
  setupMemberByPin: () => page(`team/${sample.kiara.id}`, { byPin: true }),
  setupServicesByPin: () => page("services", { byPin: true }),
  setupRulesByPin: () => page("rules", { byPin: true }),
  setupSalonByPin: () => page("salon", { byPin: true }),
  setupRemoveOwner: () => page(`team/${sample.sonia.id}`, { gate: { way: "password" }, start: { about: sample.sonia.name, working: "removal" } }),
  setupInvite: () => page("team", { sheet: { kind: "invite" } }),
  setupInvited: () => page(`team/${luis}`),
  setupInvitationNotSent: () =>
    page(`team/${luis}`, { book: notEmailed, start: { about: "Luis Ortiz", trouble: { work: "invitation", failure: { kind: "unexpected", status: 503 }, isPartly: false } } }),
  setupInvitationSending: () => page(`team/${luis}`, { start: { about: "Luis Ortiz", working: "invitation" } }),
  setupInvitationSent: () => page(`team/${luis}`, { start: { about: "Luis Ortiz", saved: { work: "invitation", about: "Luis Ortiz", opensBookings: false, count: 1 } } }),
  setupRoles: () => page(`team/${sample.sonia.id}`, { sheet: { kind: "roles", memberId: sample.sonia.id } }),
  setupAgreements: () => page("agreements"),
  setupAgreement: () => page("agreements", { sheet: { kind: "agreement", id: "scene-mat" } }),
  setupRules: () => page("rules"),
  setupRulesSaving: () => page("rules", { start: { working: "rules" } }),
  setupRulesSaved: () => page("rules", { start: { saved: { work: "rules", about: "", opensBookings: false, count: 1 } } }),
  setupDeskHours: () => page("hours", { as: { ...sample.owner, memberId: sample.andres.id, roles: { owner: false, frontDesk: true, groomer: false } } }),
  setupLongMember: () => page(`team/${sample.kiara.id}`, { book: longNames }),
  setupLongService: () => page("services", { book: longNames, sheet: { kind: "service", id: "scene-groom" } }),
};

