"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { setSpan, toggleDay, type Week, weekFaults, weekVaries, copyFirstDay } from "@/core/setupDrafts";
import { newId } from "@/core/http";
import type { SetupChange, SetupLocation } from "@/core/setup";
import type { SetupModel, SetupOutcome, SetupWork } from "@/core/setupModel";
import { dayName, isSetupOvertaken, savedNotice, setupNotice, setupWorkLine } from "@/core/setupWords";
import { t } from "@/core/words";
import { ChosenIcon, NoAnswerIcon, NoConnectionIcon, NotChosenIcon } from "./icons";
import { Arrow, LinkButton, Paw, PrimaryButton, StatusNote } from "./parts";

/** The parts the setup screens share. Their look is in setup.css. */

/** How long a confirmation stays before its sheet leaves: time to read one short line. */
const confirmedFor = 1500;
const leavesIn = 180;

/** A check that draws itself once, when the server has confirmed. */
const CheckMark = () => (
  <svg className="check-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5 10 17.5 19.5 7" pathLength="1" />
  </svg>
);

/**
 * The one main button of a form, and in its place what is being saved and
 * then what was saved. The place keeps its height through all three.
 */
export function SaveBar({
  title,
  model,
  enabled,
  hint,
  work,
  submit = false,
  onAct,
}: {
  title: string;
  model: SetupModel;
  enabled: boolean;
  /** What is missing while the button is off. The line keeps its place when it is empty. */
  hint?: string;
  /** The save this bar is for. Without it, the bar speaks for whatever is being saved. */
  work?: SetupWork;
  /** Inside a form, where Enter saves too. */
  submit?: boolean;
  onAct?: () => void;
}) {
  const isMine = (one: SetupWork | undefined) => work === undefined || one === work;
  const working = isMine(model.working) ? model.working : undefined;
  const saved = isMine(model.saved?.work) ? model.saved : undefined;
  const trouble = !working && isMine(model.trouble?.work) ? model.trouble : undefined;
  return (
    <div className="action-bar save-bar">
      {trouble ? (
        <div className="enters">
          <StatusNote kind={isSetupOvertaken(trouble) ? "review" : "failed"} notice={setupNotice(trouble)} />
        </div>
      ) : hint !== undefined ? (
        <p className="save-hint">{working || saved ? "" : hint}</p>
      ) : null}
      <div className="save-place">
        {working ? (
          <p className="save-state working-in" role="status" key="working">
            <Paw />
            <span>{setupWorkLine(working, model.about)}</span>
          </p>
        ) : saved ? (
          <SavedLine model={model} />
        ) : (
          <PrimaryButton disabled={!enabled} submit={submit} onClick={onAct}>
            {title}
          </PrimaryButton>
        )}
      </div>
    </div>
  );
}

/** What the server has confirmed. The check draws itself once. */
export function SavedLine({ model, start = false }: { model: SetupModel; start?: boolean }) {
  if (!model.saved) return null;
  const notice = savedNotice(model.saved);
  return (
    <p className={`save-state confirmed${start ? " start" : ""}`} role="status" key={model.saved.count}>
      <CheckMark />
      <span>
        <strong>{notice.head}</strong> {notice.detail}
      </span>
    </p>
  );
}

/** Saves from a form that stays on the page, and lets the confirmation go once it has been read. */
export async function saveOnPage(model: SetupModel, save: () => Promise<SetupOutcome>, then?: () => void): Promise<void> {
  if ((await save()) !== "saved") return;
  const shown = model.saved;
  window.setTimeout(() => {
    if (model.saved !== shown) return;
    then?.();
    model.settle();
  }, confirmedFor);
}

/** Another thing a form can save, such as no longer offering a service. */
export interface SecondSave {
  title: string;
  note?: string;
  isDestructive: boolean;
  save: () => Promise<SetupOutcome>;
}

/**
 * A sheet for one save. It stays while the server is asked, shows what was
 * saved where the button was, and then leaves. When someone else changed the
 * same thing first it leaves too, and the page under it says so.
 */
