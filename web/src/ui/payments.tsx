"use client";

import { memo, type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import * as words from "@/core/dayWords";
import type { Need, PaymentDraft, PayChoice } from "@/core/paymentsDraft";
import { someoneElse } from "@/core/paymentsDraft";
import { listed, type MoneyEntry, type PaymentMethod, paymentMethods, undoOf } from "@/core/paymentsMoney";
import { isPast, type PaymentsModel, type Plan } from "@/core/paymentsModel";
import {
  aboutDraft,
  amountNote,
  amountTitle,
  doneNotice,
  entryLine,
  entryTitle,
  finishTitle,
  methodOptions,
  moneyNotice,
  moneyWorkLine,
  needText,
  partState,
  partTitle,
  payMethodName,
  recordedLine,
  sheetTitle,
  stuckTitle,
  undoneLine,
} from "@/core/paymentsWords";
import type { StaffMember } from "@/core/salon";
import type { Notice } from "@/core/stepWords";
import type { VisitModel } from "@/core/visitModel";
import { t } from "@/core/words";
import { Arrow, AttentionIcon } from "./icons";
import type { ScreenInfo } from "./info";
import { Card, Fact, Field, GroupTitle, LinkButton, Paw, PickGroup, PrimaryButton, Sheet, StatusNote, useModel } from "./parts";

interface Given {
  model: VisitModel;
  staff: StaffMember[];
  zone: string;
}

/** What was paid on a visit, line by line, and who took the pet. */
export function VisitMoney({ model, staff, zone }: Given) {
  const payments = useModel(model.payments);
  const visit = model.visit;
  if (!visit || !model.detail) return null;
  const entries = listed(payments.money.entries);
  const release = payments.money.release;
  const quiet = payments.quietStep;
  return (
    <>
      {entries.length > 0 || quiet ? (
        <section className="group">
          <GroupTitle title={t("Payments")} />
          {entries.length > 0 ? (
            <ul className="card">
              {entries.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  payments={payments}
                  staff={staff}
                  visitDay={visit.dropOffFrom}
                  zone={zone}
                  onOpen={() => payments.open({ kind: "entry", entryId: entry.id }, staff)}
                />
              ))}
            </ul>
          ) : null}
          {quiet ? (
            <LinkButton className="money-link" onClick={() => payments.open({ kind: "takePayment" }, staff)}>
              {quiet === "addTip" ? t("Add a tip") : t("Take payment")}
            </LinkButton>
          ) : null}
        </section>
      ) : null}
      {release ? (
        <section className="group">
          <GroupTitle title={t("Pickup")} />
          <Card list>
            <Fact label={t("Taken by")} value={release.name} />
            {release.authorizedBy ? <Fact label={t("Authorized by")} value={release.authorizedBy} /> : null}
          </Card>
        </section>
      ) : null}
    </>
  );
}

function EntryRow({
  entry,
  payments,
  staff,
  visitDay,
  zone,
  onOpen,
}: {
  entry: MoneyEntry;
  payments: PaymentsModel;
  staff: StaffMember[];
  visitDay: Date;
  zone: string;
  onOpen: () => void;
}) {
  const undo = undoOf(entry, payments.money.entries);
  const canOpen = payments.undoRule(entry) !== "no" || payments.refundableCents(entry) > 0;
  const isNew = payments.done?.entryIds.includes(entry.id) || (undo !== undefined && payments.done?.entryIds.includes(undo.id));
  const inside = (
    <span className="row-main">
      <span className="money-top">
        <strong>{entryTitle(entry, staff)}</strong>
        <span className="money-amount numbers">{entry.kind === "refund" ? `−${words.money(entry.cents)}` : words.money(entry.cents)}</span>
      </span>
      <span className="quiet">{payMethodName(entry.method)}</span>
      {entry.reference ? <span className="quiet">{t("Reference %@", entry.reference)}</span> : null}
      <span className="quiet">{recordedLine(entry, staff, visitDay, zone)}</span>
      {undo ? <span className="undone-by">{undoneLine(undo, staff, visitDay, zone)}</span> : null}
    </span>
  );
  const look = `${undo ? " undone" : ""}${isNew ? " arrived" : ""}`;
  return (
    <li>
      {canOpen ? (
        <button type="button" className={`row money-row${look}`} onClick={onOpen}>
          {inside}
          <Arrow />
        </button>
      ) : (
        <div className={`row money-row${look}`}>{inside}</div>
      )}
    </li>
  );
}

