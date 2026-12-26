"use client";

import { type ReactNode, useState } from "react";
import type { Membership } from "@/core/account";
import type { BookedVisit } from "@/core/booking";
import { type BookingDraft, BookingDrafts } from "@/core/bookingDrafts";
import { BookingModel, type BookingStart } from "@/core/bookingModel";
import type { VisitStatus } from "@/core/salon";
import { stepsFrom } from "@/core/scripted";
import { type BookingScript, ScriptedBooking } from "@/core/scriptedBooking";
import { BookNextVisitRow } from "@/ui/bookNextVisitRow";
import { Calendar, type CalendarProps } from "@/ui/calendar";
import { NewBooking } from "@/ui/newBooking";
import { Router } from "@/ui/router";
import { Shell } from "@/ui/shell";
import type { VisitChangesStart } from "@/ui/visitChanges";
import * as book from "./bookingSample";
import * as sample from "./sample";
import { type World, world } from "./stage";

interface Setting {
  script?: Partial<BookingScript>;
  as?: Membership;
  /** What happens to the made-up server before the screen asks it anything. */
  before?: (booking: ScriptedBooking, made: World) => void;
}

function setting({ script, as = sample.owner, before }: Setting): World & { booking: ScriptedBooking } {
  const kept = script?.details ?? [book.booked(book.coco)];
  const booking = new ScriptedBooking({
    rules: book.rules,
    households: book.households,
    files: book.files,
    visits: book.visits,
    dropOffs: book.dropOffs,
    places: { holdingPlaces: 8, plannedPlaces: 4 },
    ...script,
    details: kept,
  });
  const made = world(
    sample.person({ salons: [as], name: as.memberId === sample.sonia.id ? "Sonia Rosario" : "Kiara Vega" }),
    undefined,
    sample.busyDay,
    kept.map((entry) => entry.detail),
    { booking },
  );
  booking.script.salon = made.salon;
  before?.(booking, made);
  return { ...made, booking };
}

/** For a scene of the whole app, so that its calendar never asks a real server. */
export const madeUpBooking = (): ScriptedBooking => setting({}).booking;

export function calendar({ path = "/calendar", start, ...rest }: Setting & { path?: string; start?: CalendarProps["start"] } = {}): ReactNode {
  const made = setting(rest);
  const router = new Router(path);
  const salon = rest.as ?? sample.owner;
  return (
    <Shell session={made.session} salon={salon} router={router} memory={made.memory}>
      <Calendar session={made.session} salon={salon} router={router} memory={made.memory} start={{ now: book.now, ...start }} />
    </Shell>
  );
}

/** A booking, taken as far as `steps` goes. */
export interface BookingScene extends Setting {
  start?: BookingStart;
  steps?: (model: BookingModel, booking: ScriptedBooking, made: World) => Promise<void>;
}

function Booking({ start, steps, ...rest }: BookingScene) {
  const salon = rest.as ?? sample.owner;
  const [{ made, router, model }] = useState(() => {
    const made = setting(rest);
    const model = new BookingModel(made.session, salon, { now: book.now, pause: () => Promise.resolve(), day: book.friday, ...start });
    void model.load().then(() => steps?.(model, made.booking, made));
    return { made, router: new Router("/calendar"), model };
  });
  return (
    <Shell session={made.session} salon={salon} router={router} memory={made.memory}>
      <Calendar session={made.session} salon={salon} router={router} memory={made.memory} start={{ now: book.now }} />
      <NewBooking session={made.session} salon={salon} model={model} onClose={() => {}} />
    </Shell>
  );
}
export const booking = (scene: BookingScene): ReactNode => <Booking {...scene} />;

const deskOnly: Membership = { ...sample.owner, memberId: sample.andres.id, roles: { owner: false, frontDesk: true, groomer: false } };
export const forRivera: BookingStart = { customerId: book.rivera.id };
const [coco, canela] = book.rivera.pets;