export function SetupSheet({
  title,
  text,
  action,
  enabled,
  hint,
  model,
  plan,
  work,
  about = "",
  second,
  onClose,
  children,
}: {
  title: string;
  text?: string;
  action: string;
  /** Whether the form is filled in well enough to send. */
  enabled: boolean;
  hint?: string;
  model: SetupModel;
  /** What saving would change. The button stays off while that is nothing. */
  plan: SetupChange[];
  work: SetupWork;
  /** Who or what it is about. */
  about?: string;
  second?: SecondSave;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [isLeaving, setLeaving] = useState(false);
  const timers = useRef<number[]>([]);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    element?.querySelector<HTMLElement>(".sheet-title")?.focus();
    const waiting = timers.current;
    return () => {
      for (const timer of waiting) window.clearTimeout(timer);
      element?.close();
    };
  }, []);
  const save = () => model.save(plan, work, about);
  // After a save that stopped, the rest may turn out to be saved too. Pressing again asks the server.
  const canSave = enabled && (plan.length > 0 || model.trouble !== undefined);
  const isBusy = model.working !== undefined || model.saved !== undefined;
  const leave = () => {
    setLeaving(true);
    timers.current.push(window.setTimeout(onClose, leavesIn));
  };
  const cancel = () => {
    if (isBusy || isLeaving) return;
    model.settle();
    leave();
  };
  const run = (work: () => Promise<SetupOutcome>) => {
    if (isBusy || isLeaving) return;
    void work().then((outcome) => {
      if (outcome === "overtaken") leave();
      if (outcome !== "saved") return;
      timers.current.push(
        window.setTimeout(() => {
          setLeaving(true);
          timers.current.push(
            window.setTimeout(() => {
              model.settle();
              onClose();
            }, leavesIn),
          );
        }, confirmedFor),
      );
    });
  };
  return (
    <dialog
      ref={dialog}
      className={`sheet setup-sheet${isLeaving ? " leaving" : ""}`}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
    >
      <form
        className="sheet-form"
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) run(save);
        }}
      >
        <div className="sheet-head">
          <LinkButton onClick={cancel} disabled={isBusy}>
            {t("Cancel")}
          </LinkButton>
        </div>
        <div className="sheet-body">
          <fieldset disabled={isBusy}>
            <div className="sheet-intro">
              <h2 className="sheet-title" id={heading} tabIndex={-1}>
                {title}
              </h2>
              {text ? <p>{text}</p> : null}
            </div>
            {children}
            {second ? (
              <div>
                <LinkButton destructive={second.isDestructive} onClick={() => run(second.save)}>
                  {second.title}
                </LinkButton>
                {second.note ? <p className="group-note">{second.note}</p> : null}
              </div>
            ) : null}
          </fieldset>
        </div>
        <SaveBar title={action} model={model} enabled={canSave} hint={hint} submit />
      </form>
    </dialog>
  );
}

/** One setup page: the way back, its title, and what it shows once the setup is read. */
export function SetupPage({
  title,
  back,
  onBack,
  model,
  isSheetOpen,
  foot,
  children,
}: {
  title: string;
  back: string;
  onBack: () => void;
  model: SetupModel;
  /** While a sheet is open it says what went wrong itself. */
  isSheetOpen: boolean;
  /** A save bar that stays in view. */
  foot?: ReactNode;
  children: ReactNode;
}) {
  const trouble = model.trouble;
  return (
    <div className="setup-page">
      <div className="list">
        <header className="page-head">
          <LinkButton className="back" onClick={onBack}>
            <Arrow />
            {back}
          </LinkButton>
          <h1>{title}</h1>
        </header>
        {model.book && model.failure ? <Stale model={model} /> : null}
        {!foot && !isSheetOpen && trouble && isSetupOvertaken(trouble) ? (
          <div className="stale enters">
            <StatusNote kind="review" notice={setupNotice(trouble)} actionTitle={t("OK")} onAction={() => model.settle()} />
          </div>
        ) : null}
        {model.book ? children : model.failure ? <FirstReadFailed model={model} /> : <Waiting />}
      </div>
      {model.book && foot ? <div className="visit-foot">{foot}</div> : null}
    </div>
  );
}

function Stale({ model }: { model: SetupModel }) {
  const head = model.failure?.kind === "offline" ? t("No connection.") : t("The server did not answer.");
  return (
    <div className="stale enters">
      <StatusNote kind="review" notice={{ head, detail: t("This is what the app last read.") }} actionTitle={t("Try again")} onAction={() => void model.load()} />
    </div>
  );
}

function FirstReadFailed({ model }: { model: SetupModel }) {
  const isOffline = model.failure?.kind === "offline";
  return (
    <div className="center">
      {isOffline ? <NoConnectionIcon /> : <NoAnswerIcon />}
      <h2>{isOffline ? t("No connection") : t("The server did not answer")}</h2>
      <p>{isOffline ? t("These settings need a connection to open.") : t("Try again in a moment.")}</p>
      <PrimaryButton disabled={model.isLoading} onClick={() => void model.load()}>
        {t("Try again")}
      </PrimaryButton>
    </div>
  );
}

/** The shape of a list that is on its way, so nothing moves when it arrives. */
export function Waiting({ rows = 4 }: { rows?: number }) {
  return (
    <div className="card" role="status">
      <span className="hidden-words">{t("Loading")}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div className="row" key={index} aria-hidden="true">
          <span className="row-main">
            <span className="ghost" />
            <span className="ghost short" />
          </span>
        </div>
      ))}
    </div>
  );
}

