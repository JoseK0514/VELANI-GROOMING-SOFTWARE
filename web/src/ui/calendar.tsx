"use client";

import { useEffect, useMemo, useState } from "react";
import type { DayPlaces } from "@/core/booking";
import { dayTitle, unread } from "@/core/bookingWords";
import { CalendarModel, type CalendarStart } from "@/core/calendarModel";
import type { DayVisit, StaffMember } from "@/core/salon";
import { VisitModel } from "@/core/visitModel";
import { t } from "@/core/words";
import { Days, MissingSetup, Segments, Unread } from "./bookingParts";
import { NewBooking } from "./newBooking";
import { NoAnswerIcon, NoConnectionIcon, NoLocationIcon } from "./icons";
import { GroupTitle, LinkButton, PrimaryButton, StatusNote, useModel, WorkingLine } from "./parts";
import { InfoButton, type ScreenInfo } from "./info";
import type { PlaceProps } from "./place";
import { DayRow } from "./today";
import { Visit } from "./visit";
import type { VisitChangesStart } from "./visitChanges";

export interface CalendarProps extends PlaceProps {
  /** Tells Today that a visit was booked or changed here. */
  onChange?: (visit: DayVisit) => void;
  /** For scenes. */
  start?: CalendarStart & { booking?: boolean; changes?: VisitChangesStart };
}

/**
 * The Calendar place: a week or a month, the chosen day's visits under it,
 * and the visit that is open beside it on a wide screen.
 */
export function Calendar({ session, salon, router: givenRouter, memory, onChange, start }: CalendarProps) {
  const router = useModel(givenRouter);
  const [made] = useState(() => new CalendarModel(session, salon, memory, start));
  const model = useModel(made);
  const [booking, setBooking] = useState(start?.booking ?? false);
  const zone = model.location?.timeZone ?? "UTC";
  const rest = router.route.place === "calendar" ? router.route.rest : undefined;
  const openId = rest?.[0] === "visits" ? rest[1] : undefined;

  useEffect(() => {
    void model.refresh();
    const again = () => {
      if (document.visibilityState === "visible") void model.load();
    };
    const back = () => {
      if (document.visibilityState === "visible") void model.refresh();
    };
    const timer = window.setInterval(again, 60_000);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", again);
    };
  }, [model]);

  const visit = useMemo(
    () =>
      openId
        ? new VisitModel(session, salon, openId, {
            known: model.visits?.find((entry) => entry.visit.id === openId)?.visit,
            now: start?.now,
            onChange: (moved) => {
              onChange?.(moved);
              void model.load();
            },
          })
        : undefined,
    // The visit keeps its own state while the calendar behind it reads itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openId, session, salon, model],
  );
  const staff: StaffMember[] = (model.rules?.groomers ?? []).map((groomer) => ({ id: groomer.id, name: groomer.name, isGroomer: true }));

  return (
    <div className={`today${visit ? " open" : ""}`}>
      <div className="list-scroll">
        <div className="list">
          <header className="page-head calendar-head">
            <div className="title-line">
              <h1>{t("Calendar")}</h1>
              {model.location ? <InfoButton info={aboutCalendar(model.places !== undefined)} /> : null}
            </div>
            {model.canBook && model.location && model.gaps.length === 0 ? <PrimaryButton onClick={() => setBooking(true)}>{t("New appointment")}</PrimaryButton> : null}
            {(model.rules?.locations.length ?? 0) > 1 && model.location ? (
              <select className="location" aria-label={t("Location")} value={model.location.id} onChange={(event) => void model.chooseLocation(event.target.value)}>
                {model.rules?.locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            ) : null}
          </header>
          <Body model={model} zone={zone} openId={openId} isOwner={salon.roles.owner} onSetup={(page) => router.go({ place: "more", rest: [page] })} onOpen={(id) => router.go({ place: "calendar", rest: ["visits", id] })} />
        </div>
      </div>
      <div className="pane">
        {visit ? (
          <Visit
            key={visit.visitId}
            model={visit}
            zone={zone}
            staff={staff}
            onBack={() => router.go({ place: "calendar" })}
            onPet={(shown) => router.go({ place: "clients", rest: [shown.customerId, "pets", shown.petId] })}
            onClient={(shown) => router.go({ place: "clients", rest: [shown.customerId] })}
            backTitle={t("Calendar")}
            changes={start?.changes}
          />
        ) : (
          <div className="center">{model.booked.length > 0 ? <p>{t("Choose a visit to open it here.")}</p> : null}</div>
        )}
      </div>
      {booking ? (
        <NewBooking
          session={session}
          salon={salon}
          now={start?.now}
          day={model.day}
          locationId={model.location?.id}
          onSaved={onChange}
          onClose={(visits) => {
            setBooking(false);
            // The calendar goes to the day that was booked, so the new visit is on screen.
            if (visits[0]) void model.savedAt(visits[0].dropOffFrom);
            else void model.load();
          }}
        />
      ) : null}
    </div>
  );
}

const aboutCalendar = (hasPlaces: boolean): ScreenInfo => ({
  title: t("About the calendar"),
  items: [
    { head: t("The number under a day"), text: t("How many pets are booked.") },
    ...(hasPlaces ? [{ head: t("The busiest time"), text: t("The moment of the day with the most pets booked at once.") }] : []),
  ],
});

