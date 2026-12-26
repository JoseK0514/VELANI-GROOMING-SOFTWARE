"use client";

import { useEffect, useRef, useState } from "react";
import * as words from "@/core/dayWords";
import { type DiscountWay, PriceDraft } from "@/core/priceDraft";
import {
  type AcceptanceMethod,
  acceptanceMethods,
  alertNote,
  type DayVisit,
  nameIn,
  type ServiceOutcome,
  serviceOutcomes,
  type StaffMember,
  type VisitContact,
  type VisitDetail,
} from "@/core/salon";
import { confirmationHold } from "@/core/motion";
import { discountText, doneLine, isOvertaken, methodName, type Notice, outcomeName, returnReasons, troubleNotice, undoReasons, workLine } from "@/core/stepWords";
import type { MainStep, VisitModel, Work } from "@/core/visitModel";
import { currentLanguage, t } from "@/core/words";
import { Arrow, AttentionIcon, CareIcon } from "./icons";
import { Segments } from "./bookingParts";
import { AmountRow, MoneySheets, MoneyStep, VisitMoney } from "./payments";
import { ServiceChoices, VisitChanges, type VisitChangesStart } from "./visitChanges";
import { ActionBar, AmountStepper, Card, CheckRow, Fact, Field, GroupTitle, LinkButton, Owed, PickGroup, type Saving, Sheet, StatusNote, useModel, WorkingLine } from "./parts";

export type VisitSheet = "price" | "ready" | "undoCheckIn" | "startAnyway" | "lowerPrice" | "returning";

const sheetWork: Record<VisitSheet, Work> = {
  price: "savingPrice",
  ready: "markingReady",
  undoCheckIn: "undoingCheckIn",
  startAnyway: "starting",
  lowerPrice: "loweringPrice",
  returning: "returning",
};

function stepLabel(step: MainStep): string {
  switch (step) {
    case "checkIn":
      return t("Check in");
    case "confirmPrice":
      return t("Confirm price");
    case "start":
      return t("Start grooming");
    case "startAnyway":
      return t("Start without these");
    case "markReady":
      return t("Mark ready");
  }
}

