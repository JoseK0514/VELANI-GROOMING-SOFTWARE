"use client";

import { useEffect, useId, useRef, useState } from "react";
import { newId } from "@/core/http";
import { nameIn } from "@/core/salon";
import { agreementKinds, type DropOffWindow, type SetupLocation, type TeamMember } from "@/core/setup";
import * as drafts from "@/core/setupDrafts";
import type { SetupModel } from "@/core/setupModel";
import * as setupWords from "@/core/setupWords";
import { currentLanguage, t } from "@/core/words";
import { MinusIcon } from "./icons";
import { Card, CheckRow, Field, PickGroup, PrimaryButton, useDialog } from "./parts";
import { Noted, Rooms, showMissing } from "./rooms";
import * as info from "./setupInfo";
import { LineField, LocationPicker, LongField, NamesCard, type SecondSave, SetupSheet, SwitchRow, TimeSpan, WeekEditor } from "./setupParts";

/** The form that is open over a setup page. */
export type SetupSheetName =
  | { kind: "opening" | "hours" | "arrival" | "invite" }
  | { kind: "service"; id?: string; idea?: drafts.ServiceIdea; /** For a picture: after a try that was missing something, or with the (i) open. */ showing?: "missing" | "info" }
  | { kind: "charge"; id?: string; idea?: number }
  | { kind: "agreement"; id?: string }
  | { kind: "groomer" | "roles" | "shifts" | "performs" | "pay" | "timeOff"; memberId: string };

export interface SheetProps {
  model: SetupModel;
  location: SetupLocation;
  onLocation: (id: string) => void;
  onClose: () => void;
}

/** Draws the form that is open. */
export function OpenSheet({ sheet, ...props }: SheetProps & { sheet: SetupSheetName }) {
  const member = "memberId" in sheet ? props.model.book?.members.find((one) => one.id === sheet.memberId) : undefined;
  // Checked as the form opens. A form that is open keeps what was typed, and saving it says what changed.
  const [isGone] = useState(() => !props.model.has(sheet));
  if (isGone) return <Gone onClose={props.onClose} />;
  switch (sheet.kind) {
    case "opening":
      return <OpeningSheet {...props} />;
    case "hours":
      return <HoursSheet {...props} />;
    case "arrival":
      return <ArrivalSheet {...props} />;
    case "service":
      return <ServiceSheet {...props} id={sheet.id} idea={sheet.idea} showing={sheet.showing} />;
    case "charge":
      return <ChargeSheet {...props} id={sheet.id} idea={sheet.idea} />;
    case "agreement":
      return <AgreementSheet {...props} id={sheet.id} />;
    case "invite":
      return <InviteSheet {...props} />;
    default:
      if (!member) return null;
  }
  switch (sheet.kind) {
    case "groomer":
      return <GroomerSheet {...props} member={member} />;
    case "roles":
      return <RolesSheet {...props} member={member} />;
    case "shifts":
      return <ShiftsSheet {...props} member={member} />;
    case "performs":
      return <PerformsSheet {...props} member={member} />;
    case "pay":
      return <PaySheet {...props} member={member} />;
    case "timeOff":
      return <TimeOffSheet {...props} member={member} />;
  }
}


