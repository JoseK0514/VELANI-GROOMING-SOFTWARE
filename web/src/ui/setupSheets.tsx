"use client";

import { useState } from "react";
import { newId } from "@/core/http";
import { nameIn } from "@/core/salon";
import { agreementKinds, type SetupLocation, type TeamMember } from "@/core/setup";
import * as drafts from "@/core/setupDrafts";
import type { SetupModel } from "@/core/setupModel";
import * as setupWords from "@/core/setupWords";
import { currentLanguage, t } from "@/core/words";
import { MinusIcon } from "./icons";
import { Card, CheckRow, Field, PickGroup } from "./parts";
import { LocationPicker, LongField, NotedPick, type SecondSave, SetupSheet, SwitchRow, TimeSpan, WeekEditor } from "./setupParts";

/** The form that is open over a setup page. */
export type SetupSheetName =
  | { kind: "opening" | "hours" | "arrival" | "invite" }
  | { kind: "service"; id?: string; idea?: drafts.ServiceIdea }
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
  switch (sheet.kind) {
    case "opening":
      return <OpeningSheet {...props} />;
    case "hours":
      return <HoursSheet {...props} />;
    case "arrival":
      return <ArrivalSheet {...props} />;
    case "service":
      return <ServiceSheet {...props} id={sheet.id} idea={sheet.idea} />;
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


// ── Hours and arrivals ──────────────────────────────────────────────────────

function OpeningSheet({ model, location, onClose }: SheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.openingDraft(book, location, newId));
  const { hours, arrival } = draft;
  return (
    <SetupSheet
      model={model}
      title={t("When are you open?")}
      text={t("These hours are only a start. Change them to yours.")}
      action={t("Save hours")}
      enabled={drafts.weekIsReady(hours.week) && drafts.arrivalIsReady(arrival)}
      plan={drafts.openingPlan(draft, book)}
      work="hours"
      onClose={onClose}
    >
      <WeekEditor week={hours.week} off={t("Closed")} onChange={(week) => setDraft(drafts.openingWithWeek(draft, week, newId))} />
      <ArrivalFields draft={arrival} hours={drafts.hoursOf(hours.week)} onChange={(next) => setDraft({ ...draft, arrival: next })} />
    </SetupSheet>
  );
}

function HoursSheet({ model, location, onClose }: SheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.hoursDraft(book, location, newId));
  const missed = book.salon.offersWindows ? drafts.daysWindowsMiss(location.windows, drafts.hoursOf(draft.week)) : [];
  return (
    <SetupSheet
      model={model}
      title={t("Opening hours")}
      text={t("Appointments that are booked stay as they are.")}
      action={t("Save hours")}
      enabled={drafts.weekIsReady(draft.week)}
      plan={drafts.hoursPlan(draft, book)}
      work="hours"
      onClose={onClose}
    >
      <WeekEditor week={draft.week} off={t("Closed")} onChange={(week) => setDraft({ ...draft, week })} />
      {missed.length > 0 ? <MissedDays days={missed} /> : null}
      {draft.followers.length > 0 ? (
        <Card>
          <SwitchRow
            title={t("Change shifts too")}
            note={t("Now on the salon's hours: %@", setupWords.namesText(draft.followers.map((one) => one.name)))}
            isOn={draft.movesShifts}
            onToggle={() => setDraft({ ...draft, movesShifts: !draft.movesShifts })}
          />
        </Card>
      ) : null}
    </SetupSheet>
  );
}

const MissedDays = ({ days }: { days: number[] }) => (
  <p className="group-note warning">{t("Some windows fall outside the hours on %@. Clients could still book them.", setupWords.daysText(days))}</p>
);

function ArrivalSheet({ model, location, onClose }: SheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.arrivalDraft(book, location, newId));
  return (
    <SetupSheet
      model={model}
      title={t("How clients arrive")}
      text={t("Appointments that are booked stay as they are.")}
      action={t("Save")}
      enabled={drafts.arrivalIsReady(draft)}
      plan={drafts.arrivalPlan(draft, book)}
      work="arrival"
      onClose={onClose}
    >
      <ArrivalFields draft={draft} hours={location.hours} onChange={setDraft} />
    </SetupSheet>
  );
}