function Body({ model, zone, openId, isOwner, onSetup, onOpen }: { model: CalendarModel; zone: string; openId?: string; isOwner: boolean; onSetup: (page: string) => void; onOpen: (id: string) => void }) {
  const day = model.day;
  if (!model.rules || !model.location || !day) {
    if (model.failure) return <Nothing model={model} />;
    return (
      <div className="center" role="status">
        <WorkingLine>{t("Getting the calendar")}</WorkingLine>
      </div>
    );
  }
  if (model.gaps.length > 0 && !model.visits?.length) return <MissingSetup gaps={model.gaps} isOwner={isOwner} onOpen={onSetup} />;
  return (
    <>
      {model.gaps.length > 0 ? <MissingSetup gaps={model.gaps} isOwner={isOwner} onOpen={onSetup} /> : null}
      <section className="group">
        <div className="calendar-ways">
          <Segments
            label={t("How much to show")}
            options={[
              { id: "week", title: t("Week") },
              { id: "month", title: t("Month") },
            ]}
            chosen={model.span}
            onChoose={(span) => void model.show(span)}
          />
          {model.showsToday ? null : (
            <LinkButton className="enter" onClick={() => void model.choose(model.today)}>
              {t("Go to today")}
            </LinkButton>
          )}
        </div>
        <Days
          days={model.days}
          day={day}
          today={model.today}
          isClosed={(one) => model.isClosed(one)}
          countOn={(one) => model.countOn(one)}
          onChoose={(one) => void model.choose(one)}
          onMove={(by) => void model.move(by)}
          previous={model.span === "week" ? t("Previous week") : t("Previous month")}
          next={model.span === "week" ? t("Next week") : t("Next month")}
        />
      </section>
      {model.failure ? (
        <div className="stale enter">
          <StatusNote kind="review" notice={unread(model.failure)} actionTitle={t("Try again")} onAction={() => void model.load()} />
        </div>
      ) : null}
      <section className="group day-visits" key={day}>
        <GroupTitle title={dayTitle(day)} />
        {/* The line keeps its place while it is read, in a language that needs two of them too. */}
        <p className="group-note numbers quote-line">{dayLine(model, model.places) ?? <span className="unseen">{t("Places taken at the busiest time: %lld of %lld", 0, 0)}</span>}</p>
        {!model.visits ? (
          model.failure ? null : (
            <div className="card wait-card">
              <WorkingLine>{t("Getting the appointments")}</WorkingLine>
            </div>
          )
        ) : model.booked.length === 0 ? (
          model.isClosed(day) ? null : <p className="group-note">{model.canBook ? t("No appointments this day.") : t("No appointments for you this day.")}</p>
        ) : (
          <Rows visits={model.booked} model={model} zone={zone} openId={openId} onOpen={onOpen} />
        )}
      </section>
      {model.notComing.length > 0 ? (
        <section className="group" key={`${day}/not`}>
          <GroupTitle title={t("Cancelled and no-shows")} />
          <Rows visits={model.notComing} model={model} zone={zone} openId={openId} onOpen={onOpen} />
        </section>
      ) : null}
    </>
  );
}

function Rows({ visits, model, zone, openId, onOpen }: { visits: DayVisit[]; model: CalendarModel; zone: string; openId?: string; onOpen: (id: string) => void }) {
  return (
    <ul className="card enter">
      {visits.map((visit) => (
        <li key={visit.id}>
          <DayRow visit={visit} zone={zone} showsGroomer={model.showsGroomers} isOpen={visit.id === openId} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}

function dayLine(model: CalendarModel, places: DayPlaces | undefined): string | null {
  if (model.day && model.isClosed(model.day)) return t("The salon is closed this day.");
  if (!places) return null;
  if (places.plannedPlaces >= places.holdingPlaces) return t("Full at the busiest time: %lld of %lld places.", places.plannedPlaces, places.holdingPlaces);
  return t("Places taken at the busiest time: %lld of %lld", places.plannedPlaces, places.holdingPlaces);
}

/** The calendar could not be read even once. */
function Nothing({ model }: { model: CalendarModel }) {
  const failure = model.failure;
  if (!failure) return null;
  if (failure.kind === "refused") return <Unread notice={unread(failure)} onRetry={() => void model.load()} />;
  const kind = failure.kind;
  return (
    <div className="center enter">
      {kind === "offline" ? <NoConnectionIcon /> : kind === "notFound" ? <NoLocationIcon /> : <NoAnswerIcon />}
      <h2>{kind === "offline" ? t("No connection") : kind === "notFound" ? t("No location in use") : t("The server did not answer")}</h2>
      <p>
        {kind === "offline"
          ? t("The calendar needs a connection to read the appointments.")
          : kind === "notFound"
            ? t("This salon has no location in use. Ask its owner to add one.")
            : t("Try again in a moment.")}
      </p>
      {kind === "notFound" ? null : <PrimaryButton onClick={() => void model.load()}>{t("Try again")}</PrimaryButton>}
    </div>
  );
}