/** Someone else took it away between the last reading and the press. */
function Gone({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useDialog(dialog);
  return (
    <dialog ref={dialog} className="ask" aria-labelledby={heading} onCancel={(event) => (event.preventDefault(), onClose())}>
      <h2 id={heading}>{t("Already changed")}</h2>
      <p>{t("Someone else changed this first. This screen shows what the salon has now.")}</p>
      <div className="stack">
        <PrimaryButton onClick={onClose}>{t("Close")}</PrimaryButton>
      </div>
    </dialog>
  );
}

// ── Hours and arrivals ──────────────────────────────────────────────────────

function OpeningSheet({ model, location, onClose }: SheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.openingDraft(book, location, newId));
  const { hours, arrival } = draft;
  const [tried, setTried] = useState(false);
  return (
    <SetupSheet
      model={model}
      title={t("When are you open?")}
      info={info.arrivalInfo()}
      action={t("Save hours")}
      isReady={drafts.weekIsReady(hours.week) && drafts.arrivalIsReady(arrival, drafts.hoursOf(hours.week))}
      onMissing={() => setTried(true)}
      plan={drafts.openingPlan(draft, book)}
      work="hours"
      onClose={onClose}
    >
      <Noted note={tried && !hours.week.some((day) => day.isOn) ? t("Choose at least one day.") : undefined}>
        <WeekEditor week={hours.week} off={t("Closed")} tried={tried} onChange={(week) => setDraft(drafts.openingWithWeek(draft, week, newId))} />
      </Noted>
      <ArrivalFields draft={arrival} hours={drafts.hoursOf(hours.week)} tried={tried} onChange={(next) => setDraft({ ...draft, arrival: next })} />
    </SetupSheet>
  );
}

function HoursSheet({ model, location, onClose }: SheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.hoursDraft(book, location, newId));
  const [tried, setTried] = useState(false);
  const hours = drafts.hoursOf(draft.week);
  const lost = book.salon.offersWindows && drafts.weekIsReady(draft.week) ? location.windows.filter((window) => !drafts.isOffered(window, hours)) : [];
  const isShut = !draft.week.some((day) => day.isOn);
  return (
    <SetupSheet
      model={model}
      title={t("Opening hours")}
      info={info.hoursInfo()}
      action={t("Save hours")}
      isReady={drafts.weekIsReady(draft.week)}
      onMissing={() => setTried(true)}
      plan={drafts.hoursPlan(draft, book)}
      work="hours"
      onClose={onClose}
    >
      <Noted
        tone={isShut ? "bad" : "warning"}
        note={
          isShut
            ? tried
              ? t("Choose at least one day.")
              : undefined
            : lost.length > 0
              ? t("Not offered with these hours: %@.", setupWords.namesText(lost.map((window) => setupWords.timesText(window.opensAt, window.closesAt))))
              : undefined
        }
      >
        <WeekEditor week={draft.week} off={t("Closed")} tried={tried} onChange={(week) => setDraft({ ...draft, week })} />
      </Noted>
      {draft.followers.length > 0 ? (
        <Card>
          <SwitchRow
            title={t("Change the shifts of %@ too", setupWords.namesText(draft.followers.map((one) => one.name)))}
            isOn={draft.movesShifts}
            onToggle={() => setDraft({ ...draft, movesShifts: !draft.movesShifts })}
          />
        </Card>
      ) : null}
    </SetupSheet>
  );
}

function ArrivalSheet({ model, location, onClose }: SheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.arrivalDraft(book, location, newId));
  const [tried, setTried] = useState(false);
  return (
    <SetupSheet
      model={model}
      title={t("How clients arrive")}
      info={info.arrivalInfo()}
      action={t("Save")}
      isReady={drafts.arrivalIsReady(draft, location.hours)}
      onMissing={() => setTried(true)}
      plan={drafts.arrivalPlan(draft, book)}
      work="arrival"
      onClose={onClose}
    >
      <div className="titled-above">
        <ArrivalFields draft={draft} hours={location.hours} tried={tried} onChange={setDraft} />
      </div>
    </SetupSheet>
  );
}

