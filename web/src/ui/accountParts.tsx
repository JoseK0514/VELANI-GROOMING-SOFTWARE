"use client";

import { type ReactNode, useEffect } from "react";
import type { AccountErrands } from "@/core/accountErrands";
import { accountNotice, accountWorkLine, type AnyAccountWork } from "@/core/accountWords";
import type { Failure } from "@/core/failure";
import { confirmationHold } from "@/core/motion";
import type { Notice } from "@/core/stepWords";
import { t } from "@/core/words";
import { NoAnswerIcon, NoConnectionIcon } from "./icons";
import { ConfirmIdentity } from "./identity";
import { InfoButton, type ScreenInfo } from "./info";
import { type Option, OptionsMenu } from "./options";
import { Arrow, LinkButton, PrimaryButton, Sheet, useModel } from "./parts";
import { Waiting } from "./setupParts";

/** The parts the account's pages share. Their look is in account.css. */

/** One page about the account: the way back, its title, and what it shows once it is read. */
export function AccountPage({ title, back, onBack, info, failure, isRead = true, onRetry, children }: { title: string; back: string; onBack: () => void; info?: ScreenInfo; failure?: Failure; /** False until there is something to show. */ isRead?: boolean; onRetry?: () => void; children: ReactNode }) {
  const isOffline = failure?.kind === "offline";
  return (
    <div className="setup-page account-page">
      <div className="list">
        <header className="page-head">
          <LinkButton className="back" onClick={onBack}>
            <Arrow />
            {back}
          </LinkButton>
          <div className="title-line">
            <h1>{title}</h1>
            {info ? <InfoButton info={info} /> : null}
          </div>
        </header>
        {isRead ? (
          children
        ) : failure ? (
          <div className="center">
            {isOffline ? <NoConnectionIcon /> : <NoAnswerIcon />}
            <h2>{isOffline ? t("No connection") : t("The server did not answer")}</h2>
            <p>{isOffline ? t("These settings open once the connection is back.") : t("Try again in a moment.")}</p>
            <PrimaryButton onClick={onRetry}>{t("Try again")}</PrimaryButton>
          </div>
        ) : (
          <Waiting rows={3} />
        )}
      </div>
    </div>
  );
}

/**
 * A dialog for one change to the account. It says what is on its way, stays
 * open when that did not work, and leaves by itself once the server confirmed.
 */
export function ErrandSheet<W extends AnyAccountWork>({
  model: given,
  work,
  title,
  text,
  action,
  canAct = true,
  destructive,
  done,
  info,
  onAct,
  onClose,
  children,
}: {
  model: AccountErrands<W>;
  /** The changes this dialog makes. The last one is what it closes after. */
  work: W[];
  title: string;
  text?: string;
  action: string;
  canAct?: boolean;
  destructive?: boolean;
  /** What to say once it is saved. */
  done: Notice;
  info?: ScreenInfo;
  onAct: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const model = useModel(given);
  const last = work.at(-1);
  const isSaved = model.saved !== undefined && model.saved === last;
  const trouble = !model.working && model.trouble && work.includes(model.trouble.work) ? model.trouble : undefined;
  const working = model.working && work.includes(model.working) ? model.working : undefined;
  const isLast = isSaved || working === last;
  useEffect(() => {
    if (!isSaved) return;
    const timer = window.setTimeout(onClose, confirmationHold * 1000);
    return () => window.clearTimeout(timer);
    // The dialog closes once, after it was saved, whatever else is drawn again meanwhile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSaved]);
  return (
    <>
      <Sheet
        title={title}
        text={text}
        action={action}
        canAct={canAct}
        destructive={destructive}
        info={info}
        working={working && !isLast ? accountWorkLine(working) : undefined}
        saving={isLast && last ? { working: accountWorkLine(last), done: done.head, detail: done.detail, isDone: isSaved } : undefined}
        notice={trouble ? accountNotice(trouble) : undefined}
        onAct={onAct}
        onClose={onClose}
      >
        {children}
      </Sheet>
      <ConfirmIdentity gate={model.gate} />
    </>
  );
}

/** A row and what can be done to it, behind the one ⋯ at its side. */
export function OptionsRow({ title, lines, options = [], working, disabled }: { title: string; lines: string[]; options?: Option[]; /** What is happening to it now, in place of its options. */ working?: string; disabled?: boolean }) {
  return (
    <li className="row act-row">
      <span className="row-main">
        <strong>{title}</strong>
        {lines.map((line) => (
          <span className="quiet" key={line}>
            {line}
          </span>
        ))}
      </span>
      {working ? (
        <span className="act-working" role="status">
          {working}
        </span>
      ) : options.length > 0 ? (
        <OptionsMenu label={t("Options for %@", title)} groups={[options]} disabled={disabled} />
      ) : null}
    </li>
  );
}
