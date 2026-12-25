"use client";

import { useEffect, useState } from "react";
import { liveAccount } from "@/core/account";
import { browserMemory, type Memory } from "@/core/memory";
import { liveSalon } from "@/core/salon";
import { Session } from "@/core/session";
import { browserLanguage, setLanguage } from "@/core/words";
import { InvitationPage, NoSalon, SalonPicker, SignIn, Starting, Unreachable } from "./entry";
import { useModel } from "./parts";
import { Router } from "./router";
import { Shell } from "./shell";

/** Everything a person can see, chosen by who is signed in and where they work. */
export function Screens({ session: given, router, memory }: { session: Session; router: Router; memory: Memory }) {
  const session = useModel(given);
  const phase = session.phase;
  if (phase.kind === "starting") return <Starting />;
  if (phase.kind === "unreachable") return <Unreachable session={session} failure={phase.failure} />;
  if (phase.kind === "signedOut") return <SignIn session={session} />;
  const place = session.place;
  switch (place?.kind) {
    case "invitation":
      return <InvitationPage session={session} invitation={place.invitation} key={place.invitation.businessId} />;
    case "noSalon":
      return <NoSalon session={session} />;
    case "chooseSalon":
      return <SalonPicker session={session} />;
    case "salon":
      return <Shell session={session} salon={place.salon} router={router} memory={memory} key={place.salon.businessId} />;
    default:
      return <Starting />;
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
    const moved = () => router.moved(window.location.pathname);
    window.addEventListener("popstate", moved);
    void session.start();
    return () => window.removeEventListener("popstate", moved);
  }, [parts]);

  return <Screens session={parts.session} router={parts.router} memory={browserMemory} />;
}