function ArrivalFields({ draft, hours, tried, onChange }: { draft: drafts.ArrivalDraft; hours: SetupLocation["hours"]; tried: boolean; onChange: (draft: drafts.ArrivalDraft) => void }) {
  return (
    <>
      <PickGroup
        label={t("How clients arrive")}
        chosen={draft.way}
        onChoose={(way) => onChange({ ...draft, way })}
        options={[
          { id: "windows", title: t("Drop-off windows") },
          { id: "exact", title: t("Exact times") },
          { id: "both", title: t("Both") },
        ]}
      />
      <Rooms>
        {draft.way !== "exact" ? (
          <div className="group" key="windows">
            <h3 className="field-label group-note">{draft.isSuggestion ? t("Suggested windows") : t("Windows")}</h3>
            <Noted note={tried && draft.windows.length === 0 ? t("Add at least one window.") : undefined}>
              <ul className="card">
                <Rooms as="li">
                  {draft.windows.map((window, index) => (
                    <Noted key={window.id} {...windowNote(window, hours, tried)}>
                      <div className="window-row">
                        <TimeSpan
                          name={t("Window %lld", index + 1)}
                          from={window.opensAt}
                          to={window.closesAt}
                          onChange={(set) =>
                            onChange(
                              drafts.setWindows(
                                draft,
                                draft.windows.map((one) => (one.id === window.id ? { ...one, opensAt: set.from ?? one.opensAt, closesAt: set.to ?? one.closesAt } : one)),
                              ),
                            )
                          }
                        />
                        <button
                          type="button"
                          className="round"
                          aria-label={t("Remove window %lld", index + 1)}
                          onClick={() =>
                            onChange(
                              drafts.setWindows(
                                draft,
                                draft.windows.filter((one) => one.id !== window.id),
                              ),
                            )
                          }
                        >
                          <MinusIcon />
                        </button>
                      </div>
                    </Noted>
                  ))}
                </Rooms>
                <li>
                  <button type="button" className="pick add" onClick={() => onChange(drafts.addWindow(draft, newId))}>
                    {t("Add a window")}
                  </button>
                </li>
              </ul>
            </Noted>
          </div>
        ) : null}
      </Rooms>
    </>
  );
}

/** What is wrong with a window, or the days it is offered when that is not all of them. */
function windowNote(window: DropOffWindow, hours: SetupLocation["hours"], tried: boolean): { note: string | undefined; tone: "bad" | "quiet" } {
  if (window.closesAt <= window.opensAt) return { note: tried ? t("The end must come after the start.") : undefined, tone: "bad" };
  // A week that is still being written has no hours to compare with.
  const note = hours.length > 0 ? setupWords.windowNote(window, hours) : undefined;
  return { note, tone: drafts.isOffered(window, hours) ? "quiet" : "bad" };
}

// ── Services and extra charges ──────────────────────────────────────────────

