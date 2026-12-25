"use client";

import { type ReactNode, useEffect, useState } from "react";
import type { Membership, Person } from "@/core/account";
import { CreateSalonModel } from "@/core/createSalonModel";
import type { Failure } from "@/core/failure";
import { InvitationModel } from "@/core/invitationModel";
import { PlainMemory } from "@/core/memory";
import type { SalonDay, VisitDetail } from "@/core/salon";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { type Phase, Session } from "@/core/session";
import { SignInModel } from "@/core/signInModel";
import { TodayModel } from "@/core/todayModel";
import type { VisitStart } from "@/core/visitModel";
import { type Language, setLanguage } from "@/core/words";
import { CreateSalon, InvitationPage, NoSalon, SalonPicker, SignIn, Starting, Unreachable } from "@/ui/entry";
import { Router } from "@/ui/router";
import { Shell } from "@/ui/shell";
import { Today } from "@/ui/today";
import type { VisitSheet } from "@/ui/visit";
import * as sample from "./sample";

/** One screen in one state, built from made-up data, so every state can be looked at without a server. */

interface World {
  session: Session;
  salon: ScriptedSalon;
  account: ScriptedAccount;
  memory: PlainMemory;
}

function world(person: Person, phase?: Phase, day: SalonDay = sample.busyDay, visits: VisitDetail[] = sample.everyVisit): World {
  const account = new ScriptedAccount(person);
  const salon = new ScriptedSalon({ locations: [sample.location], staff: sample.staff, day, visits, surcharges: sample.surcharges });
  const memory = new PlainMemory();
  return { session: new Session(account, salon, memory, phase ?? { kind: "signedIn", person }), salon, account, memory };
}

interface TodayScene {
  as?: Membership;
  day?: SalonDay;
  path?: string;
  /** Replaces a visit in the made-up salon. */
  visit?: VisitDetail;
  visitStart?: VisitStart;
  opening?: VisitSheet;
  /** Nothing has been read yet and the first read fails, or never answers. */
  first?: Failure | "waiting";
  /** The list is on screen and reading it again fails. */
  stale?: Failure;
  visitFails?: Failure;
  twoLocations?: boolean;
}

function today(scene: TodayScene = {}): ReactNode {
  const salon = scene.as ?? sample.owner;
  const day = scene.day ?? sample.busyDay;
  const visits = scene.visit ? sample.everyVisit.map((one) => (one.visit.id === scene.visit?.visit.id ? scene.visit : one)) : sample.everyVisit;
  const made = world(sample.person({ name: salon.memberId === sample.sonia.id ? "Sonia Rosario" : "Kiara Vega", email: salon.memberId === sample.sonia.id ? "sonia@patitas.example" : "kiara@patitas.example", salons: [salon] }), undefined, day, visits);
  if (scene.twoLocations) {
    Object.assign(made, { salon: new ScriptedSalon({ locations: [sample.location, sample.secondLocation], staff: sample.staff, day, visits, surcharges: sample.surcharges }) });
  }
  const api = made.salon;
  const session = scene.twoLocations ? new Session(made.account, api, made.memory, { kind: "signedIn", person: made.account.person }) : made.session;
  if (scene.first === "waiting") api.hold();
  else if (scene.first) api.fail(scene.first.kind === "notFound" ? "locations" : "day", scene.first);
  if (scene.stale) api.fail("day", scene.stale);
  if (scene.visitFails) api.fail("visit", scene.visitFails);
  const model = new TodayModel(
    session,
    salon,
    made.memory,
    scene.first ? { now: sample.now } : { now: sample.now, location: sample.location, day, staff: sample.staff, loadedAt: sample.at(10, 48) },
  );
  const router = new Router(scene.path ?? "/today");
  return (
    <Shell session={session} salon={salon} router={router} memory={made.memory} today={model}>
      <Today session={session} model={model} router={router} visitStart={scene.visitStart ? { now: sample.now, ...scene.visitStart } : { now: sample.now }} opening={scene.opening} />
    </Shell>
  );
}

const visitPath = (detail: VisitDetail) => `/today/visits/${detail.visit.id}`;

function place(path: string, as: Membership = sample.owner, salons: Membership[] = [as]): ReactNode {
  const made = world(sample.person({ salons }));
  return <Shell session={made.session} salon={as} router={new Router(path)} memory={made.memory} />;
}