/** The foot of the visit when its next step is money: the button, what was just saved, or what was not. */
export function MoneyStep({ model, staff, zone }: Given) {
  const payments = useModel(model.payments);
  const visit = model.visit;
  if (!visit || model.mainStep || model.working) return null;
  const isOpen = payments.sheet !== undefined;
  const { step, stuck } = payments;
  const trouble = payments.trouble && (!isOpen || isPast(payments.trouble)) ? payments.trouble : undefined;
  const done = isOpen ? undefined : payments.done;
  const title = stuck
    ? t("Try again")
    : step === "pickUp"
      ? t("Hand over %@", visit.petName)
      : step === "takePayment"
        ? t("Take payment")
        : undefined;
  if (!trouble && !done && !title) return null;
  return (
    <div className="action-bar">
      {trouble ? (
        <div className="money-note">
          <StatusNote kind={isPast(trouble) ? "review" : "failed"} notice={moneyNotice(trouble, visit.dueCents, visit.petName, zone)} />
        </div>
      ) : null}
      {done ? <Confirmed notice={doneNotice(done, visit.petName)} /> : null}
      {title ? <PrimaryButton onClick={() => payments.open({ kind: step ?? "takePayment" }, staff)}>{title}</PrimaryButton> : null}
    </div>
  );
}

/** Said once the server confirmed it: a check draws itself beside what was saved. */
function Confirmed({ notice }: { notice: Notice }) {
  return (
    <div className="note done money-note money-done" role="status">
      <p className="note-text">
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="8.500" pathLength="1" />
          <path d="m8.3 12.3 2.5 2.5 4.9-5.3" pathLength="1" />
        </svg>
        <span>
          <strong>{notice.head}</strong> <span className="detail">{notice.detail}</span>
        </span>
      </p>
    </div>
  );
}

/** Long enough for a dialog to slide away. The same time is in payments.css. */
const leavingMs = 200;

/** What one of the dialogs shows. They share a frame, so a press that stops changes the inside and nothing slides again. */
interface View {
  title: string;
  info?: ScreenInfo;
  action: string;
  canAct?: boolean;
  closeTitle?: string;
  onAct: () => void;
  content: ReactNode;
}

/** The dialogs of payments and pickup. One stays drawn for the moment it takes to leave. */
export function MoneySheets(given: Given) {
  const { sheet } = useModel(given.model.payments);
  const isOpen = sheet !== undefined;
  const [isThere, setThere] = useState(isOpen);
  if (isOpen && !isThere) setThere(true);
  useEffect(() => {
    if (isOpen) return;
    const timer = window.setTimeout(() => setThere(false), leavingMs);
    return () => window.clearTimeout(timer);
  }, [isOpen]);
  if (!isThere) return null;
  return (
    <div className={isOpen ? undefined : "leaving"} inert={!isOpen}>
      <MoneyDialog {...given} isOpen={isOpen} />
    </div>
  );
}

