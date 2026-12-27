"use client";

import { useEffect, useMemo, useState } from "react";
import type { Membership } from "@/core/account";
import type { Failure } from "@/core/failure";
import { type ReviewEntry, ReviewModel } from "@/core/reviewModel";
import { attempted, countText, notApplied, reviewDayTitle, reviewFacts, whyNot } from "@/core/reviewWords";
import type { DayVisit } from "@/core/salon";
import type { Session } from "@/core/session";
import { VisitModel, type VisitStart } from "@/core/visitModel";
import { t } from "@/core/words";
import { VeloArrives } from "./brand";
import { BackTo, ClientField, ClientsSheet, HeldRows, MovingRows, progressOf, Unread } from "./clientsParts";
import { NoAnswerIcon, NoConnectionIcon } from "./icons";
import { InfoButton, type ScreenInfo } from "./info";
import { Arrow, Card, Fact, GroupTitle, LinkButton, PrimaryButton, useModel } from "./parts";
import { SetupRow } from "./setupParts";
import { Visit } from "./visit";

const aboutReview = (): ScreenInfo => ({
  title: t("About changes to review"),
  items: [
    { head: t("Why they are here"), text: t("Someone took a step without a connection, and the visit had changed before the step arrived. It was not applied, and it waits here so nobody's work is lost.") },
    { head: t("What to do"), text: t("Open the visit and see where it stands. If something is missing, add it there.") },
    { head: t("Marking it as reviewed"), text: t("The change leaves this list. The visit does not change.") },
  ],
});

/** The way in from More, with how many wait. */
export function ReviewRow({ session, salon, onOpen }: { session: Session; salon: Membership; onOpen: () => void }) {
  const model = useModel(useMemo(() => new ReviewModel(session, salon), [session, salon]));
  useEffect(() => {
    const count = () => {
      if (document.visibilityState === "visible") void model.count();
    };
    count();
    // Someone may have reviewed them in another tab, or the connection may be back.
    window.addEventListener("focus", count);
    window.addEventListener("online", count);
    document.addEventListener("visibilitychange", count);
    return () => {
      window.removeEventListener("focus", count);
      window.removeEventListener("online", count);
      document.removeEventListener("visibilitychange", count);
    };
  }, [model]);
  return (
    <section className="group">
      <div className="card">
        <SetupRow title={t("Changes to review")} side={countText(model)} onOpen={onOpen} />
      </div>
    </section>
  );
}

/**
 * Every step that was not applied because the visit had changed first, with
 * the visit that is open beside the list on a wide screen.
 */