function ServiceSheet({ model, onClose, id, idea, showing }: SheetProps & { id?: string; idea?: drafts.ServiceIdea; showing?: "missing" | "info" }) {
  const book = model.book!;
  const [service] = useState(() => book.services.find((one) => one.id === id));
  const [draft, setDraft] = useState(() => (service ? drafts.serviceDraft(service, book) : drafts.newServiceDraft(book, idea, newId)));
  const [tried, setTried] = useState(showing === "missing");
  useEffect(() => {
    if (showing === "missing") showMissing();
  }, [showing]);
  const gap = drafts.serviceGap(draft);
  const groomers = drafts.groomersOf(book);
  const name = nameIn({ en: draft.nameEn.trim(), es: draft.nameEs.trim() }, currentLanguage());
  const second: SecondSave | undefined = service && {
    title: service.isRetired ? t("Offer it again") : t("Stop offering it"),
    isDestructive: !service.isRetired,
    save: () => {
      const now = model.book?.services.find((one) => one.id === service.id) ?? service;
      return model.save([{ kind: "service", service: { ...now, isRetired: !service.isRetired } }], service.isRetired ? "serviceBack" : "serviceRetired", nameIn(service.name, currentLanguage()));
    },
  };
  const setPrice = (size: string, set: Partial<drafts.PriceLine>) =>
    setDraft({ ...draft, prices: draft.prices.map((line) => (line.size === size ? { ...line, ...set } : line)) });
  return (
    <SetupSheet
      model={model}
      title={service ? nameIn(service.name, currentLanguage()) : idea ? nameIn(idea.name, currentLanguage()) : t("New service")}
      info={info.serviceInfo(service === undefined)}
      infoIsOpen={showing === "info"}
      action={service ? t("Save") : t("Add service")}
      isReady={gap === undefined}
      onMissing={() => setTried(true)}
      plan={drafts.servicePlan(draft, book)}
      work="service"
      about={name}
      second={second}
      onClose={onClose}
    >
      <NamesCard en={draft.nameEn} es={draft.nameEs} tried={tried} onChange={(set) => setDraft({ ...draft, ...set })} />
      <div className="group">
        <h3 className="field-label group-note">{t("Price for each size")}</h3>
        <Noted note={tried && draft.prices.every((line) => line.from.trim() === "" && line.to.trim() === "") ? setupWords.serviceGapText("price") : undefined}>
          <ul className="card">
            {draft.prices.map((line) => {
              const fault = drafts.priceFault(line);
              const size = setupWords.sizeName(line.size);
              return (
                <li key={line.size}>
                  <Noted note={!tried || !fault ? undefined : fault === "endsLower" ? t("The second price must be the higher one.") : t("Write an amount, such as 45 or 45.50.")}>
                    <div className="price-line">
                      <span className="price-size">{size}</span>
                      <span className="price-fields">
                        <Money label={t("%@, from", size)} value={line.from} onChange={(from) => setPrice(line.size, { from })} placeholder={t("From")} />
                        <span className="quiet" aria-hidden="true">–</span>
                        <Money label={t("%@, up to", size)} value={line.to} onChange={(to) => setPrice(line.size, { to })} placeholder={t("Up to")} />
                      </span>
                    </div>
                  </Noted>
                </li>
              );
            })}
          </ul>
        </Noted>
      </div>
      <div className="group">
        <h3 className="field-label group-note">{draft.minutesAreAStart ? t("Suggested time") : t("Time")}</h3>
        <Noted note={tried && drafts.minutesAreMissing(draft) ? setupWords.serviceGapText("minutes") : undefined}>
          <Card>
            <LineField label={t("Bath")} unit={t("min")} value={draft.bath} onChange={(bath) => setDraft({ ...draft, bath, minutesAreAStart: false })} />
            <LineField label={t("Grooming")} unit={t("min")} value={draft.finish} onChange={(finish) => setDraft({ ...draft, finish, minutesAreAStart: false })} />
          </Card>
        </Noted>
      </div>
      <PickGroup
        label={t("Kind")}
        chosen={draft.kind}
        onChoose={(kind) => setDraft({ ...draft, kind })}
        options={[
          { id: "main", title: t("Main service") },
          { id: "add_on", title: t("Add-on to another service") },
        ]}
      />
      {groomers.length > 0 ? (
        <div className="group">
          <h3 className="field-label group-note">{t("Who does it")}</h3>
          <Card>
            {groomers.map((member) => (
              <CheckRow
                key={member.id}
                title={member.name}
                checked={draft.doers.includes(member.id)}
                onToggle={() => setDraft({ ...draft, doers: toggled(draft.doers, member.id) })}
              />
            ))}
          </Card>
        </div>
      ) : null}
    </SetupSheet>
  );
}

const toggled = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((one) => one !== id) : [...list, id]);

function Money({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (text: string) => void; placeholder?: string }) {
  return (
    <span className="money">
      <span aria-hidden="true">$</span>
      <input type="text" inputMode="decimal" autoComplete="off" aria-label={label} value={value} placeholder={placeholder} maxLength={10} onChange={(event) => onChange(event.target.value)} />
    </span>
  );
}

