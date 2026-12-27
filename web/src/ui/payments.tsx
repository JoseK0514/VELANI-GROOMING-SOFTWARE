"use client";

import { memo, type ReactNode, type RefObject, useEffect, useId, useRef } from "react";
import * as words from "@/core/dayWords";
import type { Need, PaymentDraft, PayChoice } from "@/core/paymentsDraft";
import { someoneElse } from "@/core/paymentsDraft";
import { listed, type MoneyEntry, mainMethods, type PaymentMethod, paymentMethods, otherMethods, undoOf } from "@/core/paymentsMoney";
import { type Confirmation, isPast, type PaymentsModel, type Plan } from "@/core/paymentsModel";
import {
  aboutDraft,
  amountNote,
  amountTitle,
  athText,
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
  editTitle,
  readyLine,
  retryTitle,
} from "@/core/paymentsWords";
import type { StaffMember } from "@/core/salon";
import type { VisitModel } from "@/core/visitModel";
import { t } from "@/core/words";
import { Arrow, AttentionIcon, ChosenIcon, NotChosenIcon } from "./icons";
import { Owes } from "./owes";
import { pathOf } from "./router";
import type { ScreenInfo } from "./info";
import { Card, Fact, Field, GroupTitle, LinkButton, Paw, PickGroup, PrimaryButton, type Second, Sheet, showNote, StatusNote, useModel } from "./parts";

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
          {payments.giveBackFrom ? (
            <LinkButton className="money-link" onClick={() => payments.giveBackFrom && payments.open({ kind: "refund", entryId: payments.giveBackFrom.id }, staff)}>
              {t("Give back %@", words.money(payments.giveBackCents))}
            </LinkButton>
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
    ? retryTitle(stuck)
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
          <StatusNote kind={isPast(trouble) || trouble.isUnconfirmed ? "review" : "failed"} notice={moneyNotice(trouble, visit.dueCents, visit.petName, zone)} />
        </div>
      ) : null}
      {done ? <Confirmed key={done.entryIds.join()} done={done} pet={visit.petName} /> : null}
      {title ? <PrimaryButton onClick={() => payments.open({ kind: step ?? "takePayment" }, staff)}>{title}</PrimaryButton> : null}
    </div>
  );
}

/** Said once the server confirmed it: the paw closes into a check beside what was saved. */
function Confirmed({ done, pet }: { done: Confirmation; pet: string }) {
  return (
    <div className="money-note">
      <StatusNote kind="done" notice={doneNotice(done, pet)} />
    </div>
  );
}

/** What one of the dialogs shows. They share a frame, so a press that stops changes the inside and nothing slides again. */
interface View {
  title: string;
  info?: ScreenInfo;
  action: string;
  canAct?: boolean;
  closeTitle?: string;
  second?: Second;
  /** What the button is about to save, or what it still needs. */
  ready?: string;
  onAct: () => void;
  content: ReactNode;
}

/** The dialogs of payments and pickup. */
export function MoneySheets({ model, staff, zone }: Given) {
  const payments = useModel(model.payments);
  const { sheet, stuck } = payments;
  const place = useRef<HTMLDivElement>(null);
  useShowSaved(place, payments.done);
  useShowOpened(place, payments.draft?.taker === someoneElse && (payments.draft.need === "takerName" || payments.draft.need === "authorizedBy"));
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
  const { content, action, ready, ...frame } = view;
  return (
    <div ref={place}>
      <Sheet
        key={sheet.kind}
        {...frame}
        action={trouble && !stuck && trouble.cause.kind !== "paymentsChanged" ? t("Try again") : action}
        before={ready && !trouble ? <p className="ready-line">{ready}</p> : undefined}
        working={payments.isChecking ? t("Checking the visit") : payments.working ? moneyWorkLine(payments.working, visit.petName) : undefined}
        notice={trouble ? moneyNotice(trouble, payments.dueCents, visit.petName, zone) : undefined}
        noticeIsReview={trouble?.isUnconfirmed}
        onClose={() => void payments.close()}
      >
        <div className="money-form" key={stuck ? "stuck" : "form"} inert={payments.working !== undefined || payments.isChecking}>
          {content}
        </div>
      </Sheet>
    </div>
  );
}