/** Drawn only while it is open, so what it said stays as it was while it leaves. */
const MoneyDialog = memo(
  function MoneyDialog({ model, staff, zone }: Given & { isOpen: boolean }) {
    const { payments } = model;
    const { sheet, stuck } = payments;
    const place = useRef<HTMLDivElement>(null);
    useSteadyHeight(place, payments.working !== undefined, `${sheet?.kind}`);
    useShowMissing(place, (sheet?.kind === "refund" ? payments.refund : payments.draft)?.asks ?? 0);
    const visit = model.visit;
    if (!sheet || !visit || !model.detail) return null;
    const given = { payments, staff, isBusy: payments.working !== undefined };
    const view = stuck
      ? stuckView({ ...given, plan: stuck, pet: visit.petName })
      : sheet.kind === "refund"
        ? refundView(given)
        : sheet.kind === "entry"
          ? entryView({ ...given, entryId: sheet.entryId, visitDay: visit.dropOffFrom, zone })
          : draftView(given);
    if (!view) return null;
    const trouble = payments.trouble && !isPast(payments.trouble) ? payments.trouble : undefined;
    const { content, action, ...frame } = view;
    return (
      <div ref={place}>
        <Sheet
          key={sheet.kind}
          {...frame}
          action={trouble && trouble.cause.kind !== "paymentsChanged" ? t("Try again") : action}
          working={payments.working ? moneyWorkLine(payments.working, visit.petName) : undefined}
          notice={trouble ? moneyNotice(trouble, payments.dueCents, visit.petName, zone) : undefined}
          onClose={() => void payments.close()}
        >
          <div className="money-form" key={stuck ? "stuck" : "form"} inert={payments.working !== undefined}>
            {content}
          </div>
        </Sheet>
      </div>
    );
  },
  (_, next) => !next.isOpen,
);

/**
 * Keeps a dialog's height while a save runs, and moves it to a new height when
 * its inside changes, so neither the button nor the title jumps.
 */
