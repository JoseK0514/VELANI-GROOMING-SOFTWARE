"use client";

import type { ReactNode } from "react";
import type { Membership } from "@/core/account";
import { FileModel, type FileStart } from "@/core/clientsFile";
import { type ClientDraft, emptyClient } from "@/core/clientsForms";
import { ClientListModel } from "@/core/clientsList";
import { NewClientModel } from "@/core/clientsNew";
import { type ClientsCall, ScriptedClients } from "@/core/clientsScripted";
import type { ClientsWork } from "@/core/clientsSend";
import type { Failure } from "@/core/failure";
import type { Session } from "@/core/session";
import { t } from "@/core/words";
import { Clients, type ClientsProps } from "@/ui/clients";
import { Router } from "@/ui/router";
import { Shell } from "@/ui/shell";
import { madeUpBooking } from "./booking";
import * as some from "./clientsSample";
import { dogDrawing } from "./drawing";
import * as sample from "./sample";
import { world } from "./stage";

type Opened = NonNullable<ClientsProps["scene"]>;

interface Scene extends Partial<Omit<Opened, "now" | "list" | "form" | "file">> {
  as?: Membership;
  search?: string;
  /** A salon with no clients. */
  empty?: boolean;
  /** Answers that never come. */
  waiting?: ClientsCall[];
  /** Clients who still owe money from earlier visits. */
  owes?: boolean;
  fails?: [ClientsCall, Failure][];
  form?: Partial<ClientDraft>;
  formWorking?: ClientsWork;
  /** Why the new client did not go through. */
  formTrouble?: Failure;
  /** The client is saved and one answer is not. */
  answersLeft?: boolean;
  file?: { purpose: "document" | "photo"; start: FileStart };
}

function clients(path: string, scene: Scene = {}): ReactNode {
  const as = scene.as ?? sample.owner;
  const api = new ScriptedClients(scene.empty ? {} : scene.owes ? some.owing : { ...some.script });
  for (const call of scene.waiting ?? []) api.hold(call);
  for (const [call, failure] of scene.fails ?? []) api.fail(call, failure);
  const made = world(sample.person({ salons: [as] }), undefined, sample.busyDay, [...sample.everyVisit, ...some.unpaidVisits], { clients: api, booking: madeUpBooking() });
  api.script.salon = made.salon;
  const { session } = made;
  const router = new Router(path);
  const file = scene.file ? new FileModel(session, as, scene.file.purpose, async () => undefined, scene.file.start) : undefined;
  const opened: Opened = {
    now: sample.now,
    list: scene.search ? new ClientListModel(session, as, { search: scene.search }) : undefined,
    clientSheet: scene.clientSheet,
    petSheet: scene.file && file ? { kind: scene.file.purpose, file } : scene.petSheet,
    form: scene.form ? form(session, as, scene) : undefined,
    working: scene.working,
    done: scene.done,
  };
  return (
    <Shell session={session} salon={as} router={router} memory={made.memory}>
      <Clients session={session} salon={as} router={router} memory={made.memory} scene={opened} />
    </Shell>
  );
}

function form(session: Session, as: Membership, scene: Scene): NewClientModel {
  const model = new NewClientModel(session, as, { draft: { ...emptyClient, ...scene.form } });
  model.sender.working = scene.formWorking;
  if (scene.formTrouble) model.sender.trouble = { work: "addingClient", failure: scene.formTrouble };
  if (scene.answersLeft) {
    model.created = { client: { ...some.maria, name: scene.form?.name ?? "" }, pet: some.maxRow };
    model.sender.trouble = { work: "savingAnswers", failure: { kind: "noAnswer" } };
  }
  return model;
}

const maria = `/clients/${some.maria.id}`;
const max = `${maria}/pets/${some.maxRow.id}`;
const elena: Partial<ClientDraft> = { name: "Elena Cruz Vega", phone: "787 555 0120", pet: { name: "Toby", species: "dog", size: "small" }, messages: "yes", channel: "whatsapp", photos: "yes" };
const record = () => ({ bytes: new Blob([new Uint8Array(3_400_000)]), type: "application/pdf" as const });
const snapshot = () => ({ bytes: new Blob([dogDrawing("#c99a69", "#a5764a")], { type: "image/svg+xml" }), type: "image/jpeg" as const });