function ChargeSheet({ model, onClose, id, idea }: SheetProps & { id?: string; idea?: number }) {
  const book = model.book!;
  const [charge] = useState(() => book.charges.find((one) => one.id === id));
  const [draft, setDraft] = useState(() =>
    charge ? drafts.chargeDraft(charge) : drafts.newChargeDraft(idea === undefined ? undefined : drafts.chargeIdeas[idea], newId),
  );
  const [tried, setTried] = useState(false);
  const name = nameIn({ en: draft.nameEn.trim(), es: draft.nameEs.trim() }, currentLanguage());
  const second: SecondSave | undefined = charge && {
    title: charge.isRetired ? t("Offer it again") : t("Stop offering it"),
    isDestructive: !charge.isRetired,
    save: () => {
      const now = model.book?.charges.find((one) => one.id === charge.id) ?? charge;
      return model.save([{ kind: "charge", charge: { ...now, isRetired: !charge.isRetired } }], charge.isRetired ? "chargeBack" : "chargeRetired", nameIn(charge.name, currentLanguage()));
    },
  };
  return (
    <SetupSheet
      model={model}
      title={charge ? nameIn(charge.name, currentLanguage()) : name || t("New extra charge")}
      info={info.chargeInfo(charge === undefined)}
      action={charge ? t("Save") : t("Add extra charge")}
      isReady={drafts.chargeIsReady(draft)}
      onMissing={() => setTried(true)}
      plan={drafts.chargePlan(draft, book)}
      work="charge"
      about={name}
      second={second}
      onClose={onClose}
    >
      <NamesCard en={draft.nameEn} es={draft.nameEs} tried={tried} onChange={(set) => setDraft({ ...draft, ...set })} />
      <Noted note={tried && !((drafts.centsFrom(draft.amount) ?? 0) > 0) ? t("Write an amount, such as 45 or 45.50.") : undefined}>
        <div className="field">
          <span className="field-label">{t("Amount")}</span>
          <Money label={t("Amount")} value={draft.amount} onChange={(amount) => setDraft({ ...draft, amount })} />
        </div>
      </Noted>
    </SetupSheet>
  );
}

// ── Agreements ──────────────────────────────────────────────────────────────

function AgreementSheet({ model, onClose, id }: SheetProps & { id?: string }) {
  const book = model.book!;
  const [agreement] = useState(() => book.agreements.find((one) => one.id === id));
  const [draft, setDraft] = useState(() => (agreement ? drafts.agreementDraft(agreement, newId) : drafts.newAgreementDraft(newId)));
  const [tried, setTried] = useState(false);
  const isNewText = agreement !== undefined && drafts.publishesText(draft, book);
  const name = nameIn({ en: draft.nameEn.trim(), es: draft.nameEs.trim() }, currentLanguage());
  const second: SecondSave | undefined = agreement && {
    title: agreement.isRetired ? t("Use it again") : t("Stop using it"),
    isDestructive: !agreement.isRetired,
    save: () => {
      const now = model.book?.agreements.find((one) => one.id === agreement.id) ?? agreement;
      return model.save([{ kind: "agreement", agreement: { ...now, isRetired: !agreement.isRetired } }], agreement.isRetired ? "agreementBack" : "agreementRetired", nameIn(agreement.name, currentLanguage()));
    },
  };
  const kindName = { matted_pet_release: t("Matted coat"), emergency_vet_authorization: t("Emergency vet"), photo_consent: t("Photos"), cancellation_policy: t("Cancellations"), other: t("Other") };
  return (
    <SetupSheet
      model={model}
      title={agreement ? nameIn(agreement.name, currentLanguage()) : t("New agreement")}
      info={info.agreementInfo()}
      action={!agreement ? t("Add agreement") : isNewText ? t("Publish the new text") : t("Save")}
      isReady={drafts.agreementIsReady(draft)}
      onMissing={() => setTried(true)}
      plan={drafts.agreementPlan(draft, book)}
      work="agreement"
      about={name}
      second={second}
      onClose={onClose}
    >
          {agreement ? null : (
            <PickGroup
              label={t("What it is about")}
              chosen={draft.kind}
              onChoose={(kind) => setDraft(drafts.chooseAgreementKind(draft, kind))}
              options={agreementKinds.map((kind) => ({ id: kind, title: kindName[kind] }))}
            />
          )}
          <NamesCard en={draft.nameEn} es={draft.nameEs} tried={tried} onChange={(set) => setDraft({ ...draft, ...set })} />
          <LongField label={t("Text in English")} lang="en" placeholder={t("Write your own text")} value={draft.textEn} onChange={(textEn) => setDraft({ ...draft, textEn })} />
          <Noted note={tried && (draft.textEn.trim() === "" || draft.textEs.trim() === "") ? t("Write the text in both languages.") : undefined}>
            <LongField label={t("Text in Spanish")} lang="es" placeholder={t("Write your own text")} value={draft.textEs} onChange={(textEs) => setDraft({ ...draft, textEs })} />
          </Noted>
          <Card>
            <SwitchRow
              title={t("Required before grooming starts")}
              isOn={draft.isRequired}
              onToggle={() => setDraft({ ...draft, isRequired: !draft.isRequired })}
            />
          </Card>
    </SetupSheet>
  );
}

