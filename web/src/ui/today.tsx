"use client";

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as words from "@/core/dayWords";
import { lengths, timings } from "@/core/motion";
import { type AttentionKind, criticalAlerts, type DayVisit } from "@/core/salon";
import { facesOf, type PetFaces } from "@/core/petFaces";
import type { Session } from "@/core/session";
import type { Notice } from "@/core/stepWords";
import { type Attention, everyoneHasGone, showsCount, type TodayModel } from "@/core/todayModel";
import { VisitModel, type VisitStart } from "@/core/visitModel";
import { t } from "@/core/words";
import { DayMoney } from "./dayMoney";
import { Arrow, CareIcon, NoAnswerIcon, NoConnectionIcon, NoLocationIcon } from "./icons";
import { VeloArrives, VeloLeaves } from "./brand";
import { CombedLine, moveRows, PlayedOnce } from "./motion";
import { GroupTitle, LinkButton, Owed, Paw, PrimaryButton, StatusNote, useModel } from "./parts";
import { PetFace } from "./petFace";
import { Review } from "./review";
import type { Router } from "./router";
import { Setup, SetupSteps } from "./setup";
import { Visit, type VisitSheet } from "./visit";
import { WalkIn } from "./walkIn";

/** Up to this width an open visit takes the list's place. The same width is in globals.css. */
const oneColumn = "(max-width: 71.99rem)";
/** The list is back in sight this long before a row in it moves, so the person sees where it was. */
const settlingMs = 240;

/** Tells the model when the list can be seen, so a row travels in front of the person and not behind a visit. */
function useListInSight(model: TodayModel, isReplaced: boolean, hasVisitOpen: boolean): void {
  useEffect(() => {
    const narrow = window.matchMedia(oneColumn);
    let timer = 0;
    const look = () => {
      window.clearTimeout(timer);
      if (isReplaced || (hasVisitOpen && narrow.matches)) model.cover();
      else timer = window.setTimeout(() => model.uncover(moveRows), settlingMs);
    };
    look();
    narrow.addEventListener("change", look);
    return () => {
      window.clearTimeout(timer);
      narrow.removeEventListener("change", look);
      model.cover();
    };
  }, [model, isReplaced, hasVisitOpen]);
}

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

  const isSettingUp = route.setup !== undefined;
  const isOffice = model.salon.roles.owner || model.salon.roles.frontDesk;

  // What was set up on a page that just closed counts at once.
  useEffect(() => {
    void model.refresh();
    const again = () => {
      if (document.visibilityState === "visible") void model.load();
    };
    const back = () => {
      if (document.visibilityState === "visible") void model.refresh();
    };
    const timer = window.setInterval(again, 30_000);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", again);
    };
  }, [model, isSettingUp]);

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
  const faces = facesOf(session.desk.clients, model.salon.businessId);
  const open = (id: string) => router.go({ place: "today", visitId: id });
  const back = () => router.go(route.attention ? { place: "today", attention: route.attention } : { place: "today" });
  const paneOpen = visit !== undefined;
  // Each visit opens at its top, beside the list too.
  const pane = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    pane.current?.scrollTo(0, 0);
  }, [openId]);
  useListInSight(model, route.attention !== undefined || route.money === true || isSettingUp, paneOpen);
  if (route.attention === "changeToReview" && isOffice) {
    const list = { place: "today", attention: route.attention } as const;
    return (
      <Review
        session={session}
        salon={model.salon}
        visitId={openId}
        visitStart={visitStart}
        from={t("Today")}
        onBack={() => router.go({ place: "today" })}
        onVisit={(id) => router.go(id ? { ...list, visitId: id } : list)}
        onPerson={(rest) => router.go({ place: "clients", rest })}
        onChange={(moved) => model.took(moved)}
      />
    );
  }
  if (route.setup) return <Setup session={session} salon={model.salon} router={router} memory={session.memory} />;

  if (route.money) return <DayMoney session={session} salon={model.salon} router={router} memory={session.memory} />;

  return (
    <div className={`today${paneOpen ? " open" : ""}`}>
      <div className="list-scroll">
        {route.attention ? (
          <AttentionList model={model} faces={faces} kind={route.attention} zone={zone} openId={openId} onOpen={open} onBack={() => router.go({ place: "today" })} />
        ) : (
          <DayList
            session={session}
            model={model}
            faces={faces}
            zone={zone}
            openId={openId}
            onOpen={open}
            onClients={() => router.go({ place: "clients" })}
            onAttention={(kind) => router.go({ place: "today", attention: kind })}
            onMoney={isOffice ? () => router.go({ place: "today", money: true }) : undefined}
            action={
              model.location ? (
                <WalkIn session={session} salon={model.salon} locationId={model.location.id} onSaved={(saved) => model.took(saved)} onOpen={open} />
              ) : !model.failure && isOffice ? (
                // The button waits for the location. Its place is held, so nothing moves when it comes.
                <span className="link" aria-hidden="true">
                  {"\u00a0"}
                </span>
              ) : null
            }
          >
            <SetupSteps session={session} salon={model.salon} router={router} />
          </DayList>
        )}
      </div>
      <div className="pane" ref={pane}>
        {visit ? (
          <Visit
            key={visit.visitId}
            model={visit}
            zone={zone}
            staff={model.staff}
            onBack={back}
            onPet={(shown) => router.go({ place: "clients", rest: [shown.customerId, "pets", shown.petId] })}
            onClient={(shown) => router.go({ place: "clients", rest: [shown.customerId] })}
            opening={opening}
          />
        ) : (
          // Nothing to choose from yet: the list says why, and this side stays quiet.
          <div className="center">{model.day && model.day.visits.length > 0 ? <p>{t("Choose a visit to open it here.")}</p> : null}</div>
        )}
      </div>
    </div>
  );
}

