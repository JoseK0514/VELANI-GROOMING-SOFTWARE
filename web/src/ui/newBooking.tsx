"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Membership } from "@/core/account";
import { BookingModel, type BookingPurpose, type PetBooking, type TimeChoice } from "@/core/bookingModel";
import { dropOffTime, duration, petTrouble, readTrouble, sendingLine, sendTitle, timeOf, unread, whenAndWho } from "@/core/bookingWords";
import { addDays, weekOf } from "@/core/bookingDates";
import { type Household, type HouseholdPet, startOf } from "@/core/booking";
import type { ClientRow, PetRow } from "@/core/clients";
import { dateLine, money, phone, price, time } from "@/core/dayWords";
import type { DayVisit } from "@/core/salon";
import { nameIn } from "@/core/salon";
import type { Session } from "@/core/session";
import { currentLanguage, t } from "@/core/words";
import { Days, HeldChoices, MissingSetup, Times, Unread, useSteadyEnd } from "./bookingParts";
import { NewClientForm, NewPetForm } from "./clientsForms";
import { Arrow } from "./icons";
import type { ScreenInfo } from "./info";
import { Owes } from "./owes";
import { AmountStepper, CheckRow, Fact, GroupTitle, LinkButton, PickGroup, Sheet, useModel, WorkingLine } from "./parts";
import { pathOf } from "./router";

export interface NewBookingProps {
  session: Session;
  salon: Membership;
  /** "walkIn" books for this minute and checks the pet in. */
  purpose?: BookingPurpose;
  /** The household to book for. Left out, the person looks it up. */
  customerId?: string;
  petId?: string;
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
  const refused = asksDeposit ? "deposit" : waiting.find((entry) => entry.trouble && !entry.choice)?.pet.id;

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
  useEffect(() => {
    if (!refused || model.working) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    body.current?.querySelector(`[data-times="${refused}"]`)?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  }, [refused, model.working]);

