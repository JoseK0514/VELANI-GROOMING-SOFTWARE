"use client";

import { useEffect, useRef, useState } from "react";
import {
  alertCodes,
  type NoteKind,
  noteKinds,
  type PastVisit,
  type PetAlertRecord,
  type PetDocument,
  type PetNote,
  type PetPhoto,
  type PetPrice,
  type PetStatus,
  petSizes,
  type PhotoKind,
  photoKinds,
  type SalonService,
  speciesList,
} from "@/core/clients";
import { FileModel } from "@/core/clientsFile";
import { isOffice } from "@/core/clientsList";
import { dateFrom, petFactsDraft, petFields, petProblems, priceDraft, priceLineProblem, pricesFrom } from "@/core/clientsForms";
import type { PetModel } from "@/core/clientsPet";
import {
  ageText,
  dayOf,
  dayText,
  documentLine,
  documentTitle,
  noteName,
  petLine,
  photoName,
  sizeName,
  speciesName,
  statusName,
  translated,
  weightText,
} from "@/core/clientsWords";
import * as words from "@/core/dayWords";
import { type AlertCode, alertNote, type DocumentKind, nameIn, type PetAlert } from "@/core/salon";
import { outcomeName } from "@/core/stepWords";
import { currentLanguage, type Language, t } from "@/core/words";
import { ActionRows } from "./actionRows";
import { FileField, fileProgress, redrawInBrowser } from "./clientsFiles";
import { BackTo, ClientField, ClientsSheet, HeldPage, HeldRows, LanguagePick, MovingRows, Part, progressOf, StoredPicture, Unread } from "./clientsParts";
import { Arrow, CareIcon } from "./icons";
import { InfoButton } from "./info";
import { NewBooking } from "./newBooking";
import { Card, CheckRow, Fact, LinkButton, PickGroup, useModel } from "./parts";
import { OptionsMenu } from "./options";

export type PetSheet =
  | { kind: "facts" }
  | { kind: "alert" }
  | { kind: "removeAlert"; alert: PetAlertRecord }
  | { kind: "note" }
  | { kind: "prices" }
  | { kind: "document"; file?: FileModel }
  | { kind: "review"; document: PetDocument }
  | { kind: "paper"; document: PetDocument }
  | { kind: "photo"; file?: FileModel }
  | { kind: "picture"; photo: PetPhoto }
  | { kind: "status"; status: PetStatus }
  | { kind: "again" };