/** Both of the household's pets, each with a service and a time. */
async function bothPets(model: BookingModel): Promise<void> {
  if (!coco || !canela) return;
  await model.toggle(coco);
  await model.toggle(canela);
  await model.toggleService(coco.id, "scene-groom");
  await model.toggleService(canela.id, "scene-bath");
  model.chooseTime(coco.id, { groomer: { id: sample.sonia.id, name: sample.sonia.name }, dropOff: book.exact(book.friday, 9) });
  model.chooseTime(canela.id, { groomer: { id: sample.kiara.id, name: sample.kiara.name }, dropOff: book.window(book.friday) });
}

export const forMax: BookingStart = { customerId: book.santiagoOnly.id, petId: "scene-pet-max" };
const owing: Partial<BookingScript> = { households: [book.santiagoOwes] };
export async function maxOnly(model: BookingModel): Promise<void> {
  await model.toggleService("scene-pet-max", "scene-groom");
  if (model.purpose === "appointment") model.chooseTime("scene-pet-max", { groomer: { id: sample.kiara.id, name: sample.kiara.name }, dropOff: book.exact(book.friday, 9, 30) });
}

// ── The next visit after the last one ───────────────────────────────────────

const again: BookingStart = { ...forMax, again: { visitId: book.maxToday.detail.visit.id }, day: undefined };
const againForCoco: BookingStart = { ...forRivera, petId: "scene-pet-coco", again: {}, day: undefined };
const nextVisit = ({ script, ...scene }: BookingScene = {}): ReactNode => booking({ start: again, ...scene, script: { lastVisits: book.lastVisits, ...script } });
/** Six weeks after Max's visit, and the days after it. */
const inFebruary = ["2027-02-04", "2027-02-05", "2027-02-06"] as const;

/** What this person left before, in the browser's memory. */
const left = (draft: Partial<BookingDraft> = {}): BookingScene["before"] => (_, made) =>
  new BookingDrafts(made.memory, sample.owner.businessId, sample.owner.memberId, book.now).keep("scene-pet-max", {
    visitId: "scene-left",
    isSent: false,
    services: ["scene-bath"],
    isAgain: false,
    time: { locationId: sample.location.id, serviceDate: book.friday, groomerId: sample.kiara.id, dropOff: book.exact(book.friday, 9, 30) },
    ...draft,
  });

/** The row as the page of a completed visit hosts it. */
function NextVisitRow() {
  const [{ made, router }] = useState(() => ({ made: setting({ script: { lastVisits: book.lastVisits } }), router: new Router("/today") }));
  return (
    <Shell session={made.session} salon={sample.owner} router={router} memory={made.memory}>
      <article className="visit">
        <div className="visit-body">
          <h1>Max</h1>
          <BookNextVisitRow session={made.session} salon={sample.owner} visit={book.maxToday.detail.visit} zone={sample.location.timeZone} now={book.now} />
        </div>
      </article>
    </Shell>
  );
}

/** Coco's visit open from the calendar, with one of its changes under way. */
export const change = (changes: VisitChangesStart, some: Partial<BookedVisit["detail"]["visit"]> = {}, entry: BookedVisit = book.booked({ ...book.coco, ...some })): ReactNode =>
  calendar({ path: `/calendar/visits/${entry.detail.visit.id}`, script: { details: [entry] }, start: { changes } });
const ended = (status: VisitStatus) => ({ status, steps: stepsFrom(status), statusSince: book.now() });
const later = { groomer: { id: sample.sonia.id, name: sample.sonia.name }, dropOff: book.exact(book.today, 14, 30) };