/** The words of an empty day, with Velo, who trots in on the first look at it. */
function EmptyDay({ session, model, date }: { session: Session; model: TodayModel; date: string }) {
  return (
    <div className="center">
      <div>
        <PlayedOnce memory={session.memory} moment="emptyDay" whose={`${session.person?.id}.${model.salon.businessId}`} when={date}>
          {(plays) => <VeloArrives play={plays} />}
        </PlayedOnce>
      </div>
      <h2>{model.salon.roles.owner || model.salon.roles.frontDesk ? t("No appointments today") : t("No appointments for you today")}</h2>
      <p>{t("New ones show here as soon as someone books them.")}</p>
    </div>
  );
}

/** Said once the day's last pet has left, where the places were counted. Velo trots out beside it only for a person who saw it happen. */
function GoneHome({ session, model, date }: { session: Session; model: TodayModel; date: string }) {
  return (
    <div className="motion-gone">
      <p className="places-line quiet" role="status">
        {t("Everyone has gone home.")}
      </p>
      {model.sawLastLeave && model.location ? (
        <PlayedOnce memory={session.memory} moment="goneHome" whose={model.location.id} when={date}>
          {(plays) => <VeloLeaves play={plays} />}
        </PlayedOnce>
      ) : null}
    </div>
  );
}