/** A row with a title and what stands there now. It opens its form when the person may change it. */
export function SetupRow({ title, lines = [], side, tone, onOpen }: { title: string; lines?: string[]; side?: string; tone?: "warning"; onOpen?: () => void }) {
  const inside = (
    <>
      <span className="row-main">
        <strong>{title}</strong>
        {lines.map((line, index) => (
          <span className={tone ?? "quiet"} key={index}>
            {line}
          </span>
        ))}
      </span>
      {side ? (
        <span className="row-side">
          <span className="quiet numbers">{side}</span>
        </span>
      ) : null}
      {onOpen ? <Arrow /> : null}
    </>
  );
  return onOpen ? (
    <button type="button" className="row" onClick={onOpen}>
      {inside}
    </button>
  ) : (
    <div className="row">{inside}</div>
  );
}

/** A choice among a few where each one needs a sentence. */
export function NotedPick<T extends string>({
  label,
  options,
  chosen,
  onChoose,
}: {
  label: string;
  options: { id: T; title: string; note: string }[];
  chosen: T;
  onChoose: (id: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="group plain">
      <legend className="field-label group-note">{label}</legend>
      <div className="card">
        {options.map((option) => (
          <label className="pick" key={option.id}>
            <input className="hidden-words" type="radio" name={name} checked={option.id === chosen} onChange={() => onChoose(option.id)} />
            {option.id === chosen ? <ChosenIcon /> : <NotChosenIcon />}
            <span className="pick-text">
              {option.title}
              <small>{option.note}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Something that is on or off, with the sentence that says what it changes. */
export function SwitchRow({ title, note, isOn, onToggle, disabled = false }: { title: string; note?: string; isOn: boolean; onToggle: () => void; disabled?: boolean }) {
  const id = useId();
  return (
    <button type="button" role="switch" aria-checked={isOn} aria-describedby={note ? `${id}-note` : undefined} aria-labelledby={id} className="pick" disabled={disabled} onClick={onToggle}>
      <span className="pick-text">
        <span id={id}>{title}</span>
        {note ? <small id={`${id}-note`}>{note}</small> : null}
      </span>
      <span className="switch" aria-hidden="true" />
    </button>
  );
}

const TimeField = ({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) => (
  <input type="time" className="time-field" aria-label={label} value={value} onChange={(event) => event.target.value && onChange(event.target.value)} />
);

/** From one time to another. */
export function TimeSpan({ name, from, to, onChange }: { name: string; from: string; to: string; onChange: (set: { from?: string; to?: string }) => void }) {
  return (
    <span className="time-span">
      <TimeField label={t("%@, from", name)} value={from} onChange={(time) => onChange({ from: time })} />
      <span aria-hidden="true">–</span>
      <TimeField label={t("%@, until", name)} value={to} onChange={(time) => onChange({ to: time })} />
    </span>
  );
}

/** The seven days, each on or off with its times. */
export function WeekEditor({ week, off, onChange }: { week: Week; /** What a day that is off is called. */ off: string; onChange: (week: Week) => void }) {
  const faults = weekFaults(week);
  return (
    <div className="group">
      <ul className="card">
        {week.map((day) => (
          <li className="week-day" key={day.weekday}>
            <button type="button" role="checkbox" aria-checked={day.isOn} className="week-name" onClick={() => onChange(toggleDay(week, day.weekday))}>
              {day.isOn ? <ChosenIcon /> : <NotChosenIcon />}
              <span>{dayName(day.weekday)}</span>
            </button>
            {day.isOn ? (
              <span className="week-times">
                {day.spans.map((span) => (
                  <TimeSpan key={span.id} name={dayName(day.weekday)} from={span.from} to={span.to} onChange={(set) => onChange(setSpan(week, span.id, set))} />
                ))}
              </span>
            ) : (
              <span className="week-times quiet">{off}</span>
            )}
            {faults.includes(day.weekday) ? <p className="field-note bad">{t("The end must come after the start.")}</p> : null}
          </li>
        ))}
      </ul>
      <div className="group-note">
        <LinkButton disabled={!weekVaries(week)} onClick={() => onChange(copyFirstDay(week, newId))}>
          {t("Use the first day's times every day")}
        </LinkButton>
      </div>
    </div>
  );
}

/** Which location the hours and shifts are for, when the salon has more than one. */
export function LocationPicker({ locations, chosen, onChoose }: { locations: SetupLocation[]; chosen: SetupLocation | undefined; onChoose: (id: string) => void }) {
  if (locations.length < 2) return null;
  return (
    <select className="location" aria-label={t("Location")} value={chosen?.id} onChange={(event) => onChoose(event.target.value)}>
      {locations.map((location) => (
        <option key={location.id} value={location.id}>
          {location.name}
        </option>
      ))}
    </select>
  );
}

/** Longer writing, such as the text of an agreement. It grows with what is in it. */
export function LongField({ label, value, onChange, note, lang }: { label: string; value: string; onChange: (text: string) => void; note?: string; lang: string }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <textarea id={id} lang={lang} value={value} rows={6} maxLength={20_000} aria-describedby={note ? `${id}-note` : undefined} onChange={(event) => onChange(event.target.value)} />
      {note ? (
        <p className="field-note" id={`${id}-note`}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