/** One pet: what to know before touching it, how the last grooms went, and its papers. */
export function PetPage({
  model: given,
  opening,
  done,
  onBack,
  onVisit,
}: {
  model: PetModel;
  opening?: PetSheet;
  /** For scenes: the open dialog was just confirmed. */
  done?: string;
  onBack: () => void;
  onVisit: (visitId: string) => void;
}) {
  const model = useModel(given);
  const [sheet, setSheet] = useState<PetSheet | undefined>(opening);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    void model.load();
    title.current?.focus({ preventScroll: true });
  }, [model]);

  const detail = model.detail;
  const pet = detail?.pet ?? model.known;
  const zone = model.facts.zone;
  const back = <BackTo deeper title={model.client?.name ?? t("Client")} onBack={onBack} />;
  if (!pet) {
    return (
      <div className="visit">
        <div className="visit-body">
          {back}
          {model.failure ? (
            model.failure.kind === "notFound" || model.failure.kind === "refused" ? (
              <p className="group-note">{t("This pet is not in your list.")}</p>
            ) : (
              <Unread failure={model.failure} onAgain={() => void model.load()} />
            )
          ) : (
            <HeldPage label={t("Getting the pet")} />
          )}
        </div>
      </div>
    );
  }

  const open = (next: PetSheet) => (detail ? () => setSheet(next) : undefined);
  const edit = (next: PetSheet) => (model.canEdit ? () => setSheet(next) : undefined);
  const close = () => {
    setSheet(undefined);
    model.sender.dismiss();
  };
  const facts = detail?.pet;
  const status = statusName(pet);
  const preferences = facts?.preferences ? translated(facts.preferences, facts.preferencesLanguage, facts.preferencesTranslation) : undefined;
  const missing = detail?.required.filter((one) => one.state === "missing") ?? [];
  const isActive = pet.status === "active";
  const latest = model.photos?.[0];
  return (
    <article className="visit">
      <div className="visit-body">
        {back}
        <header className="visit-head">
          <div className="title-line">
            <h1 ref={title} tabIndex={-1}>
              {pet.name}
            </h1>
            <InfoButton
              info={{
                title: t("About this page"),
                items: [
                  { head: t("Prices"), text: t("A service with no price here has the salon's price for the pet's size.") },
                ],
              }}
            />
          </div>
          <div className="pet-head">
            <div>
              <p className="client">{petLine(facts ?? pet)}</p>
              {status ? <p className="quiet">{status}</p> : null}
            </div>
            {/* The newest photo. Its room is kept while the photos are read. */}
            {model.photos?.length !== 0 && !model.restFailure && !model.failure ? (
              <div className="portrait">
                {latest ? (
                  <StoredPicture
                    portrait
                    clients={model.session.desk.clients}
                    businessId={model.salon.businessId}
                    file={{ kind: "photo", id: latest.id }}
                    label={t("Photo of %@", pet.name)}
                    onOpen={() => setSheet({ kind: "picture", photo: latest })}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        </header>
        {model.failure ? <Unread failure={model.failure} onAgain={() => void model.load()} /> : null}

        <Part title={t("Handle with care")} adds={t("Add an alert")} onAct={open({ kind: "alert" })}>
          {detail ? (
            detail.alerts.length > 0 ? (
              <MovingRows items={detail.alerts} keyOf={(alert) => alert.id}>
                {(alert) => <AlertRow alert={alert} onRemove={edit({ kind: "removeAlert", alert })} />}
              </MovingRows>
            ) : (
              <p className="group-note">{t("No alerts for this pet.")}</p>
            )
          ) : model.failure ? null : (
            <HeldRows count={1} label={t("Getting the pet")} />
          )}
        </Part>

        {detail && model.restFailure ? <Unread failure={model.restFailure} onAgain={() => void model.load()} /> : null}

        {facts ? (
          <Part title={t("About %@", facts.name)} action={t("Edit")} onAct={edit({ kind: "facts" })}>
            <Card list>
              <Fact label={t("Breed")} value={facts.breed ?? t("Not noted")} />
              <Fact label={t("Coat")} value={facts.coat ?? t("Not noted")} />
              <Fact label={t("Weight")} value={facts.weightGrams === undefined ? t("Not noted") : weightText(facts.weightGrams)} />
              <Fact
                label={t("Age")}
                value={facts.birthDate && model.today ? ageText(facts.birthDate, model.today, facts.isBirthDateApproximate) : t("Not noted")}
                note={facts.birthDate ? t("Born %@", dayText(facts.birthDate)) : undefined}
              />
              {facts.intervalWeeks !== undefined ? <Fact label={t("Comes back")} value={t("Every %lld weeks", facts.intervalWeeks)} /> : null}
              {facts.preferredGroomerId ? <Fact label={t("Preferred groomer")} value={model.facts.nameOf(facts.preferredGroomerId) ?? t("Someone who left the salon")} /> : null}
            </Card>
          </Part>
        ) : null}

        {detail ? (
          <Part title={t("Groom card")} action={isActive && model.client && model.card?.latest && isOffice(model.salon) ? t("Same as last time") : undefined} onAct={open({ kind: "again" })}>
            {preferences ? (
              <Card>
                <div className="words">
                  <strong>{t("How the client likes it")}</strong>
                  <p>{preferences.main}</p>
                  {preferences.original ? <Original text={preferences.original} /> : null}
                </div>
              </Card>
            ) : null}
            {model.card ? (
              model.card.latest || model.card.earlier.length > 0 ? (
                <ul className="card">
                  {[...(model.card.latest ? [model.card.latest] : []), ...model.card.earlier].map((visit, index) => (
                    <li key={visit.visitId}>
                      <GroomRow visit={visit} isLatest={index === 0 && model.card?.latest !== undefined} onOpen={() => onVisit(visit.visitId)} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="group-note">{t("No finished visit yet.")}</p>
              )
            ) : model.restFailure ? null : (
              <HeldRows count={2} lines={3} label={t("Getting the last grooms")} />
            )}
          </Part>
        ) : null}

        {detail ? (
          <Part title={t("Photos")} adds={model.photos ? t("Add a photo") : undefined} onAct={open({ kind: "photo" })}>
            {model.photos && zone ? (
              model.photos.length > 0 ? (
                <ul className="photos">
                  {model.photos.map((photo) => (
                    <li key={photo.id} className="arriving">
                      <StoredPicture
                        clients={model.session.desk.clients}
                        businessId={model.salon.businessId}
                        file={{ kind: "photo", id: photo.id }}
                        label={`${photoName(photo.kind)}, ${dayOf(photo.at, zone)}, ${words.time(photo.at, zone)}`}
                        onOpen={() => setSheet({ kind: "picture", photo })}
                      />
                      <span>
                        {photoName(photo.kind)}
                        <small>{dayOf(photo.at, zone)}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="group-note">{t("No photos yet.")}</p>
              )
            ) : model.restFailure ? null : (
              <HeldRows count={1} label={t("Getting the photos")} />
            )}
            {model.hasMorePhotos ? (
              <LinkButton className="under-card" disabled={model.isLoadingPhotos} onClick={() => void model.loadMorePhotos()}>
                {model.isLoadingPhotos ? t("Getting older photos") : t("Show older photos")}
              </LinkButton>
            ) : null}
          </Part>
        ) : null}

        {detail ? (
          <Part title={t("Documents")} adds={t("Add a document")} onAct={open({ kind: "document" })}>
            {missing.length > 0 ? (
              <Card list>
                {missing.map((one) => (
                  <Fact key={one.kind} label={words.documentName(one.kind)} value={t("Missing")} tone="bad" />
                ))}
              </Card>
            ) : null}
            {detail.documents.length > 0 ? (
              <MovingRows items={detail.documents} keyOf={(document) => document.id}>
                {(document) => <DocumentRow document={document} onOpen={edit({ kind: "review", document }) ?? open({ kind: "paper", document })} />}
              </MovingRows>
            ) : missing.length === 0 ? (
              <p className="group-note">{t("No documents yet.")}</p>
            ) : null}
          </Part>
        ) : null}

        {detail ? (
          <Part title={t("Notes")} adds={t("Add a note")} onAct={open({ kind: "note" })}>
            {model.notes ? (
              model.notes.length > 0 ? (
                <MovingRows items={model.notes} keyOf={(note) => note.id}>
                  {(note) => <NoteRow note={note} author={model.facts.nameOf(note.authorId)} zone={zone} />}
                </MovingRows>
              ) : (
                <p className="group-note">{t("No notes yet.")}</p>
              )
            ) : model.restFailure ? null : (
              <HeldRows count={2} label={t("Getting the notes")} />
            )}
            {model.hasMoreNotes ? (
              <LinkButton className="under-card" disabled={model.isLoadingNotes} onClick={() => void model.loadMoreNotes()}>
                {model.isLoadingNotes ? t("Getting older notes") : t("Show older notes")}
              </LinkButton>
            ) : null}
          </Part>
        ) : null}

        {detail && model.services && facts ? (
          <Part title={t("Prices for %@", facts.name)} action={t("Edit")} onAct={model.canSetPrices ? () => setSheet({ kind: "prices" }) : undefined}>
            <Prices services={model.services} prices={detail.prices} />
          </Part>
        ) : null}

        {model.canEdit ? (
          <ActionRows
            rows={
              isActive
                ? [
                    { id: "archived", title: t("%@ no longer comes", pet.name), onAct: () => setSheet({ kind: "status", status: "archived" }) },
                    { id: "deceased", title: t("%@ passed away", pet.name), onAct: () => setSheet({ kind: "status", status: "deceased" }) },
                  ]
                : [{ id: "active", title: t("%@ comes to the salon again", pet.name), onAct: () => setSheet({ kind: "status", status: "active" }) }]
            }
          />
        ) : null}
      </div>

      {detail && sheet?.kind === "facts" ? <FactsSheet model={model} done={done} onClose={close} /> : null}
      {sheet?.kind === "alert" ? <AlertSheet model={model} done={done} onClose={close} /> : null}
      {sheet?.kind === "removeAlert" ? <RemoveAlertSheet model={model} alert={sheet.alert} done={done} onClose={close} /> : null}
      {sheet?.kind === "note" ? <NoteSheet model={model} done={done} onClose={close} /> : null}
      {sheet?.kind === "prices" && model.services ? <PricesSheet model={model} done={done} onClose={close} /> : null}
      {sheet?.kind === "document" ? <DocumentSheet model={model} file={sheet.file} done={done} onClose={close} /> : null}
      {sheet?.kind === "review" ? <ReviewSheet model={model} document={sheet.document} done={done} onClose={close} /> : null}
      {sheet?.kind === "paper" ? (
        <ClientsSheet title={documentTitle(sheet.document)} text={documentLine(sheet.document.state, sheet.document.expiresOn).text} onClose={close}>
          <StoredPicture whole clients={model.session.desk.clients} businessId={model.salon.businessId} file={{ kind: "document", id: sheet.document.id }} label={documentTitle(sheet.document)} />
        </ClientsSheet>
      ) : null}
      {sheet?.kind === "photo" ? <PhotoSheet model={model} file={sheet.file} done={done} onClose={close} /> : null}
      {sheet?.kind === "picture" ? (
        <ClientsSheet title={photoName(sheet.photo.kind)} text={zone ? `${dayOf(sheet.photo.at, zone)}, ${words.time(sheet.photo.at, zone)}` : undefined} onClose={close}>
          <StoredPicture whole clients={model.session.desk.clients} businessId={model.salon.businessId} file={{ kind: "photo", id: sheet.photo.id }} label={photoName(sheet.photo.kind)} />
        </ClientsSheet>
      ) : null}
      {sheet?.kind === "again" && model.client ? <NewBooking session={model.session} salon={model.salon} customerId={model.client.id} petId={pet.id} again={{}} onClose={close} /> : null}
      {sheet?.kind === "status" ? <StatusSheet model={model} status={sheet.status} done={done} onClose={close} /> : null}
    </article>
  );
}

// ── Rows ────────────────────────────────────────────────────────────────────

/** The words as they were written, under their automatic translation. */
function Original({ text }: { text: string }) {
  return (
    <>
      <small>{t("Translated automatically. As it was written:")}</small>
      <small>{text}</small>
    </>
  );
}

function AlertRow({ alert, onRemove }: { alert: PetAlert; onRemove?: () => void }) {
  const note = alertNote(alert, currentLanguage());
  const name = alert.code === "other" && note ? note.main : words.alertName(alert.code);
  return (
    <div className="alert">
      <CareIcon />
      <div>
        <strong>
          <span className="hidden-words">{t("Alert")}: </span>
          {name}
        </strong>
        {alert.code !== "other" && note ? <span>{note.main}</span> : null}
        {note?.original ? <Original text={note.original} /> : null}
      </div>
      {onRemove ? (
        <OptionsMenu label={t("Options for %@", name)} groups={[[{ id: "remove", title: t("Remove the alert"), destructive: true, onAct: onRemove }]]} />
      ) : null}
    </div>
  );
}

function GroomRow({ visit, isLatest, onOpen }: { visit: PastVisit; isLatest: boolean; onOpen: () => void }) {
  const notPerformed = visit.outcome === "not_performed";
  return (
    <button type="button" className="row" onClick={onOpen}>
      <span className="row-main">
        <strong>{dayText(visit.serviceDate)}</strong>
        {isLatest ? <span className="quiet">{t("Last visit")}</span> : null}
        <span>{words.serviceNames(visit.services)}</span>
        {visit.outcome && visit.outcome !== "complete" ? <span className={notPerformed ? "bad" : "warning"}>{outcomeName(visit.outcome)}</span> : null}
      </span>
      <Arrow />
    </button>
  );
}

function DocumentRow({ document, onOpen }: { document: PetDocument; onOpen?: () => void }) {
  const line = documentLine(document.state, document.expiresOn);
  const inside = (
    <span className="row-main">
      <span className="plain-name">{documentTitle(document)}</span>
      <span className={line.tone}>{line.text}</span>
      {document.state === "rejected" && document.rejectionReason ? <span className="quiet">{document.rejectionReason}</span> : null}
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

function NoteRow({ note, author, zone }: { note: PetNote; author?: string; zone?: string }) {
  const text = translated(note.text, note.language, note.translation);
  return (
    <div className="words">
      <strong>{noteName(note.kind)}</strong>
      <p>{text.main}</p>
      {text.original ? <Original text={text.original} /> : null}
      {zone ? <small>{[author, dayOf(note.at, zone)].filter(Boolean).join(", ")}</small> : null}
    </div>
  );
}

function Prices({ services, prices }: { services: SalonService[]; prices: PetPrice[] }) {
  const own = prices.flatMap((price) => {
    const service = services.find((one) => one.id === price.serviceId);
    return service ? [{ price, service }] : [];
  });
  if (own.length === 0) return <p className="group-note">{t("The salon's prices for this size.")}</p>;
  return (
    <Card list>
      {own.map(({ price, service }) => (
        <Fact
          key={service.id}
          label={nameIn(service.name, currentLanguage())}
          value={price.priceCents === undefined ? t("The salon's price") : words.money(price.priceCents)}
          note={price.minutes === undefined ? undefined : t("%lld minutes", price.minutes)}
        />
      ))}
    </Card>
  );
}

// ── Dialogs ─────────────────────────────────────────────────────────────────

interface SheetProps {
  model: PetModel;
  done?: string;
  onClose: () => void;
}

function FactsSheet({ model, done: given, onClose }: SheetProps) {
  const [before] = useState(model.detail!.pet);
  const [draft, setDraft] = useState(() => petFactsDraft(before, currentLanguage()));
  const [done, setDone] = useState(given);
  const change = (some: Partial<typeof draft>) => setDraft({ ...draft, ...some });
  const today = model.today ?? "9999-12-31";
  const problems = petProblems(draft, today);
  const fields = petFields(draft, before, today);
  const groomers = model.facts.staff.filter((member) => member.isGroomer);
  const save = async () => {
    if (fields && (await model.save(fields))) setDone(t("%@ is saved", fields.name));
  };
  return (
    <ClientsSheet
      title={t("Edit %@", before.name)}
      action={t("Save")}
      canAct={fields !== undefined}
      {...progressOf(model.sender, "savingPet")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <ClientField label={t("Name")} value={draft.name} onChange={(name) => change({ name })} maxLength={120} />
      <PickGroup label={t("Kind of animal")} options={speciesList.map((id) => ({ id, title: speciesName(id) }))} chosen={draft.species} onChoose={(species) => change({ species })} />
      <PickGroup label={t("Size")} options={petSizes.map((id) => ({ id, title: sizeName(id) }))} chosen={draft.size} onChoose={(size) => change({ size })} />
      <ClientField label={t("Breed")} value={draft.breed} onChange={(breed) => change({ breed })} maxLength={120} />
      <ClientField label={t("Coat")} value={draft.coat} onChange={(coat) => change({ coat })} maxLength={120} placeholder={t("Curly, double, long")} />
      <ClientField
        label={t("Weight in pounds")}
        kind="number"
        value={draft.pounds}
        onChange={(pounds) => change({ pounds })}
        maxLength={7}
        problem={problems.includes("pounds") ? t("Write a number, such as 62 or 7.5.") : undefined}
      />
      <ClientField
        label={t("Birth date")}
        kind="date"
        value={draft.birthDate}
        onChange={(birthDate) => change({ birthDate })}
        problem={problems.includes("birthDate") ? t("A birth date is today or earlier.") : undefined}
      />
      <div className="card">
        <CheckRow title={t("The date is a guess")} checked={draft.isBirthDateApproximate} onToggle={() => change({ isBirthDateApproximate: !draft.isBirthDateApproximate })} />
      </div>
      <ClientField label={t("How the client likes it")} kind="lines" value={draft.preferences} onChange={(preferences) => change({ preferences })} maxLength={4000} />
      {draft.preferences.trim() ? (
        <LanguagePick label={t("Written in")} chosen={draft.preferencesLanguage} onChoose={(preferencesLanguage) => change({ preferencesLanguage })} />
      ) : null}
      <ClientField
        label={t("Weeks between visits")}
        kind="number"
        value={draft.weeks}
        onChange={(weeks) => change({ weeks })}
        maxLength={3}
        problem={problems.includes("weeks") ? t("Write a whole number of weeks.") : undefined}
      />
      {groomers.length > 0 ? (
        <PickGroup
          label={t("Preferred groomer")}
          options={[{ id: "", title: t("Anyone") }, ...groomers.map((member) => ({ id: member.id, title: member.name }))]}
          chosen={draft.preferredGroomerId ?? ""}
          onChoose={(id) => change({ preferredGroomerId: id || undefined })}
        />
      ) : null}
    </ClientsSheet>
  );
}

function AlertSheet({ model, done: given, onClose }: SheetProps) {
  const [code, setCode] = useState<AlertCode>();
  const [detail, setDetail] = useState("");
  const [language, setLanguage] = useState<Language>(currentLanguage());
  const [done, setDone] = useState(given);
  // The choices stay as they were when the dialog opened, so the chosen one is still there after it is saved.
  const [codes] = useState(() => alertCodes.filter(model.codesLeft));
  const save = async () => {
    if (code && (await model.addAlert(code, detail, language))) setDone(t("Alert added"));
  };
  return (
    <ClientsSheet
      title={t("Add an alert")}
      action={t("Add alert")}
      canAct={code !== undefined && (code !== "other" || detail.trim() !== "")}
      {...progressOf(model.sender, "addingAlert")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <PickGroup label={t("What to know")} options={codes.map((id) => ({ id, title: id === "other" ? t("Something else") : words.alertName(id) }))} chosen={code} onChoose={setCode} />
      <ClientField
        label={code === "other" ? t("What it is") : t("More about it")}
        kind="lines"
        value={detail}
        onChange={setDetail}
        maxLength={500}
        placeholder={code === "other" ? undefined : t("When it happens, what helps")}
      />
      {detail.trim() ? <LanguagePick label={t("Written in")} chosen={language} onChoose={setLanguage} /> : null}
    </ClientsSheet>
  );
}

function RemoveAlertSheet({ model, alert, done: given, onClose }: SheetProps & { alert: PetAlertRecord }) {
  const [done, setDone] = useState(given);
  const remove = async () => {
    if (await model.removeAlert(alert.id)) setDone(t("Alert removed"));
  };
  return (
    <ClientsSheet
      title={t("Remove this alert?")}
      text={t("%@ will no longer show before a groom.", words.alertName(alert.code))}
      action={t("Remove alert")}
      destructive
      {...progressOf(model.sender, "removingAlert")}
      done={done}
      onAct={() => void remove()}
      onClose={onClose}
    />
  );
}

function NoteSheet({ model, done: given, onClose }: SheetProps) {
  const [kind, setKind] = useState<NoteKind>("internal");
  const [text, setText] = useState("");
  const [language, setLanguage] = useState<Language>(currentLanguage());
  const [done, setDone] = useState(given);
  const save = async () => {
    if (await model.addNote(kind, text, language)) setDone(t("Note saved"));
  };
  return (
    <ClientsSheet
      title={t("Add a note")}
      text={t("A saved note cannot be changed or erased.")}
      action={t("Save the note")}
      canAct={text.trim() !== ""}
      {...progressOf(model.sender, "savingNote")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <ClientField label={t("Note")} kind="lines" value={text} onChange={setText} maxLength={4000} focus />
      <LanguagePick label={t("Written in")} chosen={language} onChoose={setLanguage} />
      <PickGroup label={t("What it is about")} options={noteKinds.map((id) => ({ id, title: noteName(id) }))} chosen={kind} onChoose={setKind} />
    </ClientsSheet>
  );
}

function PricesSheet({ model, done: given, onClose }: SheetProps) {
  const services = model.services ?? [];
  const [before] = useState(model.detail?.prices ?? []);
  const [lines, setLines] = useState(() => priceDraft(services, before));
  const [done, setDone] = useState(given);
  const prices = pricesFrom(lines, before);
  const size = model.detail?.pet.size;
  const change = (serviceId: string, some: { dollars?: string; minutes?: string }) => setLines(lines.map((line) => (line.serviceId === serviceId ? { ...line, ...some } : line)));
  const save = async () => {
    if (prices && (await model.setPrices(prices))) setDone(t("Prices saved"));
  };
  return (
    <ClientsSheet
      title={t("Prices for %@", model.detail?.pet.name ?? "")}
      info={{ title: t("About these prices"), items: [{ text: t("Leave a field empty to use the salon's price or time.") }] }}
      action={t("Save the prices")}
      canAct={prices !== undefined}
      {...progressOf(model.sender, "savingPrices")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      {services.length === 0 ? <p className="group-note">{t("The salon has no services yet.")}</p> : null}
      {lines.map((line) => {
        const service = services.find((one) => one.id === line.serviceId);
        const usual = service?.prices.find((price) => price.size === size);
        const name = service ? nameIn(service.name, currentLanguage()) : "";
        return (
          <fieldset className="pet-price" key={line.serviceId}>
            <legend>{name}</legend>
            <ClientField label={t("Price in dollars")} kind="number" value={line.dollars} onChange={(dollars) => change(line.serviceId, { dollars })} maxLength={11} placeholder={usual ? words.price(usual.fromCents, usual.toCents) : undefined} />
            <ClientField label={t("Minutes")} kind="number" value={line.minutes} onChange={(minutes) => change(line.serviceId, { minutes })} maxLength={4} />
            {priceLineProblem(line) ? <p className="field-note bad arriving">{t("Write a price such as 45 or 45.50, and whole minutes.")}</p> : null}
          </fieldset>
        );
      })}
    </ClientsSheet>
  );
}

function DocumentSheet({ model, file: given, done: givenDone, onClose }: SheetProps & { file?: FileModel }) {
  const [made] = useState(() => given ?? new FileModel(model.session, model.salon, "document", redrawInBrowser));
  const file = useModel(made);
  const [kind, setKind] = useState<DocumentKind>("vaccination_record");
  const [label, setLabel] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [done, setDone] = useState(givenDone);
  const save = async () => {
    const saved = await file.send((uploadId) => ({
      kind: "addDocument",
      petId: model.petId,
      document: kind,
      uploadId,
      label: kind === "other" ? label.trim() || undefined : undefined,
      expiresOn: dateFrom(expiresOn),
    }));
    if (!saved) return;
    setDone(t("Document saved"));
    model.tookFile();
  };
  return (
    <ClientsSheet
      title={t("Add a document")}
      action={t("Save the document")}
      canAct={file.file !== undefined && !file.isBusy && (kind !== "other" || label.trim() !== "")}
      {...fileProgress(file, "addingDocument")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <FileField model={file} label={t("Photo or PDF")} takesPDF />
      <PickGroup label={t("What it is")} options={(["vaccination_record", "other"] as const).map((id) => ({ id, title: words.documentName(id) }))} chosen={kind} onChoose={setKind} />
      {kind === "other" ? <ClientField label={t("Name of the document")} value={label} onChange={setLabel} maxLength={500} /> : null}
      <ClientField label={t("Expires on (optional)")} kind="date" value={expiresOn} onChange={setExpiresOn} />
    </ClientsSheet>
  );
}

function ReviewSheet({ model, document, done: given, onClose }: SheetProps & { document: PetDocument }) {
  const [expiresOn, setExpiresOn] = useState(document.expiresOn ?? "");
  const [reason, setReason] = useState("");
  const [refusing, setRefusing] = useState(false);
  const [done, setDone] = useState(given);
  const [tried, setTried] = useState(false);
  const lacksDate = document.kind === "vaccination_record" && dateFrom(expiresOn) === undefined;
  const save = async () => {
    if (refusing) {
      if (await model.refuseDocument(document.id, reason)) setDone(t("Marked as not accepted"));
    } else if (lacksDate) {
      setTried(true);
    } else if (await model.acceptDocument(document.id, dateFrom(expiresOn))) {
      setDone(t("Document accepted"));
    }
  };
  const line = documentLine(document.state, document.expiresOn);
  return (
    <ClientsSheet
      title={documentTitle(document)}
      text={line.text}
      action={refusing ? t("Do not accept") : t("Accept the document")}
      destructive={refusing}
      canAct={!refusing || reason.trim() !== ""}
      {...progressOf(model.sender, "reviewing")}
      done={done}
      extra={
        <LinkButton className="under-button" disabled={model.sender.working !== undefined || done !== undefined} onClick={() => setRefusing(!refusing)}>
          {refusing ? t("Back to accepting it") : t("Something is wrong with it")}
        </LinkButton>
      }
      onAct={() => void save()}
      onClose={onClose}
    >
      <StoredPicture whole clients={model.session.desk.clients} businessId={model.salon.businessId} file={{ kind: "document", id: document.id }} label={documentTitle(document)} />
      {refusing ? (
        <div className="arriving" key="reason">
          <ClientField label={t("What is wrong")} kind="lines" value={reason} onChange={setReason} maxLength={500} focus placeholder={t("The date cannot be read")} />
        </div>
      ) : (
        <div className="arriving" key="date">
          <ClientField label={t("Expires on")} kind="date" value={expiresOn} onChange={setExpiresOn} problem={tried && lacksDate ? t("Write the date the record expires.") : undefined} />
        </div>
      )}
    </ClientsSheet>
  );
}

function PhotoSheet({ model, file: given, done: givenDone, onClose }: SheetProps & { file?: FileModel }) {
  const [made] = useState(() => given ?? new FileModel(model.session, model.salon, "photo", redrawInBrowser));
  const file = useModel(made);
  const [visit] = useState(model.latestVisit);
  const [kind, setKind] = useState<PhotoKind>("condition");
  const [done, setDone] = useState(givenDone);
  const zone = model.facts.zone;
  const save = async () => {
    if (!(await file.send((uploadId) => ({ kind: "addPhoto", petId: model.petId, photo: kind, uploadId, visitId: visit?.visitId })))) return;
    setDone(t("Photo saved"));
    model.tookFile();
  };
  return (
    <ClientsSheet
      title={t("Add a photo")}
      text={visit && zone ? t("For the visit on %@", dayOf(visit.at, zone)) : undefined}
      action={t("Save the photo")}
      canAct={file.file !== undefined && !file.isBusy}
      {...fileProgress(file, "addingPhoto")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <FileField model={file} label={t("Photo")} />
      <div className="group">
        <PickGroup label={t("When it was taken")} options={photoKinds.map((id) => ({ id, title: photoName(id) }))} chosen={kind} onChoose={setKind} />
        {kind === "report_card" && !model.allows("report_card_photos") ? (
          <p className="group-note warning arriving">{t("This client has not said yes to photos for the report card.")}</p>
        ) : null}
      </div>
    </ClientsSheet>
  );
}

function StatusSheet({ model, status, done: given, onClose }: SheetProps & { status: PetStatus }) {
  const [done, setDone] = useState(given);
  const name = model.detail?.pet.name ?? "";
  const save = async () => {
    if (await model.setStatus(status)) setDone(t("Saved"));
  };
  const back = status === "active";
  return (
    <ClientsSheet
      title={back ? t("Does %@ come again?", name) : status === "archived" ? t("%@ no longer comes?", name) : t("%@ passed away?", name)}
      text={back ? undefined : t("No new visits can be booked for %@. Every visit and document stays on file.", name)}
      action={t("Save")}
      {...progressOf(model.sender, "savingPet")}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    />
  );
}
