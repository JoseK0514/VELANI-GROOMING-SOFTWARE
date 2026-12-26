"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { type AgreementSignature, type ClientContact, type ClientRow, type ConsentKind, consentKinds, type ConsentSource, consentSources, contactChannels, type PetRow, type SalonAgreement } from "@/core/clients";
import { contactDraft, contactFields, contactProblems } from "@/core/clientsForms";
import type { ClientModel } from "@/core/clientsPage";
import {
  channelName,
  consentName,
  consentQuestion,
  contactRoles,
  dayOf,
  languageName,
  petLine,
  petNames,
  sourceName,
  statusName,
} from "@/core/clientsWords";
import { contactWays } from "@/core/contactOptions";
import * as words from "@/core/dayWords";
import { type Failure, failureOf } from "@/core/failure";
import { type DayVisit, nameIn } from "@/core/salon";
import { currentLanguage, t } from "@/core/words";
import { ActionRows } from "./actionRows";
import { NewPetForm } from "./clientsForms";
import { BackTo, ClientField, ClientsSheet, HeldPage, HeldRows, LanguagePick, MovingRows, Part, progressOf, Unread } from "./clientsParts";
import { SignSheet } from "./clientsSign";
import { Arrow } from "./icons";
import { NewBooking } from "./newBooking";
import { InfoButton } from "./info";
import { type Option, OptionsMenu } from "./options";
import { Owes } from "./owes";
import { CheckRow, LinkButton, moveInGroup, PickGroup, useModel } from "./parts";

export type ClientSheet =
  | { kind: "name" }
  | { kind: "contact"; contact?: ClientContact }
  | { kind: "removeContact"; contact: ClientContact }
  | { kind: "consent"; consent: ConsentKind }
  | { kind: "sign"; agreement: SalonAgreement }
  | { kind: "newPet" }
  | { kind: "newVisit" }
  | { kind: "merge" }
  | { kind: "archive" };

/** How many past visits show before the person asks for the rest. */
const fewVisits = 5;
const fewSignatures = 3;

