"use client";

import { useEffect, useId, useRef, useState } from "react";
import * as words from "@/core/dayWords";
import { facesOf } from "@/core/petFaces";
import { type DiscountWay, PriceDraft, type PriceNeed } from "@/core/priceDraft";
import {
  type AcceptanceMethod,
  acceptanceMethods,
  alertNote,
  type DayVisit,
  inUrgency,
  nameIn,
  noteFor,
  type ServiceOutcome,
  serviceOutcomes,
  type StaffMember,
  type VisitContact,
  type VisitDetail,
} from "@/core/salon";
import { confirmationHold } from "@/core/motion";
import {
  acceptanceLine,
  agreementLine,
  checkTitle,
  discountText,
  doneLine,
  isOvertaken,
  methodName,
  type Notice,
  outcomeName,
  ownerNotice,
  ownersText,
  returnReasons,
  troubleNotice,
  typedPriceText,
  undoReasons,
  workLine,
} from "@/core/stepWords";
import { isUnconfirmed, type MainStep, type Outcome, type VisitModel, type Work } from "@/core/visitModel";
import { currentLanguage, t } from "@/core/words";
import { Arrow, AttentionIcon, CareIcon, MinusIcon, PlusIcon } from "./icons";
import { BookNextVisitRow } from "./bookNextVisitRow";
import { Segments } from "./bookingParts";
import { type Option, OptionsMenu } from "./options";
import { PetFace } from "./petFace";
import { AmountRow, MoneySheets, MoneyStep, VisitMoney } from "./payments";
import { ServiceChoices, VisitChanges, type VisitChangesStart } from "./visitChanges";
import { ActionBar, Card, CheckRow, Fact, Field, GroupTitle, LinkButton, Owed, PickGroup, type Saving, type Second, Sheet, showNote, StatusNote, useModel, WorkingLine } from "./parts";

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
  // Nobody knows yet whether it was saved, so the way on is to look.
  const lost = direct !== undefined && isUnconfirmed(direct);
  const isPriceTrouble = direct?.work === "savingPrice" || direct?.work === "loweringPrice";
  const open = (one: VisitSheet) => {
    model.settle();
    setSheet(one);
  };

  const act = () => {
    if (lost) return void model.check();
    if (retry && isPriceTrouble) return open(direct.work === "savingPrice" ? "price" : "lowerPrice");
    if (retry && model.canSendAgain) return void model.sendAgain();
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
  // What sets a visit right. The main step is the button under the page.
  const corrections: Option[] = [
    ...(model.canChangePrice ? [{ id: "price", title: t("Change price or services"), onAct: () => open("price") }] : []),
    ...(model.canLowerPrice ? [{ id: "lowerPrice", title: t("Lower the price"), onAct: () => open("lowerPrice") }] : []),
    ...(model.canReturnToGrooming ? [{ id: "returning", title: t("Return to grooming"), onAct: () => open("returning") }] : []),
    ...(model.canUndoCheckIn ? [{ id: "undoCheckIn", title: t("Undo check-in"), onAct: () => open("undoCheckIn"), destructive: true }] : []),
  ];

  return (
    <article className="visit">
      <div className="visit-body">
        <BackLink onBack={onBack} title={backTitle} />
        <header className="visit-head">
          <div className={words.hasLongWord(visit.petName) ? "visit-who long" : "visit-who"}>
            <PetFace visit={visit} faces={facesOf(model.session.desk.clients, model.salon.businessId)} large />
            <div>
              <h1 ref={title} tabIndex={-1}>
                <NameLink onOpen={() => onPet(visit)}>{visit.petName}</NameLink>
              </h1>
              <p className="client">{words.kindName(visit)}</p>
              <p className="client">
                <NameLink onOpen={() => onClient(visit)}>{visit.customerName}</NameLink>
              </p>
            </div>
            {corrections.length > 0 ? <OptionsMenu label={t("Options for %@", visit.petName)} groups={[corrections]} disabled={model.working !== undefined || model.isChecking} /> : null}
          </div>
          <p className={`status ${status.tone}`}>{status.text}</p>
        </header>

        {visit.alerts.length > 0 ? (
          <section className="group">
            <GroupTitle title={t("Handle with care")} />
            <Card>
              {inUrgency(visit.alerts).map((alert, index) => {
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

        {model.detail ? <GroomCard detail={model.detail} zone={zone} onPet={() => onPet(visit)} /> : null}

        {visit.status === "ready" && model.detail ? <Contacts detail={model.detail} onEdit={() => onClient(visit)} /> : null}

        {model.detail && isWaiting(visit) && missingNames(model.detail).length > 0 ? (
          <section className="group">
            <GroupTitle title={t("Missing")} />
            <MissingCard detail={model.detail} onAgreement={() => onClient(visit)} onDocument={() => onPet(visit)} />
            <p className="group-note">
              {model.salon.roles.owner
                ? t("Grooming cannot start until the salon has these.")
                : [t("Grooming cannot start until the salon has these."), t("%@ can start without them, with a reason.", ownersText(staff))].join(" ")}
            </p>
          </section>
        ) : null}

        <section className="group">
          <GroupTitle title={t("Visit")} />
          <Card list>
            <Fact label={t("Services")} value={words.serviceNames(visit.services)} />
            {model.detail?.acceptedTotalCents !== undefined ? (
              <Fact label={t("Price accepted")} value={words.money(model.detail.acceptedTotalCents)} note={model.detail.acceptance && acceptanceLine(model.detail.acceptance, visit.dropOffFrom, zone)} />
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
            {/* What was planned stops mattering once it happened. The history says when it did. */}
            {visit.status === "completed" ? null : <Fact label={t("Drop-off")} value={words.timeWindow(visit.dropOffFrom, visit.dropOffTo, zone)} />}
            {visit.status === "ready" || visit.status === "completed" ? null : <Fact label={t("Pickup, about")} value={words.time(visit.expectedPickupAt, zone)} />}
            <Fact label={t("Groomer")} value={visit.groomer?.name ?? t("No groomer")} />
            {visit.bather ? <Fact label={t("Bather")} value={visit.bather.name} /> : null}
            {visit.status === "scheduled" ? <Fact label={t("Confirmed")} value={visit.isConfirmed ? t("Yes") : t("Not yet")} /> : null}
            {model.detail?.cancellationReason ? <Fact label={t("Reason")} value={model.detail.cancellationReason} /> : null}
          </Card>
        </section>

        <VisitChanges visit={model} zone={zone} start={changes} />
        {/* A completed visit has nothing to change. Its next one takes that place. */}
        <BookNextVisitRow session={model.session} salon={model.salon} zone={zone} visit={visit} now={model.now} />
        <VisitMoney model={model} staff={staff} zone={zone} />

        {visit.status !== "ready" && model.detail ? <Contacts detail={model.detail} onEdit={() => onClient(visit)} /> : null}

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
      </div>

      <div className="visit-foot">
        <ActionBar
          title={lost ? checkTitle(direct.work) : retry ? t("Try again") : step ? stepLabel(step) : undefined}
          second={lost ? { title: t("Send it again"), onAct: () => void model.sendAgain() } : undefined}
          working={!sheet && model.isChecking ? t("Checking the visit") : undefined}
          saving={sheet ? undefined : saving(model, visit.petName)}
          notice={direct ? troubleNotice(direct, zone) : undefined}
          noticeIsReview={direct ? isOvertaken(direct) || lost : false}
          onAct={act}
        />
        {lost || model.isChecking ? null : <MoneyStep model={model} staff={staff} zone={zone} />}
      </div>

      <MoneySheets model={model} staff={staff} zone={zone} />
      {(sheet === "price" || sheet === "lowerPrice") && model.detail ? <PriceSheet model={model} detail={model.detail} staff={staff} zone={zone} onClose={close} sheet={sheet} /> : null}
      {sheet === "ready" ? <ReadySheet model={model} visit={visit} zone={zone} onClose={close} /> : null}
      {sheet === "undoCheckIn" ? <UndoSheet model={model} visit={visit} zone={zone} onClose={close} /> : null}
      {sheet === "returning" ? <ReturnSheet model={model} visit={visit} zone={zone} onClose={close} /> : null}
      {sheet === "startAnyway" ? <StartAnywaySheet model={model} zone={zone} onClose={close} /> : null}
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

/** How this pet is groomed, whatever the visit, and the way to what the salon keeps about it. */
function GroomCard({ detail, zone, onPet }: { detail: VisitDetail; zone: string; onPet: () => void }) {
  const { visit, groomPreference: card } = detail;
  const text = card && noteFor(card.text, card.language, card.translation, currentLanguage());
  return (
    <section className="group">
      <GroupTitle title={t("Groom card")} />
      <div className="card">
        {card && text ? (
          <div className="groom-card">
            <p>{text.main}</p>
            {text.original ? <small>{text.original}</small> : null}
            <small>{t("Written %@", words.dayInYear(card.writtenAt, zone))}</small>
          </div>
        ) : null}
        <button type="button" className="row" onClick={onPet}>
          <span className="row-main">
            <span>{t("%@'s earlier notes and photos", visit.petName)}</span>
          </span>
          <Arrow />
        </button>
      </div>
    </section>
  );
}

function Contacts({ detail, onEdit }: { detail: VisitDetail; /** Opens the client, where their contacts are kept. */ onEdit: () => void }) {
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
              {contact.phone ? <small className="numbers phone-number">{words.phone(contact.phone)}</small> : null}
            </span>
            <OptionsMenu label={t("Options for %@", contact.name)} groups={contactOptions(contact, onEdit)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const contactOptions = ({ phone }: VisitContact, onEdit: () => void): Option[][] => {
  const number = phone?.replace(/[^0-9+]/g, "");
  return [
    number
      ? [
          { id: "call", title: t("Call %@", words.phone(phone!)), href: `tel:${number}` },
          { id: "message", title: t("Send a text message"), href: `sms:${number}` },
        ]
      : [],
    [{ id: "edit", title: t("Edit"), onAct: onEdit }],
  ];
};

/** What the salon still needs matters until grooming starts. */
const isWaiting = (visit: DayVisit) => visit.status === "scheduled" || visit.status === "checked_in";

const missingNames = (detail: VisitDetail) => [
  ...detail.missingDocuments.map(words.documentName),
  ...detail.missingAgreements.map((name) => nameIn(name, currentLanguage())),
];

/** What the salon still needs before grooming may start. */
function MissingCard({ detail, onAgreement, onDocument }: { detail: VisitDetail; /** Opens where it is signed. */ onAgreement?: () => void; /** Opens where it is added. */ onDocument?: () => void }) {
  const rows = [
    ...detail.missingDocuments.map((kind) => ({ name: words.documentName(kind), open: onDocument })),
    ...detail.missingAgreements.map((name) => ({ name: nameIn(name, currentLanguage()), open: onAgreement })),
  ];
  return (
    <Card>
      {rows.map(({ name, open }) =>
        open ? (
          <button type="button" className="missing" key={name} onClick={open}>
            <AttentionIcon />
            <span>{name}</span>
            <Arrow />
          </button>
        ) : (
          <p className="missing" key={name}>
            <AttentionIcon />
            <span>{name}</span>
          </p>
        ),
      )}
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

interface Foot {
  action: string;
  canAct: boolean;
  onAct: () => void;
  saving?: Saving;
  working?: string;
  notice?: Notice;
  /** Nothing failed as far as anyone knows. */
  noticeIsReview?: boolean;
  second?: Second;
}

/**
 * The foot of a dialog: its button, what is being saved, what was, or why it
 * was not. While nobody knows whether it was saved, the button looks.
 */
function footOf(model: VisitModel, sheet: VisitSheet, zone: string, onClose: () => void, { action, canAct = true, send }: { action: string; canAct?: boolean; send: () => Promise<Outcome> }): Foot {
  const mine = sheetWork[sheet];
  const trouble = model.trouble?.work === mine && !isOvertaken(model.trouble) ? model.trouble : undefined;
  // Someone else changed the visit first. The page behind says where it stands.
  const run = (work: () => Promise<Outcome>) => () => void work().then((outcome) => outcome === "overtaken" && onClose());
  const foot = {
    saving: (model.working ?? model.done) === mine ? saving(model, model.visit?.petName ?? "") : undefined,
    working: model.isChecking ? t("Checking the visit") : undefined,
    notice: trouble && troubleNotice(trouble, zone),
  };
  if (trouble && isUnconfirmed(trouble)) {
    return { ...foot, action: checkTitle(mine), canAct: true, noticeIsReview: true, onAct: run(() => model.check()), second: { title: t("Send it again"), onAct: run(() => model.sendAgain()) } };
  }
  return { ...foot, action: trouble && mine !== "savingPrice" && mine !== "loweringPrice" ? t("Try again") : action, canAct, onAct: run(send) };
}

interface PriceProps {
  model: VisitModel;
  detail: VisitDetail;
  staff: StaffMember[];
  zone: string;
  onClose: () => void;
  sheet: "price" | "lowerPrice";
}

/** The price while it is agreed. The visit keeps it, so it is still there after another visit, or after the agreements are signed. */
function PriceSheet({ model, detail, staff, zone, onClose, sheet }: PriceProps) {
  const [draft] = useState(() => model.openPrice() ?? new PriceDraft(detail));
  const [, redraw] = useState(0);
  const change = (work: () => void) => {
    work();
    model.priceEdited();
    redraw((count) => count + 1);
  };
  const goTo = (need: PriceNeed) => {
    const place = document.querySelector(`dialog.sheet[open] [data-need="${need}"]`);
    place?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    // The field that is wrong comes first, also where another one stands above it.
    const field = place?.querySelector<HTMLElement>("[aria-invalid=true]") ?? place?.querySelector<HTMLElement>("[role=radio][tabindex='0'], input");
    field?.focus({ preventScroll: true });
  };
  const { onlyLowers, discount, isChoosing } = draft;
  useEffect(() => {
    void model.loadSurcharges();
  }, [model]);

  const pet = detail.visit.petName;
  const language = currentLanguage();
  const isOwner = model.salon.roles.owner;
  const total = words.money(draft.totalCents);
  const needsOwner = !isOwner && draft.needsOwner;
  const save = async (): Promise<Outcome> => {
    const { need } = draft;
    if (!need) return model.accept(draft.accepted(language));
    change(() => (draft.asks += 1));
    requestAnimationFrame(() => goTo(need));
    return "notSaved";
  };
  const foot = footOf(model, sheet, zone, onClose, {
    action: !onlyLowers ? t("Accept %@", total) : draft.discountProblem ? t("Lower the price") : t("Lower to %@", total),
    canAct: !needsOwner,
    send: save,
  });
  const asked = draft.missing;
  const needsReason = asked === "discount" && draft.discountProblem === "noReason";
  const choose = () => {
    void model.loadOffers();
    change(() => (draft.isChoosing = true));
  };
  const extras = onlyLowers ? draft.surcharges.filter((one) => draft.includes(one)) : draft.surcharges;
  return (
    <Sheet
      title={onlyLowers ? t("Lower the price for %@", pet) : t("Price for %@", pet)}
      {...foot}
      notice={needsOwner && !foot.second ? ownerNotice(draft, staff) : foot.notice}
      noticeIsReview={needsOwner || foot.noticeIsReview}
      before={needsOwner || foot.second ? undefined : <Agreement draft={draft} onEdit={() => goTo("person")} />}
      onClose={onClose}
      closeTitle={foot.saving?.isDone === false ? undefined : t("Close")}
    >
      <div className="price-form">
        <div className="group">
          <h3 className="field-label group-note">{t("Services")}</h3>
          {isChoosing ? (
            <ServiceChoices visit={model} draft={draft} onToggle={(id) => change(() => draft.toggleService(id))} />
          ) : (
            <div className="card">
              {draft.services.map((line) =>
                PriceDraft.isRange(line) && !onlyLowers ? (
                  <PriceRow key={line.service.id} draft={draft} id={line.service.id} change={change} />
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
          <div className="group" data-need="discount">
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
            <Field label={t("Reason")} placeholder={t("Why it costs less")} value={discount.reason} onChange={(reason) => change(() => (discount.reason = reason))} maxLength={500} note={needsReason ? t("Write why it costs less.") : undefined} isWrong={needsReason} />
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

        <div className="group" data-need="person">
          <PickGroup
            label={t("Accepted by")}
            options={draft.people.map((person) => ({ id: person.contactId ?? person.name, title: person.name }))}
            chosen={draft.acceptedBy && (draft.acceptedBy.contactId ?? draft.acceptedBy.name)}
            onChoose={(id) => {
              change(() => {
                draft.acceptedBy = draft.people.find((person) => (person.contactId ?? person.name) === id) ?? draft.acceptedBy;
              });
              // The second question stands under the first, with its title and its answers together.
              if (draft.need === "method") showNote(document.querySelector('dialog.sheet[open] [data-need="method"]'), { glides: true });
            }}
          />
          <p className="money-problem group-note" role="alert">
            {asked === "person" ? t("Choose who accepts the price.") : null}
          </p>
        </div>
        <div className="group" data-need="method">
          <PickGroup<AcceptanceMethod>
            label={t("How they accepted")}
            options={acceptanceMethods.map((method) => ({ id: method, title: methodName(method) }))}
            chosen={draft.method}
            onChoose={(method) => change(() => (draft.method = method))}
          />
          <p className="money-problem group-note" role="alert">
            {asked === "method" ? t("Choose how they accepted.") : null}
          </p>
        </div>
      </div>
    </Sheet>
  );
}

/** Who accepts, how and how much, right over the button that records it. */
function Agreement({ draft, onEdit }: { draft: PriceDraft; onEdit: () => void }) {
  const line = agreementLine(draft);
  if (!line) return null;
  return (
    <div className="agreed-price">
      <p aria-live="polite">{line}</p>
      {draft.need === undefined ? (
        <LinkButton onClick={onEdit}>{t("Edit")}</LinkButton>
      ) : null}
    </div>
  );
}

/** A service quoted as a range: its price moves in steps, or is typed to the cent. */
function PriceRow({ draft, id, change }: { draft: PriceDraft; id: string; change: (work: () => void) => void }) {
  const field = useId();
  const line = draft.services.find((one) => one.service.id === id);
  if (!line) return null;
  const { service } = line;
  const title = nameIn(service.name, currentLanguage());
  const problem = typedPriceText(draft, id);
  return (
    <div className="stepper" role="group" aria-label={title} data-need="amount">
      <label className="stepper-text" htmlFor={field}>
        <span>{title}</span>
        <small id={`${field}-quote`}>{t("Quoted %@ to %@", words.money(service.fromCents), words.money(service.toCents))}</small>
      </label>
      <span className="typed-price">
        <span aria-hidden="true">$</span>
        <input
          id={field}
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={9}
          value={draft.typedText(id)}
          aria-invalid={problem !== undefined}
          aria-describedby={`${field}-quote ${field}-problem`}
          onFocus={(event) => event.target.select()}
          onChange={(event) => change(() => draft.type(id, event.target.value))}
        />
      </span>
      <span className="stepper-buttons">
        <button type="button" disabled={!draft.canLower(id)} onClick={() => change(() => draft.lower(id))} aria-label={t("Lower %@", title)}>
          <MinusIcon />
        </button>
        <button type="button" disabled={!draft.canRaise(id)} onClick={() => change(() => draft.raise(id))} aria-label={t("Raise %@", title)}>
          <PlusIcon />
        </button>
      </span>
      <p className="money-problem" id={`${field}-problem`} role="alert">
        {problem ?? null}
      </p>
    </div>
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
  const needsReason = outcome !== "complete";
  const main = model.detail?.contacts.find((contact) => contact.isPrimary) ?? model.detail?.contacts[0];
  const foot = footOf(model, "ready", zone, onClose, {
    action: t("Mark ready"),
    canAct: !needsReason || reason.trim().length > 0,
    send: () => model.markReady(outcome, needsReason ? reason.trim() : undefined),
  });
  return (
    <Sheet
      title={t("%@ is ready", visit.petName)}
      {...foot}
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
  const foot = footOf(model, "undoCheckIn", zone, onClose, {
    action: t("Undo check-in"),
    canAct: reason !== undefined,
    send: () => (reason ? model.undoCheckIn(reason) : Promise.resolve("notSaved")),
  });
  return (
    <Sheet
      title={t("Undo check-in")}
      text={t("%@ returns to Arriving. The check-in stays in the history.", visit.petName)}
      {...foot}
      onClose={onClose}
    >
      <PickGroup label={t("Reason")} options={reasons.map((text) => ({ id: text, title: text }))} chosen={reason} onChoose={setReason} />
    </Sheet>
  );
}

function ReturnSheet({ model, visit, zone, onClose }: { model: VisitModel; visit: DayVisit; zone: string; onClose: () => void }) {
  const [reason, setReason] = useState<string | undefined>();
  const foot = footOf(model, "returning", zone, onClose, {
    action: t("Return to grooming"),
    canAct: reason !== undefined,
    send: () => (reason ? model.returnToGrooming(reason) : Promise.resolve("notSaved")),
  });
  return (
    <Sheet
      title={t("Return %@ to grooming", visit.petName)}
      text={t("Call the client if they already know %@ was ready.", visit.petName)}
      {...foot}
      onClose={onClose}
    >
      <PickGroup label={t("Reason")} options={returnReasons().map((text) => ({ id: text, title: text }))} chosen={reason} onChoose={setReason} />
    </Sheet>
  );
}

function StartAnywaySheet({ model, zone, onClose }: { model: VisitModel; zone: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const foot = footOf(model, "startAnyway", zone, onClose, {
    action: t("Start grooming"),
    canAct: reason.trim().length > 0,
    send: () => model.start(reason.trim()),
  });
  return (
    <Sheet
      title={t("Start without these?")}
      text={t("Your reason stays in the history of this visit.")}
      {...foot}
      onClose={onClose}
    >
      {model.detail ? <MissingCard detail={model.detail} /> : null}
      <Field label={t("Reason")} placeholder={t("Why grooming can start")} value={reason} onChange={setReason} maxLength={500} focus />
    </Sheet>
  );
}
