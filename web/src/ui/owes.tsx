"use client";

import { useState } from "react";
import type { UnpaidVisit } from "@/core/clients";
import { dayText, owesTitle } from "@/core/clientsWords";
import { money } from "@/core/dayWords";
import { t } from "@/core/words";
import { Arrow } from "./icons";
import { GroupTitle, LinkButton } from "./parts";

/** How many unpaid visits show before the person asks for the rest. */
const few = 3;

/** What a client owes from earlier visits, each one a way to that visit, where it can be paid. Nothing when nothing is owed. */
export function Owes({
  visits = [],
  onOpen,
  pathOf,
}: {
  visits?: UnpaidVisit[];
} & (
  | { onOpen: (visitId: string) => void; pathOf?: undefined }
  /** The visit opens in another tab, so a page with answers that are not saved yet stays as it is. */
  | { pathOf: (visitId: string) => string; onOpen?: undefined }
)) {
  const [showsAll, setShowsAll] = useState(false);
  const title = owesTitle(visits);
  if (!title) return null;
  const shown = showsAll ? visits : visits.slice(0, few);
  return (
    <section className="group enter">
      <GroupTitle title={title} />
      <ul className="card">
        {shown.map((visit) => {
          const inside = (
            <>
              <span className="row-main">
                <span className="row-line">
                  <strong>{visit.petName}</strong>
                  <span className="numbers">{money(visit.dueCents)}</span>
                </span>
                <span className="quiet">{dayText(visit.serviceDate)}</span>
                {pathOf ? <span className="spoken">{t("Opens in a new tab")}</span> : null}
              </span>
              <Arrow />
            </>
          );
          return (
            <li key={visit.id}>
              {pathOf ? (
                <a className="row" href={pathOf(visit.id)} target="_blank" rel="noopener">
                  {inside}
                </a>
              ) : (
                <button type="button" className="row" onClick={() => onOpen(visit.id)}>
                  {inside}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length < visits.length ? (
        <LinkButton className="under-card" onClick={() => setShowsAll(true)}>
          {t("Show all %lld unpaid visits", visits.length)}
        </LinkButton>
      ) : null}
    </section>
  );
}