function ArrivalFields({ draft, hours, onChange }: { draft: drafts.ArrivalDraft; hours: SetupLocation["hours"]; onChange: (draft: drafts.ArrivalDraft) => void }) {
  const missed = drafts.daysWindowsMiss(draft.windows, hours);
  return (
    <>
      <NotedPick
        label={t("How clients arrive")}
        chosen={draft.way}
        onChoose={(way) => onChange({ ...draft, way })}
        options={[
          { id: "windows", title: t("Drop-off windows"), note: t("Clients come at any time inside a window.") },
          { id: "exact", title: t("Exact times"), note: t("Clients come at one time, on the hour or half hour.") },
          { id: "both", title: t("Both"), note: t("You choose with each client.") },
        ]}
      />
      {draft.way !== "exact" ? (
        <div className="group enters">
          <h3 className="field-label group-note">{draft.isSuggestion ? t("Suggested windows") : t("Windows")}</h3>
          <ul className="card">
            {draft.windows.map((window, index) => (
              <li className="window-row" key={window.id}>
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
                {window.closesAt <= window.opensAt ? <p className="field-note bad">{t("The end must come after the start.")}</p> : null}
              </li>
            ))}
            <li>
              <button type="button" className="pick add" onClick={() => onChange(drafts.addWindow(draft, newId))}>
                {t("Add a window")}
              </button>
            </li>
          </ul>
          <p className="group-note">{t("The same windows are offered every day you open.")}</p>
          {missed.length > 0 ? <MissedDays days={missed} /> : null}
        </div>
      ) : null}
    </>
  );
}

// ── Services and extra charges ──────────────────────────────────────────────

const Names = ({ en, es, onChange, focus = false }: { en: string; es: string; onChange: (set: { nameEn?: string; nameEs?: string }) => void; focus?: boolean }) => (
  <>
    <Field label={t("Name in English")} value={en} onChange={(nameEn) => onChange({ nameEn })} maxLength={120} focus={focus} />
    <Field label={t("Name in Spanish")} value={es} onChange={(nameEs) => onChange({ nameEs })} maxLength={120} />
  </>
);