  // The days take the place of the groomers, so reading goes on there.
  const cameForNow = useRef(walkIn);
  useEffect(() => {
    if (walkIn || !cameForNow.current) return;
    cameForNow.current = false;
    const days = body.current?.querySelector<HTMLElement>('[data-part="day"]');
    days?.focus({ preventScroll: true });
    days?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [walkIn]);

  const { needsAnotherDay } = model;
  const send = () => (model.isDone ? close() : needsAnotherDay ? void model.chooseAnotherDay() : void model.send());
  // The same booking can go again after a failure. After a refusal it is a new one.
  const retry = trouble !== undefined && model.pets.every((entry) => entry.trouble?.kind !== "booking");
  const next = needsAnotherDay ? t("Choose another day") : retry ? t("Try again") : sendTitle(model);
  const arrived = booked.filter((visit) => visit.status !== "scheduled");
  const done = arrived.length > 0 && arrived.length === booked.length ? t("Booked and checked in") : booked.length > 1 ? t("Appointments booked") : t("Appointment booked");
  const title = model.isDone ? done : walkIn && !model.isForLater ? t("Book and check in") : t("New appointment");
  const customerId = model.household?.id ?? "";
  const ready = model.household !== undefined && !model.failure && model.gaps.length === 0;

  return (
    <>
      <Sheet
        title={title}
        action={model.isDone ? t("Close") : ready ? next : ""}
        canAct={model.isDone || needsAnotherDay || model.canSend}
        working={sendingLine(model)}
        notice={trouble}
        onAct={send}
        onClose={close}
        closeTitle={model.isDone ? null : booked.length > 0 ? t("Close") : t("Cancel")}
        info={model.needsDeposit && !model.isDone ? aboutDeposit() : undefined}
      >
        <div className="booking" ref={body} inert={model.working !== undefined}>
          {model.isDone ? (
            <Confirmed model={model} zone={zone} />
          ) : model.failure ? (
            model.failure.kind === "notFound" ? (
              <p className="group-note">{t("This salon has no location in use. Ask its owner to add one.")}</p>
            ) : (
              <Unread notice={unread(model.failure)} onRetry={() => void model.load()} />
            )
          ) : model.gaps.length > 0 ? (
            <MissingSetup gaps={model.gaps} isOwner={salon.roles.owner} />
          ) : !model.household ? (
            <Finder model={model} onAdd={() => setAdding("client")} />
          ) : (
            <>
              {booked.length > 0 ? <Already model={model} zone={zone} /> : null}
              <Who model={model} onAdd={model.canLeaveHousehold ? () => setAdding("pet") : undefined} />
              <Owes visits={model.household.unpaid} pathOf={(visitId) => pathOf({ place: "clients", rest: [customerId, "visits", visitId] })} />
              {waiting.map((entry) => (
                <Services key={entry.pet.id} model={model} entry={entry} language={language} />
              ))}
              {waiting.length > 0 && !walkIn ? <WhichDay model={model} /> : null}
              {waiting.map((entry) =>
                entry.services.length === 0 ? null : walkIn ? (
                  <WhoIsFree key={entry.pet.id} model={model} entry={entry} zone={zone} />
                ) : (
                  <WhichTime key={entry.pet.id} model={model} entry={entry} zone={zone} />
                ),
              )}
              {model.needsDeposit && waiting.length > 0 ? <Deposit model={model} /> : null}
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

function Who({ model, onAdd }: { model: BookingModel; onAdd?: () => void }) {
  const { household } = model;
  if (!household) return null;
  const several = model.bookable.length > 1;
  const places = model.rules?.locations ?? [];
  return (
    <section className="group enter">
      <div className="booking-client">
        <span className="row-main">
          <strong>{household.name}</strong>
          {model.bookable.length === 1 ? <span className="quiet">{model.bookable[0]?.name}</span> : null}
          {household.phone ? <span className="quiet numbers">{phone(household.phone)}</span> : null}
        </span>
        {model.canLeaveHousehold ? <LinkButton onClick={() => model.leaveHousehold()}>{t("Change client")}</LinkButton> : null}
      </div>
      {places.length > 1 && model.location ? (
        <select className="location" aria-label={t("Location")} value={model.location.id} disabled={!model.canLeaveHousehold} onChange={(event) => void model.chooseLocation(event.target.value)}>
          {places.map((place) => (
            <option key={place.id} value={place.id}>
              {place.name}
            </option>
          ))}
        </select>
      ) : null}
      {model.bookable.length === 0 ? <p className="group-note">{t("This client has no pet that can be booked.")}</p> : null}
      {several ? (
        <div className="group which-pets">
          <h3 className="field-label group-note">{t("Which pets")}</h3>
          <div className="card" role="group" aria-label={t("Which pets")}>
            {model.bookable
              .filter((pet) => !model.entry(pet.id)?.saved)
              .map((pet) => (
                <CheckRow key={pet.id} title={pet.name} checked={model.entry(pet.id) !== undefined} onToggle={() => void model.toggle(pet)} />
              ))}
          </div>
        </div>
      ) : null}
      {onAdd ? <LinkButton onClick={onAdd}>{t("New pet")}</LinkButton> : null}
    </section>
  );
}

/** The pets of this booking the server already saved, while another one still needs something. */
function Already({ model, zone }: { model: BookingModel; zone: string }) {
  return (
    <section className="group enter">
      <GroupTitle title={t("Already booked")} />
      <ul className="card">
        {model.pets.flatMap(({ pet, saved, wasSavedBefore }) =>
          saved ? (
            <li className="booked-row" key={pet.id}>
              <span className="row-main">
                <strong>{pet.name}</strong>
                <span className="quiet">{whenAndWho(saved.visit, zone)}</span>
                {wasSavedBefore ? <span className="quiet">{t("The first try had been saved, so this is the time it has.")}</span> : null}
              </span>
            </li>
          ) : (
            []
          ),
        )}
      </ul>
    </section>
  );
}

// ── What each pet comes for, and when ───────────────────────────────────────

const about = (model: BookingModel, one: string, named: string): string => (model.pets.length > 1 ? named : one);

function Services({ model, entry, language }: { model: BookingModel; entry: PetBooking; language: "en" | "es" }) {
  const { pet } = entry;
  const title = about(model, t("Services"), t("Services for %@", pet.name));
  const offers = model.servicesFor(pet.id);
  return (
    <section className="group enter">
      <GroupTitle title={title} />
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
          {offers.map(({ service, price: range }) => (
            <CheckRow
              key={service.id}
              title={nameIn(service.name, language)}
              value={price(range.fromCents, range.toCents)}
              checked={entry.services.includes(service.id)}
              onToggle={() => void model.toggleService(pet.id, service.id)}
            />
          ))}
          {entry.services.length > 0 && !entry.readFailure ? <Total entry={entry} /> : null}
        </div>
      )}
    </section>
  );
}

/** What the chosen services come to, and how long they take. It keeps its place while the server works it out. */
function Total({ entry: { open, isReading } }: { entry: PetBooking }) {
  return (
    <div className={`total quote${isReading ? " reading" : ""}`} aria-live="polite" aria-busy={isReading}>
      <span>{t("Total")}</span>
      <span className="total-side">
        {open ? price(open.price.fromCents, open.price.toCents) : "\u00a0"}
        <span className="quiet">{open ? duration(open.minutes) : "\u00a0"}</span>
      </span>
    </div>
  );
}

function WhichDay({ model }: { model: BookingModel }) {
  const day = model.day ?? model.today;
  return (
    <section className="group which-day" data-part="day" tabIndex={-1} aria-label={t("Day")}>
      <GroupTitle title={t("Day")} />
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
    </section>
  );
}

function WhichTime({ model, entry, zone }: { model: BookingModel; entry: PetBooking; zone: string }) {
  const { pet, open } = entry;
  const closed = model.day ? model.isClosed(model.day) : false;
  return (
    <section className="group" data-times={pet.id}>
      <GroupTitle title={about(model, t("Drop-off"), t("Drop-off for %@", pet.name))} />
      {entry.readFailure ? (
        <Unread notice={readTrouble(entry.readFailure)} onRetry={() => void model.readTimes(pet.id)} />
      ) : (
        <Times
          open={open}
          zone={zone}
          usualId={entry.file?.usualGroomerId}
          usualNote={t("Usual groomer")}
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
    <section className="group" data-times={pet.id}>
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
const aboutDeposit = (): ScreenInfo => ({
  title: t("About the deposit"),
  items: [{ text: t("This client missed too many visits, so the salon asks for a deposit. An owner can book without one.") }],
});

function Deposit({ model }: { model: BookingModel }) {
  return (
    <section className="group enter" data-times="deposit">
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

/** Everything the server saved, one card for each pet. */
function Confirmed({ model, zone }: { model: BookingModel; zone: string }) {
  const saved = model.pets.flatMap((entry) => (entry.saved ? [{ ...entry, saved: entry.saved }] : []));
  // The title says it for all of them, unless only some stayed.
  const someStayed = new Set(saved.map((entry) => entry.isHere === true)).size > 1;
  return (
    <div className="booked-pets" role="status">
      {saved.map(({ pet, saved: detail, wasSavedBefore }) => (
        <section className="group" key={pet.id}>
          <h3>{pet.name}</h3>
          <dl className="card">
            {someStayed && detail.visit.status !== "scheduled" ? <Fact label={t("Checked in")} value={time(detail.visit.statusSince, zone)} /> : null}
            <Fact label={t("Day")} value={dateLine(detail.visit.dropOffFrom, zone)} />
            <Fact label={t("Drop-off")} value={dropOffTime(detail.visit.dropOffFrom, detail.visit.dropOffTo, zone)} />
            <Fact label={t("Groomer")} value={detail.visit.groomer?.name ?? t("No groomer")} />
            <Fact label={t("Services")} value={detail.visit.services.map((name) => nameIn(name, currentLanguage())).join(", ")} />
            <Fact label={t("Estimate")} value={price(detail.visit.quotedFromCents, detail.visit.quotedToCents)} />
            {model.needsDeposit && model.depositCents > 0 ? <Fact label={t("Deposit to collect")} value={money(model.depositCents)} /> : null}
          </dl>
          {wasSavedBefore ? <p className="group-note">{t("The first try had been saved, so this is the time it has.")}</p> : null}
        </section>
      ))}
    </div>
  );
}
