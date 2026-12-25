"use client";

import { type ReactNode, useEffect, useState } from "react";
import { CreateSalonModel } from "@/core/createSalonModel";
import { InvitationModel } from "@/core/invitationModel";
import { SignInModel } from "@/core/signInModel";
import { type Language, setLanguage } from "@/core/words";
import { CreateSalon, InvitationPage, NoSalon, SalonPicker, SignIn, Starting, Unreachable } from "@/ui/entry";
import { bookingScenes, madeUpBooking } from "./booking";
import { clientsScenes } from "./clients";
import { deskScenes } from "./desk";
import { infoScenes } from "./info";
import { motionScenes } from "./motion";
import { paymentsScenes } from "./payments";
import * as sample from "./sample";
import { setupScenes } from "./setup";
import { place, today, visitPath, world } from "./stage";

/** One screen in one state, built from made-up data, so every state can be looked at without a server. */
const scenes: Record<string, () => ReactNode> = {
  ...bookingScenes,
  ...clientsScenes,
  ...deskScenes,
  ...infoScenes,
  ...motionScenes,
  ...paymentsScenes,
  ...setupScenes,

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
  /** Toby becomes ready while the list is looked at. */
  todayBecomesReady: () => today({ then: sample.tobyIsReady }),
  /** Bella is picked up while the list is looked at, and she was the last. */
  todayLastLeaves: () => today({ day: sample.lastPet, then: sample.allGone }),
  todayAllGone: () => today({ day: sample.allGone }),
  todayLoading: () => today({ first: "waiting" }),
  todayOffline: () => today({ first: { kind: "offline" } }),
  todayNoLocation: () => today({ first: { kind: "notFound" } }),
  todayStale: () => today({ stale: { kind: "offline" } }),
  attentionList: () => today({ path: "/today/attention/notConfirmed" }),

  visit: () => today({ path: visitPath(sample.maxInFull) }),
  visitArriving: () => today({ path: visitPath(sample.cocoInFull) }),
  visitCheckingIn: () => today({ path: visitPath(sample.cocoInFull), visitStart: { detail: sample.cocoInFull, working: "checkingIn" } }),
  visitCheckedIn: () => today({ path: visitPath(sample.lunaInFull), visitStart: { detail: sample.lunaInFull, done: "checkingIn" } }),
  visitCheckedInLong: () => today({ path: visitPath(sample.longInFull), visit: sample.longInFull, visitStart: { detail: sample.longInFull, done: "checkingIn" } }),
  visitSavingReady: () => today({ path: visitPath(sample.tobyInFull), opening: "ready", visitStart: { detail: sample.tobyInFull, working: "markingReady" } }),
  visitSavedReady: () => today({ path: visitPath(sample.bellaInFull), opening: "ready", visitStart: { detail: sample.bellaInFull, done: "markingReady" } }),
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

  calendar: () => place("/calendar", undefined, undefined, { booking: madeUpBooking() }),
  more: () => place("/more", sample.groomer, sample.twoSalons),
};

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