/** One household: how to reach it, its pets, what it said yes to, and its visits. */
export function ClientPage({
  model: given,
  known,
  opening,
  done,
  onBack,
  onPet,
  onVisit,
  onClient,
}: {
  model: ClientModel;
  /** What the list knew, shown until the rest is read. */
  known?: ClientRow;
  opening?: ClientSheet;
  /** For scenes: the open dialog was just confirmed. */
  done?: string;
  onBack: () => void;
  onPet: (pet: PetRow) => void;
  onVisit: (visitId: string) => void;
  onClient: (clientId: string) => void;
}) {
  const model = useModel(given);
  const [sheet, setSheet] = useState<ClientSheet | undefined>(opening);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    void model.load();
    title.current?.focus({ preventScroll: true });
  }, [model]);

  const client = model.client;
  const name = client?.name ?? known?.name;
  const zone = model.facts.zone;
  const pets = client?.pets ?? known?.pets ?? [];
  const edit = (next: ClientSheet) => (model.canEdit ? () => setSheet(next) : undefined);
  const close = () => {
    setSheet(undefined);
    model.sender.dismiss();
  };
  const book = client && !client.isArchived ? edit({ kind: "newVisit" }) : undefined;

  if (!name) {
    return (
      <div className="visit">
        <div className="visit-body">
          <BackTo title={t("Clients")} onBack={onBack} />
          {model.failure ? (
            model.failure.kind === "notFound" ? (
              <p className="group-note">{t("This client is not in your list.")}</p>
            ) : (
              <Unread failure={model.failure} onAgain={() => void model.load()} />
            )
          ) : (
            <HeldPage label={t("Getting the client")} />
          )}
        </div>
      </div>
    );
  }

  const past = model.showsAllVisits ? model.past : model.past.slice(0, fewVisits);
  return (
    <article className="visit">
      <div className="visit-body">
        <BackTo title={t("Clients")} onBack={onBack} />
        <header className="visit-head">
          <div className="title-line">
            <h1 ref={title} tabIndex={-1}>
              {name}
            </h1>
            <InfoButton
              info={{
                title: t("About this page"),
                items: [
                  { head: t("Main contact"), text: t("The main contact gets the salon's messages. A client has one.") },
                ],
              }}
            />
          </div>
          {(client ?? known)?.isArchived ? <p className="quiet">{t("Archived")}</p> : null}
          {/* The line keeps its height with nothing to say, so what is under it stays where it is once the client is read. */}
          <p className="quiet numbers no-shows">{client && client.noShows > 0 ? t("No-shows: %lld", client.noShows) : null}</p>
        </header>

        {client?.mergedInto ? (
          <div className="stale">
            <p>{t("This client was merged into another one, with every pet and visit.")}</p>
            <LinkButton onClick={() => onClient(client.mergedInto!)}>{t("Open that client")}</LinkButton>
          </div>
        ) : null}
        {client && model.failure ? <Unread failure={model.failure} onAgain={() => void model.load()} /> : null}

        <Owes visits={client?.unpaid} onOpen={onVisit} />

        <Part title={t("Contacts")} adds={t("Add a contact")} onAct={edit({ kind: "contact" })}>
          {client ? (
            <MovingRows items={model.contacts} keyOf={(contact) => contact.id}>
              {(contact) => (
                <ContactRow contact={contact} onEdit={edit({ kind: "contact", contact })} onRemove={contact.isPrimary ? undefined : edit({ kind: "removeContact", contact })} />
              )}
            </MovingRows>
          ) : model.failure ? (
            <Unread failure={model.failure} onAgain={() => void model.load()} />
          ) : (
            <HeldContact />
          )}
        </Part>

        <Part title={t("Pets")} adds={t("Add a pet")} onAct={edit({ kind: "newPet" })}>
          {pets.length > 0 ? (
            <MovingRows items={pets} keyOf={(pet) => pet.id}>
              {(pet) => <PetButton pet={pet} onOpen={() => onPet(pet)} />}
            </MovingRows>
          ) : (
            <p className="group-note">{t("No pets yet.")}</p>
          )}
        </Part>

        {client ? (
          <Part title={t("Messages and photos")}>
            <ul className="card">
              {consentKinds.map((kind) => (
                <li key={kind}>
                  <ConsentRow model={model} kind={kind} zone={zone} onOpen={edit({ kind: "consent", consent: kind })} />
                </li>
              ))}
            </ul>
          </Part>
        ) : null}

        {client && model.canEdit ? (
          <Part title={t("Agreements")}>
            {model.agreements ? (
              model.toSign.length > 0 ? (
                <ul className="card">
                  {model.toSign.map((agreement) => (
                    <li key={agreement.id}>
                      <AgreementRow agreement={agreement} signature={model.signature(agreement)} zone={zone} onOpen={edit({ kind: "sign", agreement })} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="group-note">{t("The salon has no agreements yet.")}</p>
              )
            ) : model.restFailure ? null : (
              <HeldRows count={1} label={t("Getting the agreements")} />
            )}
          </Part>
        ) : null}

        {client && zone && model.earlierSignatures.length > 0 ? <EarlierSignatures model={model} zone={zone} /> : null}

        {client && model.restFailure ? <Unread failure={model.restFailure} onAgain={() => void model.load()} /> : null}

        {client && !model.restFailure ? (
          !model.visits || !zone ? (
            <Part title={t("Visits")}>
              <HeldRows count={2} lines={3} label={t("Getting the visits")} />
            </Part>
          ) : model.visits.length === 0 ? (
            <Part title={t("Visits")} action={t("New appointment")} onAct={book}>
              <p className="group-note">{t("No visits yet.")}</p>
            </Part>
          ) : (
            <>
              <Part title={t("Coming visits")} action={t("New appointment")} onAct={book}>
                {model.coming.length > 0 ? (
                  <VisitRows visits={model.coming} zone={zone} onOpen={onVisit} />
                ) : (
                  <p className="group-note">{t("No visit booked.")}</p>
                )}
              </Part>
              {past.length > 0 ? (
                <Part title={t("Past visits")}>
                  <VisitRows visits={past} zone={zone} onOpen={onVisit} />
                  {past.length < model.past.length ? (
                    <LinkButton className="under-card" onClick={() => model.showAll("visits")}>
                      {t("Show all %lld past visits", model.past.length)}
                    </LinkButton>
                  ) : null}
                </Part>
              ) : null}
            </>
          )
        ) : null}

        {client && model.canEdit ? (
          <ActionRows
            rows={[
              { id: "name", title: t("Change the name"), onAct: () => setSheet({ kind: "name" }) },
              ...(client.isArchived ? [] : [{ id: "merge", title: t("Merge with a duplicate"), onAct: () => setSheet({ kind: "merge" }) }]),
              { id: "archive", title: client.isArchived ? t("Restore the client") : t("Archive the client"), onAct: () => setSheet({ kind: "archive" }) },
            ]}
          />
        ) : null}
      </div>

      {sheet?.kind === "name" ? <NameSheet model={model} done={done} onClose={close} /> : null}
      {sheet?.kind === "contact" ? (
        <ContactSheet model={model} contact={sheet.contact} done={done} onRemove={(contact) => setSheet({ kind: "removeContact", contact })} onClose={close} />
      ) : null}
      {sheet?.kind === "removeContact" ? <RemoveContactSheet model={model} contact={sheet.contact} done={done} onClose={close} /> : null}
      {sheet?.kind === "consent" ? <ConsentSheet model={model} kind={sheet.consent} done={done} onClose={close} /> : null}
      {sheet?.kind === "sign" ? <SignSheet model={model} agreement={sheet.agreement} done={done} onClose={close} /> : null}
      {sheet?.kind === "newPet" && client ? (
        <NewPetForm
          session={model.session}
          salon={model.salon}
          client={client}
          onCreated={(pet) => {
            close();
            onPet(pet);
          }}
          onClose={close}
        />
      ) : null}
      {sheet?.kind === "newVisit" && client ? (
        <NewBooking session={model.session} salon={model.salon} customerId={client.id} onSaved={() => void model.load()} onClose={close} />
      ) : null}
      {sheet?.kind === "merge" ? <MergeSheet model={model} done={done} onClose={close} /> : null}
      {sheet?.kind === "archive" ? <ArchiveSheet model={model} done={done} onClose={close} /> : null}
    </article>
  );
}

// ── Rows ────────────────────────────────────────────────────────────────────

/**
 * One person of the household: who they are, what they may do and how to
 * reach them. Everything that can be done is under the three dots.
 */
function ContactRow({ contact, onEdit, onRemove }: { contact: ClientContact; onEdit?: () => void; /** Absent for the main contact, who is not removed. */ onRemove?: () => void }) {
  const [copied, setCopied] = useState<"yes" | "no">();
  useEffect(() => {
    if (copied !== "yes") return;
    const timer = setTimeout(() => setCopied(undefined), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const reach: Option[] = contactWays(contact).map((way) =>
    way.kind === "copyNumber"
      ? {
          id: way.kind,
          title: way.title,
          onAct: () => {
            // A page that is not served safely has no clipboard at all.
            Promise.resolve()
              .then(() => navigator.clipboard.writeText(way.copies))
              .then(
                () => setCopied("yes"),
                () => setCopied("no"),
              );
          },
        }
      : { id: way.kind, title: way.title, href: way.href, newTab: way.kind === "whatsApp" },
  );
  const change: Option[] = [
    ...(onEdit ? [{ id: "edit", title: t("Edit the contact"), onAct: onEdit }] : []),
    ...(onRemove ? [{ id: "remove", title: t("Remove the contact"), destructive: true, onAct: onRemove }] : []),
  ];
  return (
    <div className="person">
      <div className="row-main">
        <strong>{contact.name}</strong>
        <span className="quiet">{contactRoles(contact)}</span>
        {contact.phone ? (
          <span className="quiet numbers phone-number">{copied === "yes" ? t("Number copied") : words.phone(contact.phone)}</span>
        ) : contact.email ? (
          <span className="quiet anywhere">{contact.email}</span>
        ) : null}
        <span className="quiet">
          {channelName(contact.channel)}, {languageName(contact.language)}
        </span>
        {copied === "no" ? <span className="bad">{t("The number could not be copied. Select it and copy it yourself.")}</span> : null}
        <span className="hidden-words" role="status">
          {copied === "yes" ? t("Number copied") : copied === "no" ? t("The number could not be copied. Select it and copy it yourself.") : ""}
        </span>
      </div>
      {reach.length + change.length > 0 ? <OptionsMenu label={t("Options for %@", contact.name)} groups={[reach, change]} /> : null}
    </div>
  );
}

/** One contact in gray, with the lines it has once it is read. */
function HeldContact() {
  return (
    <div className="card held" role="status" aria-label={t("Getting the client")}>
      <div className="person" aria-hidden="true">
        <span className="row-main">
          <i className="bar" />
          <i className="bar short" />
          <i className="bar short" />
          <i className="bar short" />
        </span>
      </div>
    </div>
  );
}

function PetButton({ pet, onOpen }: { pet: PetRow; onOpen: () => void }) {
  const status = statusName(pet);
  return (
    <button type="button" className="row" onClick={onOpen}>
      <span className="row-main">
        <strong>{pet.name}</strong>
        <span className="quiet">{petLine(pet)}</span>
        {status ? <span className="quiet">{status}</span> : null}
        {pet.alerts.length > 0 ? <span className="warning">{pet.alerts.map(words.alertName).join(", ")}</span> : null}
      </span>
      <Arrow />
    </button>
  );
}

function ConsentRow({ model, kind, zone, onOpen }: { model: ClientModel; kind: ConsentKind; zone?: string; onOpen?: () => void }) {
  const consent = model.consent(kind);
  const inside = (
    <>
      <span className="row-main">
        <span className="plain-name">{consentName(kind)}</span>
        {consent && zone ? <span className="quiet">{`${sourceName(consent.source)}, ${dayOf(consent.at, zone)}`}</span> : null}
      </span>
      <span className={consent ? "answer" : "answer quiet"}>{consent ? (consent.granted ? t("Yes") : t("No")) : t("Not asked yet")}</span>
    </>
  );
  return onOpen ? (
    <button type="button" className="row" onClick={onOpen}>
      {inside}
      <Arrow />
    </button>
  ) : (
    <div className="row">{inside}</div>
  );
}

function AgreementRow({ agreement, signature, zone, onOpen }: { agreement: SalonAgreement; signature?: AgreementSignature; zone?: string; onOpen?: () => void }) {
  const inside = (
    <span className="row-main">
      <span className="plain-name">{nameIn(agreement.name, currentLanguage())}</span>
      {signature && zone ? <span className="good arriving">{t("Signed by %@, %@", signature.name, dayOf(signature.at, zone))}</span> : agreement.isRequired ? <span className="quiet">{t("Required before grooming")}</span> : null}
    </span>
  );
  return onOpen ? (
    <button type="button" className="row" onClick={onOpen}>
      {inside}
      <Arrow />
    </button>
  ) : (
    <div className="row">{inside}</div>
  );
}

/** What was signed before: under an earlier text, more than once, or under an agreement no longer in use. */
function EarlierSignatures({ model, zone }: { model: ClientModel; zone: string }) {
  const all = model.earlierSignatures;
  const rows = model.showsAllSignatures ? all : all.slice(0, fewSignatures);
  return (
    <Part title={t("Earlier signatures")}>
      <ul className="card">
        {rows.map((signature) => {
          const agreement = model.agreements?.find((one) => one.id === signature.agreementId);
          return (
            <li key={signature.id} className="row">
              <span className="row-main">
                <span className="plain-name">{agreement ? nameIn(agreement.name, currentLanguage()) : t("Agreement")}</span>
                <span className="quiet">{t("Signed by %@, %@", signature.name, dayOf(signature.at, zone))}</span>
                {agreement && agreement.versionId !== signature.versionId ? <span className="quiet">{t("The text has changed since")}</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
      {rows.length < all.length ? (
        <LinkButton className="under-card" onClick={() => model.showAll("signatures")}>
          {t("Show all %lld earlier signatures", all.length)}
        </LinkButton>
      ) : null}
    </Part>
  );
}

function VisitRows({ visits, zone, onOpen }: { visits: DayVisit[]; zone: string; onOpen: (visitId: string) => void }) {
  return (
    <ul className="card">
      {visits.map((visit) => {
        const line = visit.status === "scheduled" ? { text: words.timeWindow(visit.dropOffFrom, visit.dropOffTo, zone), tone: "quiet" } : words.statusLine(visit, zone);
        return (
          <li key={visit.id}>
            <button type="button" className="row" onClick={() => onOpen(visit.id)}>
              <span className="row-main">
                <strong>{dayOf(visit.dropOffFrom, zone)}</strong>
                <span className="quiet">
                  {visit.petName}, {words.serviceNames(visit.services)}
                </span>
                <span className={line.tone}>{line.text}</span>
              </span>
              <Arrow />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ── Dialogs ─────────────────────────────────────────────────────────────────

interface SheetProps {
  model: ClientModel;
  done?: string;
  onClose: () => void;
}

function NameSheet({ model, done: given, onClose }: SheetProps) {
  const [name, setName] = useState(model.client?.name ?? "");
  const [done, setDone] = useState(given);
  const save = async () => {
    if (await model.rename(name)) setDone(t("Name saved"));
  };
  return (
    <ClientsSheet
      title={t("Change the name")}
      action={t("Save")}
      canAct={name.trim() !== "" && name.trim() !== model.client?.name}
      {...progressOf(model.sender, "savingClient")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <ClientField label={t("Name")} value={name} onChange={setName} maxLength={120} focus />
    </ClientsSheet>
  );
}

function ContactSheet({ model, contact, done: given, onRemove, onClose }: SheetProps & { contact?: ClientContact; onRemove: (contact: ClientContact) => void }) {
  const [draft, setDraft] = useState(() => contactDraft(contact, model.primary?.language ?? currentLanguage()));
  const [left, setLeft] = useState<string[]>([]);
  const [done, setDone] = useState(given);
  const change = (some: Partial<typeof draft>) => setDraft({ ...draft, ...some });
  const problems = contactProblems(draft);
  const fields = contactFields(draft);
  const leave = (field: string) => setLeft([...left, field]);
  const save = async () => {
    if (fields && (await model.saveContact(fields, contact))) setDone(contact ? t("Contact saved") : t("%@ was added", fields.name));
  };
  return (
    <ClientsSheet
      title={contact ? t("Edit the contact") : t("Add a contact")}
      text={contact ? undefined : model.client?.name}
      action={contact ? t("Save") : t("Add contact")}
      canAct={fields !== undefined}
      {...progressOf(model.sender, "savingContact")}
      info={{
        title: t("About contacts"),
        items: [{ head: t("Main contact"), text: t("The main contact gets the salon's messages. A client has one. To change it, make another person the main contact.") }],
      }}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <ClientField label={t("Name")} value={draft.name} onChange={(name) => change({ name })} maxLength={120} focus={!contact} />
      <ClientField
        label={t("Phone")}
        kind="phone"
        value={draft.phone}
        onChange={(phone) => change({ phone })}
        onLeave={() => leave("phone")}
        maxLength={24}
        problem={left.includes("phone") && problems.includes("phone") ? t("Write ten digits, or a plus sign and the country code.") : undefined}
      />
      <ClientField
        label={t("Email")}
        kind="email"
        value={draft.email}
        onChange={(email) => change({ email })}
        onLeave={() => leave("email")}
        maxLength={254}
        problem={left.includes("email") && problems.includes("email") ? t("That email does not look right.") : undefined}
      />
      <LanguagePick label={t("Language")} chosen={draft.language} onChoose={(language) => change({ language })} />
      <div className="group">
        <PickGroup
          label={t("How messages are sent")}
          options={[{ id: "none" as const, title: channelName(undefined) }, ...contactChannels.map((id) => ({ id, title: channelName(id) }))]}
          chosen={draft.channel ?? "none"}
          onChoose={(channel) => change({ channel: channel === "none" ? undefined : channel })}
        />
        {problems.includes("channel") ? <p className="group-note bad arriving">{t("Messages need the phone or the email they go to.")}</p> : null}
      </div>
      <div className="card">
        <CheckRow title={t("May pick up the pets")} checked={draft.mayPickUp} onToggle={() => change({ mayPickUp: !draft.mayPickUp })} />
        <CheckRow title={t("Call in an emergency")} checked={draft.isEmergency} onToggle={() => change({ isEmergency: !draft.isEmergency })} />
        {contact?.isPrimary ? null : <CheckRow title={t("Main contact")} checked={draft.isPrimary} onToggle={() => change({ isPrimary: !draft.isPrimary })} />}
      </div>
      {contact && !contact.isPrimary ? (
        <ActionRows
          rows={[{ id: "remove", title: t("Remove the contact"), destructive: true, onAct: () => onRemove(contact) }]}
          disabled={model.sender.working !== undefined || done !== undefined}
        />
      ) : null}
    </ClientsSheet>
  );
}

function RemoveContactSheet({ model, contact, done: given, onClose }: SheetProps & { contact: ClientContact }) {
  const [done, setDone] = useState(given);
  const remove = async () => {
    if (await model.removeContact(contact)) setDone(t("%@ was removed", contact.name));
  };
  return (
    <ClientsSheet
      title={t("Remove %@?", contact.name)}
      text={t("They leave this client's contacts. What they signed or answered stays on file.")}
      action={t("Remove")}
      destructive
      {...progressOf(model.sender, "savingContact")}
      done={done}
      onAct={() => void remove()}
      onClose={onClose}
    />
  );
}

function ConsentSheet({ model, kind, done: given, onClose }: SheetProps & { kind: ConsentKind }) {
  const before = model.consent(kind);
  const [answer, setAnswer] = useState<"yes" | "no" | undefined>(before ? (before.granted ? "yes" : "no") : undefined);
  const [source, setSource] = useState<ConsentSource>("in_person");
  const [done, setDone] = useState(given);
  const forMessages = kind === "appointment_messages" || kind === "marketing_messages";
  const save = async () => {
    if (answer && (await model.answer(kind, answer === "yes", source))) setDone(t("Answer saved"));
  };
  return (
    <ClientsSheet
      title={consentQuestion(kind)}
      // Messages go to one person, so the answer has to be theirs.
      text={forMessages ? model.primary?.name : undefined}
      action={t("Save the answer")}
      canAct={answer !== undefined}
      {...progressOf(model.sender, "savingAnswers")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <PickGroup
        label={t("Answer")}
        options={[
          { id: "yes" as const, title: t("Yes") },
          { id: "no" as const, title: t("No") },
        ]}
        chosen={answer}
        onChoose={setAnswer}
      />
      <PickGroup label={t("How they answered")} options={consentSources.map((id) => ({ id, title: sourceName(id) }))} chosen={source} onChoose={setSource} />
    </ClientsSheet>
  );
}

function MergeSheet({ model, done: given, onClose }: SheetProps) {
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ClientRow[]>();
  const [failure, setFailure] = useState<Failure>();
  const [chosen, setChosen] = useState<ClientRow>();
  const [asked, setAsked] = useState(0);
  const [done, setDone] = useState(given);
  const text = search.trim();

  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(
      () => {
        (text ? model.find(text) : model.duplicates()).then(
          (found) => {
            if (!current) return;
            setRows(found);
            setFailure(undefined);
          },
          (error) => current && setFailure(failureOf(error)),
        );
      },
      text ? 300 : 0,
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [model, text, asked]);

  const merge = async () => {
    if (chosen && (await model.takeOver(chosen))) setDone(t("The two clients are one now"));
  };
  const name = model.client?.name ?? "";
  const shown = chosen && !rows?.some((row) => row.id === chosen.id) ? [chosen, ...(rows ?? [])] : rows;
  return (
    <ClientsSheet
      title={t("Merge with a duplicate")}
      text={name}
      warning={chosen ? t("The pets, visits, records and balance of %@ move to %@. The duplicate is removed. This cannot be undone.", chosen.name, name) : undefined}
      action={t("Merge")}
      destructive
      canAct={chosen !== undefined}
      {...progressOf(model.sender, "merging")}
      done={done}
      onAct={() => void merge()}
      onClose={onClose}
    >
      <ClientField label={t("Find the duplicate")} value={search} onChange={setSearch} placeholder={t("Owner, pet or phone")} maxLength={120} />
      {failure ? (
        <Unread failure={failure} onAgain={() => setAsked(asked + 1)} />
      ) : !shown ? (
        <HeldRows count={1} label={t("Looking for clients with the same phone")} />
      ) : shown.length === 0 ? (
        <p className="group-note">{text ? t("No client matches “%@”", text) : t("No other client has this phone number.")}</p>
      ) : (
        <div className="group">
          <h3 className="field-label group-note">{text ? t("Clients") : t("Same phone")}</h3>
          <div className="card" role="radiogroup" aria-label={t("Clients")}>
            {shown.map((row, index) => (
              <CheckedClient
                key={row.id}
                row={row}
                isChosen={row.id === chosen?.id}
                // One stop for the whole list: the chosen one, or the first.
                isTabStop={row.id === (chosen ?? shown[0])?.id}
                onChoose={() => setChosen(row)}
                onKeyDown={(event) => moveInGroup(event, shown, index, setChosen)}
              />
            ))}
          </div>
        </div>
      )}
    </ClientsSheet>
  );
}

function CheckedClient({
  row,
  isChosen,
  isTabStop,
  onChoose,
  onKeyDown,
}: {
  row: ClientRow;
  isChosen: boolean;
  isTabStop: boolean;
  onChoose: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={isChosen} tabIndex={isTabStop ? 0 : -1} className={`row duplicate${isChosen ? " chosen" : ""}`} onClick={onChoose} onKeyDown={onKeyDown}>
      <span className="row-main">
        <strong>{row.name}</strong>
        <span className="quiet">{petNames(row.pets)}</span>
        {row.phone ? <span className="quiet numbers">{words.phone(row.phone)}</span> : null}
      </span>
      <span className="duplicate-mark" aria-hidden="true" />
    </button>
  );
}

function ArchiveSheet({ model, done: given, onClose }: SheetProps) {
  // The question stays as it was asked while the page behind it moves on.
  const [wasArchived] = useState(model.client?.isArchived ?? false);
  const [done, setDone] = useState(given);
  const save = async () => {
    if (await model.setArchived(!wasArchived)) setDone(wasArchived ? t("Client restored") : t("Client archived"));
  };
  const name = model.client?.name ?? "";
  return (
    <ClientsSheet
      title={wasArchived ? t("Restore %@?", name) : t("Archive %@?", name)}
      text={wasArchived ? undefined : t("Nothing is erased. The client shows as archived until someone restores it.")}
      action={wasArchived ? t("Restore the client") : t("Archive the client")}
      destructive={!wasArchived}
      {...progressOf(model.sender, "savingClient")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    />
  );
}

