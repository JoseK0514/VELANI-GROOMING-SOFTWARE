"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, weekOf } from "@/core/bookingDates";
import { cancelReasons, changeLine, changeSaved, changeTrouble, isOvertakenChange, readTrouble, timeOf, unread, whenAndWho } from "@/core/bookingWords";
import { ChangesModel, type ChangesStart, type ChangeWork } from "@/core/changesModel";
import { price, serviceDate } from "@/core/dayWords";
import { PriceDraft } from "@/core/priceDraft";
import { type DayVisit, nameIn, type VisitDetail } from "@/core/salon";
import type { VisitModel } from "@/core/visitModel";
import { currentLanguage, t } from "@/core/words";
import { type Option, OptionsMenu } from "./options";
import { Days, HeldChoices, SavedNote, Times, Unread, useSteadyEnd } from "./bookingParts";
import { CheckRow, PickGroup, Sheet, StatusNote, useModel, WorkingLine } from "./parts";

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
  const place = useRef<HTMLElement>(null);

  // The step that was pressed is gone once it is saved. The keyboard goes on from what was saved.
  const { saved } = model;
  useEffect(() => {
    if (!saved || sheet) return;
    const frame = requestAnimationFrame(() => {
      const { activeElement } = document;
      // The row folds away first, and holds the focus for a moment after it stopped working.
      if (activeElement === document.body || activeElement?.closest("[inert]")) place.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [saved, sheet]);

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
  const isToday = serviceDate(shown.dropOffFrom, zone) === serviceDate(visit.now(), zone);
  const parts = { model, pet, zone, visit: shown, onClose: close, onSave: settle };
  const changes: Option[] = [
    ...(model.canConfirm ? [{ id: "confirm", title: t("Mark as confirmed"), onAct: () => void model.confirm() }] : []),
    ...(model.canMove ? [{ id: "move", title: t("Move"), onAct: () => open("move") }] : []),
    ...(model.canChangeServices && visit.detail ? [{ id: "services", title: t("Change the services"), onAct: () => open("services") }] : []),
    ...(model.canReassign ? [{ id: "reassign", title: t("Change the groomer"), onAct: () => open("reassign") }] : []),
  ];
  const ends: Option[] = [
    ...(model.canCancel ? [{ id: "cancel", title: t("Cancel the appointment"), destructive: true, onAct: () => open("cancel") }] : []),
    ...(model.canMarkNoShow ? [{ id: "noShow", title: t("Mark as no-show"), destructive: true, onAct: () => open("noShow") }] : []),
  ];

  return (
    <section className="changes" ref={place} tabIndex={-1} aria-label={t("Change the appointment")}>
      {here && model.trouble ? (
        <div className="note-room" key={`${model.trouble.work}-trouble`}>
          <div>
            <StatusNote kind={isOvertakenChange(model.trouble) ? "review" : "failed"} notice={changeTrouble(model.trouble, pet, zone)} />
          </div>
        </div>
      ) : null}
      {here && model.saved && !model.trouble ? (
        <div className="note-room" key={model.saved}>
          <div>
            <SavedNote notice={changeSaved(model.saved, shown, zone)} />
          </div>
        </div>
      ) : null}
      {changes.length + ends.length > 0 ? (
        <div className="card change-row">
          {model.working === "confirm" ? (
            <WorkingLine>{changeLine("confirm", pet)}</WorkingLine>
          ) : (
            <span className="row-main">
              {t("Change the appointment")}
              {model.canMove && !isToday ? <span className="quiet">{t("Only an appointment for today can be checked in.")}</span> : null}
            </span>
          )}
          <OptionsMenu label={t("Options for the appointment")} groups={[changes, ends]} disabled={busy} />
        </div>
      ) : null}
      {sheet === "move" ? <MoveSheet {...parts} /> : null}
      {sheet === "services" && visit.detail ? <ServicesSheet {...parts} booked={visit} detail={visit.detail} /> : null}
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
  const form = useRef<HTMLDivElement>(null);
  useSteadyEnd(form);
  const day = model.day;
  return (
    <Sheet
      title={t("Move %@", pet)}
      text={t("Now %@", whenAndWho(visit, zone))}
      action={t("Move")}
      canAct={model.choice !== undefined && !model.staysAsItIs && !model.isReading}
      info={visit.isConfirmed ? { title: t("About moving"), items: [{ text: t("If the time changes, the client has to confirm again.") }] } : undefined}
      onAct={() => void onSave(model.move())}
      onClose={onClose}
      {...progress(props, "move")}
    >
      <div className="booking" ref={form}>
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
      </div>
    </Sheet>
  );
}

function ServicesSheet(props: SheetProps & { booked: VisitModel; detail: VisitDetail }) {
  const { model, pet, booked, detail, onClose, onSave } = props;
  const [draft] = useState(() => new PriceDraft(detail, { offers: () => booked.offers }));
  const [, redraw] = useState(0);
  useEffect(() => {
    void booked.loadOffers();
  }, [booked]);
  const chosen = draft.services.map((line) => line.service.id);
  const isNew = chosen.length !== detail.services.length || detail.services.some((service) => !draft.has(service.id));
  const sum = (end: "fromCents" | "toCents") => draft.services.reduce((total, line) => total + line.service[end], 0);
  return (
    <Sheet
      title={t("Services for %@", pet)}
      action={t("Change the services")}
      canAct={isNew}
      onAct={() => void onSave(model.changeServices(chosen))}
      onClose={onClose}
      {...progress(props, "services")}
    >
      <ServiceChoices
        visit={booked}
        draft={draft}
        onToggle={(id) => {
          draft.toggleService(id);
          model.dismissTrouble();
          redraw((count) => count + 1);
        }}
      />
      <div className="card">
        <div className="total" aria-live="polite">
          <span>{t("Estimate")}</span>
          <span>{price(sum("fromCents"), sum("toCents"))}</span>
        </div>
      </div>
    </Sheet>
  );
}

/** Every service this pet can have, with the ones on the visit ticked. */
export function ServiceChoices({ visit, draft, onToggle }: { visit: VisitModel; draft: PriceDraft; onToggle: (id: string) => void }) {
  if (!draft.offers) {
    return visit.offersFailure ? (
      <Unread notice={unread(visit.offersFailure)} onRetry={() => void visit.loadOffers()} />
    ) : (
      <HeldChoices count={3} label={t("Getting the services")} />
    );
  }
  return (
    <div className="card" role="group" aria-label={t("Services")}>
      {draft.offers.map((service) => (
        <CheckRow
          key={service.id}
          title={nameIn(service.name, currentLanguage())}
          value={price(service.fromCents, service.toCents)}
          checked={draft.has(service.id)}
          onToggle={() => onToggle(service.id)}
        />
      ))}
    </div>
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
      info={full.length > 0 ? { title: t("Who is not on the list"), items: [{ head: t("No place at %@", time), text: full.map((groomer) => groomer.name).join(", ") }] } : undefined}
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
      ) : free.length > 0 ? (
        <PickGroup hidesLabel label={t("Groomer")} options={free.map((groomer) => ({ id: groomer.id, title: groomer.name }))} chosen={chosen} onChoose={setChosen} />
      ) : (
        <p className="group-note">{t("Nobody else who works that day can take this visit.")}</p>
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
      <p className="group-note">{t("A cancelled appointment cannot be brought back.")}</p>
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
      <p className="group-note">{t("The no-show stays on the client's record. It cannot be undone.")}</p>
    </Sheet>
  );
}
