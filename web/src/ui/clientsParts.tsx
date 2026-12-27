"use client";

import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ClientsAPI, FileRef } from "@/core/clients";
import { type ClientsSender, type ClientsWork } from "@/core/clientsSend";
import { clientsNotice, clientsWorkLine, isClientsOvertaken, languageName, unreadNotice } from "@/core/clientsWords";
import type { Failure } from "@/core/failure";
import { confirmationHold, timings } from "@/core/motion";
import type { Notice } from "@/core/stepWords";
import { type Language, t } from "@/core/words";
import { Arrow } from "./icons";
import { InfoButton, type ScreenInfo } from "./info";
import { SavingLine } from "./motion";
import { LinkButton, NewTab, PickGroup, PrimaryButton, StatusNote, useDialog, useSteadyHeight } from "./parts";
import { AddButton } from "./options";

/**
 * A dialog for one change. After the server confirms, the line in the
 * button's place says what was saved, and then the dialog leaves by itself. A dialog with no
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
  text?: ReactNode;
  action?: string;
  destructive?: boolean;
  canAct?: boolean;
  working?: string;
  notice?: Notice;
  /** Somebody else changed it first: the notice asks for a look and the button rests. */
  review?: boolean;
  /** What to know before the step, or what it still waits for. It stands right over the button. */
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
  const busy = working !== undefined || done !== undefined;
  // A scene opens with the confirmation already there, and keeps it.
  const [stays] = useState(done !== undefined);

  useDialog(dialog, ".sheet-title");
  useSteadyHeight(dialog, busy);

  // The button gives way to a line while it works, so the keyboard waits there, and is back on the button after a failure.
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (document.activeElement !== document.body) return;
    (busy ? bar.current : bar.current?.querySelector<HTMLElement>(".primary"))?.focus();
  }, [busy]);

  const after = useRef(onDone ?? onClose);
  useEffect(() => {
    after.current = onDone ?? onClose;
  });
  useEffect(() => {
    if (done === undefined || stays) return;
    const timer = window.setTimeout(() => after.current(), confirmationHold * 1000);
    return () => window.clearTimeout(timer);
  }, [done, stays]);

  return (
    <dialog
      ref={dialog}
      className="sheet clients-sheet"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form
        className="sheet-form"
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (action && canAct && !busy && !review) onAct?.();
        }}
      >
        <div className="sheet-head">
          <LinkButton onClick={onClose} disabled={busy}>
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
          {/* It stays as it looks while it is saved, out of reach of the keyboard and of a screen reader. */}
          <div className="sheet-parts" inert={busy}>
            {children}
          </div>
        </div>
        {action || notice ? (
          <div className="action-bar" ref={bar} tabIndex={-1}>
            {notice && !busy ? (
              <div className="arriving">
                <StatusNote kind={review ? "review" : "failed"} notice={notice} />
              </div>
            ) : null}
            {warning ? <p className="warning-line arriving">{warning}</p> : null}
            {action && busy ? <SavingLine working={working ?? ""} done={done ?? ""} isDone={done !== undefined} /> : null}
            {action && !busy ? (
              <PrimaryButton submit destructive={destructive} disabled={!canAct || review}>
                {action}
              </PrimaryButton>
            ) : null}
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
  onEnter,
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
  onEnter?: () => void;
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
    onFocus: onEnter,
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
        <p className="field-note bad arriving" id={`${id}-note`} role="alert">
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
export function Part({
  title,
  action,
  adds,
  onAct,
  children,
}: {
  title: string;
  action?: string;
  /** The action adds one more of what the part holds, so a plus sign says it. */
  adds?: string;
  onAct?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="group">
      <div className="part-head">
        <h2 className="group-title">
          <span>{title}</span>
        </h2>
        {action && onAct ? <LinkButton onClick={onAct}>{action}</LinkButton> : null}
        {adds && onAct ? <AddButton title={adds} onClick={onAct} /> : null}
      </div>
      {children}
    </section>
  );
}

/** Gray rows in the size of the real ones, so nothing moves when they arrive. */
export function HeldRows({ count, label, lines = 2 }: { count: number; label?: string; /** How many lines of text each row has once it is read. */ lines?: 2 | 3 }) {
  return (
    <div className="card held" role={label ? "status" : undefined} aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <div className="row" key={index} aria-hidden="true">
          <span className="row-main">
            <i className="bar" />
            <i className="bar short" />
            {lines === 3 ? <i className="bar short" /> : null}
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
    const timer = window.setTimeout(() => setShown((rows) => rows.filter((row) => row.state !== "gone")), timings.row.seconds * 1000);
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
  portrait = false,
  onOpen,
}: {
  clients: ClientsAPI;
  businessId: string;
  file: FileRef;
  label: string;
  whole?: boolean;
  /** Small, beside a name. One that does not open leaves its place empty, because the same photo is further down with a way to try again. */
  portrait?: boolean;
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
  if (portrait && (state === "failed" || state === "notPicture")) return null;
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
          <NewTab />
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