function useSteadyHeight(place: RefObject<HTMLElement | null>, isBusy: boolean, frame: string) {
  const last = useRef<number>(undefined);
  useEffect(() => {
    const dialog = place.current?.querySelector("dialog");
    if (!dialog) return;
    const watcher = new ResizeObserver(() => (last.current = dialog.offsetHeight));
    watcher.observe(dialog);
    return () => {
      watcher.disconnect();
      last.current = undefined;
    };
  }, [place, frame]);
  useLayoutEffect(() => {
    const dialog = place.current?.querySelector("dialog");
    const from = last.current;
    if (!dialog || from === undefined) return;
    dialog.style.minHeight = isBusy ? `${from}px` : "";
    const to = dialog.offsetHeight;
    if (Math.abs(to - from) < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    last.current = to;
    dialog.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 220, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  });
}

/** Brings what a press found missing into view, ready to be filled in. */
function useShowMissing(place: RefObject<HTMLElement | null>, asks: number) {
  useEffect(() => {
    const field = asks > 0 ? place.current?.querySelector("[data-missing]") : undefined;
    if (!field) return;
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    field.scrollIntoView({ block: "center", behavior: isCalm ? "auto" : "smooth" });
    field.querySelector<HTMLElement>("input, select, [role=radio][tabindex='0']")?.focus({ preventScroll: true });
  }, [place, asks]);
}

interface ViewGiven {
  payments: PaymentsModel;
  staff: StaffMember[];
  isBusy: boolean;
}

/** Pickup, or a payment on its own. */
function draftView({ payments, staff }: ViewGiven): View | undefined {
  const draft = payments.draft;
  if (!draft) return undefined;
  const change = (work: (draft: PaymentDraft) => void) => {
    work(draft);
    payments.edited();
  };
  const { missing, dueCents } = draft;
  const ask = (...needs: Need[]) => (missing && needs.includes(missing) ? needText(missing, draft) : undefined);
  const choices: { id: PayChoice; title: string }[] = [
    ...methodOptions(paymentMethods),
    ...(draft.handsOver ? [{ id: "later" as const, title: payMethodName("later") }] : []),
  ];
  const amountProblem = draft.amountProblem === "nothing" && !missing ? undefined : draft.amountProblem;
  const isLeaving = draft.handsOver && draft.choice !== undefined && draft.leftCents > 0;
  return {
    title: sheetTitle(draft),
    info: aboutDraft(draft),
    action: finishTitle(draft),
    closeTitle: payments.done ? t("Close") : undefined,
    onAct: () => void payments.finish(),
    content: (
      <>
        <div className="money-part">
          <Owed draft={draft} staff={staff} newIds={payments.done?.entryIds ?? []} />
          {payments.done ? (
            <div className="money-said">
              <Confirmed notice={doneNotice(payments.done, draft.petName)} />
            </div>
          ) : null}
        </div>

        {dueCents > 0 ? (
          <div className="money-part">
            <Asked problem={ask("method")}>
              <PickGroup<PayChoice>
                label={t("How they paid")}
                options={choices}
                chosen={draft.choice}
                onChoose={(choice) => change((it) => (it.choice = choice))}
              />
            </Asked>
            <Reveal open={draft.paysNow}>
              <div className="card">
                <AmountRow
                  label={t("Amount")}
                  value={draft.amount}
                  onChange={(text) => change((it) => (it.amount = text))}
                  problem={amountNote(amountProblem, dueCents)}
                />
              </div>
              <Reveal open={draft.asksReference}>
                <Asked problem={draft.hasCardNumber ? t("This looks like a card number. Write only the last four digits.") : undefined}>
                  <Field
                    label={t("Reference (optional)")}
                    value={draft.reference}
                    onChange={(text) => change((it) => (it.reference = text))}
                    maxLength={500}
                  />
                </Asked>
              </Reveal>
              <Reveal open={draft.canAddAnother}>
                <LinkButton className="money-link" onClick={() => void payments.addAnother()}>
                  {t("Save %@ and add another payment", words.money(draft.amountCents))}
                </LinkButton>
              </Reveal>
            </Reveal>
          </div>
        ) : null}

        <div className="money-part">
          <div className="card">
            <AmountRow
              label={draft.handsOver || dueCents > 0 ? t("Tip (optional)") : t("Tip")}
              value={draft.tip}
              placeholder="0.00"
              onChange={(text) => change((it) => (it.tip = text))}
              problem={draft.isTipWrong ? amountNote("notAnAmount", 0) : ask("tip")}
            />
          </div>
          <Reveal open={draft.tipCents > 0}>
            <Asked problem={ask("tipFor", "tipMethod")}>
              <div className="card">
                <ChoiceRow
                  label={t("Tip for")}
                  options={staff.map((member) => ({ id: member.id, title: member.name }))}
                  chosen={draft.tipFor}
                  onChoose={(id) => change((it) => (it.tipFor = id))}
                />
                <ChoiceRow<PaymentMethod>
                  label={t("Tip paid with")}
                  options={methodOptions(paymentMethods)}
                  chosen={draft.tipPaidWith}
                  onChoose={(method) => change((it) => (it.tipMethod = method))}
                />
              </div>
            </Asked>
          </Reveal>
        </div>

        {draft.handsOver ? (
          <div className="money-part">
            <Asked problem={ask("taker")}>
              <PickGroup
                label={t("Who takes %@", draft.petName)}
                options={[...draft.takers.map((one) => ({ id: one.id, title: one.name })), { id: someoneElse, title: t("Someone else") }]}
                chosen={draft.taker}
                onChoose={(id) => change((it) => (it.taker = id))}
              />
            </Asked>
            <Reveal open={draft.taker === someoneElse}>
              <Asked problem={ask("takerName")}>
                <Field
                  label={t("Name")}
                  placeholder={t("First and last name")}
                  value={draft.takerName}
                  onChange={(text) => change((it) => (it.takerName = text))}
                  maxLength={120}
                />
              </Asked>
              <Asked problem={ask("authorizedBy")}>
                <Field
                  label={t("Authorized by")}
                  placeholder={t("Who gave permission")}
                  value={draft.authorizedBy}
                  onChange={(text) => change((it) => (it.authorizedBy = text))}
                  maxLength={120}
                />
              </Asked>
            </Reveal>
          </div>
        ) : null}

        <div className="money-part">
          <div className="card" aria-live="polite">
            <div className="total">
              <span>{t("Collect now")}</span>
              <span>{words.money(draft.collectCents)}</span>
            </div>
            {dueCents > 0 ? <StillOwed cents={draft.leftCents} isWarning={isLeaving} /> : null}
          </div>
        </div>
      </>
    ),
  };
}

/** What the visit owes once this is saved. It stands out when a pet is about to leave with money owed. */
function StillOwed({ cents, isWarning }: { cents: number; isWarning: boolean }) {
  return (
    <div className={`total money-left${isWarning ? " warning" : ""}`}>
      <span className="money-left-label">
        {isWarning ? <AttentionIcon /> : null}
        {t("Still owed after this")}
      </span>
      <span>{words.money(cents)}</span>
    </div>
  );
}

/** The price, what was already paid, and what is owed now. */
function Owed({ draft, staff, newIds }: { draft: PaymentDraft; staff: StaffMember[]; newIds: string[] }) {
  return (
    <dl className="card">
      <Fact label={t("Price")} value={words.money(draft.chargeCents)} />
      {draft.counted.map((entry) => (
        <div className={`fact${newIds.includes(entry.id) ? " arrived" : ""}`} key={entry.id}>
          <dt>{entryLine(entry, staff)}</dt>
          <dd className="numbers">{entry.kind === "refund" ? words.money(entry.cents) : `−${words.money(entry.cents)}`}</dd>
        </div>
      ))}
      <div className="fact money-owed">
        <dt>{t("Owed now")}</dt>
        <dd className="numbers">{words.money(draft.dueCents)}</dd>
      </div>
    </dl>
  );
}

/** A press that was saved in part, or that got no answer: what is saved, what is not, and one way to finish. */
function stuckView({ payments, isBusy, plan, pet }: ViewGiven & { plan: Plan; pet: string }): View {
  const now = plan.parts.find((one) => one.state !== "saved")?.part.kind;
  return {
    title: stuckTitle(plan.job, pet),
    action: t("Try again"),
    closeTitle: t("Close"),
    onAct: () => void payments.retry(),
    content: (
      <>
        <ul className="card" aria-label={t("What was saved")}>
          {plan.parts.map((one) => {
            const isSending = payments.working === one.part.kind && one.part.kind === now;
            return (
              <li className="money-progress" key={one.attempt.key}>
                <span>{partTitle(one.part)}</span>
                <span className={isSending || one.state === "waiting" ? "quiet" : one.state === "saved" ? "good" : "warning"}>
                  {isSending ? <Paw /> : null}
                  {isSending ? t("Saving") : partState(one.state)}
                </span>
              </li>
            );
          })}
        </ul>
        {plan.job !== "undo" ? (
          <LinkButton className="money-link" disabled={isBusy} onClick={() => void payments.edit()}>
            {t("Change the rest")}
          </LinkButton>
        ) : null}
      </>
    ),
  };
}

/** One entry on its own: undo it, or give some of it back. */
function entryView({
  payments,
  staff,
  isBusy,
  entryId,
  visitDay,
  zone,
}: ViewGiven & { entryId: string; visitDay: Date; zone: string }): View | undefined {
  const entry = payments.money.entries.find((one) => one.id === entryId);
  if (!entry) return undefined;
  const rule = payments.undoRule(entry);
  const who = staff.find((member) => member.id === entry.byId)?.name;
  const refundable = payments.refundableCents(entry);
  return {
    title: amountTitle(entry.kind, entry.cents),
    info: { title: t("About this entry"), items: [{ text: t("If this is a mistake, undo it. It stays on the visit, marked as undone.") }] },
    action: t("Undo this entry"),
    canAct: rule === "yes",
    onAct: () => void payments.undo(entry),
    content: (
      <>
        <Card list>
          <Fact label={t("Paid with")} value={payMethodName(entry.method)} />
          {entry.reference ? <Fact label={t("Reference")} value={entry.reference} /> : null}
          {entry.kind === "tip" ? (
            <Fact label={t("Tip for")} value={staff.find((member) => member.id === entry.tipForId)?.name ?? t("Not found.")} />
          ) : null}
          {who ? <Fact label={t("Recorded")} value={who} note={words.moment(entry.at, visitDay, zone)} /> : null}
        </Card>
        {rule === "refundFirst" ? (
          <StatusNote
            kind="review"
            notice={{ head: t("Money was returned from this."), detail: t("The owner undoes the refund first. Then this can be undone.") }}
          />
        ) : null}
        {refundable > 0 ? (
          <LinkButton className="money-link" disabled={isBusy} onClick={() => payments.open({ kind: "refund", entryId: entry.id }, staff)}>
            {t("Record a refund")}
          </LinkButton>
        ) : null}
      </>
    ),
  };
}

function refundView({ payments }: ViewGiven): View | undefined {
  const draft = payments.refund;
  if (!draft) return undefined;
  const change = (work: () => void) => {
    work();
    payments.edited();
  };
  return {
    title: t("Record a refund"),
    info: {
      title: t("About this refund"),
      items: [
        { text: t("This only records it. Give the money back yourself.") },
        { text: t("The client does not owe this money again. If the payment itself was a mistake, undo it instead.") },
      ],
    },
    action: t("Record %@", words.money(draft.cents)),
    onAct: () => void payments.giveRefund(),
    content: (
      <>
        <div className="card">
          <AmountRow
            label={t("Amount")}
            value={draft.amount}
            onChange={(text) => change(() => (draft.amount = text))}
            problem={amountNote(draft.problem === "nothing" && draft.asks === 0 ? undefined : draft.problem, draft.mostCents, true)}
          />
          <ChoiceRow<PaymentMethod>
            label={t("Returned with")}
            options={methodOptions(paymentMethods)}
            chosen={draft.method}
            onChoose={(method) => change(() => (draft.method = method))}
          />
        </div>
        {payments.dueCents > 0 ? (
          <div className="card">
            <StillOwed cents={payments.dueCents} isWarning={false} />
          </div>
        ) : null}
      </>
    ),
  };
}

/** Opens and closes its place smoothly, so what is under it moves and never jumps. */
function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={`reveal${open ? " open" : ""}`} inert={!open} aria-hidden={!open}>
      <div className="reveal-inside">{children}</div>
    </div>
  );
}

