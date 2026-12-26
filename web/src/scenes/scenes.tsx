"use client";

import { type ReactNode, useEffect, useState } from "react";
import { CreateSalonModel } from "@/core/createSalonModel";
import { InvitationModel } from "@/core/invitationModel";
import type { Membership } from "@/core/account";
import { PriceDraft } from "@/core/priceDraft";
import type { VisitDetail } from "@/core/salon";
import type { Trouble } from "@/core/visitModel";
import { SignInModel } from "@/core/signInModel";
import { type Language, setLanguage } from "@/core/words";
import { CreateSalon, InvitationPage, NoSalon, SalonPicker, SignIn, Starting, Unreachable } from "@/ui/entry";
import type { VisitSheet } from "@/ui/visit";
import { accountScenes } from "./account";
import { offers } from "./bookingSample";
import { bookingScenes, madeUpBooking } from "./booking";
import { clientsScenes } from "./clients";
import { deskScenes } from "./desk";
import { infoScenes } from "./info";
import { motionScenes } from "./motion";
import { paymentsScenes } from "./payments";
import * as sample from "./sample";
import { setupScenes } from "./setup";
import { place, today, visitPath, world } from "./stage";

/** A visit whose price dialog opens already filled in. */
function priced(detail: VisitDetail, opening: VisitSheet, fill: (draft: PriceDraft) => void, some: { as?: Membership; trouble?: Trouble } = {}): ReactNode {
  const { as, trouble } = some;
  const draft = new PriceDraft(detail, { surcharges: () => sample.surcharges, offers: () => offers });
  fill(draft);
  return today({ as, path: visitPath(detail), visit: detail, visitStart: { detail, trouble, surcharges: sample.surcharges, offers, price: draft }, opening });
}

/** María says yes at the counter. */
const agreed = (draft: PriceDraft) => {
  draft.type("scene-groom", "52.50");
  draft.acceptedBy = draft.people[0];
  draft.method = "in_person";
};

