"use client";

import { type ReactNode, useEffect, useId, useRef } from "react";
import { flushSync } from "react-dom";
import { confirmationHold } from "@/core/motion";
import { copyFirstDay, setSpan, toggleDay, type Week, type WeekDay, weekFaults, weekVaries } from "@/core/setupDrafts";
import { newId } from "@/core/http";
import type { SetupChange, SetupLocation } from "@/core/setup";
import type { SetupModel, SetupOutcome, SetupWork } from "@/core/setupModel";
import { dayName, isSetupOvertaken, savedNotice, setupNotice, setupWorkLine } from "@/core/setupWords";
import { t } from "@/core/words";
import { InfoButton, type ScreenInfo } from "./info";
import { CheckedIcon, NoAnswerIcon, NoConnectionIcon, NotCheckedIcon } from "./icons";
import { SavingLine } from "./motion";
import { Arrow, LinkButton, PrimaryButton, StatusNote, useDialog } from "./parts";
import { Noted, Rooms, showMissing, useRoom } from "./rooms";

/** The parts the setup screens share. Their look is in setup.css. */

/** How long a confirmation stays before its sheet leaves. */
const confirmedFor = confirmationHold * 1000;

/**
 * One place for a button, for the work it started and for what was saved. The
 * paw closes into a check only once the server has confirmed it.
 */
export function SavePlace({ model, mine, start = false, children }: { model: SetupModel; /** The saves that show here. */ mine: (work: SetupWork) => boolean; /** Along the left edge, for a link. */ start?: boolean; children: ReactNode }) {
  const working = model.working && mine(model.working) ? model.working : undefined;
  const saved = !working && model.saved && mine(model.saved.work) ? model.saved : undefined;
  const work = working ?? saved?.work;
  const place = useRoom<HTMLDivElement>(work ?? "");
  const said = work && savedNotice(work, model.about, saved ? saved.opensBookings : model.mayOpenBookings);
  return (
    <div ref={place} className={`save-place${start ? " start" : ""}`}>
      {work && said ? (
        <SavingLine working={setupWorkLine(work, model.about)} done={said.head} detail={said.detail} isDone={saved !== undefined} />
      ) : (
        children
      )}
    </div>
  );
}

/** The one main button of a form that stays in view, with what went wrong above it. */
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
  const mine = (one: SetupWork) => work === undefined || one === work;
  const given = model.trouble && !model.working && mine(model.trouble.work) ? model.trouble : undefined;
  // A sheet that leaves for someone else's change says nothing on its way out. The page under it does.
  const trouble = given && work === undefined && isSetupOvertaken(given) ? undefined : given;
  return (
    <div className="action-bar save-bar">
      <Rooms quick>{trouble ? <StatusNote key="trouble" kind={isSetupOvertaken(trouble) ? "review" : "failed"} notice={setupNotice(trouble)} /> : null}</Rooms>
      <SavePlace model={model} mine={mine}>
        <PrimaryButton disabled={!enabled} submit={submit} onClick={onAct}>
          {title}
        </PrimaryButton>
      </SavePlace>
    </div>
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
  useDialog(dialog, ".sheet-title");
  const holding = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(holding.current), []);
  const save = () => model.save(plan, work, about);
  // After a save that stopped, the rest may turn out to be saved too. Pressing again asks the server.
  const canSave = plan.length > 0 || model.trouble !== undefined;
  const isBusy = model.working !== undefined || model.saved !== undefined;
  /** The sheet leaves with its words still on it, before the page lets go of them. */
  const leave = () => {
    flushSync(onClose);
    model.settle();
  };
  const cancel = () => {
    if (!isBusy) leave();
  };
  const run = (work: () => Promise<SetupOutcome>) => {
    if (isBusy) return;
    void work().then((outcome) => {
      if (outcome === "overtaken") onClose();
      if (outcome !== "saved") return;
      holding.current = window.setTimeout(leave, confirmedFor);
    });
  };
  return (
    <dialog
      ref={dialog}
      className="sheet setup-sheet"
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
  isTeam = false,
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
  /** The page is about the people of the salon. */
  isTeam?: boolean;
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
        <Rooms>
          {model.book && model.failure ? <Stale key="stale" model={model} /> : null}
          {!foot && !isSheetOpen && trouble && isSetupOvertaken(trouble) ? (
            <div className="stale" key="overtaken">
              <StatusNote kind="review" notice={setupNotice(trouble)} actionTitle={t("OK")} onAction={() => model.settle()} />
            </div>
          ) : null}
        </Rooms>
        {model.book && model.needsOwnSignIn ? <OwnSignIn text={isTeam ? t("To change the team, sign in with your email. A PIN is not enough.") : t("To change this, sign in with your email. A PIN is not enough.")} onSignIn={() => void model.signInWithOwnEmail()} /> : null}
        {model.book ? children : model.failure ? <FirstReadFailed model={model} /> : <Waiting />}
      </div>
      {model.book && foot ? <div className="visit-foot">{foot}</div> : null}
    </div>
  );
}

/** What a PIN does not open, said before anything is filled in, with the way to the sign-in that does. */
export function OwnSignIn({ text, onSignIn }: { text: string; onSignIn: () => void }) {
  return (
    <section className="group">
      <p className="group-note">{text}</p>
      <LinkButton onClick={onSignIn}>{t("Sign in with email")}</LinkButton>
    </section>
  );
}

function Stale({ model }: { model: SetupModel }) {
  const head = model.failure?.kind === "offline" ? t("No connection.") : t("The server did not answer.");
  return (
    <div className="stale">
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
      <ul className="card week">
        {week.map((day) => (
          <li key={day.weekday}>
            <Noted note={tried && faults.includes(day.weekday) ? t("The end must come after the start.") : undefined}>
              <DayLine day={day} off={off} onToggle={() => onChange(toggleDay(week, day.weekday))} onSpan={(id, set) => onChange(setSpan(week, id, set))} />
            </Noted>
          </li>
        ))}
      </ul>
      <LinkButton disabled={!weekVaries(week)} onClick={() => onChange(copyFirstDay(week, newId))}>
        {t("Use the first day's times every day")}
      </LinkButton>
    </div>
  );
}

/** One day. Where its times stand under its name, the row opens and closes with them. */
function DayLine({ day, off, onToggle, onSpan }: { day: WeekDay; off: string; onToggle: () => void; onSpan: (id: string, set: { from?: string; to?: string }) => void }) {
  const row = useRoom<HTMLDivElement>(day.isOn ? String(day.spans.length) : "off");
  return (
    <div ref={row} className="week-day">
      <button type="button" role="checkbox" aria-checked={day.isOn} className="week-name" onClick={onToggle}>
        {day.isOn ? <CheckedIcon /> : <NotCheckedIcon />}
        <span>{dayName(day.weekday)}</span>
      </button>
      <span className={`week-times${day.isOn ? "" : " quiet"}`} key={String(day.isOn)}>
        {day.isOn ? day.spans.map((span) => <TimeSpan key={span.id} name={dayName(day.weekday)} from={span.from} to={span.to} onChange={(set) => onSpan(span.id, set)} />) : off}
      </span>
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
    <fieldset className="plain">
      <legend className="field-label group-note">{t("Name")}</legend>
      <Noted note={tried && (en.trim() === "" || es.trim() === "") ? t("Give it a name in both languages.") : undefined}>
        <div className="card">
          {line(t("English"), "en", en, (nameEn) => onChange({ nameEn }))}
          {line(t("Spanish"), "es", es, (nameEs) => onChange({ nameEs }))}
        </div>
      </Noted>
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
