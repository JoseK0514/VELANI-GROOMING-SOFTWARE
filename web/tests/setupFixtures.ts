import type { Membership } from "@/core/account";
import { liveDesk } from "@/core/desk";
import { PlainMemory } from "@/core/memory";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { Session } from "@/core/session";
import type { SalonService, SetupBook, SetupLocation, TeamMember } from "@/core/setup";
import type { NewId } from "@/core/setupDrafts";
import { SetupModel } from "@/core/setupModel";
import { ScriptedSetup } from "@/core/setupScripted";
import * as fx from "./fixtures";

/** Ids that say in which order they were made. */
export function ids(start = "id"): NewId {
  let made = 0;
  return () => `${start}-${(made += 1)}`;
}

export const place: SetupLocation = {
  id: "l-1",
  name: "Salón Patitas",
  timeZone: "America/Puerto_Rico",
  places: 8,
  address: undefined,
  phone: undefined,
  isArchived: false,
  version: 1,
  hours: [],
  windows: [],
};

export const member = (id: string, some: Partial<TeamMember> = {}): TeamMember => ({
  id,
  name: id === "m-1" ? "Sonia Rosario" : "Kiara Vega",
  email: `${id}@patitas.example`,
  status: "active",
  invitationSentAt: undefined,
  roles: fx.roles({ groomer: true }),
  maxPetsPerDay: undefined,
  maxPetsAtOnce: undefined,
  commissionBps: undefined,
  version: 1,
  shifts: [],
  serviceIds: [],
  ...some,
});

export const groom: SalonService = {
  id: "s-1",
  name: { en: "Full groom", es: "Grooming completo" },
  kind: "main",
  bathMinutes: 45,
  finishMinutes: 75,
  prices: [{ size: "small", fromCents: 4500, toCents: 6000 }],
  isRetired: false,
  version: 1,
};

/** The way the server leaves a salon that was just created. */
export const fresh: SetupBook = {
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
  locations: [place],
  services: [],
  charges: [],
  agreements: [],
  members: [member("m-1", { roles: fx.roles({ owner: true }) })],
  timeOff: [],
};

const nineToFive = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensAt: "09:00", closesAt: "17:00" }));

/** Open Monday to Friday with windows, one service, and the owner grooming all of it. */
export const ready: SetupBook = {
  ...fresh,
  salon: { ...fresh.salon, offersExactTimes: false },
  locations: [{ ...place, hours: nineToFive, windows: [{ id: "w-1", opensAt: "09:00", closesAt: "11:00" }] }],
  services: [groom],
  members: [
    member("m-1", {
      roles: fx.roles({ owner: true, groomer: true }),
      shifts: nineToFive.map((day) => ({ id: `sh-${day.weekday}`, locationId: "l-1", weekday: day.weekday, startsAt: day.opensAt, endsAt: day.closesAt })),
      serviceIds: ["s-1"],
    }),
  ],
};

/** A signed-in person looking at a salon's setup that has been read. */
export function setup(book: SetupBook, as: Membership = fx.salon) {
  const account = new ScriptedAccount(fx.person({ salons: [as] }));
  const api = new ScriptedSetup(book, account);
  const session = new Session(account, new ScriptedSalon(), new PlainMemory(), { kind: "signedIn", person: account.person }, { ...liveDesk, setup: api });
  const model = new SetupModel(session, as, { book, now: () => fx.morning });
  return { model, api, session, account };
}