/** A field with what is wrong or missing in it, said under it. */
function Asked({ problem, children }: { problem?: string; children: ReactNode }) {
  return (
    <div className="money-asked" data-missing={problem ? "" : undefined}>
      {children}
      <Problem text={problem} />
    </div>
  );
}

/** What is wrong with the field above it. */
function Problem({ text, id }: { text?: string; id?: string }) {
  return (
    <p className="money-problem" id={id} role="alert">
      {text ?? null}
    </p>
  );
}

/** As wide as the digits typed, so the dollar sign stays beside the amount. A dot or a comma takes half the room of a digit. */
const widthOf = (amount: string) => `${amount.length - 0.5 * (amount.match(/[.,]/g)?.length ?? 0) + 0.1}ch`;

/** An amount of money typed on one line. */
function AmountRow({
  label,
  value,
  onChange,
  problem,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  problem?: string;
  placeholder?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="amount" data-missing={problem ? "" : undefined} onClick={() => input.current?.focus()}>
      <label htmlFor={id}>{label}</label>
      <span className="amount-value">
        <span aria-hidden="true">$</span>
        <input
          ref={input}
          id={id}
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          value={value}
          placeholder={placeholder}
          style={{ width: widthOf(value || placeholder || "0") }}
          maxLength={12}
          aria-invalid={problem !== undefined}
          aria-describedby={`${id}-problem`}
          onFocus={(event) => event.target.select()}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
      <Problem id={`${id}-problem`} text={problem} />
    </div>
  );
}

/** A choice that stays on one line until it is opened. */
function ChoiceRow<T extends string>({
  label,
  options,
  chosen,
  onChoose,
}: {
  label: string;
  options: { id: T; title: string }[];
  chosen: T | undefined;
  onChoose: (id: T) => void;
}) {
  const id = useId();
  return (
    <div className="choice">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={chosen ?? ""} onChange={(event) => onChoose(event.target.value as T)}>
        {chosen === undefined ? (
          <option value="" disabled>
            {t("Choose")}
          </option>
        ) : null}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.title}
          </option>
        ))}
      </select>
      <Arrow />
    </div>
  );
}
