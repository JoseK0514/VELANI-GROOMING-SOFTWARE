"use client";

import { useEffect, useState } from "react";
import { addDays, weekOf } from "@/core/bookingDates";
import { cancelReasons, changeLine, changeSaved, changeTrouble, isOvertakenChange, readTrouble, timeOf, whenAndWho } from "@/core/bookingWords";
import { ChangesModel, type ChangesStart, type ChangeWork } from "@/core/changesModel";
import type { DayVisit } from "@/core/salon";
import type { VisitModel } from "@/core/visitModel";
import { t } from "@/core/words";
import { Days, SavedNote, Times, Unread } from "./bookingParts";
import { LinkButton, PickGroup, Sheet, StatusNote, useModel, WorkingLine } from "./parts";

export type ChangeSheet = Exclude<ChangeWork, "confirm">;

export interface VisitChangesStart extends ChangesStart {
  opening?: ChangeSheet;
}

/** What can still change about a booked visit, under everything else the visit says. */
export function VisitChanges({ visit, zone, start }: { visit: VisitModel; zone: string; start?: VisitChangesStart }) {
  const [made] = useState(() => new ChangesModel(visit, { now: visit.now, ...start }));
  const model = useModel(made);
  const [sheet, setSheet] = useState<ChangeSheet | undefined>(start?.opening);
  const shown = visit.visit;

  if (!shown || (!model.offersAny && !model.saved && !model.trouble)) return null;
  const pet = shown.petName;
  const busy = model.working !== undefined || visit.working !== undefined;
  const open = (one: ChangeSheet) => {
    model.dismissTrouble();
    setSheet(one);
  };
  const close = () => {
    setSheet(undefined);
    if (model.trouble && !isOvertakenChange(model.trouble)) model.dismissTrouble();
  };
  const settle = async (work: Promise<"saved" | "notSaved" | "overtaken">) => {
    if ((await work) !== "notSaved") setSheet(undefined);
  };
  const here = sheet === undefined;
  const parts = { model, pet, zone, visit: shown, onClose: close, onSave: settle };

  return (
    <section className="changes" aria-label={t("Change the appointment")}>
      {here && model.trouble ? <StatusNote kind={isOvertakenChange(model.trouble) ? "review" : "failed"} notice={changeTrouble(model.trouble, pet, zone)} /> : null}
      {here && model.saved && !model.trouble ? <SavedNote key={model.saved} notice={changeSaved(model.saved, shown, zone)} /> : null}
      {model.offersAny ? (
        <div className="more-steps">
          {model.canConfirm ? (
            model.working === "confirm" ? (
              <WorkingLine>{changeLine("confirm", pet)}</WorkingLine>
            ) : (
              <LinkButton onClick={() => void model.confirm()} disabled={busy}>
                {t("Mark as confirmed")}
              </LinkButton>
            )
          ) : null}
          {model.canMove ? (
            <LinkButton onClick={() => open("move")} disabled={busy}>
              {t("Move")}
            </LinkButton>
          ) : null}
          {model.canReassign ? (
            <LinkButton onClick={() => open("reassign")} disabled={busy}>
              {t("Change the groomer")}
            </LinkButton>
          ) : null}
          {model.canCancel ? (
            <LinkButton onClick={() => open("cancel")} disabled={busy} destructive>
              {t("Cancel the appointment")}
            </LinkButton>
          ) : null}
          {model.canMarkNoShow ? (
            <LinkButton onClick={() => open("noShow")} disabled={busy} destructive>
              {t("Mark as no-show")}
            </LinkButton>
          ) : null}
        </div>
      ) : null}
      {sheet === "move" ? <MoveSheet {...parts} /> : null}
      {sheet === "reassign" ? <GroomerSheet {...parts} /> : null}
      {sheet === "cancel" ? <CancelSheet {...parts} /> : null}
      {sheet === "noShow" ? <NoShowSheet {...parts} /> : null}
    </section>
  );
}

interface SheetProps {
  model: ChangesModel;
  visit: DayVisit;
  pet: string;
  zone: string;
  onClose: () => void;
  onSave: (work: Promise<"saved" | "notSaved" | "overtaken">) => Promise<void>;
}

/** What a dialog shows about its own change: what is being saved, or why it was not. */
const progress = ({ model, pet, zone }: SheetProps, work: ChangeWork) => ({
  working: model.working === work ? changeLine(work, pet) : undefined,
  notice: model.trouble?.work === work && !isOvertakenChange(model.trouble) ? changeTrouble(model.trouble, pet, zone) : undefined,
});