const scenes: Record<string, () => ReactNode> = {
  starting: () => <Starting />,
  unreachable: () => {
    const made = world(sample.person(), { kind: "unreachable", failure: { kind: "offline" } });
    return <Unreachable session={made.session} failure={{ kind: "offline" }} />;
  },
  signIn: () => {
    const made = world(sample.person(), { kind: "signedOut" });
    return <SignIn session={made.session} model={new SignInModel(made.session, undefined, { email: "kiara@patitas.example" })} />;
  },
  signInCode: () => {
    const made = world(sample.person(), { kind: "signedOut" });
    return <SignIn session={made.session} model={new SignInModel(made.session, undefined, { email: "kiara@patitas.example", step: "code", code: "4827" })} />;
  },
  signInWrongCode: () => {
    const made = world(sample.person(), { kind: "signedOut" });
    return (
      <SignIn
        session={made.session}
        model={new SignInModel(made.session, undefined, { email: "kiara@patitas.example", step: "code", code: "48271936", problem: { kind: "wrongCode" }, failed: "checkingCode" })}
      />
    );
  },
  signInSending: () => {
    const made = world(sample.person(), { kind: "signedOut" });
    return <SignIn session={made.session} model={new SignInModel(made.session, undefined, { email: "kiara@patitas.example", work: "sendingCode" })} />;
  },
  invitation: () => {
    const made = world(sample.person({ invitations: [sample.invitation] }));
    return <InvitationPage session={made.session} invitation={sample.invitation} model={new InvitationModel(made.session)} />;
  },
  noSalon: () => <NoSalon session={world(sample.person()).session} />,
  createSalon: () => {
    const made = world(sample.person({ name: "" }));
    const model = new CreateSalonModel(made.session);
    model.yourName = "Kiara Vega";
    model.salonName = "Salón Patitas";
    return <CreateSalon session={made.session} model={model} onBack={() => {}} />;
  },
  salonPicker: () => <SalonPicker session={world(sample.person({ salons: sample.twoSalons })).session} />,

  today: () => today(),
  todayLocations: () => today({ twoLocations: true }),
  todayOwn: () => today({ as: sample.groomer, day: sample.ownDay }),
  todayFull: () => today({ day: sample.fullDay }),
  todayEmpty: () => today({ day: sample.emptyDay }),
  todayLoading: () => today({ first: "waiting" }),
  todayOffline: () => today({ first: { kind: "offline" } }),
  todayNoLocation: () => today({ first: { kind: "notFound" } }),
  todayStale: () => today({ stale: { kind: "offline" } }),
  attentionList: () => today({ path: "/today/attention/notConfirmed" }),

  visit: () => today({ path: visitPath(sample.maxInFull) }),
  visitArriving: () => today({ path: visitPath(sample.cocoInFull) }),
  visitCheckingIn: () => today({ path: visitPath(sample.cocoInFull), visitStart: { detail: sample.cocoInFull, working: "checkingIn" } }),
  visitNotSaved: () =>
    today({ path: visitPath(sample.cocoInFull), visitStart: { detail: sample.cocoInFull, trouble: { work: "checkingIn", failure: { kind: "offline" } } } }),
  visitOvertaken: () =>
    today({
      path: visitPath(sample.tobyInFull),
      visitStart: {
        detail: sample.tobyInFull,
        trouble: { work: "starting", failure: { kind: "moved", conflict: { status: "in_progress", byName: "Sonia Rosario", at: sample.at(8, 35) } } },
      },
    }),
  visitPrice: () => today({ path: visitPath(sample.maxInFull), visitStart: { detail: sample.maxInFull, surcharges: sample.surcharges }, opening: "price" }),
  visitPriceNotSaved: () =>
    today({
      path: visitPath(sample.maxInFull),
      visitStart: { detail: sample.maxInFull, surcharges: sample.surcharges, trouble: { work: "savingPrice", failure: { kind: "noAnswer" } } },
      opening: "price",
    }),
  visitStart: () => today({ path: visitPath(sample.lunaInFull) }),
  visitOwnerStart: () => today({ path: visitPath(sample.maxAccepted), visit: sample.maxAccepted, opening: "startAnyway" }),
  visitGrooming: () => today({ path: visitPath(sample.tobyInFull) }),
  visitReadySheet: () => today({ path: visitPath(sample.tobyInFull), opening: "ready" }),
  visitUndo: () => today({ path: visitPath(sample.lunaInFull), opening: "undoCheckIn" }),
  visitReady: () => today({ path: visitPath(sample.bellaInFull) }),
  visitUnread: () => today({ path: visitPath(sample.cocoInFull), visitFails: { kind: "offline" } }),

  calendar: () => place("/calendar"),
  more: () => place("/more", sample.groomer, sample.twoSalons),
};

export const sceneNames = Object.keys(scenes);

export default function Scene({ name, language }: { name: string; language: Language }) {
  // Built once: a scene is one address, and going to another loads the page again.
  const [screen] = useState(() => {
    setLanguage(language);
    return scenes[name]?.();
  });
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return screen ?? <p className="group-note">No scene has that name.</p>;
}
