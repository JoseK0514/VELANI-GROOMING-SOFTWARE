import type { Invitation, Membership, Person, Roles } from "@/core/account";
import { type Desk, liveDesk } from "@/core/desk";
import { PlainMemory } from "@/core/memory";
import type { AttentionItem, DayVisit, SalonAPI, SalonDay, SalonLocation, StaffMember, VisitStatus } from "@/core/salon";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { type Phase, Session } from "@/core/session";

export const roles = (some: Partial<Roles>): Roles => ({ owner: false, frontDesk: false, groomer: false, ...some });

export const salon: Membership = { businessId: "b-1", businessName: "Salón Patitas", memberId: "m-1", roles: roles({ owner: true }) };
export const secondSalon: Membership = {
  businessId: "b-2",
  businessName: "Peluquería Canina Luna",
  memberId: "m-2",
  roles: roles({ groomer: true }),
};
export const frontDesk: Membership = { ...salon, memberId: "m-3", roles: roles({ frontDesk: true }) };
export const groomer: Membership = { ...salon, memberId: "m-1", roles: roles({ groomer: true }) };

export const invitation: Invitation = {
  businessId: "b-9",
  businessName: "Salón Patitas",
  roles: roles({ groomer: true }),
  inviterName: "Sonia Rosario",
  inviterEmail: "sonia@patitas.example",
  invitedAt: new Date(1_800_000_000_000),
};

export function person(some: Partial<Person> = {}): Person {
  return {
    id: "p-1",
    email: "kiara@patitas.example",
    name: "Kiara Vega",
    language: "es",
    version: 1,
    salons: [],
    invitations: [],
    closedSalons: [],
    session: { id: "s-1", isStaff: false },
    ...some,
  };
}

export function session(account: ScriptedAccount, api: SalonAPI = new ScriptedSalon(), signedIn = true, desk: Partial<Desk> = {}) {
  const memory = new PlainMemory();
  const phase: Phase = signedIn ? { kind: "signedIn", person: account.person } : { kind: "signedOut" };
  return { session: new Session(account, api, memory, phase, { ...liveDesk, ...desk }), memory };
}

export const sanJuan: SalonLocation = { id: "l-1", name: "Salón Patitas", timeZone: "America/Puerto_Rico" };
export const bayamon: SalonLocation = { id: "l-2", name: "Patitas Bayamón", timeZone: "America/Puerto_Rico" };
export const kiara: StaffMember = { id: "m-1", name: "Kiara Vega", isGroomer: true };
export const sonia: StaffMember = { id: "m-2", name: "Sonia Rosario", isGroomer: true };
export const deskOnly: StaffMember = { id: "m-3", name: "Andrés Colón", isGroomer: false };

/** 9:00 in the morning in San Juan on December 24, 2026. */
export const morning = new Date(1_798_117_200_000);
export const after = (minutes: number): Date => new Date(morning.getTime() + minutes * 60_000);

export function visit(id: string, status: VisitStatus = "scheduled", some: Partial<DayVisit> & { minutes?: number } = {}): DayVisit {
  const { minutes = 0, ...rest } = some;
  return {
    id,
    status,
    statusSince: after(minutes + 12),
    dropOffFrom: after(minutes),
    dropOffTo: after(minutes + 30),
    expectedPickupAt: after(minutes + 240),
    petId: "p-max",
    petSize: "small",
    petName: "Max",
    alerts: [],
    customerId: "c-1",
    customerName: "Ana Rivera",
    groomer: { id: kiara.id, name: kiara.name },
    services: [{ en: "Full groom", es: "Grooming completo" }],
    quotedFromCents: 4500,
    quotedToCents: 6000,
    isConfirmed: true,
    isPriceAccepted: status !== "scheduled",
    dueCents: 0,
    steps: [],
    ...rest,
  };
}

export function day(visits: DayVisit[], taken = 0, attention: AttentionItem[] = []): SalonDay {
  return { serviceDate: "2026-12-24", visits, occupancy: { holdingPlaces: 8, occupiedPlaces: taken }, attention };
}

export class TestClock {
  constructor(public now: Date) {}
  read = (): Date => this.now;
}