export function Review({
  session,
  salon,
  visitId,
  visitStart,
  from,
  onBack,
  onVisit,
  onPerson,
  onChange,
  start,
}: {
  session: Session;
  salon: Membership;
  visitId: string | undefined;
  /** For scenes: how the open visit starts. */
  visitStart?: VisitStart;
  /** The screen it was opened from. */
  from: string;
  onBack: () => void;
  /** Opens a visit, or closes the one that is open. */
  onVisit: (id: string | undefined) => void;
  /** Opens the client or the pet of a visit, with their address after /clients. */
  onPerson: (rest: string[]) => void;
  /** A visit was changed here. */
  onChange?: (visit: DayVisit) => void;
  /** For scenes. */
  start?: { now?: () => Date; opens?: string; note?: string; isDone?: boolean; trouble?: Failure };
}) {
  const model = useModel(useMemo(() => new ReviewModel(session, salon, start?.now ?? visitStart?.now, start?.trouble), [session, salon, start, visitStart]));
  const [openChange, setOpenChange] = useState(start?.opens);
  useEffect(() => {
    void model.load();
    const again = () => void model.load();
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [model]);

  const visit = useMemo(
    () =>
      visitId
        ? new VisitModel(session, salon, visitId, {
            known: model.entries?.find((entry) => entry.detail?.visit.id === visitId)?.detail?.visit,
            now: model.now,
            onChange: (moved) => {
              model.took(moved);
              onChange?.(moved);
            },
            ...visitStart,
          })
        : undefined,
    // The visit keeps its own state while the list beside it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visitId, session, salon, model],
  );
  const entry = model.entries?.find((one) => one.change.id === openChange);

  return (
    <div className={`today${visit ? " open" : ""}`}>
      <div className="list-scroll">
        <div className="list">
          <header className="page-head">
            <BackTo title={from} onBack={onBack} />
            <div className="title-line">
              <h1>{t("Changes to review")}</h1>
              <InfoButton info={aboutReview()} />
            </div>
          </header>
          <Entries model={model} openId={visitId} onOpen={setOpenChange} />
        </div>
      </div>
      <div className="pane">
        {visit ? (
          <Visit
            key={visit.visitId}
            model={visit}
            zone={model.zone}
            staff={model.staff}
            onBack={() => onVisit(undefined)}
            onPet={(shown) => onPerson([shown.customerId, "pets", shown.petId])}
            onClient={(shown) => onPerson([shown.customerId])}
            backTitle={t("Changes to review")}
          />
        ) : (
          <div className="center" />
        )}
      </div>
      {entry ? (
        <ReviewSheet
          model={model}
          entry={entry}
          start={start}
          onVisit={(id) => {
            setOpenChange(undefined);
            onVisit(id);
          }}
          onClose={() => setOpenChange(undefined)}
        />
      ) : null}
    </div>
  );
}

function Entries({ model, openId, onOpen }: { model: ReviewModel; openId: string | undefined; onOpen: (changeId: string) => void }) {
  const { entries, failure } = model;
  if (!entries) return failure ? <FirstReadFailed model={model} /> : <HeldRows count={3} label={t("Getting the changes to review")} />;
  if (entries.length === 0 && !failure && !model.hasMore) {
    return (
      <div className="center">
        <VeloArrives play={false} />
        <h2>{t("Nothing to review")}</h2>
        <p>{t("Every step your team took is on its visit.")}</p>
      </div>
    );
  }
  return (
    <>
      {failure ? <Unread failure={failure} onAgain={() => void model.load()} /> : null}
      {model.days.map((day) => (
        <section className="group" key={day.date}>
          <GroupTitle title={reviewDayTitle(day.entries[0]!, model.now(), model.zone)} />
          <MovingRows items={day.entries} keyOf={(entry) => entry.change.id}>
            {(entry) => (
              <button type="button" className="row" aria-current={openId !== undefined && entry.change.visitId === openId ? "true" : undefined} onClick={() => onOpen(entry.change.id)}>
                <span className="row-main">
                  <strong>{notApplied(entry)}</strong>
                  <span className="quiet">{attempted(entry, model.zone)}</span>
                  <span className="quiet">{whyNot(entry)}</span>
                </span>
                <Arrow />
              </button>
            )}
          </MovingRows>
        </section>
      ))}
      {model.moreFailure ? <Unread failure={model.moreFailure} onAgain={() => void model.loadMore()} /> : null}
      {model.hasMore && !model.moreFailure ? (
        <LinkButton className="under-card" disabled={model.isLoadingMore} onClick={() => void model.loadMore()}>
          {model.isLoadingMore ? t("Getting older changes") : t("Show older changes")}
        </LinkButton>
      ) : null}
    </>
  );
}

/** One change in full, the way to its visit, and the note that goes with the review. */
function ReviewSheet({
  model,
  entry,
  start,
  onVisit,
  onClose,
}: {
  model: ReviewModel;
  entry: ReviewEntry;
  start?: { note?: string; isDone?: boolean };
  onVisit: (id: string) => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState(start?.note ?? "");
  const [isDone, setDone] = useState(start?.isDone ?? false);
  const { id, visitId } = entry.change;
  const facts = reviewFacts(entry, (memberId) => model.staff.find((member) => member.id === memberId)?.name, model.zone);
  const progress = progressOf(model.sender, "reviewing");
  return (
    <ClientsSheet
      title={notApplied(entry)}
      text={
        <>
          {attempted(entry, model.zone)}
          <br />
          {whyNot(entry)}
        </>
      }
      action={t("Mark as reviewed")}
      {...progress}
      warning={isDone || progress.notice ? undefined : t("This does not change the visit.")}
      done={isDone ? t("Marked as reviewed") : undefined}
      onAct={() => void model.finish(id, note).then(setDone)}
      onDone={() => {
        onClose();
        model.leave(id);
      }}
      onClose={() => {
        onClose();
        model.settle();
      }}
    >
      {visitId && entry.detail ? (
        <div className="card">
          <button type="button" className="row" disabled={model.sender.working !== undefined || isDone} onClick={() => onVisit(visitId)}>
            <span className="row-main">
              <strong>{t("Open the visit")}</strong>
            </span>
            <Arrow />
          </button>
        </div>
      ) : null}
      {facts.length > 0 ? (
        <Card list>
          {facts.map((fact) => (
            <Fact key={fact.label} label={fact.label} value={fact.value} note={fact.note} />
          ))}
        </Card>
      ) : null}
      <ClientField label={t("Review note (optional)")} kind="lines" value={note} onChange={setNote} maxLength={500} placeholder={t("What you found or fixed")} />
    </ClientsSheet>
  );
}

function FirstReadFailed({ model }: { model: ReviewModel }) {
  const { failure } = model;
  const isOffline = failure?.kind === "offline";
  return (
    <div className="center">
      {isOffline ? <NoConnectionIcon /> : <NoAnswerIcon />}
      <h2>{isOffline ? t("No connection") : t("The server did not answer")}</h2>
      <p>{isOffline ? t("The changes show here once the connection is back.") : t("Try again in a moment.")}</p>
      <PrimaryButton disabled={model.isLoading} onClick={() => void model.load()}>
        {t("Try again")}
      </PrimaryButton>
    </div>
  );
}
