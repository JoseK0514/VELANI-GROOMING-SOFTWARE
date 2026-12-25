"use client";

import { type ReactNode, type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import type { ClientsAPI, FileRef } from "@/core/clients";
import { type ClientsSender, type ClientsWork } from "@/core/clientsSend";
import { clientsNotice, clientsWorkLine, isClientsOvertaken, languageName, unreadNotice } from "@/core/clientsWords";
import type { Failure } from "@/core/failure";
import type { Notice } from "@/core/stepWords";
import { type Language, t } from "@/core/words";
import { Arrow } from "./icons";
import { InfoButton, type ScreenInfo } from "./info";
import { PawCheck } from "./motion";
import { LinkButton, Paw, PickGroup, StatusNote } from "./parts";

/** How long a confirmation stays before the dialog closes by itself. */
const confirmedMs = 1100;
/** The time the leaving movement takes. It matches clients.css. */
const leavingMs = 180;

/**
 * The one main button of a dialog. It stays the same box from the press to
 * the server's answer: first the step, then the work, then what was saved.
 */
export function StepButton({ title, enabled, working, done, destructive = false }: { title: string; enabled: boolean; working?: string; done?: string; destructive?: boolean }) {
  const state = done ? " done" : working ? " busy" : "";
  return (
    <>
      <button
        type="submit"
        className={`primary step-button${destructive && !state ? " destructive" : ""}${state}`}
        disabled={!enabled && !state}
        // The button keeps the keyboard's place while it works. Pressing it again does nothing.
        aria-disabled={state ? true : undefined}
      >
        <span key={state} className="step-label">
          {done ? <PawCheck done play /> : working ? <Paw /> : null}
          <span>{done ?? working ?? title}</span>
        </span>
      </button>
      <span className="hidden-words" role="status">
        {done ?? working ?? ""}
      </span>
    </>
  );
}

/** A check mark that draws itself once. */
export function DrawnCheck() {
  return (
    <svg className="drawn-check" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="m5.5 12.6 4.3 4.3 8.7-9.6" pathLength="1" />
    </svg>
  );
}

/**
 * A dialog for one change. After the server confirms, the button says what
 * was saved, and then the dialog leaves the way it came. A dialog with no
 * action only shows something.
 */
export function ClientsSheet({
  title,
  text,
  action,
  destructive,
  canAct = true,
  working,
  notice,
  review = false,
  warning,
  info,
  done,
  extra,
  onAct,
  onDone,
  onClose,
  children,
}: {
  title: string;
  text?: string;
  action?: string;
  destructive?: boolean;
  canAct?: boolean;
  working?: string;
  notice?: Notice;
  /** Somebody else changed it first: the notice asks for a look and the button rests. */
  review?: boolean;
  /** What to know before a step that cannot be undone. It stands right over the button. */
  warning?: string;
  /** What the (i) across from Cancel explains. */
  info?: ScreenInfo;
  /** What the server confirmed, in the words shown to the person. */
  done?: string;
  /** A second choice under the button. */
  extra?: ReactNode;
  onAct?: () => void;
  /** After the confirmation was shown. The same as `onClose` when left out. */
  onDone?: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [leaving, setLeaving] = useState(false);
  const busy = working !== undefined || done !== undefined;
  // A scene opens with the confirmation already there, and keeps it.
  const [stays] = useState(done !== undefined);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    element?.querySelector<HTMLElement>(".sheet-title")?.focus();
    return () => element?.close();
  }, []);

  const leave = useCallback((then: () => void) => {
    setLeaving(true);
    return window.setTimeout(then, leavingMs);
  }, []);

  const after = useRef(onDone ?? onClose);
  useEffect(() => {
    after.current = onDone ?? onClose;
  });
  useEffect(() => {
    if (done === undefined || stays) return;
    let last = 0;
    const first = window.setTimeout(() => (last = leave(() => after.current())), confirmedMs);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(last);
    };
  }, [done, stays, leave]);

  return (
    <dialog
      ref={dialog}
      className={`sheet clients-sheet${leaving ? " leaving" : ""}`}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy && !leaving) leave(onClose);
      }}
    >
      <form
        className="sheet-form"
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (action && canAct && !busy && !review && !leaving) onAct?.();
        }}
      >
        <div className="sheet-head">
          <LinkButton onClick={() => leave(onClose)} disabled={busy || leaving}>
            {action && !review ? t("Cancel") : t("Close")}
          </LinkButton>
          {info ? <InfoButton info={info} /> : null}
        </div>
        <div className="sheet-body">
          <div className="sheet-intro">
            <h2 className="sheet-title" id={heading} tabIndex={-1}>
              {title}
            </h2>
            {text ? <p>{text}</p> : null}
          </div>
          {children}
        </div>
        {action || notice ? (
          <div className="action-bar">
            {notice && !busy ? (
              <div className="arriving">
                <StatusNote kind={review ? "review" : "failed"} notice={notice} />
              </div>
            ) : null}
            {warning ? <p className="warning-line arriving">{warning}</p> : null}
            {action ? <StepButton title={action} enabled={canAct && !review} working={working} done={done} destructive={destructive} /> : null}
            {extra}
          </div>
        ) : null}
      </form>
    </dialog>
  );
}

