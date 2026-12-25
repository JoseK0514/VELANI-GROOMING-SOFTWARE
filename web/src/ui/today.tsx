"use client";

import { type ReactNode, useEffect, useMemo } from "react";
import * as words from "@/core/dayWords";
import { type AttentionKind, type DayVisit } from "@/core/salon";
import type { Session } from "@/core/session";
import type { Notice } from "@/core/stepWords";
import type { Attention, TodayModel } from "@/core/todayModel";
import { VisitModel, type VisitStart } from "@/core/visitModel";
import { t } from "@/core/words";
import { Arrow, NoAnswerIcon, NoConnectionIcon, NoLocationIcon } from "./icons";
import { GroupTitle, LinkButton, Paw, PrimaryButton, StatusNote, useModel } from "./parts";
import type { Router } from "./router";
import { SetupSteps } from "./setup";
import { Visit, type VisitSheet } from "./visit";
import { WalkIn } from "./walkIn";

/**
 * Today: the day's visits in groups, with the visit that is open beside the
 * list on a wide screen and in its place on a narrow one.
 */
export function Today({
  session,
  model: given,
  router: givenRouter,
  visitStart,
  opening,
}: {
  session: Session;
  model: TodayModel;
  router: Router;
  /** For scenes: how the open visit starts. */
  visitStart?: VisitStart;
  opening?: VisitSheet;
}) {
  const model = useModel(given);
  const router = useModel(givenRouter);
  const route = router.route.place === "today" ? router.route : { place: "today" as const };

  useEffect(() => {
    void model.load();
    const again = () => {
      if (document.visibilityState === "visible") void model.load();
    };
    const timer = window.setInterval(again, 30_000);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [model]);

  const zone = model.location?.timeZone ?? "UTC";
  const openId = route.visitId;
  // One model for each visit that is opened, so a step in progress survives the list reading itself again.
  const visit = useMemo(
    () =>
      openId
        ? new VisitModel(session, model.salon, openId, {
            // What the list knows shows at once, while the rest is read.
            known: model.day?.visits.find((one) => one.id === openId),
            onChange: (moved) => model.took(moved),
            ...visitStart,
          })
        : undefined,
    [openId, session, model, visitStart],
  );
  const open = (id: string) => router.go({ place: "today", visitId: id });
  const back = () => router.go(route.attention ? { place: "today", attention: route.attention } : { place: "today" });
  const paneOpen = visit !== undefined;

  return (
    <div className={`today${paneOpen ? " open" : ""}`}>
      <div className="list-scroll">
        {route.attention ? (
          <AttentionList model={model} kind={route.attention} zone={zone} openId={openId} onOpen={open} onBack={() => router.go({ place: "today" })} />
        ) : (
          <DayList
            model={model}
            zone={zone}
            openId={openId}
            onOpen={open}
            onAttention={(kind) => router.go({ place: "today", attention: kind })}
            action={model.location ? <WalkIn session={session} salon={model.salon} locationId={model.location.id} onSaved={(saved) => model.took(saved)} onOpen={open} /> : null}
          >
            <SetupSteps session={session} salon={model.salon} router={router} />
          </DayList>
        )}
      </div>
      <div className="pane">
        {visit ? (
          <Visit key={visit.visitId} model={visit} zone={zone} staff={model.staff} onBack={back} opening={opening} />
        ) : (
          // Nothing to choose from yet: the list says why, and this side stays quiet.
          <div className="center">{model.day && model.day.visits.length > 0 ? <p>{t("Choose a visit to open it here.")}</p> : null}</div>
        )}
      </div>
    </div>
  );
}

function DayList({
  model,
  zone,
  openId,
  onOpen,
  onAttention,
  action,
  children,
}: {
  model: TodayModel;
  zone: string;
  openId?: string;
  onOpen: (id: string) => void;
  onAttention: (kind: AttentionKind) => void;
  /** Under the head of the list. */
  action?: ReactNode;
  /** What comes before the day. */
  children?: ReactNode;
}) {
  const day = model.day;
  const places = day ? words.places(day.occupancy) : undefined;
  return (
    <div className="list">
      <header className="page-head">
        <p className="date">{words.dateLine(model.shownDate, zone)}</p>
        <h1>{t("Today")}</h1>
        {model.hasSeveralLocations && model.location ? (
          <select
            className="location"
            aria-label={t("Location")}
            value={model.location.id}
            onChange={(event) => {
              const chosen = model.locations.find((location) => location.id === event.target.value);
              if (chosen) void model.choose(chosen);
            }}
          >
            {model.locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        ) : null}
        {places ? <p className={`places-line numbers ${places.tone}`}>{places.text}</p> : null}
        {action}
      </header>
      {children}

      {day && model.failure ? <Stale model={model} zone={zone} /> : null}

      {!day ? (
        model.failure ? (
          <FirstLoadFailed model={model} />
        ) : (
          <div className="center" role="status">
            <Paw large />
            <p>{t("Getting today's appointments")}</p>
          </div>
        )
      ) : day.visits.length === 0 ? (
        <div className="center">
          <h2>{model.salon.roles.owner || model.salon.roles.frontDesk ? t("No appointments today") : t("No appointments for you today")}</h2>
          <p>{t("New ones show here as soon as someone books them.")}</p>
        </div>
      ) : (
        <>
          {model.attention.length > 0 ? (
            <section className="group">
              <GroupTitle title={t("Needs attention")} attention />
              <ul className="card">
                {model.attention.map((item) => (
                  <li key={item.kind}>
                    <AttentionRow item={item} onOpen={onOpen} onAttention={onAttention} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {model.sections.map((section) => (
            <section className="group" key={section.group}>
              <GroupTitle title={words.groupTitle(section.group)} count={section.visits.length} />
              <ul className="card">
                {section.visits.map((visit) => (
                  <li key={visit.id}>
                    <DayRow visit={visit} zone={zone} showsGroomer={model.showsGroomers} isOpen={visit.id === openId} onOpen={onOpen} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

export function DayRow({
  visit,
  zone,
  showsGroomer,
  isOpen,
  onOpen,
}: {
  visit: DayVisit;
  zone: string;
  showsGroomer: boolean;
  isOpen: boolean;
  onOpen: (id: string) => void;
}) {
  const line = words.rowLine(visit, zone);
  const owed = words.owedLine(visit);
  const arriving = visit.status === "scheduled";
  return (
    <button type="button" className="row" aria-current={isOpen ? "true" : undefined} onClick={() => onOpen(visit.id)}>
      <span className="row-main">
        <strong>{visit.petName}</strong>
        <span className="quiet">{visit.customerName}</span>
        <span className={line.tone}>{line.text}</span>
      </span>
      {arriving || owed || showsGroomer ? (
        <span className="row-side">
          {owed ? <span className={`owed numbers${owed.tone === "bad" ? " bad" : ""}`}>{owed.text}</span> : null}
          {arriving ? <span className="time numbers">{words.timeWindow(visit.dropOffFrom, visit.dropOffTo, zone)}</span> : null}
          {showsGroomer ? <span className="who">{visit.groomer?.name ?? t("No groomer")}</span> : null}
        </span>
      ) : null}
      <Arrow />
    </button>
  );
}

function AttentionRow({ item, onOpen, onAttention }: { item: Attention; onOpen: (id: string) => void; onAttention: (kind: AttentionKind) => void }) {
  const inside = (
    <>
      <span className="row-main">
        <strong>{words.attentionTitle(item.kind)}</strong>
        <span className="quiet">
          {item.visits.length === 0 ? t("Reviewing these is not built here yet.") : item.visits.map((visit) => visit.petName).join(", ")}
        </span>
      </span>
      {item.count > 1 ? <span className="quiet numbers">{item.count}</span> : null}
    </>
  );
  const only = item.visits.length === 1 ? item.visits[0] : undefined;
  if (item.visits.length === 0) return <div className="row">{inside}</div>;
  return (
    <button type="button" className="row" onClick={() => (only ? onOpen(only.id) : onAttention(item.kind))}>
      {inside}
      <Arrow />
    </button>
  );
}

function AttentionList({
  model,
  kind,
  zone,
  openId,
  onOpen,
  onBack,
}: {
  model: TodayModel;
  kind: AttentionKind;
  zone: string;
  openId?: string;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const visits = model.attention.find((item) => item.kind === kind)?.visits ?? [];
  return (
    <div className="list">
      <header className="page-head">
        <LinkButton className="back" onClick={onBack}>
          <Arrow />
          {t("Today")}
        </LinkButton>
        <h1>{words.attentionTitle(kind)}</h1>
      </header>
      {visits.length === 0 ? (
        <p className="group-note">{t("Nothing here needs you now.")}</p>
      ) : (
        <ul className="card">
          {visits.map((visit) => (
            <li key={visit.id}>
              <DayRow visit={visit} zone={zone} showsGroomer={model.showsGroomers} isOpen={visit.id === openId} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The list is still on screen, but the latest read failed. */
function Stale({ model, zone }: { model: TodayModel; zone: string }) {
  const read = model.loadedAt ? t("Last read at %@.", words.time(model.loadedAt, zone)) : "";
  const notice: Notice = { head: model.failure?.kind === "offline" ? t("No connection.") : t("The server did not answer."), detail: read };
  return (
    <div className="stale">
      <StatusNote kind="review" notice={notice} actionTitle={t("Try again")} onAction={() => void model.load()} />
    </div>
  );
}

function FirstLoadFailed({ model }: { model: TodayModel }) {
  const kind = model.failure?.kind;
  return (
    <div className="center">
      {kind === "offline" ? <NoConnectionIcon /> : kind === "notFound" ? <NoLocationIcon /> : <NoAnswerIcon />}
      <h2>{kind === "offline" ? t("No connection") : kind === "notFound" ? t("No location in use") : t("The server did not answer")}</h2>
      <p>
        {kind === "offline"
          ? t("Today needs a connection to read the day's appointments.")
          : kind === "notFound"
            ? t("This salon has no location in use. Ask its owner to add one.")
            : t("Try again in a moment.")}
      </p>
      {kind === "notFound" ? null : <PrimaryButton onClick={() => void model.load()}>{t("Try again")}</PrimaryButton>}
    </div>
  );
}