function ServiceSheet({ model, onClose, id, idea }: SheetProps & { id?: string; idea?: drafts.ServiceIdea }) {
  const book = model.book!;
  const [service] = useState(() => book.services.find((one) => one.id === id));
  const [draft, setDraft] = useState(() => (service ? drafts.serviceDraft(service, book) : drafts.newServiceDraft(book, idea, newId)));
  const gap = drafts.serviceGap(draft);
  const groomers = drafts.groomersOf(book);
  const name = nameIn({ en: draft.nameEn.trim(), es: draft.nameEs.trim() }, currentLanguage());
  const second: SecondSave | undefined = service && {
    title: service.isRetired ? t("Offer it again") : t("Stop offering it"),
    note: service.isRetired ? undefined : t("Past and booked visits keep it. You can bring it back."),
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
      action={service ? t("Save") : t("Add service")}
      enabled={gap === undefined}
      hint={gap ? setupWords.serviceGapText(gap) : ""}
      plan={drafts.servicePlan(draft, book)}
      work="service"
      about={name}
      second={second}
      onClose={onClose}
    >
      <div className="group">
        <h3 className="field-label group-note">{t("Price for each size")}</h3>
        <ul className="card">
          {draft.prices.map((line) => {
            const fault = drafts.priceFault(line);
            const size = setupWords.sizeName(line.size);
            return (
              <li className="price-line" key={line.size}>
                <span className="price-size">{size}</span>
                <span className="price-fields">
                  <Money label={t("%@, from", size)} value={line.from} onChange={(from) => setPrice(line.size, { from })} />
                  <span className="quiet" aria-hidden="true">–</span>
                  <Money label={t("%@, up to", size)} value={line.to} onChange={(to) => setPrice(line.size, { to })} placeholder={t("optional")} />
                </span>
                {fault ? (
                  <p className="field-note bad">{fault === "endsLower" ? t("The second price must be the higher one.") : t("Write an amount, such as 45 or 45.50.")}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
        <p className="group-note">{t("Leave a size empty when you do not offer it. Write a second price when it depends on the coat.")}</p>
      </div>
      <div className="group">
        <div className="pair">
          <Field label={t("Bath, minutes")} inputMode="numeric" value={draft.bath} onChange={(bath) => setDraft({ ...draft, bath, minutesAreAStart: false })} maxLength={4} />
          <Field label={t("Grooming, minutes")} inputMode="numeric" value={draft.finish} onChange={(finish) => setDraft({ ...draft, finish, minutesAreAStart: false })} maxLength={4} />
        </div>
        <p className="group-note">{draft.minutesAreAStart ? t("These minutes are a start. Change them to how long you take.") : t("The calendar uses these to plan the day.")}</p>
      </div>
      <Names en={draft.nameEn} es={draft.nameEs} onChange={(set) => setDraft({ ...draft, ...set })} />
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
  const name = nameIn({ en: draft.nameEn.trim(), es: draft.nameEs.trim() }, currentLanguage());
  const second: SecondSave | undefined = charge && {
    title: charge.isRetired ? t("Offer it again") : t("Stop offering it"),
    note: charge.isRetired ? undefined : t("Past and booked visits keep it. You can bring it back."),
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
      text={t("You add it to a visit's price when it is needed. It is never added by itself.")}
      action={charge ? t("Save") : t("Add extra charge")}
      enabled={drafts.chargeIsReady(draft)}
      plan={drafts.chargePlan(draft, book)}
      work="charge"
      about={name}
      second={second}
      onClose={onClose}
    >
      <div className="field">
        <span className="field-label">{t("Amount")}</span>
        <Money label={t("Amount")} value={draft.amount} onChange={(amount) => setDraft({ ...draft, amount })} />
      </div>
      <Names en={draft.nameEn} es={draft.nameEs} onChange={(set) => setDraft({ ...draft, ...set })} />
    </SetupSheet>
  );
}

// ── Agreements ──────────────────────────────────────────────────────────────

function AgreementSheet({ model, onClose, id }: SheetProps & { id?: string }) {
  const book = model.book!;
  const [agreement] = useState(() => book.agreements.find((one) => one.id === id));
  const [draft, setDraft] = useState(() => (agreement ? drafts.agreementDraft(agreement, newId) : drafts.newAgreementDraft(newId)));
  const isNewText = agreement !== undefined && drafts.publishesText(draft, book);
  const name = nameIn({ en: draft.nameEn.trim(), es: draft.nameEs.trim() }, currentLanguage());
  const second: SecondSave | undefined = agreement && {
    title: agreement.isRetired ? t("Use it again") : t("Stop using it"),
    note: agreement.isRetired ? undefined : t("Signed copies are kept."),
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
      text={t("The words are yours. VELANI does not write or check legal text.")}
      action={!agreement ? t("Add agreement") : isNewText ? t("Publish the new text") : t("Save")}
      enabled={drafts.agreementIsReady(draft)}
      hint={isNewText ? t("Clients sign the new text from now on. Signed copies keep theirs.") : ""}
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
          <Names en={draft.nameEn} es={draft.nameEs} onChange={(set) => setDraft({ ...draft, ...set })} />
          <LongField label={t("Text in English")} lang="en" value={draft.textEn} onChange={(textEn) => setDraft({ ...draft, textEn })} />
          <LongField label={t("Text in Spanish")} lang="es" value={draft.textEs} onChange={(textEs) => setDraft({ ...draft, textEs })} />
          <Card>
            <SwitchRow
              title={t("Required")}
              note={t("Grooming cannot start until the client signs it.")}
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
        <p className="group-note">{t("The salon has no services yet. A new service is given to every groomer.")}</p>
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
  const isMe = member.id === model.salon.memberId;
  return (
    <SetupSheet
      model={model}
      title={isMe ? t("When do you groom?") : t("When does %@ groom?", member.name)}
      text={location.hours.length > 0 ? t("These are the salon's hours. Change them if they differ.") : t("These hours are only a start. Change them to yours.")}
      action={t("Save")}
      enabled={drafts.weekIsReady(draft.week)}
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
      <WeekEditor week={draft.week} off={t("Day off")} onChange={(week) => setDraft({ ...draft, week })} />
      <ServiceTicks model={model} chosen={draft.serviceIds} onChange={(serviceIds) => setDraft({ ...draft, serviceIds })} />
    </SetupSheet>
  );
}

function ShiftsSheet({ model, member, location, onLocation, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.groomerDraft(member, book, location, newId));
  const hasNone = !member.shifts.some((shift) => shift.locationId === draft.locationId);
  return (
    <SetupSheet
      model={model}
      title={t("Shifts")}
      text={hasNone ? t("These are the salon's hours. Change them if they differ.") : t("Appointments that are booked stay as they are.")}
      action={t("Save shifts")}
      enabled={drafts.weekFaults(draft.week).length === 0}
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
      <WeekEditor week={draft.week} off={t("Day off")} onChange={(week) => setDraft({ ...draft, week })} />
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
      text={t("Only these can be booked with them.")}
      action={t("Save")}
      enabled
      plan={drafts.performsPlan(draft, book)}
      work="performs"
      about={member.name}
      onClose={onClose}
    >
      <ServiceTicks model={model} chosen={draft.serviceIds} onChange={(serviceIds) => setDraft({ ...draft, serviceIds })} />
    </SetupSheet>
  );
}

function RoleSwitches({ roles, onChange, keepsOwner = false }: { roles: TeamMember["roles"]; onChange: (roles: TeamMember["roles"]) => void; keepsOwner?: boolean }) {
  return (
    <div className="group">
      <h3 className="field-label group-note">{t("Roles")}</h3>
      <Card>
        <SwitchRow title={t("Groomer")} note={t("Can be booked. Sees and works on their own visits.")} isOn={roles.groomer} onToggle={() => onChange({ ...roles, groomer: !roles.groomer })} />
        <SwitchRow
          title={t("Front desk")}
          note={t("Books, checks in and charges for everyone.")}
          isOn={roles.frontDesk}
          onToggle={() => onChange({ ...roles, frontDesk: !roles.frontDesk })}
        />
        <SwitchRow
          title={t("Owner")}
          note={keepsOwner ? t("The only owner. Make someone else an owner first.") : t("Can do everything, including these settings.")}
          isOn={roles.owner}
          disabled={keepsOwner}
          onToggle={() => onChange({ ...roles, owner: !roles.owner })}
        />
      </Card>
    </div>
  );
}

function InviteSheet({ model, location, onClose }: SheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.inviteDraft(location, newId));
  const mate = draft.email.trim() === "" ? undefined : drafts.teammateWith(draft.email, book);
  const isTaken = mate !== undefined && mate.id !== draft.id;
  return (
    <SetupSheet
      model={model}
      title={t("Invite someone")}
      text={t("The app sends no email yet. Tell them to sign in with this email and accept.")}
      action={t("Invite")}
      enabled={drafts.inviteIsReady(draft, book)}
      hint={isTaken ? t("%@ already uses this email.", mate.name) : drafts.hasARole(draft.roles) ? "" : t("Choose at least one role.")}
      plan={drafts.invitePlan(draft, book)}
      work="invite"
      about={draft.name.trim()}
      onClose={onClose}
    >
      <Field label={t("Name")} value={draft.name} onChange={(name) => setDraft({ ...draft, name })} placeholder={t("First and last name")} maxLength={120} />
      <Field label={t("Email")} type="email" inputMode="email" value={draft.email} onChange={(email) => setDraft({ ...draft, email })} />
      <RoleSwitches roles={draft.roles} onChange={(roles) => setDraft({ ...draft, roles })} />
      {draft.roles.groomer ? (
        <div className="group enters">
          <h3 className="field-label group-note">{t("To book them right away")}</h3>
          <Card>
            {location.hours.length > 0 ? (
              <CheckRow title={t("Works the salon's hours")} checked={draft.worksSalonHours} onToggle={() => setDraft({ ...draft, worksSalonHours: !draft.worksSalonHours })} />
            ) : null}
            <CheckRow title={t("Does every service")} checked={draft.doesEveryService} onToggle={() => setDraft({ ...draft, doesEveryService: !draft.doesEveryService })} />
          </Card>
          <p className="group-note">{t("You can change this later. They can be booked before they sign in.")}</p>
        </div>
      ) : null}
    </SetupSheet>
  );
}

function RolesSheet({ model, member, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.rolesDraft(member));
  const keepsOwner = drafts.isLastOwner(member, book);
  const isMe = member.id === model.salon.memberId;
  return (
    <SetupSheet
      model={model}
      title={t("Name and roles")}
      action={t("Save")}
      enabled={drafts.rolesAreReady(draft)}
      hint={!drafts.hasARole(draft.roles) ? t("Choose at least one role.") : isMe && member.roles.owner && !draft.roles.owner ? t("You will no longer be able to change these settings.") : ""}
      plan={drafts.rolesPlan(draft, book)}
      work="roles"
      about={draft.name.trim()}
      onClose={onClose}
    >
      <Field label={t("Name")} value={draft.name} onChange={(name) => setDraft({ ...draft, name })} maxLength={120} />
      <RoleSwitches roles={draft.roles} keepsOwner={keepsOwner} onChange={(roles) => setDraft({ ...draft, roles })} />
    </SetupSheet>
  );
}

function PaySheet({ model, member, onClose }: MemberSheetProps) {
  const book = model.book!;
  const [draft, setDraft] = useState(() => drafts.payDraft(member));
  return (
    <SetupSheet
      model={model}
      title={t("Commission and limits")}
      text={t("Leave a line empty when there is none.")}
      action={t("Save")}
      enabled={drafts.payIsReady(draft)}
      hint={drafts.payIsReady(draft) ? "" : t("Commission goes from 0 to 100. Limits are whole numbers.")}
      plan={drafts.payPlan(draft, book)}
      work="pay"
      about={member.name}
      onClose={onClose}
    >
      <Field label={t("Commission, %")} inputMode="text" value={draft.commission} onChange={(commission) => setDraft({ ...draft, commission })} note={t("Their share of the services they do.")} maxLength={6} />
      <Field label={t("Most pets in a day")} inputMode="numeric" value={draft.perDay} onChange={(perDay) => setDraft({ ...draft, perDay })} maxLength={4} />
      <Field label={t("Most pets at one time")} inputMode="numeric" value={draft.atOnce} onChange={(atOnce) => setDraft({ ...draft, atOnce })} maxLength={4} />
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
      text={t("No new bookings with %@ on these days. Appointments already booked are not moved.", member.name)}
      action={t("Add days off")}
      enabled={drafts.timeOffIsReady(draft)}
      plan={drafts.timeOffPlan(draft, book)}
      work="timeOff"
      about={member.name}
      onClose={onClose}
    >
      <div className="pair">
        <DayField label={t("First day")} value={draft.firstDay} least={model.today} onChange={(day) => setDraft(drafts.startOn(draft, day))} />
        <DayField label={t("Last day")} value={draft.lastDay} least={draft.firstDay} onChange={(lastDay) => setDraft({ ...draft, lastDay })} />
      </div>
      <Field label={t("Note, optional")} value={draft.note} onChange={(note) => setDraft({ ...draft, note })} maxLength={500} />
    </SetupSheet>
  );
}

const DayField = ({ label, value, least, onChange }: { label: string; value: string; least: string; onChange: (day: string) => void }) => (
  <label className="field">
    <span className="field-label">{label}</span>
    <input type="date" value={value} min={least} onChange={(event) => event.target.value && onChange(event.target.value)} />
  </label>
);