// ── The team ────────────────────────────────────────────────────────────────

type MemberSheetProps = SheetProps & { member: TeamMember };

const ServiceTicks = ({ model, chosen, onChange }: { model: SetupModel; chosen: string[]; onChange: (chosen: string[]) => void }) => {
  const services = model.book ? drafts.servicesInUse(model.book) : [];
  return (
    <div className="group">
      <h3 className="field-label group-note">{t("Services")}</h3>
      {services.length === 0 ? (
        <p className="group-note">{t("No services yet")}</p>
      ) : (
        <Card>
          {services.map((service) => (
            <CheckRow
              key={service.id}
              title={nameIn(service.name, currentLanguage())}
              checked={chosen.includes(service.id)}
              onToggle={() => onChange(toggled(chosen, service.id))}
            />
          ))}
        </Card>
      )}
    </div>
  );
};

/** One form that makes a person bookable. For someone who works alone it is the whole step. */
function GroomerSheet({ model, member, location, onLocation, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.groomerDraft(member, book, location, newId));
  const [tried, setTried] = useState(false);
  const isMe = member.id === model.salon.memberId;
  return (
    <SetupSheet
      model={model}
      title={isMe ? t("When do you groom?") : t("When does %@ groom?", member.name)}
      action={t("Save")}
      isReady={drafts.weekIsReady(draft.week)}
      onMissing={() => setTried(true)}
      plan={drafts.groomerPlan(draft, book)}
      work="groomer"
      about={member.name}
      onClose={onClose}
    >
      <LocationPicker
        locations={model.locations}
        chosen={model.locations.find((one) => one.id === draft.locationId)}
        onChoose={(id) => {
          const next = model.locations.find((one) => one.id === id);
          if (!next) return;
          onLocation(id);
          setDraft({ ...drafts.groomerDraft(member, book, next, newId), serviceIds: draft.serviceIds });
        }}
      />
      <Noted note={tried && !draft.week.some((day) => day.isOn) ? t("Choose at least one day.") : undefined}>
        <WeekEditor week={draft.week} off={t("Day off")} tried={tried} onChange={(week) => setDraft({ ...draft, week })} />
      </Noted>
      <ServiceTicks model={model} chosen={draft.serviceIds} onChange={(serviceIds) => setDraft({ ...draft, serviceIds })} />
    </SetupSheet>
  );
}

function ShiftsSheet({ model, member, location, onLocation, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.groomerDraft(member, book, location, newId));
  const [tried, setTried] = useState(false);
  return (
    <SetupSheet
      model={model}
      title={t("Shifts")}
      info={info.shiftsInfo()}
      action={t("Save shifts")}
      isReady={drafts.weekFaults(draft.week).length === 0}
      onMissing={() => setTried(true)}
      plan={drafts.shiftsPlan(draft, book)}
      work="shifts"
      about={member.name}
      onClose={onClose}
    >
      <LocationPicker
        locations={model.locations}
        chosen={model.locations.find((one) => one.id === draft.locationId)}
        onChoose={(id) => {
          const next = model.locations.find((one) => one.id === id);
          if (!next) return;
          onLocation(id);
          setDraft(drafts.groomerDraft(member, book, next, newId));
        }}
      />
      <WeekEditor week={draft.week} off={t("Day off")} tried={tried} onChange={(week) => setDraft({ ...draft, week })} />
    </SetupSheet>
  );
}