/** One screen in one state, built from made-up data, so every state can be looked at without a server. */
const scenes: Record<string, () => ReactNode> = {
  ...accountScenes,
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
        model={new SignInModel(made.session, undefined, { email: "kiara@patitas.example", step: "code", problem: { kind: "wrongCode" }, failed: "checkingCode" })}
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
  todayTwoLunas: () => today({ day: sample.twoLunas, search: "luna" }),
  todayNotOnToday: () => today({ search: "Canela" }),
  todayStale: () => today({ stale: { kind: "offline" } }),
  attentionList: () => today({ path: "/today/attention/notConfirmed" }),
  attentionGroomerLeft: () => today({ day: sample.groomerLeft, path: "/today/attention/groomerLeft" }),

  visit: () => today({ path: visitPath(sample.maxInFull) }),
  visitArriving: () => today({ path: visitPath(sample.cocoInFull) }),
  visitCheckingIn: () => today({ path: visitPath(sample.cocoInFull), visitStart: { detail: sample.cocoInFull, working: "checkingIn" } }),
  visitCheckedIn: () => today({ path: visitPath(sample.lunaInFull), visitStart: { detail: sample.lunaInFull, done: "checkingIn" } }),
  visitCheckedInLong: () => today({ path: visitPath(sample.longInFull), visit: sample.longInFull, visitStart: { detail: sample.longInFull, done: "checkingIn" } }),
  visitSavingReady: () => today({ path: visitPath(sample.tobyInFull), opening: "ready", visitStart: { detail: sample.tobyInFull, working: "markingReady" } }),
  visitSavedReady: () => today({ path: visitPath(sample.bellaInFull), opening: "ready", visitStart: { detail: sample.bellaInFull, done: "markingReady" } }),
  visitNotSaved: () =>
    today({ path: visitPath(sample.cocoInFull), visitStart: { detail: sample.cocoInFull, trouble: { work: "checkingIn", failure: { kind: "wait" } } } }),
  visitOvertaken: () =>
    today({
      path: visitPath(sample.tobyInFull),
      visitStart: {
        detail: sample.tobyInFull,
        trouble: { work: "starting", failure: { kind: "moved", conflict: { status: "in_progress", byName: "Sonia Rosario", at: sample.at(8, 35) } } },
      },
    }),
  visitPrice: () => today({ path: visitPath(sample.maxInFull), visitStart: { detail: sample.maxInFull, surcharges: sample.surcharges }, opening: "price" }),
  /** The button was pressed before anyone was chosen. */
  visitPriceMissing: () => priced(sample.maxInFull, "price", (draft) => (draft.asks = 1)),
  /** Everything is answered, and what the button records is said over it. */
  visitPriceFilled: () => priced(sample.maxInFull, "price", agreed),
  visitPriceOutside: () =>
    priced(sample.maxInFull, "price", (draft) => {
      agreed(draft);
      draft.type("scene-groom", "75.00");
    }),
  visitPriceNotConfirmed: () => priced(sample.maxInFull, "price", agreed, { trouble: { work: "savingPrice", failure: { kind: "noAnswer" } } }),
  /** The visit was read after the answer was lost, and the price is not on it. */
  visitPriceNotSaved: () => priced(sample.maxInFull, "price", agreed, { trouble: { work: "savingPrice", failure: { kind: "noAnswer" }, checked: "notThere" } }),
  /** The dialog was closed while nobody knows whether the price was saved. */
  visitNotConfirmed: () => today({ path: visitPath(sample.maxInFull), visitStart: { detail: sample.maxInFull, trouble: { work: "savingPrice", failure: { kind: "noAnswer" } } } }),
  visitChecking: () => today({ path: visitPath(sample.maxInFull), visitStart: { detail: sample.maxInFull, trouble: { work: "savingPrice", failure: { kind: "noAnswer" } }, isChecking: true } }),
  /** The salon saves the next step and its answer is lost. */
  visitLosesAnswer: () => today({ path: visitPath(sample.maxInFull), loses: 1 }),
  visitUnsigned: () => today({ path: visitPath(sample.maxUnsigned), visit: sample.maxUnsigned }),
  visitOtherLuna: () => today({ day: sample.twoLunas, path: visitPath(sample.otherLunaInFull) }),
  /** Services picked from the salon's list while the price is agreed. */
  visitPriceServices: () => priced(sample.maxInFull, "price", (draft) => {
    draft.isChoosing = true;
    draft.toggleService("scene-nails");
  }),
  /** Front desk swaps the full groom for a bath, which costs less than what was agreed. */
  visitPriceNeedsOwner: () =>
    priced(
      sample.maxInFull,
      "price",
      (draft) => {
        draft.isChoosing = true;
        draft.toggleService("scene-bath");
        draft.toggleService("scene-groom");
      },
      { as: sample.frontDesk },
    ),
  visitPriceDiscount: () => priced(sample.maxInFull, "price", (draft) => (draft.discount = { way: "percent", amount: "10", reason: "Décima visita" })),
  visitPriceTooMuch: () => priced(sample.maxInFull, "price", (draft) => (draft.discount = { way: "dollars", amount: "80", reason: "" })),
  /** An owner's discount stays while front desk agrees the price again. */
  visitPriceKeepsDiscount: () => priced(sample.tobyDiscounted, "price", () => {}, { as: sample.frontDesk }),
  visitLowerPrice: () => today({ path: visitPath(sample.bellaPaid), visit: sample.bellaPaid, visitStart: { detail: sample.bellaPaid }, opening: "lowerPrice" }),
  visitLowerPriceFilled: () => priced(sample.bellaPaid, "lowerPrice", (draft) => (draft.discount = { way: "dollars", amount: "10", reason: "Esperó demasiado" })),
  visitGiveBack: () => {
    const lowered = { ...sample.bellaPaid, acceptedTotalCents: 6000, money: sample.bellaPaid.money && { ...sample.bellaPaid.money, balance: { ...sample.bellaPaid.money.balance, chargeCents: 6000 } } };
    return today({ path: visitPath(lowered), visit: lowered, visitStart: { detail: lowered, done: "loweringPrice" } });
  },
  visitReturn: () => today({ path: visitPath(sample.bellaInFull), opening: "returning" }),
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
