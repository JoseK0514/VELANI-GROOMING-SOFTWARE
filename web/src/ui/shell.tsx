"use client";

import { type ReactNode, useMemo } from "react";
import type { Membership } from "@/core/account";
import { rolesText } from "@/core/dayWords";
import type { Memory } from "@/core/memory";
import type { Session } from "@/core/session";
import { TodayModel } from "@/core/todayModel";
import { t } from "@/core/words";
import { Calendar } from "./calendar";
import { Clients } from "./clients";
import { SignOut } from "./entry";
import { CalendarIcon, ListIcon, MoreIcon, PawIcon } from "./icons";
import { Card, Fact, GroupTitle, LinkButton, useModel, Wordmark } from "./parts";
import type { PlaceProps } from "./place";
import type { Route, Router } from "./router";
import { Setup, SetupSections } from "./setup";
import { Today } from "./today";

const places: { place: Route["place"]; icon: ReactNode; title: () => string }[] = [
  { place: "today", icon: <ListIcon />, title: () => t("Today") },
  { place: "calendar", icon: <CalendarIcon />, title: () => t("Calendar") },
  { place: "clients", icon: <PawIcon />, title: () => t("Clients") },
  { place: "more", icon: <MoreIcon />, title: () => t("More") },
];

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
  return (
    <div className="shell">
      <nav className="side" data-stays="places" aria-label={t("Sections")}>
        <div className="side-head">
          <Wordmark />
          <span className="side-salon">{salon.businessName}</span>
        </div>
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
            <SignOut session={session} label={t("Switch person")} />
          </div>
        ) : null}
      </nav>
      <main className="main">
        {children ??
          (place === "today" ? (
            <Today session={session} model={today} router={router} />
          ) : place === "more" ? (
            <More session={session} salon={salon} router={router} memory={memory} />
          ) : place === "calendar" ? (
            <Calendar session={session} salon={salon} router={router} memory={memory} onChange={(visit) => today.took(visit)} />
          ) : (
            <Clients session={session} salon={salon} router={router} memory={memory} />
          ))}
      </main>
    </div>
  );
}

export function More({ session, salon, router, memory }: PlaceProps) {
  const person = session.person;
  if (!person) return null;
  if (router.route.place === "more" && router.route.rest) return <Setup session={session} salon={salon} router={router} memory={memory} />;
  return (
    <div className="list">
      <header className="page-head">
        <h1>{t("More")}</h1>
      </header>
      <section className="group">
        <GroupTitle title={t("Your account")} />
        <Card list>
          {person.name ? <Fact label={t("Name")} value={person.name} /> : null}
          <Fact label={t("Email")} value={person.email} />
          <Fact label={t("Salon")} value={salon.businessName} />
          <Fact label={t("Your role")} value={rolesText(salon.roles)} />
        </Card>
      </section>
      <SetupSections session={session} salon={salon} router={router} memory={memory} />
      <div className="more-steps">
        {person.salons.length > 1 ? <LinkButton onClick={() => session.leaveSalon()}>{t("Switch salon")}</LinkButton> : null}
        <SignOut session={session} />
      </div>
    </div>
  );
}