/** What a dialog shows about its own change: on its way, or why it did not go through. */
export function progressOf(sender: ClientsSender, ...works: ClientsWork[]): { working?: string; notice?: Notice; review?: boolean } {
  const trouble = sender.trouble && works.includes(sender.trouble.work) ? sender.trouble : undefined;
  return {
    working: sender.working && works.includes(sender.working) ? clientsWorkLine(sender.working) : undefined,
    notice: trouble ? clientsNotice(trouble) : undefined,
    review: trouble ? isClientsOvertaken(trouble) : false,
  };
}

/** A text field with room for more than one line, a phone keyboard or a date, and what is wrong with it. */
export function ClientField({
  label,
  value,
  onChange,
  kind = "text",
  placeholder,
  problem,
  maxLength,
  focus = false,
  onLeave,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  kind?: "text" | "lines" | "phone" | "email" | "date" | "number";
  placeholder?: string;
  problem?: string;
  maxLength?: number;
  focus?: boolean;
  onLeave?: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus) input.current?.focus();
  }, [focus]);
  const shared = {
    ref: input as RefObject<HTMLInputElement & HTMLTextAreaElement>,
    id,
    value,
    placeholder,
    maxLength,
    onBlur: onLeave,
    "aria-invalid": problem ? true : undefined,
    "aria-describedby": problem ? `${id}-note` : undefined,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {kind === "lines" ? (
        <textarea {...shared} rows={3} />
      ) : (
        <input
          {...shared}
          type={kind === "phone" ? "tel" : kind === "email" ? "email" : kind === "date" ? "date" : "text"}
          inputMode={kind === "number" ? "decimal" : undefined}
          autoComplete="off"
          autoCapitalize={kind === "email" ? "none" : undefined}
        />
      )}
      {problem ? (
        <p className="field-note bad arriving" id={`${id}-note`}>
          {problem}
        </p>
      ) : null}
    </div>
  );
}

export function LanguagePick({ label, chosen, onChoose }: { label: string; chosen: Language; onChoose: (language: Language) => void }) {
  return (
    <PickGroup
      label={label}
      options={(["es", "en"] as const).map((id) => ({ id, title: languageName(id) }))}
      chosen={chosen}
      onChoose={onChoose}
    />
  );
}

/** A part of a page, with its one action beside the title. */
export function Part({ title, action, onAct, children }: { title: string; action?: string; onAct?: () => void; children: ReactNode }) {
  return (
    <section className="group">
      <div className="part-head">
        <h2 className="group-title">
          <span>{title}</span>
        </h2>
        {action && onAct ? <LinkButton onClick={onAct}>{action}</LinkButton> : null}
      </div>
      {children}
    </section>
  );
}

/** Gray rows in the size of the real ones, so nothing moves when they arrive. */
export function HeldRows({ count, label }: { count: number; label?: string }) {
  return (
    <div className="card held" role={label ? "status" : undefined} aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <div className="row" key={index} aria-hidden="true">
          <span className="row-main">
            <i className="bar" />
            <i className="bar short" />
          </span>
        </div>
      ))}
    </div>
  );
}

/** A page in gray while nothing about it is known: its name, then its first parts. */
export function HeldPage({ label }: { label: string }) {
  return (
    <div className="held-page" role="status" aria-label={label}>
      <i className="bar name" aria-hidden="true" />
      {[1, 2].map((rows) => (
        <div className="group" key={rows} aria-hidden="true">
          <i className="bar short" />
          <HeldRows count={rows} />
        </div>
      ))}
    </div>
  );
}