/** Pictures of clients, their pets and their files. List each name in scripts/scenes/clients.txt too. */
export const clientsScenes: Record<string, () => ReactNode> = {
  // The list
  clients: () => clients("/clients"),
  clientsLoading: () => clients("/clients", { waiting: ["clients"] }),
  clientsEmpty: () => clients("/clients", { empty: true }),
  clientsNoMatch: () => clients("/clients", { search: "Canela" }),
  clientsOffline: () => clients("/clients", { fails: [["clients", { kind: "offline" }]] }),
  clientsGroomerEmpty: () => clients("/clients", { as: sample.groomer, empty: true }),
  // A new client
  clientsNew: () => clients("/clients/new", { form: {} }),
  clientsNewSamePhone: () => clients("/clients/new", { form: { ...elena, phone: "787 555 0142" } }),
  clientsNewSaving: () => clients("/clients/new", { form: elena, formWorking: "addingClient" }),
  clientsNewSaved: () => clients("/clients/new", { form: elena, done: t("%@ is a client now", "Elena Cruz Vega") }),
  clientsNewNotConfirmed: () => clients("/clients/new", { form: elena, formTrouble: { kind: "noAnswer" } }),
  clientsNewAnswersLeft: () => clients("/clients/new", { form: elena, answersLeft: true }),
  // A client's page
  clientsClient: () => clients(maria),
  clientsClientLoading: () => clients(maria, { waiting: ["client"] }),
  clientsOwes: () => clients(maria, { owes: true }),
  clientsOwesMany: () => clients(`/clients/${some.long.id}`, { owes: true }),
  clientsClientGroomer: () => clients(maria, { as: sample.groomer }),
  clientsLongNames: () => clients(`/clients/${some.long.id}`),
  clientsContact: () => clients(maria, { clientSheet: { kind: "contact", contact: some.carlos } }),
  clientsContactSaving: () => clients(maria, { clientSheet: { kind: "contact", contact: some.carlos }, working: "savingContact" }),
  clientsContactSaved: () => clients(maria, { clientSheet: { kind: "contact", contact: some.carlos }, done: t("Contact saved") }),
  clientsAnswer: () => clients(maria, { clientSheet: { kind: "consent", consent: "marketing_messages" } }),
  clientsSign: () => clients(maria, { clientSheet: { kind: "sign", agreement: some.waiver } }),
  clientsSigned: () => clients(maria, { clientSheet: { kind: "sign", agreement: some.waiver }, done: t("Signed by %@", some.maria.name) }),
  clientsMerge: () => clients(`/clients/${some.twin.id}`, { clientSheet: { kind: "merge" } }),
  // A pet's page
  clientsPet: () => clients(max),
  clientsPetLoading: () => clients(max, { waiting: ["pet"] }),
  clientsPetNew: () => clients(`${maria}/pets/${some.newRow.id}`),
  clientsPetGroomer: () => clients(max, { as: sample.groomer }),
  clientsPetLongNames: () => clients(`/clients/${some.long.id}/pets/${some.longRow.id}`),
  clientsPetEdit: () => clients(max, { petSheet: { kind: "facts" } }),
  clientsAlert: () => clients(max, { petSheet: { kind: "alert" } }),
  clientsAlertRemoving: () => clients(max, { petSheet: { kind: "removeAlert", alert: some.maxInFull.alerts[0]! }, working: "removingAlert" }),
  clientsAlertRemoved: () => clients(max, { petSheet: { kind: "removeAlert", alert: some.maxInFull.alerts[0]! }, done: t("Alert removed") }),
  clientsPrices: () => clients(max, { petSheet: { kind: "prices" } }),
  clientsReview: () => clients(max, { petSheet: { kind: "review", document: some.submitted } }),
  clientsPaper: () => clients(max, { as: sample.groomer, petSheet: { kind: "paper", document: some.submitted } }),
  // Files
  clientsDocument: () => clients(max, { file: { purpose: "document", start: { file: record() } } }),
  clientsDocumentSending: () => clients(max, { file: { purpose: "document", start: { file: record(), step: "sending", progress: 0.6 } } }),
  clientsDocumentFailed: () => clients(max, { file: { purpose: "document", start: { file: record(), step: "failed", failure: { kind: "noAnswer" } } } }),
  clientsDocumentTooLarge: () => clients(max, { file: { purpose: "document", start: { problem: "tooLarge" } } }),
  clientsPhoto: () => clients(max, { file: { purpose: "photo", start: { file: snapshot() } } }),
  clientsPhotoSaved: () => clients(max, { file: { purpose: "photo", start: { file: snapshot(), step: "saved", progress: 1 } }, done: t("Photo saved") }),
};
