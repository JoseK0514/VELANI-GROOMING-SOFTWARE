"use client";

import { createContext, type ReactNode, type RefObject, useContext, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { Model } from "@/core/model";
import { money } from "@/core/dayWords";
import { timings } from "@/core/motion";
import type { Notice } from "@/core/stepWords";
import { t } from "@/core/words";
import { Arrow, AttentionIcon, CheckedIcon, ChosenIcon, MinusIcon, NotCheckedIcon, NotChosenIcon, PlusIcon } from "./icons";
import { InfoButton, type ScreenInfo } from "./info";
import { PawCheck, SavingLine } from "./motion";

/** The id of the note that says what went wrong on a page or in a dialog. A field that is wrong points to it, so it is read again with the field. */
export const NoteId = createContext<string | undefined>(undefined);

/** What describes a field: its own hint, and what is wrong with it. */
export function useDescribedBy(hint: string | undefined, isWrong: boolean): string | undefined {
  const note = useContext(NoteId);
  return [hint, isWrong ? note : undefined].filter(Boolean).join(" ") || undefined;
}

/** Draws the screen again each time the model says it changed. */
export function useModel<M extends Model>(model: M): M {
  useSyncExternalStore(model.subscribe, model.snapshot, model.snapshot);
  return model;
}

/**
 * The app's "working on it" mark: a paw whose toes light up one after
 * another, then the pad. It stands still when the person asked for less
 * motion. The words beside it say what is happening.
 */
export function Paw({ moving = true, large = false }: { moving?: boolean; large?: boolean }) {
  return (
    <svg className={`paw${moving ? " moving" : ""}${large ? " large" : ""}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <ellipse cx="5.4" cy="11" rx="1.9" ry="2.3" />
      <ellipse cx="9.5" cy="6.2" rx="2" ry="2.5" />
      <ellipse cx="14.5" cy="6.2" rx="2" ry="2.5" />
      <ellipse cx="18.6" cy="11" rx="1.9" ry="2.3" />
      <path d="M12 11.6c-3 0-5.7 2.9-5.7 5.4 0 1.8 1.4 2.8 3 2.8 1.2 0 1.8-.5 2.7-.5s1.5.5 2.7.5c1.6 0 3-1 3-2.8 0-2.5-2.7-5.4-5.7-5.4Z" />
    </svg>
  );
}

/** What the app is doing, in the place of the button that started it. */
export function WorkingLine({ children }: { children: ReactNode }) {
  return (
    <p className="working" role="status">
      <Paw />
      <span>{children}</span>
    </p>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled = false,
  destructive = false,
  submit = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  destructive?: boolean;
  submit?: boolean;
}) {
  return (
    <button type={submit ? "submit" : "button"} className={`primary${destructive ? " destructive" : ""}`} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

export function LinkButton({
  children,
  onClick,
  destructive = false,
  disabled = false,
  className = "",
}: {
  children: ReactNode;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button type="button" className={`link${destructive ? " destructive" : ""} ${className}`.trim()} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

/** Said after the name of a link that opens beside the app. */
export const NewTab = () => <span className="spoken">{t("Opens in a new tab")}</span>;

/** Under a list that shows only its first rows. It leaves once all are there, so the focus goes to the first row that came. */
export function ShowAll({ title, onShow }: { title: string; onShow: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const show = () => {
    const list = button.current?.previousElementSibling;
    const before = list?.children.length ?? 0;
    flushSync(onShow);
    const row = list?.children[before];
    if (!(row instanceof HTMLElement)) return;
    const opens = row.querySelector<HTMLElement>("a, button");
    if (!opens) row.tabIndex = -1;
    (opens ?? row).focus();
  };
  return (
    <button ref={button} type="button" className="link under-card" onClick={show}>
      {title}
    </button>
  );
}

/**
 * A short head with one sentence: something failed, needs a look, or is done.
 * It is read aloud when it appears.
 */
export function StatusNote({
  kind,
  notice,
  actionTitle,
  onAction,
  plays = true,
  id,
}: {
  /** For the one note that says what went wrong with a field, from `NoteId`. */
  id?: string;
  kind: "failed" | "review" | "done";
  notice: Notice;
  actionTitle?: string;
  onAction?: () => void;
  /** False shows a confirmation that was on the screen before, with its check at rest. */
  plays?: boolean;
}) {
  return (
    <div id={id} className={`note ${kind}`} role={kind === "failed" ? "alert" : "status"}>
      <p className="note-text">
        {kind === "done" ? <PawCheck done play={plays} /> : <AttentionIcon />}
        <span>
          <strong>{notice.head}</strong> <span className="detail">{notice.detail}</span>
        </span>
      </p>
      {actionTitle && onAction ? <LinkButton onClick={onAction}>{actionTitle}</LinkButton> : null}
    </div>
  );
}

/**
 * Brings a note into view, with `at` for where it goes when it fits. Of a note
 * that is taller than the space there is, the start shows and not the end.
 */
export function showNote(note: Element | null | undefined, { at = "nearest", glides = false }: { at?: ScrollLogicalPosition; glides?: boolean } = {}): void {
  if (!note) return;
  const room = note.closest(".sheet-body")?.clientHeight ?? window.innerHeight;
  const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  void note.scrollIntoView({
    block: note.getBoundingClientRect().height > room ? "start" : at,
    behavior: glides && !isCalm ? "smooth" : "auto",
  });
}

export interface NoticeAction {
  title: string;
  onAct: () => void;
}

/** A save with its own words for the work and for the end of it. */
export interface Saving {
  working: string;
  done: string;
  /** What else there is to say once it is saved. */
  detail?: string;
  /** True only once the server has confirmed it. */
  isDone: boolean;
}

export interface Second {
  title: string;
  onAct: () => void;
}

/**
 * One primary button, with what went wrong above it and what is being saved
 * in its place. Once the server confirms, the paw there closes into a check.
 * The next step can be pressed at once, under what was saved.
 */
export function ActionBar({
  title,
  enabled = true,
  destructive,
  working,
  saving,
  notice,
  noticeIsReview = false,
  noticeAction,
  onAct,
  submit = false,
  second,
  before,
}: {
  title?: string;
  /** Another way on, quieter than the button and under it. */
  second?: Second;
  /** What the button is about to do, said right over it. */
  before?: ReactNode;
  enabled?: boolean;
  destructive?: boolean;
  working?: string;
  saving?: Saving;
  notice?: Notice;
  noticeIsReview?: boolean;
  /** A way to where the notice can be put right. */
  noticeAction?: NoticeAction;
  onAct?: () => void;
  submit?: boolean;
}) {
  const noteId = useContext(NoteId);
  if (!title && !working && !saving && !notice) return null;
  const isBusy = working !== undefined || saving?.isDone === false;
  return (
    <div className="action-bar">
      {notice && !isBusy && !saving ? <StatusNote id={noteId} kind={noticeIsReview ? "review" : "failed"} notice={notice} actionTitle={noticeAction?.title} onAction={noticeAction?.onAct} /> : null}
      {saving ? (
        <div className={`motion-said${saving.isDone ? " done" : ""}`}>
          <div>
            <SavingLine {...saving} />
          </div>
        </div>
      ) : working ? (
        <WorkingLine>{working}</WorkingLine>
      ) : null}
      {before && !isBusy && !saving ? before : null}
      {title && !isBusy ? (
        <div className={saving ? "motion-next" : undefined}>
          <div>
            <PrimaryButton onClick={onAct} disabled={!enabled} destructive={destructive} submit={submit}>
              {title}
            </PrimaryButton>
          </div>
        </div>
      ) : null}
      {second && !isBusy && !saving ? (
        <LinkButton className="second" onClick={second.onAct}>
          {second.title}
        </LinkButton>
      ) : null}
    </div>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  note,
  type = "text",
  inputMode,
  autoComplete,
  spaced = false,
  focus = false,
  refocus = 0,
  maxLength,
  isWrong = false,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  note?: string;
  type?: "text" | "email";
  inputMode?: "numeric" | "email" | "text";
  autoComplete?: string;
  spaced?: boolean;
  focus?: boolean;
  /** Puts the keyboard back in the field each time this grows, such as after a wrong code was taken out of it. */
  refocus?: number;
  maxLength?: number;
  /** What was written here is what went wrong. */
  isWrong?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const describedBy = useDescribedBy(note ? `${id}-note` : undefined, isWrong);
  useEffect(() => {
    if (focus || refocus > 0) input.current?.focus();
  }, [focus, refocus]);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        ref={input}
        id={id}
        className={spaced && value ? "spaced" : undefined}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete ?? "off"}
        autoCapitalize={type === "email" ? "none" : undefined}
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-describedby={describedBy}
        aria-invalid={isWrong || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {note ? (
        <p className="field-note" id={`${id}-note`}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

export function Card({ children, list = false }: { children: ReactNode; list?: boolean }) {
  return list ? <dl className="card">{children}</dl> : <div className="card">{children}</div>;
}

/** "Owes $55.00", with the amount in bold. */
export function Owed({ cents }: { cents: number }) {
  const [before, after] = t("Owes %@", "\0").split("\0");
  return (
    <>
      {before}
      <strong>{money(cents)}</strong>
      {after}
    </>
  );
}

/** A label and its value, inside a `Card list`. */
export function Fact({ label, value, note, tone }: { label: string; value: ReactNode; note?: string; tone?: string }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd className={tone}>
        {value}
        {note ? <small>{note}</small> : null}
      </dd>
    </div>
  );
}

export function GroupTitle({ title, count, attention = false }: { title: string; count?: number; attention?: boolean }) {
  return (
    <h2 className="group-title">
      {attention ? <AttentionIcon /> : null}
      <span>{title}</span>
      {count !== undefined ? <span className="count numbers">{count}</span> : null}
    </h2>
  );
}

/** Arrow keys choose the next or the one before in a radio group, and go around at its ends. */
export function moveInGroup<T>(event: React.KeyboardEvent, options: T[], index: number, onChoose: (option: T) => void): void {
  const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
  if (step === 0) return;
  event.preventDefault();
  const at = (index + step + options.length) % options.length;
  const next = options[at];
  if (next === undefined) return;
  onChoose(next);
  event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLElement>('[role="radio"]')[at]?.focus();
}

/** A set of choices where one is chosen. Arrow keys move between them, as in any radio group. */
export function PickGroup<T extends string>({
  label,
  options,
  chosen,
  onChoose,
  hidesLabel = false,
  line,
}: {
  label: string;
  options: { id: T; title: string; value?: string; /** What goes with it, under its title. */ lines?: string[] }[];
  chosen: T | undefined;
  onChoose: (id: T) => void;
  /** For a group right under a heading that already names it. */
  hidesLabel?: boolean;
  /** Why these are the choices, as the first line of the card. */
  line?: string;
}) {
  const tabStop = options.some((option) => option.id === chosen) ? chosen : options[0]?.id;
  return (
    <div className="group">
      {hidesLabel ? null : <h3 className="field-label group-note">{label}</h3>}
      <div className="card" role="radiogroup" aria-label={label}>
        {line ? <p className="card-line">{line}</p> : null}
        {options.map((option, index) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            className="pick"
            aria-checked={option.id === chosen}
            tabIndex={option.id === tabStop ? 0 : -1}
            onClick={() => onChoose(option.id)}
            onKeyDown={(event) => moveInGroup(event, options, index, (next) => onChoose(next.id))}
          >
            {option.id === chosen ? <ChosenIcon /> : <NotChosenIcon />}
            <span className="pick-text">
              {option.title}
              {option.lines?.map((text) => (
                <span className="quiet pick-line" key={text}>
                  {text}
                </span>
              ))}
            </span>
            {option.value ? <span className="pick-value">{option.value}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/** An extra that applies or not. */
export function CheckRow({ title, value, checked, onToggle }: { title: string; value?: string; checked: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" className="pick" aria-checked={checked} onClick={onToggle}>
      {checked ? <CheckedIcon /> : <NotCheckedIcon />}
      <span className="pick-text">{title}</span>
      {value ? <span className="pick-value">{value}</span> : null}
    </button>
  );
}

/** An amount that moves in steps between two ends. */
export function AmountStepper({
  title,
  note,
  value,
  canLower,
  canRaise,
  onLower,
  onRaise,
}: {
  title: string;
  note?: string;
  value: string;
  canLower: boolean;
  canRaise: boolean;
  onLower: () => void;
  onRaise: () => void;
}) {
  return (
    <div className="stepper" role="group" aria-label={title}>
      <span className="stepper-text">
        <span>{title}</span>
        {note ? <small>{note}</small> : null}
      </span>
      <output className="stepper-value" aria-live="polite">
        {value}
      </output>
      <span className="stepper-buttons">
        <button type="button" disabled={!canLower} onClick={onLower} aria-label={t("Lower %@", title)}>
          <MinusIcon />
        </button>
        <button type="button" disabled={!canRaise} onClick={onRaise} aria-label={t("Raise %@", title)}>
          <PlusIcon />
        </button>
      </span>
    </div>
  );
}

/**
 * Opens a dialog as it appears, and lets it be seen leaving. What leaves is a
 * picture of the dialog as it stood, so the page is free at once and its next
 * step can be pressed while the picture fades.
 */
export function useDialog(dialog: RefObject<HTMLDialogElement | null>, startsAt?: string) {
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    if (startsAt) element.querySelector<HTMLElement>(startsAt)?.focus();
    return () => {
      const picture = pictureOf(element);
      const scrolled = element.querySelector(".sheet-body")?.scrollTop ?? 0;
      // While it is still on the page, closing gives the keyboard back to what opened it.
      element.close();
      queueMicrotask(() => {
        // React runs effects twice while the app is being built. That dialog has not left.
        if (element.isConnected) return;
        document.body.append(picture);
        picture.showPopover();
        picture.querySelector(".sheet-body")?.scrollTo(0, scrolled);
        const gone = () => picture.remove();
        picture.addEventListener("animationend", (event) => event.target === picture && gone());
        // The movement may never start, such as in a window nobody sees.
        window.setTimeout(gone, timings.sheetOut.seconds * 2000);
      });
    };
  }, [dialog, startsAt]);
}

function pictureOf(element: HTMLDialogElement): HTMLElement {
  const picture = element.cloneNode(true) as HTMLElement;
  // A copy of a longer field forgets what was written in it.
  const written = element.querySelectorAll("textarea");
  picture.querySelectorAll("textarea").forEach((one, index) => (one.value = written[index]?.value ?? ""));
  for (const one of picture.querySelectorAll("[id]")) one.removeAttribute("id");
  for (const one of picture.querySelectorAll("[role], [aria-live]")) {
    one.removeAttribute("role");
    one.removeAttribute("aria-live");
  }
  for (const one of picture.querySelectorAll(".info-panel")) one.remove();
  picture.removeAttribute("open");
  picture.removeAttribute("aria-labelledby");
  picture.setAttribute("aria-hidden", "true");
  picture.inert = true;
  picture.popover = "manual";
  picture.classList.add("parting");
  picture.style.height = `${element.offsetHeight}px`;
  return picture;
}

/**
 * Keeps a dialog's height while a save runs, and moves it to a new height when
 * its inside changes, so neither the button nor the title jumps.
 */
export function useSteadyHeight(dialog: RefObject<HTMLDialogElement | null>, isBusy: boolean) {
  const last = useRef<number>(undefined);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const watcher = new ResizeObserver(() => (last.current = element.offsetHeight));
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [dialog]);
  useLayoutEffect(() => {
    if (dialog.current && last.current !== undefined) last.current = steady(dialog.current, last.current, isBusy);
  });
}

/** Takes a dialog from the height it had to the one it needs, and answers with where it goes. */
function steady(element: HTMLElement, from: number, isBusy: boolean): number {
  element.style.minHeight = isBusy ? `${from}px` : "";
  const to = element.offsetHeight;
  if (Math.abs(to - from) < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return from;
  const { seconds, curve } = timings.noticeIn;
  element.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: seconds * 1000, easing: `cubic-bezier(${curve.join()})` });
  return to;
}

/**
 * A dialog for one short task: a sheet from the bottom on a phone, a panel in
 * the middle on a wider screen. The browser keeps the keyboard inside it and
 * closes it on Escape, unless something is being saved.
 */
export function Sheet({
  title,
  text,
  action,
  canAct = true,
  destructive,
  working,
  saving,
  notice,
  noticeIsReview,
  noticeAction,
  info,
  second,
  before,
  onAct,
  onClose,
  children,
  closeTitle = saving?.isDone ? t("Close") : t("Cancel"),
}: {
  title: string;
  text?: string;
  action: string;
  canAct?: boolean;
  /** The action takes something away. */
  destructive?: boolean;
  working?: string;
  /** For a dialog that says what was saved before it leaves. */
  saving?: Saving;
  notice?: Notice;
  /** The notice asks the person to look, and nothing failed. */
  noticeIsReview?: boolean;
  noticeAction?: NoticeAction;
  /** What the (i) across from Cancel explains. */
  info?: ScreenInfo;
  second?: Second;
  before?: ReactNode;
  onAct: () => void;
  onClose: () => void;
  children?: ReactNode;
  /** Replaces "Cancel", once something was saved for one. Null leaves only the main button. */
  closeTitle?: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const noteId = useId();
  const isBusy = working !== undefined || saving?.isDone === false;
  // Reading starts at the title, and the first Tab reaches the first choice.
  useDialog(dialog, ".sheet-title");
  useSteadyHeight(dialog, isBusy);
  return (
    <NoteId.Provider value={noteId}>
      <dialog
        ref={dialog}
        className="sheet"
        aria-labelledby={heading}
        onCancel={(event) => {
          event.preventDefault();
          if (!isBusy) onClose();
        }}
      >
        <form
          className="sheet-form"
          method="dialog"
          onSubmit={(event) => {
            event.preventDefault();
            if (canAct && !isBusy && !saving) onAct();
          }}
        >
          <div className="sheet-head">
            {closeTitle === null ? null : (
              <LinkButton onClick={onClose} disabled={isBusy}>
                {closeTitle}
              </LinkButton>
            )}
            {info ? <InfoButton info={info} /> : null}
          </div>
          <div className="sheet-body">
            <div className="sheet-intro">
              {/* Everything is saved, so the title says what was. */}
              {closeTitle === null ? <PawCheck done play /> : null}
              <h2 className="sheet-title" id={heading} tabIndex={-1}>
                {title}
              </h2>
              {text ? <p>{text}</p> : null}
            </div>
            {children}
          </div>
          <ActionBar title={saving ? undefined : action} enabled={canAct} destructive={destructive} working={working} saving={saving} notice={notice} noticeIsReview={noticeIsReview} noticeAction={noticeAction} second={second} before={before} submit />
        </form>
      </dialog>
    </NoteId.Provider>
  );
}

/** A yes-or-no question before something that cannot be taken back with one press. */
export function Ask({
  title,
  text,
  action,
  onAct,
  onClose,
}: {
  title: string;
  text: string;
  action: string;
  onAct: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useDialog(dialog);
  return (
    <dialog ref={dialog} className="ask" aria-labelledby={heading} onCancel={(event) => (event.preventDefault(), onClose())}>
      <h2 id={heading}>{title}</h2>
      <p>{text}</p>
      <div className="stack">
        <PrimaryButton destructive onClick={onAct}>
          {action}
        </PrimaryButton>
        <LinkButton onClick={onClose}>{t("Cancel")}</LinkButton>
      </div>
    </dialog>
  );
}

export { Arrow };