function PerformsSheet({ model, member, location, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => ({ ...drafts.groomerDraft(member, book, location, newId), serviceIds: member.serviceIds }));
  return (
    <SetupSheet
      model={model}
      title={t("Services %@ does", member.name)}
      action={t("Save")}
      isReady
      plan={drafts.performsPlan(draft, book)}
      work="performs"
      about={member.name}
      onClose={onClose}
    >
      <ServiceTicks model={model} chosen={draft.serviceIds} onChange={(serviceIds) => setDraft({ ...draft, serviceIds })} />
    </SetupSheet>
  );
}

function RoleSwitches({ roles, tried, onChange, keepsOwner = false, warning }: { roles: TeamMember["roles"]; tried: boolean; onChange: (roles: TeamMember["roles"]) => void; keepsOwner?: boolean; /** What these roles would change for the person who sets them. */ warning?: string }) {
  const [triedOwner, setTriedOwner] = useState(false);
  // Said before the person touches the switch, and in red once they did.
  const onlyOwner = t("The only owner. Make someone else an owner first.");
  const note = tried && !drafts.hasARole(roles) ? t("Choose at least one role.") : triedOwner ? onlyOwner : undefined;
  return (
    <div className="group">
      <h3 className="field-label group-note">{t("Roles")}</h3>
      <Noted
        tone={note ? "bad" : warning ? "warning" : "quiet"}
        note={note ?? warning ?? (keepsOwner ? onlyOwner : undefined)}
      >
        <Card>
          <SwitchRow title={t("Groomer")} isOn={roles.groomer} onToggle={() => onChange({ ...roles, groomer: !roles.groomer })} />
          <SwitchRow title={t("Front desk")} isOn={roles.frontDesk} onToggle={() => onChange({ ...roles, frontDesk: !roles.frontDesk })} />
          <SwitchRow title={t("Owner")} isOn={roles.owner} onToggle={() => (keepsOwner ? setTriedOwner(true) : onChange({ ...roles, owner: !roles.owner }))} />
        </Card>
      </Noted>
    </div>
  );
}

function InviteSheet({ model, location, onClose }: SheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.inviteDraft(location, newId));
  const [tried, setTried] = useState(false);
  const mate = draft.email.trim() === "" ? undefined : drafts.teammateWith(draft.email, book);
  const isTaken = mate !== undefined && mate.id !== draft.id;
  // Once the person is invited, only what is left can still be sent.
  const isInvited = book.members.some((one) => one.id === draft.id);
  const plan = drafts.invitePlan(draft, book);
  const isEmailLeft = isInvited && plan.every((change) => change.kind === "invitation");
  return (
    <SetupSheet
      model={model}
      title={t("Invite someone")}
      info={info.inviteInfo()}
      action={isEmailLeft ? t("Send the email") : t("Invite")}
      isReady={drafts.inviteIsReady(draft, book)}
      onMissing={() => setTried(true)}
      plan={plan}
      isFixed={isInvited && model.saved?.work !== "invite"}
      work={isEmailLeft ? "invitation" : "invite"}
      about={draft.name.trim()}
      onClose={onClose}
    >
      <Noted note={tried && draft.name.trim() === "" ? t("Write their name.") : undefined}>
        <Field label={t("Name")} value={draft.name} onChange={(name) => setDraft({ ...draft, name })} placeholder={t("First and last name")} maxLength={120} />
      </Noted>
      <Noted note={!tried ? undefined : isTaken ? t("%@ already uses this email.", mate.name) : drafts.emailIsWhole(draft.email) ? undefined : t("Write the whole email address.")}>
        <Field label={t("Email")} type="email" inputMode="email" value={draft.email} onChange={(email) => setDraft({ ...draft, email })} />
      </Noted>
      <RoleSwitches roles={draft.roles} tried={tried} onChange={(roles) => setDraft({ ...draft, roles })} />
      <Rooms>
        {draft.roles.groomer ? (
          <div className="group" key="booked">
            <h3 className="field-label group-note">{t("To book them right away")}</h3>
            <Card>
              {location.hours.length > 0 ? (
                <CheckRow title={t("Works the salon's hours")} checked={draft.worksSalonHours} onToggle={() => setDraft({ ...draft, worksSalonHours: !draft.worksSalonHours })} />
              ) : null}
              <CheckRow title={t("Does every service")} checked={draft.doesEveryService} onToggle={() => setDraft({ ...draft, doesEveryService: !draft.doesEveryService })} />
            </Card>
          </div>
        ) : null}
      </Rooms>
    </SetupSheet>
  );
}