/** Pictures of the calendar and booking. List each name in scripts/scenes/booking.txt too. */
export const bookingScenes: Record<string, () => ReactNode> = {
  bookingWeek: () => calendar(),
  bookingMonth: () => calendar({ start: { span: "month" } }),
  bookingEmptyDay: () => calendar({ start: { day: "2026-12-26" }, script: { places: { holdingPlaces: 8, plannedPlaces: 0 } } }),
  bookingClosedDay: () => calendar({ start: { day: "2026-12-27" } }),
  bookingGroomer: () => calendar({ as: sample.groomer, script: { visits: book.visits.filter((entry) => entry.visit.groomer?.id === sample.kiara.id) } }),
  bookingNotSetUp: () => calendar({ script: { rules: book.emptyRules, visits: [], details: [] } }),
  bookingWaiting: () => calendar({ before: (booking) => booking.hold("visits") }),
  bookingOffline: () => calendar({ before: (booking) => booking.fail("rules", { kind: "offline" }) }),

  bookingFind: () => booking({}),
  bookingFindNobody: () => booking({ steps: (model) => model.find("Zeus") }),
  bookingPets: () => booking({ start: forRivera, steps: bothPets }),
  bookingTimes: () => booking({ start: forMax, steps: maxOnly }),
  bookingTimesWaiting: () =>
    booking({
      start: forMax,
      steps: (model, server) => {
        server.hold("openTimes");
        return maxOnly(model);
      },
    }),
  bookingSending: () =>
    booking({
      start: forRivera,
      steps: async (model, server) => {
        await bothPets(model);
        server.hold("book");
        await model.send();
      },
    }),
  bookingOneRefused: () =>
    booking({
      start: forRivera,
      steps: async (model, server) => {
        await bothPets(model);
        server.take(sample.kiara.id, book.window(book.friday));
        await model.send();
      },
    }),
  bookingNoAnswer: () =>
    booking({
      start: forMax,
      steps: async (model, server) => {
        await maxOnly(model);
        server.loseAnswers(1);
        await model.send();
      },
    }),
  bookingDeposit: () =>
    booking({
      as: deskOnly,
      start: forMax,
      steps: async (model, server) => {
        await maxOnly(model);
        server.refuse("scene-pet-max", "depositNeeded");
        await model.send();
      },
    }),
  bookingDone: () =>
    booking({
      start: forRivera,
      steps: async (model) => {
        await bothPets(model);
        await model.send();
      },
    }),

  bookingOwes: () => booking({ start: forMax, script: owing, steps: maxOnly }),
  bookingWalkInOwes: () => booking({ start: { ...forMax, purpose: "walkIn" }, script: owing, steps: maxOnly }),

  bookingWalkIn: () => booking({ start: { ...forMax, purpose: "walkIn" }, steps: maxOnly }),
  bookingWalkInHalf: () =>
    booking({
      start: { ...forMax, purpose: "walkIn" },
      steps: async (model, _, made) => {
        await maxOnly(model);
        made.salon.fail("apply", { kind: "offline" });
        await model.send();
      },
    }),
  bookingWalkInDone: () =>
    booking({
      start: { ...forMax, purpose: "walkIn" },
      steps: async (model) => {
        await maxOnly(model);
        await model.send();
      },
    }),

  bookingBalanceChecking: () =>
    booking({
      steps: async (model, server) => {
        server.hold("household");
        await model.choose(book.santiagoOnly);
      },
    }),
  bookingBalanceUnread: () =>
    booking({
      steps: async (model, server) => {
        server.fail("household", { kind: "noAnswer" });
        await model.choose(book.santiagoOnly);
      },
    }),
  bookingOneLeft: () =>
    booking({
      start: forRivera,
      steps: async (model, server) => {
        await bothPets(model);
        server.take(sample.kiara.id, book.window(book.friday));
        await model.send();
        model.chooseTime("scene-pet-canela", { groomer: { id: sample.kiara.id, name: sample.kiara.name }, dropOff: book.exact(book.friday, 14, 30) });
      },
    }),

  bookingSameAsLast: () => booking({ start: forMax, script: { lastVisits: book.lastVisits } }),
  bookingNextRow: () => <NextVisitRow />,
  bookingNext: () => nextVisit(),
  bookingNextChosen: () => nextVisit({ steps: (model) => model.chooseDate(inFebruary[1]) }),
  bookingNextTimes: () =>
    nextVisit({
      steps: async (model) => {
        await model.chooseDate(inFebruary[1]);
        await model.showTimes();
      },
    }),
  bookingNextTwo: () =>
    nextVisit({
      start: againForCoco,
      steps: async (model) => {
        if (canela) await model.toggle(canela);
        const [, second] = model.suitable?.days ?? [];
        if (second) await model.chooseDate(second.serviceDate);
      },
    }),
  bookingNextChanged: () => nextVisit({ script: { rules: book.changedRules, lastVisits: { ...book.lastVisits, "scene-pet-max": book.withNails } } }),
  bookingNextNoDates: () => nextVisit({ script: { rules: { ...book.rules, groomers: book.rules.groomers.map((one) => (one.id === sample.kiara.id ? { ...one, shifts: [] } : one)) } } }),
  bookingNextWaiting: () => nextVisit({ before: (server) => server.hold("suitableDays") }),
  bookingNextOffline: () => nextVisit({ before: (server) => server.fail("suitableDays", { kind: "offline" }) }),
  bookingNextUnread: () => nextVisit({ before: (server) => server.fail("booked", { kind: "noAnswer" }) }),
  bookingNextSoon: () => nextVisit({ script: { lastVisits: { ...book.lastVisits, "scene-pet-max": { ...book.maxToday, serviceDate: "2026-11-12" } } } }),
  bookingNextAnotherDate: () => nextVisit({ steps: (model) => model.lookForDay() }),
  bookingNextDone: () =>
    nextVisit({
      steps: async (model) => {
        await model.chooseDate(inFebruary[1]);
        await model.send();
      },
    }),
  bookingKept: () => booking({ start: forMax, before: left() }),
  bookingWasBooked: () => booking({ start: forMax, script: { details: [book.savedUnseen] }, before: left({ visitId: book.savedUnseen.detail.visit.id, isSent: true }) }),

  bookingVisit: () => change({}),
  bookingConfirming: () => change({ working: "confirm" }),
  bookingConfirmed: () => change({ saved: "confirm" }, { isConfirmed: true }),
  bookingMove: () => change({ opening: "move", choice: later }),
  bookingMoving: () => change({ opening: "move", choice: later, working: "move" }),
  bookingMoved: () => change({ saved: "move" }, { dropOffFrom: book.at(book.today, 14, 30), dropOffTo: book.at(book.today, 14, 30), expectedPickupAt: book.at(book.today, 17, 30), groomer: later.groomer }),
  bookingChangeServices: () => change({ opening: "services" }),
  bookingServicesDoNotFit: () => change({ opening: "services", trouble: { work: "services", failure: { kind: "booking", reason: "full" } } }),
  bookingChangeGroomer: () => change({ opening: "reassign" }),
  bookingGroomerChanged: () => change({ saved: "reassign" }, { groomer: later.groomer }),
  bookingCancel: () => change({ opening: "cancel" }),
  bookingCancelled: () => change({ saved: "cancel" }, ended("cancelled"), undefined),
  bookingNoShow: () => change({ opening: "noShow" }),
  bookingNoShowSaved: () => change({ saved: "noShow" }, ended("no_show")),

  bookingLongNames: () =>
    booking({
      start: { customerId: book.longHousehold.id, petId: "scene-pet-long" },
      script: { rules: book.longRules, households: [book.longHousehold], files: {} },
      steps: async (model) => {
        const [first, second] = book.longHousehold.pets;
        if (!first || !second) return;
        await model.toggle(second);
        for (const pet of [first, second]) {
          await model.toggleService(pet.id, "scene-groom");
          const free = model.entry(pet.id)?.open?.groomers[0];
          if (free) model.chooseTime(pet.id, { groomer: free.groomer, dropOff: book.window(book.friday) });
        }
      },
    }),
  bookingLongNamesMoved: () => change({ saved: "move" }, {}, book.booked(book.longVisit, {}, "scene-pet-long")),
};
