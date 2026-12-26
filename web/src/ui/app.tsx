"use client";

import { useEffect, useState } from "react";
import { liveAccount } from "@/core/account";
import { onSalonClosed } from "@/core/http";
import { browserMemory, type Memory } from "@/core/memory";
import { liveSalon } from "@/core/salon";
import { type Arrival, holderKey, Session } from "@/core/session";
import { browserLanguage, setLanguage } from "@/core/words";
import { AccountPlace, isAccountPage, MakePin, Recovered } from "./account";
import { Chooser, useLeavesWhenIdle } from "./chooser";
import { Goodbye, InvitationPage, NoSalon, OfferPassword, PasswordChanged, SalonPicker, SignIn, Starting, Unreachable } from "./entry";
import { useModel } from "./parts";
import { Router } from "./router";
import { Shell } from "./shell";

/** Everything a person can see, chosen by who is signed in and where they work. */
export function Screens({ session: given, router: givenRouter, memory }: { session: Session; router: Router; memory: Memory }) {
  const session = useModel(given);
  const router = useModel(givenRouter);
  useLeavesWhenIdle(session);
  const phase = session.phase;
  if (phase.kind === "starting") return <Starting />;
  if (phase.kind === "unreachable") return <Unreachable session={session} failure={phase.failure} isLeaving={phase.isLeaving} />;
  if (phase.kind === "signedOut") return <SignIn session={session} />;
  if (phase.kind === "choosing") return <Chooser session={session} place={phase.place} />;
  if (phase.kind === "goodbye") return <Goodbye session={session} />;
  const place = session.place;
  const isOnAccount = router.route.place === "more" && isAccountPage(router.route.rest);
  const openAccount = () => router.go({ place: "more", rest: ["account"] });
  if (isOnAccount && (place?.kind === "noSalon" || place?.kind === "chooseSalon")) {
    return (
      <main className="alone">
        <AccountPlace session={session} router={router} />
      </main>
    );
  }
  switch (place?.kind) {
    case "arrival":
      return <Arriving session={session} arrival={place.arrival} />;
    case "invitation":
      return <InvitationPage session={session} invitation={place.invitation} key={place.invitation.businessId} />;
    case "noSalon":
      return <NoSalon session={session} onAccount={session.person?.session.isStaff ? undefined : openAccount} />;
    case "chooseSalon":
      return <SalonPicker session={session} onAccount={openAccount} />;
    case "salon":
      return <Shell session={session} salon={place.salon} router={router} memory={memory} key={`${session.person?.session.id} ${place.salon.businessId}`} />;
    default:
      return <Starting />;
  }
}

/** What a person sees once, right after they came in. */
function Arriving({ session, arrival }: { session: Session; arrival: Arrival }) {
  switch (arrival) {
    case "offerPassword":
      return <OfferPassword session={session} />;
    case "passwordChanged":
      return <PasswordChanged session={session} />;
    case "recovered":
      return <Recovered session={session} />;
    case "makePin":
      return session.pinSalon ? <MakePin session={session} salon={session.pinSalon} /> : null;
  }
}

/** The app in a browser: it talks to the server, follows the address bar and remembers choices on this device. */
export default function App() {
  // This component runs in the browser only, so the first draw can already read the language and the address.
  const [parts] = useState(() => {
    setLanguage(browserLanguage());
    return { session: new Session(liveAccount, liveSalon, browserMemory), router: new Router(window.location.pathname, window.history) };
  });

  useEffect(() => {
    const { session, router } = parts;
    document.documentElement.lang = browserLanguage();
    const moved = (event: PopStateEvent) => router.moved(window.location.pathname, event.state);
    const isBack = () => void session.settleLeaving();
    // The cookie is one for the whole browser. A tab of the last person would act as the next one.
    let again: number | undefined;
    const elsewhere = (event: StorageEvent) => {
      if (event.key !== holderKey) return;
      session.leftElsewhere();
      window.clearTimeout(again);
      // The other tab is still telling the server.
      again = window.setTimeout(() => void session.start(), 1500);
    };
    window.addEventListener("storage", elsewhere);
    window.addEventListener("popstate", moved);
    window.addEventListener("online", isBack);
    // The server can be away while there is a connection, and nothing says when it is back.
    const soon = window.setInterval(isBack, 30_000);
    // Whoever leaves takes the pages they had open with them, also from the back button.
    const left = session.onLeaving(() => router.reset());
    const closed = onSalonClosed(() => void session.salonClosed());
    void session.start();
    return () => {
      window.clearTimeout(again);
      window.clearInterval(soon);
      window.removeEventListener("storage", elsewhere);
      window.removeEventListener("popstate", moved);
      window.removeEventListener("online", isBack);
      left();
      closed();
    };
  }, [parts]);

  return <Screens session={parts.session} router={parts.router} memory={browserMemory} />;
}
