"use client";

import { type ReactNode, useLayoutEffect, useMemo, useRef } from "react";
import { isOffice } from "@/core/clientsList";
import type { Membership } from "@/core/account";
import { rolesText } from "@/core/dayWords";
import type { Memory } from "@/core/memory";
import type { DayVisit } from "@/core/salon";
import type { Session } from "@/core/session";
import { TodayModel } from "@/core/todayModel";
import { t } from "@/core/words";
import { BrandSymbol, Wordmark } from "./brand";
import { AccountPlace, isAccountPage } from "./account";
import { Calendar } from "./calendar";
import { Clients } from "./clients";
import { DayMoney } from "./dayMoney";
import { SignOut } from "./entry";
import { CalendarIcon, DogIcon, ListIcon, MoreIcon } from "./icons";
import { Card, Fact, GroupTitle, PrimaryButton, useModel } from "./parts";
import type { PlaceProps } from "./place";
import { PublicRows } from "./publicLinks";
import { Review, ReviewRow } from "./review";
import { pathOf, type Route, type Router } from "./router";
import { Setup, SetupSections } from "./setup";
import { SetupRow } from "./setupParts";
import { Today } from "./today";

const places: { place: Route["place"]; icon: ReactNode; title: () => string }[] = [
  { place: "today", icon: <ListIcon />, title: () => t("Today") },
  { place: "calendar", icon: <CalendarIcon />, title: () => t("Calendar") },
  { place: "clients", icon: <DogIcon />, title: () => t("Clients") },
  { place: "more", icon: <MoreIcon />, title: () => t("More") },
];

/**
 * A page that is opened starts at its top, and going back shows the list where
 * it was left. The clients keep their own places.
 */
function useKeptPlaces(path: string): void {
  const seen = useRef(new Map<string, number>());
  const last = useRef(path);
  useLayoutEffect(() => {
    const places = seen.current;
    const isDeeper = path.split("/").length > last.current.split("/").length;
    if (path !== last.current && !path.startsWith("/clients/")) window.scrollTo(0, isDeeper ? 0 : (places.get(path) ?? 0));
    last.current = path;
    const note = () => places.set(path, window.scrollY);
    window.addEventListener("scroll", note, { passive: true });
    return () => window.removeEventListener("scroll", note);
  }, [path]);
}

/** Inside a salon: the places on the left, or along the bottom on a phone, and the work beside them. */
export function Shell({
  session,
  salon,
  router: givenRouter,
  memory,
  today: givenToday,
  children,
}: {
  session: Session;
  salon: Membership;
  router: Router;
  memory: Memory;
  today?: TodayModel;
  /** For scenes: what stands in the place of Today. */
  children?: ReactNode;
}) {
  const router = useModel(givenRouter);
  // Today's list lives as long as the salon is open, so it is there at once when the person comes back to it.
  const today = useMemo(() => givenToday ?? new TodayModel(session, salon, memory), [givenToday, session, salon, memory]);
  const place = router.route.place;
  const person = session.person;
  useKeptPlaces(pathOf(router.route));
  return (
    <div className="shell">
      <nav className="side" data-stays="places" aria-label={t("Sections")}>
        <div className="side-head">
          <Wordmark />
          <span className="side-salon">{salon.businessName}</span>
        </div>
        <BrandSymbol />
        <ul className="places">
          {places.map((item) => (
            <li key={item.place}>
              <button
                type="button"
                className="place"
                aria-current={item.place === place ? "page" : undefined}
                onClick={() => router.go({ place: item.place } as Route)}
              >
                {item.icon}
                <span>{item.title()}</span>
              </button>
            </li>
          ))}
        </ul>
        {person ? (
          <div className="side-foot">
            <span className="name">{person.name || person.email}</span>
            {/* Going to the next person is one press from anywhere. Signing out for good has its place in More. */}
            {session.isShared ? <SignOut session={session} /> : null}
          </div>
        ) : null}
      </nav>
      <main className="main">
        {children ??
          (place === "today" ? (
            <Today session={session} model={today} router={router} />
          ) : place === "more" ? (
            <More session={session} salon={salon} router={router} memory={memory} onChange={(visit) => today.took(visit)} />
          ) : place === "calendar" ? (
            <Calendar session={session} salon={salon} router={router} memory={memory} onChange={(visit) => today.took(visit)} />
          ) : (
            <Clients session={session} salon={salon} router={router} memory={memory} />
          ))}
      </main>
    </div>
  );
}

export function More({ session, salon, router, memory, onChange }: PlaceProps & { /** Tells Today that a visit was changed here. */ onChange?: (visit: DayVisit) => void }) {
  const person = session.person;
  if (!person) return null;
  const rest = router.route.place === "more" ? router.route.rest : undefined;
  if (isAccountPage(rest)) return <AccountPlace session={session} salon={salon} router={router} />;
  if (rest?.[0] === "money") return <DayMoney session={session} salon={salon} router={router} memory={memory} />;
  if (rest?.[0] === "review" && isOffice(salon)) {
    return (
      <Review
        session={session}
        salon={salon}
        visitId={rest[1] === "visits" ? rest[2] : undefined}
        from={t("More")}
        onBack={() => router.go({ place: "more" })}
        onVisit={(id) => router.go({ place: "more", rest: id ? ["review", "visits", id] : ["review"] })}
        onPerson={(rest) => router.go({ place: "clients", rest })}
        onChange={onChange}
      />
    );
  }
  if (rest) return <Setup session={session} salon={salon} router={router} memory={memory} />;
  return (
    <div className="list">
      <header className="page-head">
        <h1>{t("More")}</h1>
      </header>
      {person.session.isStaff ? (
        <section className="group">
          <GroupTitle title={t("Working now")} />
          <Card list>
            <Fact label={t("Name")} value={person.name} />
            <Fact label={t("Your role")} value={rolesText(salon.roles)} />
          </Card>
          <PrimaryButton onClick={() => void session.switchPerson()}>{t("Switch person")}</PrimaryButton>
        </section>
      ) : (
        <section className="group">
          <GroupTitle title={t("Your account")} />
          <ul className="card setup-links">
            <li>
              <SetupRow title={person.name || person.email} lines={[person.name ? person.email : "", rolesText(salon.roles)].filter(Boolean)} onOpen={() => router.go({ place: "more", rest: ["account"] })} />
            </li>
            <li>
              <SetupRow title={t("My PIN")} onOpen={() => router.go({ place: "more", rest: ["pin"] })} />
            </li>
            {salon.roles.owner ? (
              <li>
                <SetupRow title={t("Shared devices")} onOpen={() => router.go({ place: "more", rest: ["shared"] })} />
              </li>
            ) : null}
            {person.salons.length > 1 ? (
              <li>
                <SetupRow title={t("Switch salon")} side={salon.businessName} onOpen={() => session.leaveSalon()} />
              </li>
            ) : null}
          </ul>
        </section>
      )}
      {isOffice(salon) ? <ReviewRow session={session} salon={salon} onOpen={() => router.go({ place: "more", rest: ["review"] })} /> : null}
      <SetupSections session={session} salon={salon} router={router} memory={memory} />
      <PublicRows />
      <div className="more-steps">
        {person.session.isStaff ? null : <SignOut session={session} />}
      </div>
    </div>
  );
}
