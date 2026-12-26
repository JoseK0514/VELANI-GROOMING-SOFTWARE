"use client";

import { type ReactNode, useEffect } from "react";
import type { Membership, Person } from "@/core/account";
import { ScriptedClients } from "@/core/clientsScripted";
import { type Desk, liveDesk } from "@/core/desk";
import type { Failure } from "@/core/failure";
import { PlainMemory } from "@/core/memory";
import { markPlayed } from "@/core/motion";
import { ScriptedPayments } from "@/core/paymentsScript";
import type { SalonDay, VisitDetail } from "@/core/salon";
import { ScriptedReview } from "@/core/reviewScripted";
import { noSetup } from "@/core/setup";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { ScriptedBooking } from "@/core/scriptedBooking";
import { type Phase, Session } from "@/core/session";
import { TodayModel } from "@/core/todayModel";
import type { VisitStart } from "@/core/visitModel";
import { Router } from "@/ui/router";
import { Shell } from "@/ui/shell";
import { Today } from "@/ui/today";
import type { VisitSheet } from "@/ui/visit";
import { files, offers, rules } from "./bookingSample";
import * as sample from "./sample";

/** Sets a scene: a made-up salon with somebody signed in, and one place of the app open in it. */

export interface World {
  session: Session;
  salon: ScriptedSalon;
  account: ScriptedAccount;
  memory: PlainMemory;
}

export function world(person: Person, phase?: Phase, day: SalonDay = sample.busyDay, visits: VisitDetail[] = sample.everyVisit, desk: Partial<Desk> = {}): World {
  const account = new ScriptedAccount(person);
  const salon = new ScriptedSalon({ locations: [sample.location], staff: sample.staff, day, visits, surcharges: sample.surcharges, services: offers });
  const memory = new PlainMemory();
  // The motion scenes show the first sign-in. Everywhere else the person has been here before.
  markPlayed(memory, "welcome", person.id);
  const me = person.salons[0];
  const payments = new ScriptedPayments(salon, me?.memberId ?? "", me?.roles.owner ?? false, me ? me.roles.owner || me.roles.frontDesk : false);
  return { session: new Session(account, salon, memory, phase ?? { kind: "signedIn", person }, { ...liveDesk, payments, clients: new ScriptedClients(sample.clients), setup: noSetup, review: new ScriptedReview(), booking: new ScriptedBooking({ rules, files }), ...desk }), salon, account, memory };
}

export interface TodayScene {
  as?: Membership;
  day?: SalonDay;
  path?: string;
  /** Replaces a visit in the made-up salon. */
  visit?: VisitDetail;
  visitStart?: VisitStart;
  opening?: VisitSheet;
  /** What is typed over the list. */
  search?: string;
  /** Nothing has been read yet and the first read fails, or never answers. */
  first?: Failure | "waiting";
  /** The list is on screen and reading it again fails. */
  stale?: Failure;
  visitFails?: Failure;
  twoLocations?: boolean;
  /** What the next read brings, a moment after the list was seen. */
  then?: SalonDay;
  /** Scripts for payments, clients, booking or setup. */
  desk?: Partial<Desk>;
  /** The next answers that are lost on the way back, after the salon saved the step. */
  loses?: number;
}

/** Reads the day again once the person has had a look at the list, as its own clock does later. */
function ReadsAgain({ model }: { model: TodayModel }) {
  useEffect(() => {
    const timer = window.setTimeout(() => void model.load(), 900);
    return () => window.clearTimeout(timer);
  }, [model]);
  return null;
}

export function today(scene: TodayScene = {}): ReactNode {
  const salon = scene.as ?? sample.owner;
  const day = scene.day ?? sample.busyDay;
  const visits = scene.visit ? sample.everyVisit.map((one) => (one.visit.id === scene.visit?.visit.id ? scene.visit : one)) : sample.everyVisit;
  const made = world(sample.person({ name: salon.memberId === sample.sonia.id ? "Sonia Rosario" : "Kiara Vega", email: salon.memberId === sample.sonia.id ? "sonia@patitas.example" : "kiara@patitas.example", salons: [salon] }), undefined, day, visits, scene.desk);
  if (scene.twoLocations) {
    Object.assign(made, { salon: new ScriptedSalon({ locations: [sample.location, sample.secondLocation], staff: sample.staff, day, visits, surcharges: sample.surcharges }) });
  }
  const api = made.salon;
  const session = scene.twoLocations ? new Session(made.account, api, made.memory, { kind: "signedIn", person: made.account.person }, made.session.desk) : made.session;
  if (scene.first === "waiting") api.hold();
  else if (scene.first) api.fail(scene.first.kind === "notFound" ? "locations" : "day", scene.first);
  if (scene.stale) api.fail("day", scene.stale);
  if (scene.then) {
    api.answerNext(day);
    api.setDay(scene.then);
  }
  if (scene.loses) api.loseAnswers(scene.loses);
  if (scene.visitFails) api.fail("visit", scene.visitFails);
  const model = new TodayModel(
    session,
    salon,
    made.memory,
    scene.first ? { now: sample.now } : { now: sample.now, search: scene.search, location: sample.location, day, staff: sample.staff, loadedAt: scene.then ? sample.now() : sample.at(10, 48) },
  );
  const router = new Router(scene.path ?? "/today");
  return (
    <Shell session={session} salon={salon} router={router} memory={made.memory} today={model}>
      <Today session={session} model={model} router={router} visitStart={scene.visitStart ? { now: sample.now, ...scene.visitStart } : { now: sample.now }} opening={scene.opening} />
      {scene.then ? <ReadsAgain model={model} /> : null}
    </Shell>
  );
}

export const visitPath = (detail: VisitDetail) => `/today/visits/${detail.visit.id}`;

export function place(path: string, as: Membership = sample.owner, salons: Membership[] = [as], desk: Partial<Desk> = {}, visits: VisitDetail[] = sample.everyVisit): ReactNode {
  const made = world(sample.person({ salons }), undefined, sample.busyDay, visits, desk);
  return <Shell session={made.session} salon={as} router={new Router(path)} memory={made.memory} />;
}