/** One visit: what staff need to know about it, and the next step. */
export function Visit({
  model: given,
  zone,
  staff,
  onBack,
  opening,
  onPet,
  onClient,
  backTitle,
  changes,
}: {
  model: VisitModel;
  zone: string;
  staff: StaffMember[];
  onBack: () => void;
  onPet: (visit: DayVisit) => void;
  onClient: (visit: DayVisit) => void;
  opening?: VisitSheet;
  /** The screen the visit was opened from. Today, when nothing is said. */
  backTitle?: string;
  /** For scenes: how the changes to the booking start. */
  changes?: VisitChangesStart;
}) {
  const model = useModel(given);
  const [sheet, setSheet] = useState<VisitSheet | undefined>(opening);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    void model.load();
    // The visit replaces the list on a narrow screen. Reading starts at its name.
    title.current?.focus({ preventScroll: true });
  }, [model]);

  // What was saved stays long enough to read. A dialog that says it leaves with it.
  const said = model.done;
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => {
      setSheet(undefined);
      model.settle();
    }, confirmationHold * 1000);
    return () => window.clearTimeout(timer);
  }, [model, said]);

  const visit = model.visit;
  if (!visit) {
    return (
      <div className="visit">
        <div className="visit-body">
          <BackLink onBack={onBack} title={backTitle} />
          {model.failure ? <RestFailed model={model} /> : <WorkingLine>{t("Getting the rest of the visit")}</WorkingLine>}
        </div>
      </div>
    );
  }

  const step = model.mainStep;
  // A step taken with one press shows its trouble above the button. A step taken in a dialog shows it there.
  const direct = model.trouble && (!sheet || isOvertaken(model.trouble)) ? model.trouble : undefined;
  const retry = direct !== undefined && !isOvertaken(direct);
  const open = (one: VisitSheet) => {
    model.settle();
    setSheet(one);
  };

  const act = () => {
    switch (step) {
      case "checkIn":
        return void model.checkIn();
      case "confirmPrice":
        return open("price");
      case "start":
        return void model.start();
      case "startAnyway":
        return open("startAnyway");
      case "markReady":
        return open("ready");
    }
  };
  const close = () => {
    setSheet(undefined);
    model.settle();
    if (model.trouble && !isOvertaken(model.trouble)) model.dismissTrouble();
  };
  const status = words.statusLine(visit, zone);

  return (
    <article className="visit">
      <div className="visit-body">
        <BackLink onBack={onBack} title={backTitle} />
        <header className="visit-head">
          <h1 ref={title} tabIndex={-1}>
            <NameLink onOpen={() => onPet(visit)}>{visit.petName}</NameLink>
          </h1>
          <p className="client">
            <NameLink onOpen={() => onClient(visit)}>{visit.customerName}</NameLink>
          </p>
          <p className={`status ${status.tone}`}>{status.text}</p>
        </header>

        {visit.status === "ready" && model.detail ? <Contacts detail={model.detail} readyPet={visit.petName} /> : null}

        {visit.alerts.length > 0 ? (
          <section className="group">
            <GroupTitle title={t("Handle with care")} />
            <Card>
              {visit.alerts.map((alert, index) => {
                const note = alertNote(alert, currentLanguage());
                return (
                  <div className="alert" key={`${alert.code}-${index}`}>
                    <CareIcon />
                    <div>
                      <strong>{words.alertName(alert.code)}</strong>
                      {note ? <span>{note.main}</span> : null}
                      {note?.original ? <small>{note.original}</small> : null}
                    </div>
                  </div>
                );
              })}
            </Card>
          </section>
        ) : null}

        {model.detail && isWaiting(visit) && missingNames(model.detail).length > 0 ? (
          <section className="group">
            <GroupTitle title={t("Missing")} />
            <MissingCard detail={model.detail} />
            <p className="group-note">
              {model.salon.roles.owner
                ? t("Grooming cannot start until the salon has these.")
                : t("Grooming cannot start until the salon has these. An owner can start without them, with a reason.")}
            </p>
          </section>
        ) : null}

        <section className="group">
          <GroupTitle title={t("Visit")} />
          <Card list>
            <Fact label={t("Services")} value={words.serviceNames(visit.services)} />
            {model.detail?.acceptedTotalCents !== undefined ? (
              <Fact label={t("Price accepted")} value={words.money(model.detail.acceptedTotalCents)} />
            ) : (
              <Fact label={t("Estimate")} value={words.price(visit.quotedFromCents, visit.quotedToCents)} />
            )}
            {visit.isPriceAccepted ? (
              <Fact
                label={t("Balance")}
                value={visit.dueCents > 0 ? <Owed cents={visit.dueCents} /> : model.payments.giveBackCents > 0 ? t("%@ to give back", words.money(model.payments.giveBackCents)) : t("Nothing due")}
              />
            ) : null}
            {words.serviceDate(visit.dropOffFrom, zone) === words.serviceDate(model.now(), zone) ? null : <Fact label={t("Day")} value={words.dateLine(visit.dropOffFrom, zone)} />}
            <Fact label={t("Drop-off")} value={words.timeWindow(visit.dropOffFrom, visit.dropOffTo, zone)} />
            <Fact label={t("Pickup, about")} value={words.time(visit.expectedPickupAt, zone)} />
            <Fact label={t("Groomer")} value={visit.groomer?.name ?? t("No groomer")} />
            {visit.bather ? <Fact label={t("Bather")} value={visit.bather.name} /> : null}
            {visit.status === "scheduled" ? <Fact label={t("Confirmed")} value={visit.isConfirmed ? t("Yes") : t("Not yet")} /> : null}
            {model.detail?.cancellationReason ? <Fact label={t("Reason")} value={model.detail.cancellationReason} /> : null}
          </Card>
        </section>

        <VisitChanges visit={model} zone={zone} start={changes} />
        <VisitMoney model={model} staff={staff} zone={zone} />

        {visit.status !== "ready" && model.detail ? <Contacts detail={model.detail} /> : null}

        {model.detail && model.detail.events.length > 0 ? (
          <section className="group">
            <GroupTitle title={t("History")} />
            <ol className="card">
              {model.detail.events.map((event) => {
                const who = staff.find((member) => member.id === event.actorId)?.name;
                return (
                  <li className="history" key={event.id}>
                    <span>
                      {words.eventTitle(event)}
                      {who ? <small>{who}</small> : null}
                      {event.correctionReason ? <small>{t("Correction: %@", event.correctionReason)}</small> : null}
                    </span>
                    <time dateTime={event.at.toISOString()}>{words.moment(event.at, visit.dropOffFrom, zone)}</time>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}

        {!model.detail ? model.failure ? <RestFailed model={model} /> : <WorkingLine>{t("Getting the rest of the visit")}</WorkingLine> : null}

        {model.canChangePrice || model.canUndoCheckIn || model.canLowerPrice || model.canReturnToGrooming ? (
          <div className="more-steps">
            {model.canChangePrice ? (
              <LinkButton onClick={() => open("price")} disabled={model.working !== undefined}>
                {t("Change price or services")}
              </LinkButton>
            ) : null}
            {model.canLowerPrice ? (
              <LinkButton onClick={() => open("lowerPrice")} disabled={model.working !== undefined}>
                {t("Lower the price")}
              </LinkButton>
            ) : null}
            {model.canReturnToGrooming ? (
              <LinkButton onClick={() => open("returning")} disabled={model.working !== undefined}>
                {t("Return to grooming")}
              </LinkButton>
            ) : null}
            {model.canUndoCheckIn ? (
              <LinkButton onClick={() => open("undoCheckIn")} disabled={model.working !== undefined}>
                {t("Undo check-in")}
              </LinkButton>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="visit-foot">
        <ActionBar
          title={retry ? t("Try again") : step ? stepLabel(step) : undefined}
          saving={sheet ? undefined : saving(model, visit.petName)}
          notice={direct ? troubleNotice(direct, zone) : undefined}
          noticeIsReview={direct ? isOvertaken(direct) : false}
          onAct={act}
        />
        <MoneyStep model={model} staff={staff} zone={zone} />
      </div>

      <MoneySheets model={model} staff={staff} zone={zone} />
      {(sheet === "price" || sheet === "lowerPrice") && model.detail ? <PriceSheet model={model} detail={model.detail} zone={zone} onClose={close} sheet={sheet} /> : null}
      {sheet === "ready" ? <ReadySheet model={model} visit={visit} zone={zone} onClose={close} /> : null}
      {sheet === "undoCheckIn" ? <UndoSheet model={model} visit={visit} zone={zone} onClose={close} /> : null}
      {sheet === "returning" ? <ReturnSheet model={model} visit={visit} zone={zone} onClose={close} /> : null}
      {sheet === "startAnyway" ? <StartAnywaySheet model={model} visit={visit} zone={zone} onClose={close} /> : null}
    </article>
  );
}

/** A name that opens the page of the pet or the client. */
function NameLink({ children, onOpen }: { children: string; onOpen: () => void }) {
  return (
    <button type="button" className="name-link" onClick={onOpen}>
      <span>{children}</span>
      <Arrow />
    </button>
  );
}

function BackLink({ onBack, title = t("Today") }: { onBack: () => void; title?: string }) {
  return (
    <LinkButton className="back" onClick={onBack}>
      <Arrow />
      {title}
    </LinkButton>
  );
}

function RestFailed({ model }: { model: VisitModel }) {
  const failure = model.failure;
  if (!failure) return null;
  const notice: Notice =
    failure.kind === "offline"
      ? { head: t("No connection."), detail: t("The rest of this visit opens once the connection is back.") }
      : failure.kind === "notFound"
        ? { head: t("Not found."), detail: t("This visit is no longer in your list.") }
        : { head: t("The server did not answer."), detail: t("Try again in a moment.") };
  return (
    <div className="stale">
      <StatusNote kind="failed" notice={notice} actionTitle={failure.kind === "notFound" ? undefined : t("Try again")} onAction={() => void model.load()} />
    </div>
  );
}

function Contacts({ detail, readyPet }: { detail: VisitDetail; readyPet?: string }) {
  if (detail.contacts.length === 0) return null;
  return (
    <section className="group">
      <GroupTitle title={t("Contacts")} />
      <ul className="card">
        {detail.contacts.map((contact) => (
          <li className="contact" key={contact.id}>
            <span className="row-main">
              <strong>{contact.name}</strong>
              {role(contact) ? <small>{role(contact)}</small> : null}
            </span>
            {contact.phone ? (
              <a className="call" href={`tel:${contact.phone.replace(/[^0-9+]/g, "")}`} aria-label={`${t("Call %@", contact.name)}, ${words.phone(contact.phone)}`}>
                {words.phone(contact.phone)}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      {readyPet ? <p className="group-note">{t("The app does not message clients yet. Call to say %@ is ready.", readyPet)}</p> : null}
    </section>
  );
}

/** What the salon still needs matters until grooming starts. */
const isWaiting = (visit: DayVisit) => visit.status === "scheduled" || visit.status === "checked_in";

const missingNames = (detail: VisitDetail) => [
  ...detail.missingDocuments.map(words.documentName),
  ...detail.missingAgreements.map((name) => nameIn(name, currentLanguage())),
];

/** What the salon still needs before grooming may start. */
function MissingCard({ detail }: { detail: VisitDetail }) {
  return (
    <Card>
      {missingNames(detail).map((name) => (
        <p className="missing" key={name}>
          <AttentionIcon />
          <span>{name}</span>
        </p>
      ))}
    </Card>
  );
}

function role(contact: VisitContact): string | undefined {
  return contact.isPrimary ? t("Main contact") : contact.mayPickUp ? t("May pick up") : undefined;
}

/** The step on its way to the server, or the one it just confirmed. */
function saving(model: VisitModel, pet: string): Saving | undefined {
  const work = model.working ?? model.done;
  return work ? { working: workLine(work, pet), done: doneLine(work, pet), isDone: model.working === undefined } : undefined;
}

/** What a dialog shows about its own step: what is being saved, what was, or why it was not. */
function progress(model: VisitModel, sheet: VisitSheet, pet: string, zone: string): { saving?: Saving; notice?: Notice } {
  const mine = sheetWork[sheet];
  return {
    saving: (model.working ?? model.done) === mine ? saving(model, pet) : undefined,
    notice: model.trouble && model.trouble.work === mine && !isOvertaken(model.trouble) ? troubleNotice(model.trouble, zone) : undefined,
  };
}

interface PriceProps {
  model: VisitModel;
  detail: VisitDetail;
  zone: string;
  onClose: () => void;
  sheet: "price" | "lowerPrice";
}

function PriceSheet({ model, detail, zone, onClose, sheet }: PriceProps) {
  // The draft lives as long as the dialog: the person's choices stay while the visit reads itself again.
  const [draft] = useState(() => model.startingPrice ?? new PriceDraft(detail, { surcharges: () => model.surcharges, offers: () => model.offers }));
  const [, redraw] = useState(0);
  const change = (work: () => void) => {
    work();
    redraw((count) => count + 1);
  };
  const { onlyLowers, discount, isChoosing } = draft;
  useEffect(() => {
    void model.loadSurcharges();
  }, [model]);

  const pet = detail.visit.petName;
  const state = progress(model, sheet, pet, zone);
  const language = currentLanguage();
  const isOwner = model.salon.roles.owner;
  const total = words.money(draft.totalCents);
  const needsOwner = !isOwner && draft.needsOwner;
  const save = async () => {
    if ((await model.accept(draft.accepted(language))) === "overtaken") onClose();
  };
  const choose = () => {
    void model.loadOffers();
    change(() => (draft.isChoosing = true));
  };
  const extras = onlyLowers ? draft.surcharges.filter((one) => draft.includes(one)) : draft.surcharges;
  return (
    <Sheet
      title={onlyLowers ? t("Lower the price for %@", pet) : t("Price for %@", pet)}
      action={!onlyLowers ? t("Accept %@", total) : draft.discountProblem ? t("Lower the price") : t("Lower to %@", total)}
      canAct={!needsOwner && draft.discountProblem === undefined}
      saving={state.saving}
      notice={needsOwner ? { head: t("An owner has to accept this."), detail: t("Part of it costs less than what was agreed.") } : state.notice}
      noticeIsReview={needsOwner}
      onAct={() => void save()}
      onClose={onClose}
    >
      <div className="group">
        <h3 className="field-label group-note">{t("Services")}</h3>
        {isChoosing ? (
          <ServiceChoices visit={model} draft={draft} onToggle={(id) => change(() => draft.toggleService(id))} />
        ) : (
          <div className="card">
            {draft.services.map((line) =>
              PriceDraft.isRange(line) && !onlyLowers ? (
                <AmountStepper
                  key={line.service.id}
                  title={nameIn(line.service.name, language)}
                  note={t("Quoted %@ to %@", words.money(line.service.fromCents), words.money(line.service.toCents))}
                  value={words.money(line.cents)}
                  canLower={draft.canLower(line.service.id)}
                  canRaise={draft.canRaise(line.service.id)}
                  onLower={() => change(() => draft.lower(line.service.id))}
                  onRaise={() => change(() => draft.raise(line.service.id))}
                />
              ) : (
                <Amount key={line.service.id} title={nameIn(line.service.name, language)} cents={line.cents} />
              ),
            )}
            {onlyLowers ? extras.map((extra) => <Amount key={extra.id} title={nameIn(extra.name, language)} cents={extra.amountCents} />) : null}
          </div>
        )}
        {onlyLowers ? null : (
          <LinkButton className="under-card" onClick={isChoosing ? () => change(() => (draft.isChoosing = false)) : choose}>
            {isChoosing ? t("Done choosing") : t("Change the services")}
          </LinkButton>
        )}
      </div>

      {!onlyLowers && model.surcharges === undefined ? (
        model.surchargesFailure ? (
          <div className="stale">
            <StatusNote
              kind="review"
              notice={{ head: t("Extra charges not read."), detail: t("The price can be saved without them.") }}
              actionTitle={t("Try again")}
              onAction={() => void model.loadSurcharges()}
            />
          </div>
        ) : (
          <WorkingLine>{t("Getting the extra charges")}</WorkingLine>
        )
      ) : null}
      {!onlyLowers && extras.length > 0 ? (
        <div className="group">
          <h3 className="field-label group-note">{t("Extra charges")}</h3>
          <div className="card" role="group" aria-label={t("Extra charges")}>
            {extras.map((surcharge) => (
              <CheckRow
                key={surcharge.id}
                title={nameIn(surcharge.name, language)}
                value={words.money(surcharge.amountCents)}
                checked={draft.includes(surcharge)}
                onToggle={() => change(() => draft.toggle(surcharge))}
              />
            ))}
          </div>
        </div>
      ) : null}

      {isOwner && discount ? (
        <div className="group">
          <h3 className="field-label group-note">{t("Discount")}</h3>
          <Segments<DiscountWay>
            label={t("Discount")}
            options={[
              { id: "dollars", title: t("Dollars") },
              { id: "percent", title: t("Percent") },
            ]}
            chosen={discount.way}
            onChoose={(way) =>
              change(() => {
                if (way !== discount.way) Object.assign(discount, { way, amount: "" });
              })
            }
          />
          <div className="card">
            <AmountRow
              label={t("Take off")}
              unit={discount.way === "percent" ? "%" : "$"}
              value={discount.amount}
              placeholder="0"
              problem={discountText(draft)}
              onChange={(amount) => change(() => (discount.amount = amount))}
            />
          </div>
          <Field label={t("Reason")} placeholder={t("Why it costs less")} value={discount.reason} onChange={(reason) => change(() => (discount.reason = reason))} maxLength={500} />
          {onlyLowers ? null : (
            <LinkButton className="under-card" onClick={() => change(() => (draft.discount = undefined))}>
              {t("Remove the discount")}
            </LinkButton>
          )}
        </div>
      ) : null}
      {isOwner && !discount ? (
        <LinkButton className="under-card" onClick={() => change(() => (draft.discount = { way: "dollars", amount: "", reason: "" }))}>
          {t("Give a discount")}
        </LinkButton>
      ) : null}

      <div className="card" aria-live="polite">
        {onlyLowers && draft.beforeCents !== undefined ? <Amount title={t("Price accepted")} cents={draft.beforeCents} /> : null}
        {draft.discountCents > 0 ? <Amount title={t("Discount")} cents={-draft.discountCents} /> : null}
        <Amount title={onlyLowers ? t("New price") : t("Total")} cents={draft.totalCents} isTotal />
        {draft.giveBackCents > 0 && !draft.discountProblem ? <Amount title={t("To give back")} cents={draft.giveBackCents} /> : null}
      </div>

      <PickGroup
        label={t("Accepted by")}
        options={draft.people.map((person) => ({ id: person.contactId ?? person.name, title: person.name }))}
        chosen={draft.acceptedBy.contactId ?? draft.acceptedBy.name}
        onChoose={(id) =>
          change(() => {
            draft.acceptedBy = draft.people.find((person) => (person.contactId ?? person.name) === id) ?? draft.acceptedBy;
          })
        }
      />
      <PickGroup<AcceptanceMethod>
        label={t("How they accepted")}
        options={acceptanceMethods.map((method) => ({ id: method, title: methodName(method) }))}
        chosen={draft.method}
        onChoose={(method) => change(() => (draft.method = method))}
      />
    </Sheet>
  );
}

function Amount({ title, cents, isTotal = false }: { title: string; cents: number; isTotal?: boolean }) {
  return (
    <div className={isTotal ? "total" : "total part"}>
      <span>{title}</span>
      <span>{cents < 0 ? `−${words.money(-cents)}` : words.money(cents)}</span>
    </div>
  );
}

function ReadySheet({ model, visit, zone, onClose }: { model: VisitModel; visit: DayVisit; zone: string; onClose: () => void }) {
  const [outcome, setOutcome] = useState<ServiceOutcome>("complete");
  const [reason, setReason] = useState("");
  const state = progress(model, "ready", visit.petName, zone);
  const needsReason = outcome !== "complete";
  const main = model.detail?.contacts.find((contact) => contact.isPrimary) ?? model.detail?.contacts[0];
  const save = async () => {
    if ((await model.markReady(outcome, needsReason ? reason.trim() : undefined)) === "overtaken") onClose();
  };
  return (
    <Sheet
      title={t("%@ is ready", visit.petName)}
      action={state.notice ? t("Try again") : t("Mark ready")}
      canAct={!needsReason || reason.trim().length > 0}
      saving={state.saving}
      notice={state.notice}
      onAct={() => void save()}
      onClose={onClose}
    >
      <PickGroup<ServiceOutcome>
        label={t("Outcome")}
        options={serviceOutcomes.map((item) => ({ id: item, title: outcomeName(item) }))}
        chosen={outcome}
        onChoose={setOutcome}
      />
      {needsReason ? <Field label={t("Reason")} placeholder={t("What happened")} value={reason} onChange={setReason} maxLength={500} /> : null}
      <p className="group-note">
        {main
          ? t("The app does not message clients yet. Call %@ once this is saved.", main.name)
          : t("The app does not message clients yet. Call the client once this is saved.")}
      </p>
    </Sheet>
  );
}

function UndoSheet({ model, visit, zone, onClose }: { model: VisitModel; visit: DayVisit; zone: string; onClose: () => void }) {
  const reasons = undoReasons();
  const [reason, setReason] = useState<string | undefined>();
  const state = progress(model, "undoCheckIn", visit.petName, zone);
  const save = async () => {
    if (reason && (await model.undoCheckIn(reason)) === "overtaken") onClose();
  };
  return (
    <Sheet
      title={t("Undo check-in")}
      text={t("%@ returns to Arriving. The check-in stays in the history.", visit.petName)}
      action={state.notice ? t("Try again") : t("Undo check-in")}
      canAct={reason !== undefined}
      saving={state.saving}
      notice={state.notice}
      onAct={() => void save()}
      onClose={onClose}
    >
      <PickGroup label={t("Reason")} options={reasons.map((text) => ({ id: text, title: text }))} chosen={reason} onChoose={setReason} />
    </Sheet>
  );
}

function ReturnSheet({ model, visit, zone, onClose }: { model: VisitModel; visit: DayVisit; zone: string; onClose: () => void }) {
  const [reason, setReason] = useState<string | undefined>();
  const state = progress(model, "returning", visit.petName, zone);
  const save = async () => {
    if (reason && (await model.returnToGrooming(reason)) === "overtaken") onClose();
  };
  return (
    <Sheet
      title={t("Return %@ to grooming", visit.petName)}
      text={t("Call the client if they already know %@ was ready.", visit.petName)}
      action={state.notice ? t("Try again") : t("Return to grooming")}
      canAct={reason !== undefined}
      saving={state.saving}
      notice={state.notice}
      onAct={() => void save()}
      onClose={onClose}
    >
      <PickGroup label={t("Reason")} options={returnReasons().map((text) => ({ id: text, title: text }))} chosen={reason} onChoose={setReason} />
    </Sheet>
  );
}

function StartAnywaySheet({ model, visit, zone, onClose }: { model: VisitModel; visit: DayVisit; zone: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const state = progress(model, "startAnyway", visit.petName, zone);
  const save = async () => {
    if ((await model.start(reason.trim())) === "overtaken") onClose();
  };
  return (
    <Sheet
      title={t("Start without these?")}
      text={t("Your reason stays in the history of this visit.")}
      action={state.notice ? t("Try again") : t("Start grooming")}
      canAct={reason.trim().length > 0}
      saving={state.saving}
      notice={state.notice}
      onAct={() => void save()}
      onClose={onClose}
    >
      {model.detail ? <MissingCard detail={model.detail} /> : null}
      <Field label={t("Reason")} placeholder={t("Why grooming can start")} value={reason} onChange={setReason} maxLength={500} focus />
    </Sheet>
  );
}
