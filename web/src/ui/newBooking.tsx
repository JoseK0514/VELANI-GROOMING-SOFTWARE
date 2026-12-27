"use client";

import { Fragment, type MouseEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { Membership } from "@/core/account";
import { BookingModel, type BookingPurpose, type PetBooking, type TimeChoice } from "@/core/bookingModel";
import {
  dayTitle,
  dropOffTime,
  duration,
  keptNotice,
  lastGroomerText,
  noDates,
  petTrouble,
  placeText,
  readTrouble,
  sendingLine,
  sendTitle,
  sinceLastText,
  standing,
  timeOf,
  unread,
  weeksTitle,
  whenAndWho,
} from "@/core/bookingWords";
import { addDays, weekOf } from "@/core/bookingDates";
import { type Household, type HouseholdPet, startOf } from "@/core/booking";
import type { ClientRow, PetRow } from "@/core/clients";
import { dayText } from "@/core/clientsWords";
import { dateLine, money, phone, price, time } from "@/core/dayWords";
import type { DayVisit } from "@/core/salon";
import { nameIn } from "@/core/salon";
import type { Session } from "@/core/session";
import { currentLanguage, t } from "@/core/words";
import { Days, HeldChoices, MissingSetup, Segments, Times, Unread, useSteadyEnd, useSteadyStart } from "./bookingParts";
import { NewClientForm, NewPetForm } from "./clientsForms";
import { type Option, OptionsMenu } from "./options";
import { Arrow, ChosenIcon, NotChosenIcon } from "./icons";
import type { ScreenInfo } from "./info";
import { Owes } from "./owes";
import { AmountStepper, CheckRow, Fact, GroupTitle, LinkButton, PickGroup, Sheet, StatusNote, useModel, WorkingLine } from "./parts";
import { pathOf } from "./router";

export interface NewBookingProps {
  session: Session;
  salon: Membership;
  /** "walkIn" books for this minute and checks the pet in. */
  purpose?: BookingPurpose;
  /** The household to book for. Left out, the person looks it up. */
  customerId?: string;
  petId?: string;
  /** Starts from the pet's last visit: the one with this id, or the latest one there is. */
  again?: { visitId?: string };
  /** The day to start on, such as "2026-12-24". */
  day?: string;
  locationId?: string;
  /** Called each time the server has saved a visit, once for every pet. */
  onSaved?: (visit: DayVisit) => void;
  now?: () => Date;
  /** Called with the visits that were booked. None, when the person left without booking. */
  onClose: (booked: DayVisit[]) => void;
  /** For scenes and tests. */
  model?: BookingModel;
}

/**
 * A new booking, in a dialog over whatever screen asked for it: who it is
 * for, what each pet comes for, the day, and a time for each pet.
 */
export function NewBooking({ session, salon, model: given, onClose, ...start }: NewBookingProps) {
  // The booking lives as long as the dialog. What it started from does not change under it.
  const [made] = useState(() => given ?? new BookingModel(session, salon, start));
  const model = useModel(made);
  const [adding, setAdding] = useState<"client" | "pet">();
  const body = useRef<HTMLDivElement>(null);
  useSteadyEnd(body);
  const when = useRef<HTMLDivElement>(null);
  const { hold, letGo } = useSteadyStart(body, when);
  const language = currentLanguage();
  const { zone } = model;
  const walkIn = model.purpose === "walkIn";

  useEffect(() => {
    // A model that was handed in has been started by whoever made it.
    if (!given) void model.load();
  }, [model, given]);

  const booked = model.pets.flatMap((entry) => (entry.saved ? [entry.saved.visit] : []));
  const close = () => onClose(booked);
  const waiting = model.pets.filter((entry) => !entry.saved);
  const trouble = model.pets.map(petTrouble).find((notice) => notice !== undefined);
  const asksDeposit = model.needsDeposit && model.depositCents === 0;
  /** What the salon asked for and nobody has chosen yet. The main button says so and leads there, so the page asks once. */
  const refused = model.isDone ? undefined : asksDeposit ? "deposit" : waiting.find((entry) => entry.trouble && !entry.mayBeSaved && !entry.choice)?.pet.id;
  /** Some pets are booked and another one is not. What is left comes first. */
  const isPartial = booked.length > 0 && waiting.length > 0;

  // What had the focus is gone when the household is chosen or the booking is done. Reading goes on at the title.
  const step = model.isDone ? "done" : model.household?.id;
  useEffect(() => {
    if (!step) return;
    const heading = body.current?.closest("dialog")?.querySelector<HTMLElement>(".sheet-title");
    heading?.focus({ preventScroll: true });
    heading?.closest(".sheet-body")?.scrollTo({ top: 0 });
  }, [step]);

  // A visit it owes for opens in another tab. Coming back shows what was paid there.
  useEffect(() => {
    const back = () => void model.readUnpaid();
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [model]);

  // What still has to be chosen comes into view, with the others left where they are.
  // Once some pets are booked, what is booked and what is left show together.
  useEffect(() => {
    if (!refused || model.working) return;
    const part = body.current?.querySelector(isPartial && refused !== "deposit" ? '[data-part="standing"]' : `[data-times="${refused}"]`);
    part?.scrollIntoView({ block: isPartial && refused !== "deposit" ? "start" : "center", behavior: glides() });
  }, [refused, isPartial, model.working]);

  const goTo = (petId: string) => {
    const part = body.current?.querySelector<HTMLElement>(`[data-times="${petId}"]`);
    part?.focus({ preventScroll: true });
    part?.scrollIntoView({ block: "start", behavior: glides() });
  };

  // The days take the place of the groomers, so reading goes on there.
  const cameForNow = useRef(walkIn);
  useEffect(() => {
    if (walkIn || !cameForNow.current) return;
    cameForNow.current = false;
    const days = body.current?.querySelector<HTMLElement>('[data-part="day"]');
    days?.focus({ preventScroll: true });
    days?.scrollIntoView({ block: "start", behavior: glides() });
  }, [walkIn]);

  const { needsAnotherDay } = model;
  const send = () => (model.isDone ? close() : needsAnotherDay ? void model.chooseAnotherDay() : refused ? goTo(refused) : void model.send());
  // The same booking can go again after a failure. After a refusal it is a new one.
  const retry = trouble !== undefined && model.pets.every((entry) => entry.trouble?.kind !== "booking");
  const next = needsAnotherDay
    ? t("Choose another day")
    : refused
      ? refused === "deposit"
        ? t("Add a deposit")
        : t("Choose a time")
      : retry && waiting.length > 0
        ? t("Retry booking")
        : sendTitle(model);
  const arrived = booked.filter((visit) => visit.status !== "scheduled");
  const done = arrived.length > 0 && arrived.length === booked.length ? t("Booked and checked in") : booked.length > 1 ? t("Appointments booked") : t("Appointment booked");
  const title = model.isDone ? done : walkIn && !model.isForLater ? t("Book and check in") : model.startsAgain ? t("Next visit") : t("New appointment");
  const customerId = model.household?.id ?? "";
  const ready = model.household !== undefined && !model.failure && model.gaps.length === 0;
  const about = [...(model.suggestsDates && model.lastDay ? [aboutDates(model.lastDay)] : []), ...(model.needsDeposit ? [aboutDeposit()] : []), ...(waiting.some(({ quote }) => quote && quote.price.fromCents !== quote.price.toCents) ? [aboutEstimate()] : [])];

  const who = model.household ? (
    <Fragment key="who">
      <Who model={model} onAdd={model.canLeaveHousehold && !model.startsAgain ? () => setAdding("pet") : undefined} onTouch={letGo} />
      <Owes visits={model.household.unpaid} pathOf={(visitId) => pathOf({ place: "clients", rest: [customerId, "visits", visitId] })} />
    </Fragment>
  ) : null;
  const services = waiting.map((entry) => <Services key={entry.pet.id} model={model} entry={entry} language={language} zone={zone} onTouch={model.startsAgain ? hold : undefined} />);
  const time = waiting.length === 0 ? null : (
    <div className="booking-when" key="time" ref={when} onClickCapture={letGo}>
      {model.startsAgain ? waiting.map((entry) => <BookedBefore key={entry.pet.id} entry={entry} zone={zone} />) : null}
      {walkIn ? null : model.startsAgain && waiting.every((entry) => !entry.file) ? (
        // Until the last visit is read, nobody knows whether dates or days belong here.
        waiting.some((entry) => entry.readFailure) ? null : <HeldDay pets={waiting.length} />
      ) : model.suggestsDates ? (
        <WhichDate model={model} zone={zone} />
      ) : (
        <WhichDay model={model} />
      )}
      {model.startsAgain ? waiting.map((entry) => <Kept key={entry.pet.id} model={model} entry={entry} />) : null}
      {waiting.map((entry) =>
        entry.services.length === 0 ? null : walkIn ? (
          <WhoIsFree key={entry.pet.id} model={model} entry={entry} zone={zone} />
        ) : model.suggestsDates && !model.showsTimes ? null : (
          <WhichTime key={entry.pet.id} model={model} entry={entry} zone={zone} />
        ),
      )}
      {model.needsDeposit ? <Deposit model={model} /> : null}
    </div>
  );

  return (
    <>
      <Sheet
        title={title}
        action={model.isDone ? t("Close") : ready ? next : ""}
        canAct={model.isDone || needsAnotherDay || refused !== undefined || model.canSend}
        working={sendingLine(model)}
        notice={trouble}
        onAct={send}
        onClose={close}
        closeTitle={model.isDone ? null : booked.length > 0 ? t("Close") : t("Cancel")}
        info={about.length > 0 && !model.isDone ? { title: t("About this appointment"), items: about } : undefined}
      >
        <div className="booking" ref={body} inert={model.working !== undefined}>
          {model.isDone ? (
            <Confirmed model={model} zone={zone} />
          ) : model.failure ? (
            model.failure.kind === "notFound" ? (
              <p className="group-note">{model.location ? t("The salon no longer has this record.") : t("This salon has no location in use. Ask its owner to add one.")}</p>
            ) : (
              <Unread notice={unread(model.failure)} onRetry={() => void model.load()} />
            )
          ) : model.gaps.length > 0 ? (
            <MissingSetup gaps={model.gaps} isOwner={salon.roles.owner} />
          ) : !model.household ? (
            <Finder model={model} onAdd={() => setAdding("client")} />
          ) : (
            <>
              {booked.length > 0 ? <Standing model={model} zone={zone} /> : null}
              {/* A next visit is about its date, so the services come after it. */}
              {isPartial ? [time, ...services, who] : model.startsAgain ? [who, time, ...services] : [who, ...services, time]}
            </>
          )}
        </div>
      </Sheet>
      {/* Beside the dialog and not in it: a form inside a form would send both. */}
      {adding === "client" ? (
        <NewClientForm
          session={session}
          salon={salon}
          search={model.search}
          onClose={() => setAdding(undefined)}
          onCreated={(client, pet) => {
            setAdding(undefined);
            void model.chooseNew(householdOf({ ...client, phone: client.contacts.find((one) => one.isPrimary)?.phone, pets: [pet] }));
          }}
          onUseExisting={(client) => {
            setAdding(undefined);
            void model.choose(householdOf(client));
          }}
        />
      ) : adding === "pet" && model.household ? (
        <NewPetForm
          session={session}
          salon={salon}
          client={model.household}
          onClose={() => setAdding(undefined)}
          onCreated={(pet) => {
            setAdding(undefined);
            void model.addNew(bookablePet(pet));
          }}
        />
      ) : null}
    </>
  );
}

const glides = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

const bookablePet = (pet: PetRow): HouseholdPet => ({ id: pet.id, name: pet.name, size: pet.size, isActive: pet.status === "active" });

const householdOf = (client: Pick<ClientRow, "id" | "name" | "phone" | "pets">): Household => ({
  id: client.id,
  name: client.name,
  phone: client.phone,
  pets: client.pets.map(bookablePet),
});

// ── Who it is for ───────────────────────────────────────────────────────────

function Finder({ model, onAdd }: { model: BookingModel; onAdd: () => void }) {
  const id = useId();
  const { households, search } = model;
  return (
    <section className="group">
      <div className="field">
        <label className="field-label" htmlFor={id}>
          {t("Client or pet")}
        </label>
        <input
          id={id}
          type="search"
          value={search}
          placeholder={t("Name or phone")}
          autoComplete="off"
          spellCheck={false}
          maxLength={120}
          onChange={(event) => void model.find(event.target.value)}
        />
      </div>
      <LinkButton onClick={onAdd}>{t("New client")}</LinkButton>
      <div className="found" aria-busy={model.isSearching}>
        {model.searchFailure ? (
          <Unread notice={unread(model.searchFailure)} onRetry={() => void model.find(search)} />
        ) : !households ? (
          <WorkingLine>{t("Getting the clients")}</WorkingLine>
        ) : households.length === 0 ? (
          <p className="group-note enter">{search.trim() ? t("No client matches “%@”", search.trim()) : t("This salon has no clients yet.")}</p>
        ) : (
          <>
            <ul className={`card${model.isSearching ? " reading" : ""}`}>
              {households.map((household) => (
                <li key={household.id}>
                  <button type="button" className="row" onClick={() => void model.choose(household)}>
                    <span className="row-main">
                      <strong>{household.name}</strong>
                      <span className="quiet">
                        {household.pets
                          .filter((pet) => pet.isActive)
                          .map((pet) => pet.name)
                          .join(", ") || t("No pets")}
                      </span>
                      {household.phone ? <span className="quiet numbers">{phone(household.phone)}</span> : null}
                    </span>
                    <Arrow />
                  </button>
                </li>
              ))}
            </ul>
            {model.hasMore ? <p className="group-note numbers">{t("Showing the first %lld", households.length)}</p> : null}
          </>
        )}
      </div>
    </section>
  );
}

function Who({ model, onAdd, onTouch }: { model: BookingModel; onAdd?: () => void; onTouch: () => void }) {
  const { household } = model;
  if (!household) return null;
  const several = model.bookable.length > 1;
  const hasNoPet = model.bookable.length === 0;
  const places = model.rules?.locations ?? [];
  const client = (
    <div className="booking-client">
      <span className="row-main">
        <strong>{household.name}</strong>
        {model.bookable.length === 1 ? <span className="quiet">{model.bookable[0]?.name}</span> : null}
        {household.phone && !model.startsAgain ? <span className="quiet numbers">{phone(household.phone)}</span> : null}
      </span>
      {model.startsAgain || model.pets.some((entry) => entry.saved) ? null : (
        <OptionsMenu
          label={t("Options for %@", household.name)}
          disabled={!model.canLeaveHousehold}
          groups={[[...(onAdd && !hasNoPet ? [{ id: "pet", title: t("New pet"), onAct: onAdd }] : []), { id: "client", title: t("Change client"), onAct: () => model.leaveHousehold() }]]}
        />
      )}
      <BalanceLine model={model} />
    </div>
  );
  const pets = (
    <div className={model.startsAgain ? undefined : "card"} role="group" aria-label={t("Which pets")}>
      {model.bookable
        .filter((pet) => !model.entry(pet.id)?.saved)
        .map((pet) => (
          <CheckRow key={pet.id} title={pet.name} checked={model.entry(pet.id) !== undefined} onToggle={() => void model.toggle(pet)} />
        ))}
    </div>
  );
  return (
    <section className="group enter" onClickCapture={onTouch}>
      {/* In a next visit the pets stand in the client's card, so the dates come into view. */}
      {model.startsAgain && several ? (
        <div className="card client-and-pets">
          {client}
          {pets}
        </div>
      ) : (
        client
      )}
      {places.length > 1 && model.location ? (
        <select className="location" aria-label={t("Location")} value={model.location.id} disabled={!model.canLeaveHousehold} onChange={(event) => void model.chooseLocation(event.target.value)}>
          {places.map((place) => (
            <option key={place.id} value={place.id}>
              {place.name}
            </option>
          ))}
        </select>
      ) : null}
      {hasNoPet ? <p className="group-note">{t("This client has no pet that can be booked.")}</p> : null}
      {several && !model.startsAgain ? (
        <div className="group which-pets">
          <h3 className="field-label group-note">{t("Which pets")}</h3>
          {pets}
        </div>
      ) : null}
      {onAdd && hasNoPet ? <LinkButton onClick={onAdd}>{t("New pet")}</LinkButton> : null}
    </section>
  );
}

/** Whether the client owes something from before. What it owes has a card of its own. */
function BalanceLine({ model }: { model: BookingModel }) {
  const { balance } = model;
  if (balance === "hidden" || balance === "owed") return null;
  if (balance === "unread") {
    return (
      <span className="balance-line" role="status">
        <span className="quiet">{t("Couldn't check earlier visits")}</span>
        <LinkButton onClick={() => void model.readUnpaid({ again: true })}>{t("Try again")}</LinkButton>
      </span>
    );
  }
  return (
    <span className="balance-line quiet" role="status">
      {balance === "checking" ? t("Checking balance") : t("No balance due")}
    </span>
  );
}

/** Where each pet of this booking stands once the server saved some of them. */
function Standing({ model, zone }: { model: BookingModel; zone: string }) {
  return (
    <section className="group enter" data-part="standing">
      <ul className="card">
        {model.pets.map((entry) => {
          const { pet, saved, choice, wasSavedBefore } = entry;
          return (
            <li className={`booked-row${saved ? " is-booked" : ""}`} key={pet.id}>
              {saved ? <ChosenIcon /> : <NotChosenIcon />}
              <span className="row-main">
                <strong>{standing(entry)}</strong>
                {saved ? <span className="quiet">{whenAndWho(saved.visit, zone)}</span> : choice && model.day ? <span className="quiet">{`${dayTitle(model.day)}, ${placeText(choice, zone)}`}</span> : null}
                {wasSavedBefore ? <span className="quiet">{t("The first try had been saved, so this is the time it has.")}</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
      {model.isDone ? null : <p className="group-note">{t("What is booked stays booked if you close this.")}</p>}
    </section>
  );
}

// ── What each pet comes for, and when ───────────────────────────────────────

const about = (model: BookingModel, one: string, named: string): string => (model.pets.length > 1 ? named : one);

/** A try from before that nobody saw an answer to turned out to be booked. */
function BookedBefore({ entry: { pet, bookedBefore }, zone }: { entry: PetBooking; zone: string }) {
  return bookedBefore ? <StatusNote kind="review" notice={{ head: t("%@ was already booked.", pet.name), detail: whenAndWho(bookedBefore, zone) }} /> : null;
}

/** What was left unfinished for this pet, with a way to go on with it. */
function Kept({ model, entry }: { model: BookingModel; entry: PetBooking }) {
  const kept = keptNotice(entry, model);
  return kept ? <StatusNote kind="review" notice={kept} actionTitle={t("Continue with it")} onAction={() => void model.useKept(entry.pet.id)} /> : null;
}

/** What is not as it was at the last visit, in one sentence each. */
function SinceLast({ model, entries }: { model: BookingModel; entries: PetBooking[] }) {
  return entries.flatMap((entry) =>
    model.sinceLast(entry).map((change) => {
      const text = sinceLastText(change);
      return (
        <p className="group-note since-last" key={`${entry.pet.id} ${text}`}>
          {entries.length > 1 ? t("%@: %@", entry.pet.name, text) : text}
        </p>
      );
    }),
  );
}

/** In a next visit, a groomer who cannot do what was just chosen is named under the services, where the person is. */
const saysGroomerByServices = (model: BookingModel, entry: PetBooking): boolean =>
  model.startsAgain && model.suggestsDates && !model.isSameAsLast(entry) && model.groomerOfLast(entry)?.problem === "otherServices";

function Services({ model, entry, language, zone, onTouch }: { model: BookingModel; entry: PetBooking; language: "en" | "es"; zone: string; onTouch?: (event: MouseEvent) => void }) {
  const { pet, last } = entry;
  const title = about(model, t("Services"), t("Services for %@", pet.name));
  const all = model.servicesFor(pet.id);
  const isLast = ({ service }: (typeof all)[number]) => last?.detail.services.some((one) => one.id === service.id) ?? false;
  // The ones of the last visit come first, so the others open under them and nothing that was pressed moves.
  const offers = model.startsAgain ? [...all.filter(isLast), ...all.filter((offer) => !isLast(offer))] : all;
  const changes = model.sinceLast(entry);
  // A next visit is about its date. The other services wait behind a link, unless one has to be replaced.
  const [showsAll, setShowsAll] = useState(false);
  const isShort = model.startsAgain && !showsAll && model.isSameAsLast(entry) && entry.services.length > 0 && changes.every((change) => change.kind === "price");
  const shown = isShort ? offers.filter(({ service }) => entry.services.includes(service.id)) : offers;
  const groomer = saysGroomerByServices(model, entry) ? model.groomerOfLast(entry) : undefined;
  const cannot = groomer && lastGroomerText(groomer);
  return (
    <section className="group enter" onClickCapture={onTouch}>
      <GroupTitle title={title} />
      {model.startsAgain ? null : (
        <>
          <BookedBefore entry={entry} zone={zone} />
          <Kept model={model} entry={entry} />
        </>
      )}
      {!entry.file ? (
        entry.readFailure ? (
          <Unread notice={unread(entry.readFailure)} onRetry={() => void model.readTimes(pet.id)} />
        ) : (
          <HeldChoices count={model.rules?.services.length ?? 3} label={t("Getting the services")} />
        )
      ) : offers.length === 0 ? (
        <p className="group-note">{t("No service has a price for a pet this size. An owner adds the prices.")}</p>
      ) : (
        <div className="card" role="group" aria-label={title}>
          {last ? <CheckRow title={t("Same as last time")} value={dayText(last.serviceDate)} checked={model.isSameAsLast(entry)} onToggle={() => void model.toggleAgain(pet.id)} /> : null}
          {shown.map(({ service, price: range }) => (
            <CheckRow
              key={service.id}
              title={nameIn(service.name, language)}
              value={price(range.fromCents, range.toCents)}
              checked={entry.services.includes(service.id)}
              onToggle={() => {
                // Once something changed, the others stay open.
                setShowsAll(true);
                void model.toggleService(pet.id, service.id);
              }}
            />
          ))}
          {entry.services.length > 0 && !entry.readFailure ? <Total entry={entry} isReading={entry.isReading || (model.suggestsDates && model.isFindingDays)} /> : null}
        </div>
      )}
      {model.startsAgain ? null : <SinceLast model={model} entries={[entry]} />}
      {cannot ? <p className="group-note">{cannot}</p> : null}
      {shown.length < offers.length ? <LinkButton onClick={() => setShowsAll(true)}>{t("Other services")}</LinkButton> : null}
    </section>
  );
}

/** What the chosen services come to, and how long they take. It keeps its place while the server works it out. */
function Total({ entry: { quote }, isReading }: { entry: PetBooking; isReading: boolean }) {
  return (
    <div className={`total quote${isReading ? " reading" : ""}`} aria-live="polite" aria-busy={isReading}>
      <span>{t("Estimate")}</span>
      <span className="total-side">
        {quote ? price(quote.price.fromCents, quote.price.toCents) : "\u00a0"}
        <span className="quiet">{quote ? duration(quote.minutes) : "\u00a0"}</span>
      </span>
    </div>
  );
}

/** The next dates that have room for every pet, some weeks after the last visit. */
function WhichDate({ model, zone }: { model: BookingModel; zone: string }) {
  const { suitable, weekChoices: weeks, chosenDate, isFindingDays } = model;
  const waiting = model.pets.filter((entry) => !entry.saved);
  if (waiting.some((entry) => !entry.file && entry.readFailure)) return null;
  const isLooking = isFindingDays || waiting.some((entry) => !entry.file);
  const lacksServices = waiting.some((entry) => entry.file && entry.services.length === 0);
  const groomers = waiting.flatMap((entry) => model.groomerOfLast(entry) ?? []);
  const withLast = groomers.filter((groomer) => !groomer.problem);
  // In a next visit, what comes of a change to the services is said under them.
  const gone = [
    ...new Set(
      waiting.flatMap((entry) => {
        const groomer = saysGroomerByServices(model, entry) ? undefined : model.groomerOfLast(entry);
        return (groomer && lastGroomerText(groomer)) ?? [];
      }),
    ),
  ];
  const canChangeGroomer = withLast.length > 0 && (model.rules?.groomers.length ?? 0) > 1;
  // With no date to choose, the way on stands next to the reason instead of in the menu.
  const asksForOthers = canChangeGroomer && !model.anyGroomer && !model.daysFailure && suitable?.days.length === 0;
  const options: Option[] = [
    ...(chosenDate && !model.showsTimes ? [{ id: "times", title: t("Other times that day"), onAct: () => void model.showTimes() }] : []),
    { id: "date", title: t("Another date"), onAct: () => void model.lookForDay() },
    ...(canChangeGroomer && !asksForOthers ? [{ id: "groomer", title: model.anyGroomer ? t("Same groomer as last time") : t("Any groomer"), onAct: () => void model.chooseAnyGroomer(!model.anyGroomer) }] : []),
  ];
  return (
    <section className="group which-day" data-part="day" tabIndex={-1} aria-label={t("Day")}>
      <div className="part-head">
        <GroupTitle title={t("Day")} />
        <OptionsMenu label={t("Options for the date")} groups={[options]} />
      </div>
      {weeks.length > 1 ? (
        <Segments
          label={t("Weeks after the last visit")}
          options={weeks.map((one) => ({ id: String(one), title: weeksTitle(one) }))}
          chosen={String(model.weeks)}
          onChoose={(id) => {
            const choice = weeks.find((one) => String(one) === id);
            if (choice) void model.chooseWeeks(choice);
          }}
        />
      ) : null}
      {gone.map((text) => (
        <p className="group-note" key={text}>
          {text}
        </p>
      ))}
      {model.startsAgain ? <SinceLast model={model} entries={waiting} /> : null}
      {model.daysFailure ? (
        <InPlaceOfDates pets={waiting.length}>
          <Unread notice={readTrouble(model.daysFailure)} onRetry={() => void model.tryDaysAgain()} />
        </InPlaceOfDates>
      ) : lacksServices ? (
        <InPlaceOfDates pets={waiting.length}>
          <div className="stale no-dates">
            <p className="quiet" role="status">
              {t("Choose the services to see the dates.")}
            </p>
          </div>
        </InPlaceOfDates>
      ) : !suitable ? (
        <HeldDates pets={waiting.length} />
      ) : suitable.days.length === 0 ? (
        <InPlaceOfDates pets={waiting.length}>
          <div className={`stale no-dates${isLooking ? " reading" : ""}`} inert={isLooking}>
            <p className="quiet" role="status">
              {noDates(model)}
            </p>
            {asksForOthers ? <LinkButton onClick={() => void model.chooseAnyGroomer(true)}>{t("Any groomer")}</LinkButton> : null}
          </div>
        </InPlaceOfDates>
      ) : (
        // Dates of the weeks before cannot be chosen any more while the new ones are looked for.
        <div className={isLooking ? "reading" : undefined} aria-busy={isLooking} inert={isLooking}>
          <PickGroup
            label={t("The next dates with room")}
            hidesLabel
            options={suitable.days.map((day) => ({
              id: day.serviceDate,
              title: dayTitle(day.serviceDate),
              lines: waiting.flatMap(({ pet }) => {
                const place = model.placeOn(day, pet.id);
                if (!place) return [];
                return waiting.length > 1 ? t("%@: %@", pet.name, placeText(place, zone)) : placeText(place, zone);
              }),
            }))}
            chosen={chosenDate}
            onChoose={(date) => void model.chooseDate(date)}
          />
        </div>
      )}
    </section>
  );
}

/** Words where the dates would be. They take the room of three dates, so the services under them stay where they are. */
function InPlaceOfDates({ pets, children }: { pets: number; children: ReactNode }) {
  return (
    <div className="in-place">
      <HeldDates pets={pets} isRoom />
      {children}
    </div>
  );
}

/** The day while the last visit is read, as tall as what comes. */
function HeldDay({ pets }: { pets: number }) {
  return (
    <section className="group which-day" aria-label={t("Day")}>
      <div className="part-head">
        <GroupTitle title={t("Day")} />
      </div>
      <div className="held-weeks" />
      <HeldDates pets={pets} />
    </section>
  );
}

/** Gray rows as tall as the dates on their way. */
function HeldDates({ pets, isRoom = false }: { pets: number; isRoom?: boolean }) {
  return (
    <div className="card held" {...(isRoom ? { "aria-hidden": true } : { role: "status", "aria-label": t("Looking for dates with room") })}>
      {[0, 1, 2].map((row) => (
        <div className="pick" key={row} aria-hidden="true">
          <span className="pick-text">
            <i className="bar" />
            {Array.from({ length: pets }, (_, line) => (
              <span className="quiet pick-line" key={line}>
                {"\u00a0"}
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function WhichDay({ model }: { model: BookingModel }) {
  const day = model.day ?? model.today;
  return (
    <section className="group which-day" data-part="day" tabIndex={-1} aria-label={t("Day")}>
      <GroupTitle title={t("Day")} />
      {model.startsAgain ? <SinceLast model={model} entries={model.pets.filter((entry) => !entry.saved)} /> : null}
      <Days
        days={weekOf(day)}
        day={day}
        today={model.today}
        isClosed={(one) => model.isClosed(one)}
        notBefore={model.today}
        onChoose={(one) => void model.chooseDay(one)}
        onMove={(by) => {
          const other = addDays(day, 7 * by);
          void model.chooseDay(other < model.today ? model.today : other);
        }}
        previous={t("Previous week")}
        next={t("Next week")}
      />
      {model.isReturning ? <LinkButton onClick={() => void model.showDates()}>{t("Show the suggested dates")}</LinkButton> : null}
    </section>
  );
}

function WhichTime({ model, entry, zone }: { model: BookingModel; entry: PetBooking; zone: string }) {
  const { pet, open } = entry;
  const closed = model.day ? model.isClosed(model.day) : false;
  const first = model.firstGroomer(entry);
  return (
    <section className="group which-time" data-times={pet.id} tabIndex={-1} aria-label={about(model, t("Drop-off"), t("Drop-off for %@", pet.name))}>
      <GroupTitle title={about(model, t("Drop-off"), t("Drop-off for %@", pet.name))} />
      {entry.readFailure ? (
        <Unread notice={readTrouble(entry.readFailure)} onRetry={() => void model.readTimes(pet.id)} />
      ) : (
        <Times
          open={open}
          zone={zone}
          usualId={first?.id}
          usualNote={first?.isUsual === false ? t("Last time") : t("Usual groomer")}
          choice={entry.choice}
          isReading={entry.isReading}
          onChoose={(choice) => model.chooseTime(pet.id, choice)}
          empty={closed ? t("The salon is closed that day. Choose another day.") : t("No groomer has an open time this day. Choose another day.")}
        />
      )}
    </section>
  );
}

/** For a pet that is already here: who can take it now or, when nobody can, the next times today. */
function WhoIsFree({ model, entry, zone }: { model: BookingModel; entry: PetBooking; zone: string }) {
  const { pet, open } = entry;
  const free = open ? model.hereNow(open) : [];
  const later = open && free.length === 0 ? model.laterToday(open) : [];
  const idOf = ({ groomer, dropOff }: TimeChoice) => `${groomer.id}/${startOf(dropOff).getTime()}`;
  return (
    <section className="group which-time" data-times={pet.id} tabIndex={-1} aria-label={about(model, t("Groomer"), t("Groomer for %@", pet.name))}>
      <GroupTitle title={about(model, t("Groomer"), t("Groomer for %@", pet.name))} />
      {entry.readFailure ? (
        <Unread notice={readTrouble(entry.readFailure)} onRetry={() => void model.readTimes(pet.id)} />
      ) : !open ? (
        <div className="card wait-card">
          <WorkingLine>{t("Looking for a groomer with a place")}</WorkingLine>
        </div>
      ) : model.isClosed(model.today) || (free.length === 0 && later.length === 0) ? (
        <p className="card card-line">{model.isClosed(model.today) ? t("The salon is closed today.") : t("No one has an open time left today.")}</p>
      ) : free.length > 0 ? (
        <div className={entry.isReading ? "reading" : undefined}>
          <PickGroup
            label={t("Who has a place now")}
            hidesLabel
            options={free.map((choice) => ({ id: choice.groomer.id, title: choice.groomer.name, value: choice.dropOff.kind === "window" ? timeOf(choice.dropOff, zone) : undefined }))}
            chosen={entry.choice?.groomer.id}
            onChoose={(id) => {
              const choice = free.find((one) => one.groomer.id === id);
              if (choice) model.chooseTime(pet.id, choice);
            }}
          />
        </div>
      ) : (
        <div className={entry.isReading ? "reading" : undefined}>
          <PickGroup
            label={t("The next open times today")}
            hidesLabel
            line={t("No one is free right now")}
            options={later.map((choice) => ({ id: idOf(choice), title: timeOf(choice.dropOff, zone), value: choice.groomer.name }))}
            chosen={entry.choice && idOf(entry.choice)}
            onChoose={(id) => {
              const choice = later.find((one) => idOf(one) === id);
              if (choice) model.chooseTime(pet.id, choice);
            }}
          />
        </div>
      )}
    </section>
  );
}

const depositStep = 500;
const aboutDeposit = (): ScreenInfo["items"][number] => ({ head: t("Deposit"), text: t("This client missed too many visits, so the salon asks for a deposit. An owner can book without one.") });
const aboutEstimate = (): ScreenInfo["items"][number] => ({ head: t("Estimate"), text: t("The client agrees to the exact price before grooming starts.") });
const aboutDates = (lastDay: string): ScreenInfo["items"][number] => ({
  head: t("Dates"),
  text: t("The weeks count from the last visit, %@. Every date here has room for these services. The place is taken once you book.", dayText(lastDay)),
});

function Deposit({ model }: { model: BookingModel }) {
  return (
    <section className="group enter" data-times="deposit" tabIndex={-1}>
      <GroupTitle title={t("Deposit")} />
      <div className="card">
        <AmountStepper
          title={model.pets.length > 1 ? t("For each pet") : (model.pets[0]?.pet.name ?? "")}
          value={money(model.depositCents)}
          canLower={model.depositCents > 0}
          canRaise
          onLower={() => model.setDeposit(model.depositCents - depositStep)}
          onRaise={() => model.setDeposit(model.depositCents + depositStep)}
        />
      </div>
    </section>
  );
}

// ── Saved ───────────────────────────────────────────────────────────────────

/**
 * Everything the server saved. One pet has each fact on a row of its own. Of
 * several, each has a few lines in one card, so all of them are in sight at once.
 */
function Confirmed({ model, zone }: { model: BookingModel; zone: string }) {
  const saved = model.pets.flatMap((entry) => (entry.saved ? [{ ...entry, visit: entry.saved.visit }] : []));
  // The title says it for all of them, unless only some stayed.
  const someStayed = new Set(saved.map((entry) => entry.isHere === true)).size > 1;
  const deposit = model.needsDeposit && model.depositCents > 0 ? money(model.depositCents) : undefined;
  const savedBefore = t("The first try had been saved, so this is the time it has.");
  const services = (visit: DayVisit) => visit.services.map((name) => nameIn(name, currentLanguage())).join(", ");
  const [only] = saved;
  if (saved.length === 1 && only) {
    const { pet, visit, wasSavedBefore } = only;
    return (
      <div className="booked-pets" role="status">
        <section className="group">
          <h3>{pet.name}</h3>
          <dl className="card">
            <Fact label={t("Day")} value={dateLine(visit.dropOffFrom, zone)} />
            <Fact label={t("Drop-off")} value={dropOffTime(visit.dropOffFrom, visit.dropOffTo, zone)} />
            <Fact label={t("Groomer")} value={visit.groomer?.name ?? t("No groomer")} />
            <Fact label={t("Services")} value={services(visit)} />
            <Fact label={t("Estimate")} value={price(visit.quotedFromCents, visit.quotedToCents)} />
            {deposit ? <Fact label={t("Deposit to collect")} value={deposit} /> : null}
          </dl>
          {wasSavedBefore ? <p className="group-note">{savedBefore}</p> : null}
        </section>
      </div>
    );
  }
  return (
    <div className="booked-pets" role="status">
      <ul className="card">
        {saved.map(({ pet, visit, wasSavedBefore }) => (
          <li className="booked-pet" key={pet.id}>
            <h3>{pet.name}</h3>
            <p>{whenAndWho(visit, zone)}</p>
            {someStayed && visit.status !== "scheduled" ? <p className="quiet">{t("Checked in at %@", time(visit.statusSince, zone))}</p> : null}
            <p className="quiet">{services(visit)}</p>
            <p className="quiet">{t("Estimate: %@", price(visit.quotedFromCents, visit.quotedToCents))}</p>
            {deposit ? <p className="quiet">{t("Deposit to collect: %@", deposit)}</p> : null}
            {wasSavedBefore ? <p className="quiet">{savedBefore}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