function MoveSheet(props: SheetProps) {
  const { model, visit, pet, zone, onClose, onSave } = props;
  useEffect(() => {
    void model.startOver();
  }, [model]);
  const day = model.day;
  return (
    <Sheet
      title={t("Move %@", pet)}
      text={t("Now %@", whenAndWho(visit, zone))}
      action={t("Move")}
      canAct={model.choice !== undefined && !model.staysAsItIs && !model.isReading}
      onAct={() => void onSave(model.move())}
      onClose={onClose}
      {...progress(props, "move")}
    >
      {day ? (
        <Days
          days={weekOf(day)}
          day={day}
          today={model.today}
          isClosed={(one) => model.isClosed(one)}
          notBefore={model.today}
          onChoose={(one) => void model.chooseDay(one)}
          onMove={(by) => {
            const other = addDays(day, 7 * by);
            void model.chooseDay(other < model.today ? model.today : other);
          }}
          previous={t("Previous week")}
          next={t("Next week")}
        />
      ) : model.readFailure ? null : (
        <div className="days-wait">
          <WorkingLine>{t("Getting the open times")}</WorkingLine>
        </div>
      )}
      {model.readFailure ? (
        <Unread notice={readTrouble(model.readFailure)} onRetry={() => void model.read()} />
      ) : day ? (
        <Times
          open={model.open}
          zone={zone}
          usualId={visit.groomer?.id}
          usualNote={t("Groomer now")}
          choice={model.choice}
          isReading={model.isReading}
          onChoose={(choice) => model.chooseTime(choice)}
          empty={model.isClosed(day) ? t("The salon is closed that day. Choose another day.") : t("No groomer has an open time this day. Choose another day.")}
        />
      ) : null}
      {visit.isConfirmed ? <p className="group-note">{t("If the time changes, the client has to confirm again.")}</p> : null}
    </Sheet>
  );
}

function GroomerSheet(props: SheetProps) {
  const { model, visit, pet, zone, onClose, onSave } = props;
  const [chosen, setChosen] = useState<string>();
  useEffect(() => {
    void model.startOver();
  }, [model]);
  const { free, full } = model.otherGroomers;
  const time = timeOf({ kind: "window", id: "", from: visit.dropOffFrom, to: visit.dropOffTo }, zone);
  return (
    <Sheet
      title={t("Another groomer for %@", pet)}
      text={visit.groomer ? t("Now %@", visit.groomer.name) : undefined}
      action={t("Change the groomer")}
      canAct={chosen !== undefined && free.some((groomer) => groomer.id === chosen)}
      onAct={() => chosen && void onSave(model.reassign(chosen))}
      onClose={onClose}
      {...progress(props, "reassign")}
    >
      {model.readFailure ? (
        <Unread notice={readTrouble(model.readFailure)} onRetry={() => void model.read()} />
      ) : !model.open ? (
        <div className="card wait-card">
          <WorkingLine>{t("Getting the groomers")}</WorkingLine>
        </div>
      ) : (
        <>
          {free.length > 0 ? (
            <PickGroup label={t("Groomer")} options={free.map((groomer) => ({ id: groomer.id, title: groomer.name }))} chosen={chosen} onChoose={setChosen} />
          ) : (
            <p className="group-note">{t("Nobody else who works that day can take this visit.")}</p>
          )}
          {full.length > 0 ? <p className="group-note">{t("No place at %@: %@", time, full.map((groomer) => groomer.name).join(", "))}</p> : null}
        </>
      )}
    </Sheet>
  );
}

function CancelSheet(props: SheetProps) {
  const { model, visit, pet, zone, onClose, onSave } = props;
  const [reason, setReason] = useState<string>();
  return (
    <Sheet
      title={t("Cancel the appointment of %@?", pet)}
      text={whenAndWho(visit, zone)}
      action={t("Cancel the appointment")}
      canAct={reason !== undefined}
      closeTitle={t("Keep it")}
      onAct={() => reason && void onSave(model.cancel(reason))}
      onClose={onClose}
      {...progress(props, "cancel")}
    >
      <PickGroup label={t("Reason")} options={cancelReasons().map((text) => ({ id: text, title: text }))} chosen={reason} onChoose={setReason} />
      <p className="group-note">{t("The place opens for another pet. A cancelled appointment cannot be brought back.")}</p>
    </Sheet>
  );
}

function NoShowSheet(props: SheetProps) {
  const { model, visit, pet, zone, onClose, onSave } = props;
  return (
    <Sheet
      title={t("Mark %@ as a no-show?", pet)}
      text={whenAndWho(visit, zone)}
      action={t("Mark as no-show")}
      onAct={() => void onSave(model.markNoShow())}
      onClose={onClose}
      {...progress(props, "noShow")}
    >
      <p className="group-note">{t("The place opens for another pet, and the no-show stays on the client's record. It cannot be undone.")}</p>
    </Sheet>
  );
}