/**
 * A card of rows that come and go. A row that was removed folds away, and a
 * new one opens, instead of the rest of the list jumping.
 */
export function MovingRows<T>({ items, keyOf, children }: { items: T[]; keyOf: (item: T) => string; children: (item: T) => ReactNode }) {
  const [shown, setShown] = useState<{ key: string; item: T; state: "here" | "new" | "gone" }[]>(() => items.map((item) => ({ key: keyOf(item), item, state: "here" })));
  const [last, setLast] = useState(items);
  if (items !== last) {
    // The list changed since the last drawing: mark what is new and keep what left until it folded.
    setLast(items);
    const now = new Set(items.map(keyOf));
    const before = new Map(shown.map((row) => [row.key, row]));
    const next: typeof shown = items.map((item) => {
      const known = before.get(keyOf(item));
      return { key: keyOf(item), item, state: known && known.state !== "gone" ? known.state : "new" };
    });
    shown.forEach((row, index) => {
      if (!now.has(row.key)) next.splice(Math.min(index, next.length), 0, { ...row, state: "gone" });
    });
    setShown(next);
  }
  const hasGone = shown.some((row) => row.state === "gone");
  useEffect(() => {
    if (!hasGone) return;
    const timer = window.setTimeout(() => setShown((rows) => rows.filter((row) => row.state !== "gone")), 260);
    return () => window.clearTimeout(timer);
  }, [hasGone]);
  if (shown.length === 0) return null;
  return (
    <ul className="card moving">
      {shown.map((row) => (
        <li key={row.key} className={row.state} inert={row.state === "gone"}>
          <div>{children(row.item)}</div>
        </li>
      ))}
    </ul>
  );
}

/** A page or a part of it that could not be read, with the way to ask again. */
export function Unread({ failure, onAgain }: { failure: Failure; onAgain: () => void }) {
  return (
    <div className="stale arriving">
      <StatusNote kind="review" notice={unreadNotice(failure)} actionTitle={t("Try again")} onAction={onAgain} />
    </div>
  );
}

export function BackTo({ title, onBack, deeper = false }: { title: string; onBack: () => void; deeper?: boolean }) {
  return (
    <LinkButton className={`back${deeper ? " deeper" : ""}`} onClick={onBack}>
      <Arrow />
      {title}
    </LinkButton>
  );
}

/**
 * A picture kept in the salon's private storage. It holds its place while the
 * address and then the picture arrive. An address works for a few minutes, so
 * a picture that does not open asks for a new one.
 */
export function StoredPicture({
  clients,
  businessId,
  file,
  label,
  whole = false,
  onOpen,
}: {
  clients: ClientsAPI;
  businessId: string;
  file: FileRef;
  label: string;
  whole?: boolean;
  onOpen?: () => void;
}) {
  const [address, setAddress] = useState<string>();
  const [state, setState] = useState<"waiting" | "shown" | "failed" | "notPicture">("waiting");
  const [asked, setAsked] = useState(0);
  const { kind, id } = file;
  useEffect(() => {
    let current = true;
    clients.fileAddress({ kind, id }, businessId).then(
      (found) => current && setAddress(found),
      () => current && setState("failed"),
    );
    return () => {
      current = false;
    };
  }, [clients, businessId, kind, id, asked]);
  const again = () => {
    setAddress(undefined);
    setState("waiting");
    setAsked(asked + 1);
  };
  const box = `picture${whole ? " whole" : ""} ${state}`;
  if (state === "failed") {
    return (
      <div className={box}>
        <LinkButton onClick={again}>{t("Try again")}</LinkButton>
      </div>
    );
  }
  if (state === "notPicture") {
    return (
      <div className={box}>
        <a className="link" href={address} target="_blank" rel="noopener noreferrer">
          {t("Open the file")}
        </a>
        <LinkButton onClick={again}>{t("Try again")}</LinkButton>
      </div>
    );
  }
  const image = address ? (
    // The address is private and short-lived, so the picture comes straight from storage.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={address} alt={label} onLoad={() => setState("shown")} onError={() => setState("notPicture")} />
  ) : null;
  return onOpen ? (
    <button type="button" className={box} aria-label={label} onClick={onOpen}>
      {image}
    </button>
  ) : (
    <div className={box} role={address ? undefined : "status"} aria-label={address ? undefined : t("Opening the file")}>
      {image}
    </div>
  );
}