/** Finds a pet or a client among the visits of the day. */
function DaySearch({ model }: { model: TodayModel }) {
  return (
    <div className="search">
      <input
        type="search"
        value={model.search}
        aria-label={t("Find a pet or client today")}
        placeholder={t("Pet or client")}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        maxLength={120}
        onChange={(event) => model.find(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && model.find("")}
      />
    </div>
  );
}

/** Nobody on the day has that name. The pet may still be a client of the salon. */
function NotToday({ search, onClients }: { search: string; onClients: () => void }) {
  return (
    <div className="center" role="status">
      <h2>{t("“%@” is not on today", search)}</h2>
      <p>{t("Only today's visits are searched here. Every client and pet is in Clients.")}</p>
      <LinkButton onClick={onClients}>{t("Look in Clients")}</LinkButton>
    </div>
  );
}

function DayList({
  session,
  model,
  faces,
  zone,
  openId,
  onOpen,
  onClients,
  onAttention,
  onMoney,
  action,
  children,
}: {
  session: Session;
  model: TodayModel;
  faces: PetFaces;
  zone: string;
  openId?: string;
  onOpen: (id: string) => void;
  onClients: () => void;
  onAttention: (kind: AttentionKind) => void;
  /** Opens the day's money, for those who may see it. */
  onMoney?: () => void;
  /** Beside the title. */
  action?: ReactNode;
  /** What comes before the day. */
  children?: ReactNode;
}) {
  const day = model.shown;
  const places = day ? words.places(day.occupancy) : undefined;
  const attention = model.attentionIn(day);
  const { justReady } = model;
  useEffect(() => {
    if (justReady.size === 0) return;
    // The row travels, then its line is combed. The rest is for a screen that shows fewer frames.
    const timer = window.setTimeout(() => model.endCombing(), (timings.row.seconds + lengths.combedLine + 1) * 1000);
    return () => window.clearTimeout(timer);
  }, [model, justReady]);
  return (
    <div className="list">
      <header className="page-head">
        <p className="date">{words.dateLine(model.shownDate, zone)}</p>
        <div className="title-line with-action">
          <h1>{t("Today")}</h1>
          {action}
        </div>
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
        {day && everyoneHasGone(day) ? (
          <GoneHome session={session} model={model} date={day.serviceDate} />
        ) : places ? (
          <p className={`places-line numbers ${places.tone}`}>{places.text}</p>
        ) : model.failure ? null : (
          // Holds the line's place, so nothing under it moves when the day arrives.
          <p className="places-line" aria-hidden="true">
            {"\u00a0"}
          </p>
        )}
        {onMoney ? <LinkButton onClick={onMoney}>{t("Day's money")}</LinkButton> : null}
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
      ) : (
        <>
          {day.visits.length > 0 ? <DaySearch model={model} /> : null}
          {model.isSearching && model.sections.length === 0 ? <NotToday search={model.search.trim()} onClients={onClients} /> : null}
          {attention.length > 0 && !model.isSearching ? (
            <section className="group" data-makes-room="attention">
              <GroupTitle title={t("Needs attention")} attention />
              <ul className="card">
                {attention.map((item) => (
                  <li key={item.kind}>
                    <AttentionRow item={item} onOpen={onOpen} onAttention={onAttention} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {day.visits.length === 0 ? <EmptyDay session={session} model={model} date={day.serviceDate} /> : null}
          {model.sections.map((section) => (
            <section className="group" key={section.group}>
              <div data-makes-room={section.group}>
                <GroupTitle title={words.groupTitle(section.group)} count={section.visits.length} />
              </div>
              <ul className="card" data-makes-room={section.group}>
                {section.visits.map((visit) => (
                  <li key={visit.id} className="motion-row" data-moves={visit.id}>
                    {justReady.has(visit.id) ? <CombedLine /> : null}
                    <DayRow visit={visit} faces={faces} zone={zone} showsGroomer={model.showsGroomers} isUnderItsTitle isOpen={visit.id === openId} onOpen={onOpen} />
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

/**
 * One pet's visit as a row. The pet and its time or what is owed share the first
 * line, the client and the groomer the second, and the third says where the visit
 * stands and since when, unless the title over the row says it. Last come the
 * alerts that can hurt someone, in words.
 */
export function DayRow({
  visit,
  faces,
  zone,
  showsGroomer,
  isUnderItsTitle = false,
  isOpen,
  onOpen,
}: {
  visit: DayVisit;
  /** Where the small photos come from. A list without them shows no place for one. */
  faces?: PetFaces;
  zone: string;
  showsGroomer: boolean;
  /** The row is in a group of one status, such as Done. */
  isUnderItsTitle?: boolean;
  isOpen: boolean;
  onOpen: (id: string) => void;
}) {
  const line = words.rowLine(visit, zone);
  const owed = words.owedCents(visit);
  const alerts = criticalAlerts(visit);
  const isShort = isUnderItsTitle && words.isSaidByItsTitle(visit);
  return (
    <button type="button" className="row" aria-current={isOpen ? "true" : undefined} onClick={() => onOpen(visit.id)}>
      {faces ? <PetFace visit={visit} faces={faces} /> : null}
      <span className="row-main">
        <span className="row-line">
          <span className="row-pet">
            <strong>{visit.petName}</strong> <span className="quiet">{words.kindName(visit)}</span>
          </span>
          {owed ? (
            <span className="time numbers">
              <Owed cents={owed} />
            </span>
          ) : visit.status === "scheduled" ? (
            <span className="time numbers">{words.timeWindow(visit.dropOffFrom, visit.dropOffTo, zone)}</span>
          ) : isShort && visit.status === "completed" ? (
            <>
              <span className="spoken">{line.text}</span>
              <span className="quiet numbers" aria-hidden="true">
                {words.time(visit.statusSince, zone)}
              </span>
            </>
          ) : null}
        </span>
        <span className="row-line">
          <span className="quiet">{visit.customerName}</span>
          {!showsGroomer ? null : visit.groomer ? <span className="quiet">{visit.groomer.name}</span> : <span className="warning">{t("No groomer")}</span>}
        </span>
        {isShort ? null : <span className={line.tone}>{line.text}</span>}
        {alerts.length > 0 ? (
          <span className="row-alerts">
            {alerts.map((alert, index) => (
              <span className="bites" key={`${alert.code}-${index}`}>
                <CareIcon />
                {words.alertName(alert.code)}
              </span>
            ))}
          </span>
        ) : null}
      </span>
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
          {item.visits.length === 0 ? t("Not saved, because the visit had already changed.") : item.visits.map((visit) => visit.petName).join(", ")}
        </span>
      </span>
      {showsCount(item) ? <span className="quiet numbers">{item.count}</span> : null}
    </>
  );
  const only = item.visits.length === 1 ? item.visits[0] : undefined;
  if (item.visits.length === 0 && item.kind !== "changeToReview") return <div className="row">{inside}</div>;
  return (
    <button type="button" className="row" onClick={() => (only ? onOpen(only.id) : onAttention(item.kind))}>
      {inside}
      <Arrow />
    </button>
  );
}

function AttentionList({
  model,
  faces,
  kind,
  zone,
  openId,
  onOpen,
  onBack,
}: {
  model: TodayModel;
  faces: PetFaces;
  kind: AttentionKind;
  zone: string;
  openId?: string;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const visits = model.attention.find((item) => item.kind === kind)?.visits ?? [];
  // Visits that need another groomer can be on later days, so each day says its name.
  const days = new Map<string, DayVisit[]>();
  for (const visit of visits) {
    const day = kind === "groomerLeft" ? words.dateLine(visit.dropOffFrom, zone) : "";
    days.set(day, [...(days.get(day) ?? []), visit]);
  }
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
        [...days].map(([day, onDay]) => (
          <section className="group" key={day}>
            {day ? <GroupTitle title={day} count={onDay.length} /> : null}
            <ul className="card">
              {onDay.map((visit) => (
                <li key={visit.id}>
                  <DayRow visit={visit} faces={faces} zone={zone} showsGroomer={model.showsGroomers || day !== ""} isOpen={visit.id === openId} onOpen={onOpen} />
                </li>
              ))}
            </ul>
          </section>
        ))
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