function RolesSheet({ model, member, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.rolesDraft(member));
  const [tried, setTried] = useState(false);
  const keepsOwner = drafts.isLastOwner(member, book);
  const isMe = member.id === model.salon.memberId;
  return (
    <SetupSheet
      model={model}
      title={t("Name and roles")}
      info={info.rolesInfo()}
      action={t("Save")}
      isReady={drafts.rolesAreReady(draft)}
      onMissing={() => setTried(true)}
      plan={drafts.rolesPlan(draft, book)}
      work="roles"
      about={draft.name.trim()}
      onClose={onClose}
    >
      <Noted note={tried && draft.name.trim() === "" ? t("Write their name.") : undefined}>
        <Field label={t("Name")} value={draft.name} onChange={(name) => setDraft({ ...draft, name })} maxLength={120} />
      </Noted>
      <RoleSwitches
        roles={draft.roles}
        tried={tried}
        keepsOwner={keepsOwner}
        warning={isMe && member.roles.owner && !draft.roles.owner ? t("You will no longer be able to change these settings.") : undefined}
        onChange={(roles) => setDraft({ ...draft, roles })}
      />
    </SetupSheet>
  );
}

function PaySheet({ model, member, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.payDraft(member));
  const [tried, setTried] = useState(false);
  return (
    <SetupSheet
      model={model}
      title={t("Commission and limits")}
      action={t("Save")}
      isReady={drafts.payIsReady(draft)}
      onMissing={() => setTried(true)}
      plan={drafts.payPlan(draft, book)}
      work="pay"
      about={member.name}
      onClose={onClose}
    >
      <Noted note={tried && !drafts.payIsReady(draft) ? t("Commission goes from 0 to 100. Limits are whole numbers.") : undefined}>
        <Card>
          <LineField label={t("Commission")} unit="%" placeholder={t("None")} inputMode="decimal" maxLength={6} value={draft.commission} onChange={(commission) => setDraft({ ...draft, commission })} />
          <LineField label={t("Most pets in a day")} placeholder={t("No limit")} value={draft.perDay} onChange={(perDay) => setDraft({ ...draft, perDay })} />
          <LineField label={t("Most pets at one time")} placeholder={t("No limit")} value={draft.atOnce} onChange={(atOnce) => setDraft({ ...draft, atOnce })} />
        </Card>
      </Noted>
    </SetupSheet>
  );
}

function TimeOffSheet({ model, member, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.timeOffDraft(member.id, model.today, newId));
  return (
    <SetupSheet
      model={model}
      title={t("Days off")}
      info={info.timeOffInfo(member.name)}
      action={t("Add days off")}
      isReady={drafts.timeOffIsReady(draft)}
      plan={drafts.timeOffPlan(draft, book)}
      work="timeOff"
      about={member.name}
      onClose={onClose}
    >
      <div className="pair">
        <DayField label={t("First day")} value={draft.firstDay} least={model.today} onChange={(day) => setDraft(drafts.startOn(draft, day))} />
        <DayField label={t("Last day")} value={draft.lastDay} least={draft.firstDay} onChange={(lastDay) => setDraft({ ...draft, lastDay })} />
      </div>
      <Field label={t("Note")} placeholder={t("Optional")} value={draft.note} onChange={(note) => setDraft({ ...draft, note })} maxLength={500} />
    </SetupSheet>
  );
}

const DayField = ({ label, value, least, onChange }: { label: string; value: string; least: string; onChange: (day: string) => void }) => (
  <label className="field">
    <span className="field-label">{label}</span>
    <input type="date" value={value} min={least} onChange={(event) => event.target.value && onChange(event.target.value)} />
  </label>
);