/** Brings what a press found missing into view, ready to be filled in. */
function useShowMissing(place: RefObject<HTMLElement | null>, asks: number) {
  useEffect(() => {
    const field = asks > 0 ? place.current?.querySelector("[data-missing]") : undefined;
    if (!field) return;
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // What is missing is said under a list, so the end of a long one is what has to be seen.
    const isLong = field.clientHeight > (field.closest(".sheet-body")?.clientHeight ?? innerHeight);
    field.scrollIntoView({ block: isLong ? "end" : "center", behavior: isCalm ? "auto" : "smooth" });
    field.querySelector<HTMLElement>("input, select, [role=radio][tabindex='0']")?.focus({ preventScroll: true });
  }, [place, asks]);
}

/** The two fields for someone the household did not list open under the last person, where the foot would hide one. */
function useShowOpened(place: RefObject<HTMLElement | null>, isOpen: boolean) {
  useEffect(() => {
    if (!isOpen) return;
    // Its room opens over a moment, and only then is there something to bring.
    const timer = window.setTimeout(() => showNote(place.current?.querySelector('[data-reveal="someone-else"]'), { glides: true }), 260);
    return () => window.clearTimeout(timer);
  }, [place, isOpen]);
}

/** Brings what was just saved into view, when the dialog stays open for one more payment. */
function useShowSaved(place: RefObject<HTMLElement | null>, done: Confirmation | undefined) {
  useEffect(() => {
    if (done) showNote(place.current?.querySelector(".money-said"), { at: "end", glides: true });
  }, [place, done]);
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
  const amountProblem = draft.amountProblem === "nothing" && !missing ? undefined : draft.amountProblem;
  const isLeaving = draft.handsOver && draft.choice !== undefined && draft.leftCents > 0;
  return {
    title: sheetTitle(draft),
    info: aboutDraft(draft),
    action: finishTitle(draft),
    ready: readyLine(draft),
    canAct: draft.amountProblem !== "moreThanOwed",
    closeTitle: payments.done ? t("Close") : undefined,
    onAct: () => void payments.finish(),
    content: (
      <>
        <div className="money-part">
          <Owed draft={draft} staff={staff} newIds={payments.done?.entryIds ?? []} />
          {payments.done ? (
            <div className="money-said">
              <Confirmed key={payments.done.entryIds.join()} done={payments.done} pet={draft.petName} />
            </div>
          ) : null}
        </div>

        {dueCents > 0 ? (
          <div className="money-part">
            <Asked problem={ask("method")}>
              <PayWays draft={draft} change={change} />
            </Asked>
            <Reveal open={draft.choice === "ath_movil"}>
              <p className="group-note">{athText()}</p>
            </Reveal>
            <Reveal open={draft.paysNow}>
              <div className="card">
                <AmountRow
                  label={t("Amount")}
                  value={draft.amount}
                  onChange={(text) => change((it) => (it.amount = text))}
                  problem={amountNote(amountProblem, dueCents, draft.petName)}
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
              problem={draft.isTipWrong ? amountNote("notAnAmount") : ask("tip")}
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
            <Reveal open={draft.taker === someoneElse} name="someone-else">
              <Asked problem={ask("takerName")}>
                <Field
                  label={t("Name (required)")}
                  placeholder={t("First and last name")}
                  value={draft.takerName}
                  onChange={(text) => change((it) => (it.takerName = text))}
                  maxLength={120}
                />
              </Asked>
              <Asked problem={ask("authorizedBy")}>
                <Field
                  label={t("Authorized by (required)")}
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

        {payments.earlierFailed ? (
          <StatusNote
            kind="review"
            notice={{ head: t("Earlier visits not read."), detail: t("This client may owe something from before.") }}
            actionTitle={t("Try again")}
            onAction={() => void payments.loadEarlier()}
          />
        ) : payments.earlier && payments.earlier.length > 0 ? (
          <Owes visits={payments.earlier} pathOf={(visitId) => pathOf({ place: "today", visitId })} />
        ) : null}
      </>
    ),
  };
}

/**
 * How they paid. The three ways most clients use are large and first. Going
 * home without paying is under them, and the few other ways open when asked for.
 */
function PayWays({ draft, change }: { draft: PaymentDraft; change: (work: (draft: PaymentDraft) => void) => void }) {
  const place = useRef<HTMLDivElement>(null);
  const shown: PayChoice[] = [...mainMethods, ...(draft.showsOtherWays ? otherMethods : []), ...(draft.handsOver ? (["later"] as const) : [])];
  const tabStop = draft.choice && shown.includes(draft.choice) ? draft.choice : shown[0];
  const move = (event: React.KeyboardEvent, index: number) => {
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    const next = shown[(index + step + shown.length) % shown.length];
    if (step === 0 || !next) return;
    event.preventDefault();
    change((it) => (it.choice = next));
    place.current?.querySelector<HTMLElement>(`[data-way="${next}"]`)?.focus();
  };
  const way = (id: PayChoice, look: "pay-way" | "pick") => (
    <button
      key={id}
      type="button"
      role="radio"
      data-way={id}
      className={look}
      aria-checked={id === draft.choice}
      tabIndex={id === tabStop ? 0 : -1}
      onClick={() => change((it) => (it.choice = id))}
      onKeyDown={(event) => move(event, shown.indexOf(id))}
    >
      {id === draft.choice ? <ChosenIcon /> : <NotChosenIcon />}
      <span className="pick-text">{payMethodName(id)}</span>
    </button>
  );
  const rows = shown.filter((id) => !(mainMethods as readonly PayChoice[]).includes(id));
  return (
    <div className="group" ref={place}>
      <h3 className="field-label group-note">{t("How they paid")}</h3>
      <div className="pay-ways" role="radiogroup" aria-label={t("How they paid")}>
        <div className="pay-main">{mainMethods.map((id) => way(id, "pay-way"))}</div>
        {rows.length > 0 ? <div className="card">{rows.map((id) => way(id, "pick"))}</div> : null}
      </div>
      {draft.showsOtherWays ? null : (
        <LinkButton className="under-card" onClick={() => change((it) => (it.hasOtherWaysOpen = true))}>
          {t("Other ways to pay")}
        </LinkButton>
      )}
    </div>
  );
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
  const isLost = plan.parts.some((one) => one.state === "notConfirmed");
  return {
    title: stuckTitle(plan.job, pet),
    action: retryTitle(plan),
    closeTitle: t("Close"),
    second: isLost ? { title: t("Check the visit"), onAct: () => void payments.check() } : undefined,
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
        {plan.parts.some((one) => one.state === "saved") ? <p className="group-note">{t("If you close this, what is saved stays on the visit.")}</p> : null}
        {plan.job !== "undo" ? (
          <LinkButton className="money-link" disabled={isBusy} onClick={() => void payments.edit()}>
            {editTitle(plan)}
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
            problem={amountNote(draft.problem === "nothing" && draft.asks === 0 ? undefined : draft.problem, draft.mostCents)}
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

/** While a place closes it keeps the words it had, so nothing changes on its way out. */
const Inside = memo(
  ({ children }: { open: boolean; children: ReactNode }) => <div className="reveal-inside">{children}</div>,
  (_, now) => !now.open,
);
Inside.displayName = "Inside";

/** Opens and closes its place smoothly, so what is under it moves and never jumps. */
function Reveal({ open, name, children }: { open: boolean; name?: string; children: ReactNode }) {
  return (
    <div className={`reveal${open ? " open" : ""}`} data-reveal={name} inert={!open} aria-hidden={!open}>
      <Inside open={open}>{children}</Inside>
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
export function AmountRow({
  label,
  unit = "$",
  value,
  onChange,
  problem,
  placeholder,
}: {
  label: string;
  unit?: "$" | "%";
  value: string;
  onChange: (text: string) => void;
  problem?: string;
  placeholder?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLDivElement>(null);
  // The button at the foot must not cover what is wrong with the amount. After each key the browser
  // brings the cursor into view, which stops a scroll on its way, so this comes a moment later.
  useEffect(() => {
    if (!problem || document.activeElement !== input.current) return;
    const frame = requestAnimationFrame(() => showNote(row.current, { glides: true }));
    return () => cancelAnimationFrame(frame);
  }, [problem, value]);
  return (
    <div ref={row} className="amount" data-missing={problem ? "" : undefined} onClick={() => input.current?.focus()}>
      <label htmlFor={id}>{label}</label>
      <span className="amount-value">
        {unit === "$" ? <span aria-hidden="true">$</span> : null}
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
        {unit === "%" ? <span aria-hidden="true">%</span> : null}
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
