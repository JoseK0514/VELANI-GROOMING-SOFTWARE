"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { setSpan, toggleDay, type Week, weekFaults, weekVaries, copyFirstDay } from "@/core/setupDrafts";
import { newId } from "@/core/http";
import type { SetupChange, SetupLocation } from "@/core/setup";
import type { SetupModel, SetupOutcome, SetupWork } from "@/core/setupModel";
import { dayName, isSetupOvertaken, savedNotice, setupNotice, setupWorkLine } from "@/core/setupWords";
import { t } from "@/core/words";
import { InfoButton, type ScreenInfo } from "./info";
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
  work,
  submit = false,
  onAct,
}: {
  title: string;
  model: SetupModel;
  enabled: boolean;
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

/** What is still missing or wrong, beside what it is about. It shows after the person tried to save. */
export const Missing = ({ children }: { children: ReactNode }) => (
  <p className="field-note bad enters" role="alert">
    {children}
  </p>
);

/** Brings the first thing that is missing into view, once it is drawn. */
export function showMissing(within: ParentNode | null = document): void {
  requestAnimationFrame(() => within?.querySelector(".field-note.bad")?.scrollIntoView({ block: "center", behavior: "smooth" }));
}

/** Another thing a form can save, such as no longer offering a service. */
export interface SecondSave {
  title: string;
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
  info,
  infoIsOpen = false,
  action,
  isReady,
  onMissing,
  model,
  plan,
  work,
  about = "",
  second,
  isFixed = false,
  onClose,
  children,
}: {
  title: string;
  info?: ScreenInfo;
  infoIsOpen?: boolean;
  action: string;
  /** Whether the form is filled in well enough to send. */
  isReady: boolean;
  /** The person tried to save before it was. The form shows what is missing. */
  onMissing?: () => void;
  model: SetupModel;
  /** What saving would change. The button stays off while that is nothing. */
  plan: SetupChange[];
  work: SetupWork;
  /** Who or what it is about. */
  about?: string;
  second?: SecondSave;
  /** What was filled in is saved, and only something after it is left to send. */
  isFixed?: boolean;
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
  const canSave = plan.length > 0 || model.trouble !== undefined;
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
          if (!isReady) {
            onMissing?.();
            showMissing(event.currentTarget);
          } else if (canSave) run(save);
        }}
      >
        <div className="sheet-head">
          <LinkButton onClick={cancel} disabled={isBusy}>
            {isFixed ? t("Close") : t("Cancel")}
          </LinkButton>
          {info ? <InfoButton info={info} open={infoIsOpen} /> : null}
        </div>
        <div className="sheet-body">
          <fieldset disabled={isBusy || isFixed}>
            <div className="sheet-intro">
              <h2 className="sheet-title" id={heading} tabIndex={-1}>
                {title}
              </h2>
            </div>
            {children}
            {second ? (
              <LinkButton destructive={second.isDestructive} onClick={() => run(second.save)}>
                {second.title}
              </LinkButton>
            ) : null}
          </fieldset>
        </div>
        <SaveBar title={action} model={model} enabled={canSave || !isReady} submit />
      </form>
    </dialog>
  );
}

/** One setup page: the way back, its title, and what it shows once the setup is read. */
export function SetupPage({
  title,
  info,
  back,
  onBack,
  model,
  isSheetOpen,
  foot,
  children,
}: {
  title: string;
  info?: ScreenInfo;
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
          {info ? (
            <div className="title-line">
              <h1>{title}</h1>
              <InfoButton info={info} />
            </div>
          ) : (
            <h1>{title}</h1>
          )}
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
      <p>{isOffline ? t("These settings open once the connection is back.") : t("Try again in a moment.")}</p>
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

/** Something that is on or off. */
export function SwitchRow({ title, isOn, onToggle, disabled = false }: { title: string; isOn: boolean; onToggle: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={isOn} className="pick" disabled={disabled} onClick={onToggle}>
      <span className="pick-text">{title}</span>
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
export function WeekEditor({ week, off, tried, onChange }: { week: Week; /** What a day that is off is called. */ off: string; tried: boolean; onChange: (week: Week) => void }) {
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
            {tried && faults.includes(day.weekday) ? <Missing>{t("The end must come after the start.")}</Missing> : null}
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

/** What it is called in both languages. Each name stays on the line of its language, and a long one wraps. */
export function NamesCard({ en, es, onChange, tried }: { en: string; es: string; onChange: (set: { nameEn?: string; nameEs?: string }) => void; tried: boolean }) {
  const line = (label: string, lang: string, value: string, set: (text: string) => void) => (
    <label className="line-field">
      <span>{label}</span>
      <textarea
        rows={1}
        lang={lang}
        value={value}
        maxLength={120}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
        onChange={(event) => set(event.target.value.replaceAll("\n", " "))}
      />
    </label>
  );
  return (
    <fieldset className="group plain">
      <legend className="field-label group-note">{t("Name")}</legend>
      <div className="card">
        {line(t("English"), "en", en, (nameEn) => onChange({ nameEn }))}
        {line(t("Spanish"), "es", es, (nameEs) => onChange({ nameEs }))}
      </div>
      {tried && (en.trim() === "" || es.trim() === "") ? <Missing>{t("Give it a name in both languages.")}</Missing> : null}
    </fieldset>
  );
}

/** A short value on the line of its label, with its unit, such as minutes. */
export function LineField({ label, value, unit, placeholder, inputMode = "numeric", maxLength = 4, onChange }: { label: string; value: string; unit?: string; placeholder?: string; inputMode?: "numeric" | "decimal"; maxLength?: number; onChange: (text: string) => void }) {
  return (
    <label className="line-field short">
      <span>{label}</span>
      <input type="text" inputMode={inputMode} autoComplete="off" value={value} placeholder={placeholder} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} />
      {unit ? <span className="quiet">{unit}</span> : null}
    </label>
  );
}

/** Longer writing, such as the text of an agreement. It grows with what is in it. */
export function LongField({ label, value, onChange, placeholder, lang }: { label: string; value: string; onChange: (text: string) => void; placeholder?: string; lang: string }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <textarea id={id} lang={lang} value={value} rows={6} maxLength={20_000} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}
