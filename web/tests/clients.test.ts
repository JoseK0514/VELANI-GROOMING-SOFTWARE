import { contactWays } from "@/core/contactOptions";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Membership } from "@/core/account";
import { type ClientDetail, type ClientsChange, liveClients, type PetDetail, requestFor } from "@/core/clients";
import { FileModel, readyFile, typeOf } from "@/core/clientsFile";
import {
  centsFrom,
  contactDraft,
  contactFields,
  contactProblems,
  draftFrom,
  emptyClient,
  gramsFrom,
  petFactsDraft,
  petFields,
  petProblems,
  phoneNumber,
  pricesFrom,
} from "@/core/clientsForms";
import { ClientListModel, letterOf, SalonFacts } from "@/core/clientsList";
import { NewClientModel, NewPetModel } from "@/core/clientsNew";
import { ClientModel } from "@/core/clientsPage";
import { PetModel } from "@/core/clientsPet";
import { ScriptedClients } from "@/core/clientsScripted";
import { ageText, clientsNotice, owesTitle } from "@/core/clientsWords";
import { liveDesk } from "@/core/desk";
import { PlainMemory } from "@/core/memory";
import { ScriptedPayments } from "@/core/paymentsScript";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { Session } from "@/core/session";
import { VisitModel } from "@/core/visitModel";
import { setLanguage } from "@/core/words";
import * as fx from "./fixtures";

/** Clients, their pets and their files, against a salon that follows the server's rules. */

const max = { id: "p-1", name: "Max", species: "dog", size: "large", status: "active", alerts: ["bites"] } as const;
const maria: ClientDetail = {
  id: "c-1",
  name: "María Santiago",
  isArchived: false,
  version: 1,
  contacts: [
    { id: "k-1", name: "María Santiago", phone: "+17875550142", channel: "sms", language: "es", isPrimary: true, mayPickUp: true, isEmergency: false, isArchived: false, version: 1 },
    { id: "k-2", name: "Carlos Santiago", phone: "+17875550177", language: "en", isPrimary: false, mayPickUp: true, isEmergency: false, isArchived: false, version: 3 },
  ],
  pets: [{ ...max, alerts: ["bites"] }],
  noShows: 1,
  consents: [],
};
const maxInFull: PetDetail = {
  pet: { id: "p-1", clientId: "c-1", name: "Max", species: "dog", size: "large", weightGrams: 28_000, isBirthDateApproximate: false, status: "active", version: 2 },
  alerts: [{ id: "x-1", code: "bites" }],
  prices: [{ serviceId: "s-old", priceCents: 3000 }],
  documents: [{ id: "d-1", kind: "vaccination_record", state: "submitted", addedAt: fx.morning }],
  required: [{ kind: "vaccination_record", state: "submitted" }],
};
const named = (id: string, name: string, phone = "+17875550100"): ClientDetail => ({
  ...maria,
  id,
  name,
  contacts: [{ ...maria.contacts[0]!, id: `k-${id}`, name, phone }],
  pets: [],
});

const waiver = { id: "g-1", name: { en: "Grooming agreement", es: "Acuerdo de grooming" }, isRequired: true, isRetired: false, versionId: "v-2", text: { en: "Words.", es: "Palabras." } };
const signed = (id: string, versionId: string, day: number, some = {}) => ({ id, agreementId: "g-1", versionId, name: "María Santiago", at: fx.after(-day * 24 * 60), ...some });

function setup(membership: Membership = fx.salon, clients: ClientDetail[] = [maria], pageSize?: number) {
  const api = new ScriptedClients({
    agreements: [waiver, { ...waiver, id: "g-2", isRetired: true, versionId: "w-1" }],
    signatures: { "c-1": [signed("n-3", "v-2", 5), signed("n-2", "w-1", 50, { agreementId: "g-2" }), signed("n-1", "v-1", 90)] },
    photos: { "p-1": [1, 2, 3].map((day) => ({ id: `f-${day}`, kind: "condition" as const, at: fx.after(-day * 24 * 60) })) },
    clients,
    pets: [maxInFull],
    pageSize,
    visits: {
      "c-1": [
        fx.visit("a-1", "completed", { minutes: -60 * 24 * 40 }),
        fx.visit("a-2", "no_show", { minutes: -60 * 24 * 10 }),
        fx.visit("a-3", "in_progress"),
        fx.visit("a-4", "scheduled", { minutes: 60 * 24 * 7 }),
      ],
    },
  });
  const account = new ScriptedAccount(fx.person({ salons: [membership] }));
  const salon = new ScriptedSalon({ locations: [fx.sanJuan], staff: [fx.kiara, fx.sonia] });
  const session = new Session(account, salon, new PlainMemory(), { kind: "signedIn", person: account.person }, { ...liveDesk, clients: api });
  const clock = new fx.TestClock(fx.morning);
  const facts = new SalonFacts(session, membership);
  return { api, session, membership, clock, facts };
}

const noRedraw = async () => undefined;
const photo = (size = 100) => new Blob([new Uint8Array(size)]);

beforeEach(() => setLanguage("en"));

describe("What staff type about a client", () => {
  test("A phone number is kept the way the server wants it", () => {
    expect(phoneNumber("787-555-0142")).toBe("+17875550142");
    expect(phoneNumber("(787) 555-0142")).toBe("+17875550142");
    expect(phoneNumber("1 787 555 0142")).toBe("+17875550142");
    expect(phoneNumber("+34 600 555 010")).toBe("+34600555010");
    expect(phoneNumber("555-0142")).toBeUndefined();
    expect(phoneNumber("087 555 0142")).toBeUndefined();
    expect(phoneNumber("")).toBeUndefined();
  });

  test("What was searched starts the form, as a phone number or a name", () => {
    expect(draftFrom("787 555 01").phone).toBe("787 555 01");
    expect(draftFrom("787 555 01").name).toBe("");
    expect(draftFrom(" Elena ").name).toBe("Elena");
    expect(draftFrom("").language).toBe("es");
  });

  test("Messages need the phone or the email they go to", () => {
    const draft = { ...contactDraft(undefined, "es"), name: "Ana", channel: "whatsapp" as const };
    expect(contactProblems(draft)).toEqual(["channel"]);
    expect(contactProblems({ ...draft, phone: "787" })).toEqual(["phone"]);
    expect(contactFields({ ...draft, phone: "7875550163" })?.phone).toBe("+17875550163");
    expect(contactProblems({ ...draft, channel: "email", email: "ana" })).toEqual(["email"]);
    expect(contactProblems({ ...draft, channel: "email", email: "ana@rivera.example" })).toEqual([]);
  });

  test("Pounds and dollars become grams and cents, and anything else is refused", () => {
    expect(gramsFrom("62")).toBe(28_123);
    expect(gramsFrom("7,5")).toBe(3402);
    expect(gramsFrom("heavy")).toBeUndefined();
    expect(gramsFrom("0")).toBeUndefined();
    expect(centsFrom("45")).toBe(4500);
    expect(centsFrom("$45.5")).toBe(4550);
    expect(centsFrom("45.505")).toBeUndefined();
    expect(centsFrom("-4")).toBeUndefined();
  });

  test("A weight nobody touched goes back as it was, and an empty field is cleared", () => {
    const draft = petFactsDraft({ ...maxInFull.pet, breed: "Goldendoodle" }, "es");
    expect(draft.pounds).toBe("61.7");
    const fields = petFields({ ...draft, breed: " " }, maxInFull.pet, "2026-12-24");
    expect(fields?.weightGrams).toBe(28_000);
    expect(fields?.breed).toBeUndefined();
    expect(petFields({ ...draft, pounds: "50" }, maxInFull.pet, "2026-12-24")?.weightGrams).toBe(22_680);
  });

  test("No pet is born after today", () => {
    const draft = petFactsDraft(maxInFull.pet, "es");
    expect(petProblems({ ...draft, birthDate: "2026-12-25" }, "2026-12-24")).toEqual(["birthDate"]);
    expect(petProblems({ ...draft, birthDate: "2026-02-30" }, "2026-12-24")).toEqual(["birthDate"]);
    expect(petProblems({ ...draft, birthDate: "2021-04-30" }, "2026-12-24")).toEqual([]);
  });

  test("Saving prices keeps the ones for services that are not on screen", () => {
    const lines = [
      { serviceId: "s-1", dollars: "50", minutes: "" },
      { serviceId: "s-2", dollars: "", minutes: "" },
    ];
    expect(pricesFrom(lines, maxInFull.prices)).toEqual([{ serviceId: "s-old", priceCents: 3000 }, { serviceId: "s-1", priceCents: 5000, minutes: undefined }]);
    expect(pricesFrom([{ serviceId: "s-1", dollars: "a lot", minutes: "" }], [])).toBeUndefined();
  });

  test("An age is in months until two years, then in years", () => {
    expect(ageText("2025-06-30", "2026-12-24", false)).toBe("17 months");
    expect(ageText("2021-04-30", "2026-12-24", false)).toBe("5 years");
    expect(ageText("2021-04-30", "2026-12-24", true)).toBe("Around 5 years");
  });
});

describe("The list of clients", () => {
  test("Names go under their letter, with or without an accent", async () => {
    const { session, membership } = setup(fx.salon, [named("1", "Ángel Torres"), named("2", "Ana Rivera"), named("3", "3 Patas"), named("4", "Rosa Vélez")]);
    const model = new ClientListModel(session, membership);
    await model.load();
    expect(letterOf("Ángel")).toBe("A");
    expect(model.sections.map((section) => section.letter)).toEqual(["A", "R", "#"]);
    expect(model.sections[0]?.rows.map((row) => row.name)).toEqual(["Ana Rivera", "Ángel Torres"]);
  });

  test("The list reads page after page, and stops at the last one", async () => {
    const { session, membership, api } = setup(fx.salon, ["Ana", "Bea", "Carla", "Dina", "Eva"].map((name) => named(name, name)), 2);
    const model = new ClientListModel(session, membership);
    await model.load();
    expect(model.rows).toHaveLength(2);
    await model.loadMore();
    await model.loadMore();
    expect(model.rows?.map((row) => row.name)).toEqual(["Ana", "Bea", "Carla", "Dina", "Eva"]);
    expect(model.hasMore).toBe(false);
    await model.loadMore();
    expect(api.searches).toHaveLength(3);
  });

  test("Reading the list again keeps every page that was on screen", async () => {
    const { session, membership } = setup(fx.salon, ["Ana", "Bea", "Carla", "Dina", "Eva"].map((name) => named(name, name)), 2);
    const model = new ClientListModel(session, membership);
    await model.load();
    await model.loadMore();
    await model.load();
    expect(model.rows?.map((row) => row.name)).toEqual(["Ana", "Bea", "Carla", "Dina"]);
    expect(model.hasMore).toBe(true);
    // Another search starts from its first page.
    model.setSearch("a");
    await model.load();
    expect(model.rows).toHaveLength(2);
  });

  test("A name is found with or without its accents", async () => {
    const { session, membership } = setup(fx.salon, [maria, named("2", "Rosa Muñoz")]);
    const model = new ClientListModel(session, membership);
    for (const [search, name] of [["Maria", "María Santiago"], ["munoz", "Rosa Muñoz"], ["muñoz", "Rosa Muñoz"], ["santiágo", "María Santiago"]] as const) {
      model.setSearch(search);
      await model.load();
      expect([search, model.rows?.map((row) => row.name)]).toEqual([search, [name]]);
    }
  });

  test("An answer to an older search never replaces a newer one", async () => {
    const { session, membership, api } = setup(fx.salon, [maria, named("2", "Rosa Vélez")]);
    const model = new ClientListModel(session, membership);
    const release = api.hold("clients");
    model.setSearch("Rosa");
    const older = model.load();
    model.setSearch("Max");
    const newer = model.load();
    release();
    await Promise.all([older, newer]);
    expect(model.rows?.map((row) => row.name)).toEqual(["María Santiago"]);
    expect(model.shownSearch).toBe("Max");
  });

  test("A list that cannot be read again stays on screen", async () => {
    const { session, membership, api } = setup();
    const model = new ClientListModel(session, membership);
    await model.load();
    api.fail("clients", { kind: "offline" });
    await model.load();
    expect(model.rows).toHaveLength(1);
    expect(model.failure).toEqual({ kind: "offline" });
  });
});

describe("A new client", () => {
  const filled = { ...emptyClient, name: "Elena Cruz", phone: "787 555 0184", pet: { name: "Toby", species: "dog" as const, size: "small" as const } };

  test("The form needs a name, a phone number and a pet with its size", () => {
    const { session, membership } = setup();
    const model = new NewClientModel(session, membership, { draft: filled });
    expect(model.canSave).toBe(true);
    model.change({ pet: { name: "Toby", species: "dog" } });
    expect(model.canSave).toBe(false);
    model.change({ pet: filled.pet, phone: "787" });
    expect(model.canSave).toBe(false);
    expect(model.isPhoneWrong).toBe(true);
  });

  test("A phone number that another client has shows who has it, and the new client can still be added", async () => {
    const { session, membership } = setup();
    const model = new NewClientModel(session, membership, { draft: { ...filled, phone: "(787) 555-0177" } });
    await model.checkPhone();
    expect(model.matches.map((row) => row.name)).toEqual(["María Santiago"]);
    expect(await model.save()).toBe(true);
    expect(model.created?.client.name).toBe("Elena Cruz");
    expect(model.created?.pet.name).toBe("Toby");
  });

  test("Changing the phone number forgets the match", async () => {
    const { session, membership } = setup();
    const model = new NewClientModel(session, membership, { draft: { ...filled, phone: "7875550142" } });
    await model.checkPhone();
    expect(model.matches).toHaveLength(1);
    model.change({ phone: "787555014" });
    expect(model.matches).toEqual([]);
  });

  test("The answers are saved after the client, for the contact who gave them", async () => {
    const { session, membership, api } = setup();
    const model = new NewClientModel(session, membership, { draft: { ...filled, messages: "yes", channel: "whatsapp", photos: "no" } });
    expect(await model.save()).toBe(true);
    const contact = model.created?.client.contacts[0];
    expect(contact?.channel).toBe("whatsapp");
    const changes = api.received.map((one) => one.change);
    expect(changes.map((change) => (change.kind === "recordConsent" ? [change.consent, change.granted, change.contactId] : change.kind))).toEqual([
      "createClient",
      ["appointment_messages", true, contact?.id],
      ["report_card_photos", false, undefined],
      ["marketing_photos", false, undefined],
    ]);
  });

  test("A question nobody asked records nothing", async () => {
    const { session, membership, api } = setup();
    const model = new NewClientModel(session, membership, { draft: filled });
    expect(await model.save()).toBe(true);
    expect(api.received).toHaveLength(1);
    expect(model.created?.client.contacts[0]?.channel).toBeUndefined();
  });

  test("When an answer does not go through, the client stays saved and only the answers are sent again", async () => {
    const { session, membership, api } = setup();
    const model = new NewClientModel(session, membership, { draft: { ...filled, messages: "yes", photos: "yes" } });
    api.fail("apply", { kind: "offline" });
    expect(await model.save()).toBe(false);
    expect(model.created?.client.name).toBe("Elena Cruz");
    expect(model.sender.trouble).toEqual({ work: "savingAnswers", failure: { kind: "offline" } });
    api.succeed("apply");
    expect(await model.save()).toBe(true);
    expect(api.received.filter((one) => one.change.kind === "createClient")).toHaveLength(1);
    expect(api.received).toHaveLength(4);
  });

  test("A client whose answer was lost is not made twice, even when the form changed", async () => {
    const { session, membership, api } = setup();
    const model = new NewClientModel(session, membership, { draft: filled });
    api.loseAnswers(1);
    expect(await model.save()).toBe(false);
    expect(model.created).toBeUndefined();
    // It may be saved, so the form does not say it was not.
    expect(clientsNotice(model.sender.trouble!).head).toBe("Not confirmed.");
    model.change({ name: "Elena Cruz Vega" });
    expect(await model.save()).toBe(true);
    expect(api.allClients.size).toBe(2);
    // The first try is the one that was saved.
    expect(model.created?.client.name).toBe("Elena Cruz");
  });

  test("A pet is added to a client once, however often it is sent", async () => {
    const { session, membership, api } = setup();
    const model = new NewPetModel(session, membership, "c-1", { draft: { name: "Luna", species: "cat", size: "small" } });
    api.loseAnswers(1);
    expect(await model.save()).toBe(false);
    expect(await model.save()).toBe(true);
    expect(model.created?.name).toBe("Luna");
    expect(api.received[0]?.attempt).toEqual(api.received[1]?.attempt);
    expect(api.allClients.get("c-1")?.pets.map((pet) => pet.name)).toEqual(["Max", "Luna"]);
  });
});

describe("A client's page", () => {
  const open = async (membership?: Membership, clients?: ClientDetail[]) => {
    const s = setup(membership, clients);
    const model = new ClientModel(s.session, s.membership, "c-1", s.facts, { now: s.clock.read });
    await model.load();
    return { ...s, model };
  };

  test("Visits to come are apart from past ones, the latest past visit first", async () => {
    const { model } = await open();
    expect(model.coming.map((visit) => visit.id)).toEqual(["a-3", "a-4"]);
    expect(model.past.map((visit) => visit.id)).toEqual(["a-2", "a-1"]);
  });

  test("A groomer reads the page and changes nothing", async () => {
    const { model } = await open(fx.groomer);
    expect(model.client?.name).toBe("María Santiago");
    expect(model.canEdit).toBe(false);
  });

  test("Who signed what is there when the page opens again", async () => {
    const { model } = await open(fx.salon);
    expect(model.toSign.map((agreement) => agreement.id)).toEqual(["g-1"]);
    expect(model.signature(waiver)?.id).toBe("n-3");
    // An agreement no longer in use, and a text that has changed since.
    expect(model.earlierSignatures.map((one) => one.id)).toEqual(["n-2", "n-1"]);
  });

  test("A signature under an earlier text does not count for the one in force", async () => {
    const { model, api } = await open(fx.salon);
    api.stored.add("u-1");
    const sign = { kind: "sign", clientId: "c-1", versionId: "v-2", name: "Carlos Santiago", language: "es", method: "on_device", uploadId: "u-1" } as const;
    await api.apply(sign, "b-1", { key: "n-4", at: fx.morning });
    model.tookSignature();
    await model.afterChange;
    expect(model.signature(waiver)?.name).toBe("Carlos Santiago");
    expect(model.signature({ ...waiver, versionId: "v-3" })).toBeUndefined();
    expect(model.earlierSignatures.map((one) => one.id)).toEqual(["n-3", "n-2", "n-1"]);
  });

  test("Every signature is read, page after page, and a groomer asks for none", async () => {
    const office = setup(fx.salon, [maria], 1);
    const model = new ClientModel(office.session, office.membership, "c-1", office.facts, { now: office.clock.read });
    await model.load();
    expect(model.signatures).toHaveLength(3);
    const { model: theirs, api } = await open(fx.groomer);
    expect(api.calls).not.toContain("signatures");
    expect([theirs.signatures, theirs.restFailure]).toEqual([[], undefined]);
  });

  test("A contact that somebody else changed first is not overwritten", async () => {
    const { model, api } = await open();
    const carlos = model.contacts[1]!;
    api.allClients.set("c-1", { ...maria, contacts: [maria.contacts[0]!, { ...maria.contacts[1]!, name: "Carlos S.", version: 4 }] });
    expect(await model.saveContact(contactFields({ ...contactDraft(carlos, "es"), name: "Carlitos" })!, carlos)).toBe(false);
    expect(clientsNotice(model.sender.trouble!).head).toBe("Already changed.");
    expect(model.contacts[1]?.name).toBe("Carlos S.");
  });

  test("The main contact cannot be removed until another one takes the place", async () => {
    const { model } = await open();
    expect(await model.removeContact(model.primary!)).toBe(false);
    expect(clientsNotice(model.sender.trouble!).detail).toBe("Make another person the main contact first.");
    const carlos = model.contacts[1]!;
    expect(await model.saveContact(contactFields({ ...contactDraft(carlos, "es"), isPrimary: true })!, carlos)).toBe(true);
    await model.afterChange;
    expect(model.primary?.name).toBe("Carlos Santiago");
  });

  test("The answer about messages is the main contact's, and the latest one counts", async () => {
    const { model, clock } = await open();
    expect(model.consent("appointment_messages")).toBeUndefined();
    expect(await model.answer("appointment_messages", true, "phone")).toBe(true);
    await model.afterChange;
    expect(model.consent("appointment_messages")).toMatchObject({ granted: true, source: "phone", contactId: "k-1" });
    clock.now = fx.after(5);
    expect(await model.answer("appointment_messages", false, "in_person")).toBe(true);
    await model.afterChange;
    expect(model.consent("appointment_messages")?.granted).toBe(false);
    // Another main contact has not been asked.
    const carlos = model.contacts[1]!;
    await model.saveContact(contactFields({ ...contactDraft(carlos, "es"), isPrimary: true })!, carlos);
    await model.afterChange;
    expect(model.consent("appointment_messages")).toBeUndefined();
  });

  test("Merging moves everything to the client on screen", async () => {
    const twin: ClientDetail = { ...named("c-2", "Maria S.", "+17875550142"), pets: [{ ...max, id: "p-9", name: "Luna", alerts: [] }] };
    const { model, api } = await open(fx.salon, [maria, twin]);
    const found = await model.duplicates();
    expect(found.map((row) => row.name)).toEqual(["Maria S."]);
    expect(await model.takeOver(found[0]!)).toBe(true);
    await model.afterChange;
    expect(model.client?.pets.map((pet) => pet.name)).toEqual(["Max", "Luna"]);
    expect(model.primary?.name).toBe("María Santiago");
    expect(api.allClients.get("c-2")?.mergedInto).toBe("c-1");
  });

  test("What a client owes is added up, and moves with the client in a merge", async () => {
    const owing = { ...maria, unpaid: [{ id: "a-2", serviceDate: "2026-12-14", petName: "Max", dueCents: 3000 }] };
    const other = { ...named("c-2", "Maria Santiago"), unpaid: [{ id: "a-9", serviceDate: "2026-10-01", petName: "Lola", dueCents: 1500 }] };
    const { model, api } = await open(fx.salon, [owing, other]);
    expect(owesTitle(model.client?.unpaid)).toBe("Owes $30.00");
    expect(await model.takeOver({ id: other.id, name: other.name, isArchived: false, pets: [] })).toBe(true);
    await model.afterChange;
    expect(model.client?.unpaid?.map((visit) => visit.petName)).toEqual(["Lola", "Max"]);
    expect(owesTitle(model.client?.unpaid)).toBe("Owes $45.00");
    expect(api.allClients.get("c-2")?.unpaid).toEqual([]);
  });

  test("Nothing is said when nothing is owed, or to a groomer", () => {
    expect(owesTitle([])).toBeUndefined();
    expect(owesTitle(undefined)).toBeUndefined();
  });

  test("The page no longer says a visit is owed once it was paid", async () => {
    const owing = { ...maria, unpaid: [{ id: "a-1", serviceDate: "2026-11-14", petName: "Max", dueCents: 4500 }] };
    const { model, api, membership } = await open(fx.salon, [owing]);
    const left = fx.visit("a-1", "completed", { dueCents: 4500 });
    const salon = new ScriptedSalon({
      visits: [{ visit: left, contacts: [], events: [], acceptedTotalCents: 4500, missingAgreements: [], missingDocuments: [], services: [] }],
    });
    api.script.salon = salon;
    const person = fx.person({ salons: [membership] });
    const desk = { ...liveDesk, payments: new ScriptedPayments(salon, "m-1") };
    const atCounter = new Session(new ScriptedAccount(person), salon, new PlainMemory(), { kind: "signedIn", person }, desk);
    const visit = new VisitModel(atCounter, membership, "a-1", { onChange: () => model.tookVisit() });
    await visit.load();
    visit.payments.open({ kind: "takePayment" }, []);
    visit.payments.draft!.choice = "cash";
    expect(await visit.payments.finish()).toBe("saved");
    await vi.waitFor(() => expect(model.client?.unpaid).toEqual([]));
  });

  test("A change made right after another one starts from what the first one saved", async () => {
    const { model } = await open();
    expect(await model.rename("María S.")).toBe(true);
    expect(await model.rename("María Santiago Vega")).toBe(true);
    await model.afterChange;
    expect(model.client?.name).toBe("María Santiago Vega");
  });
});

describe("A pet's page", () => {
  const open = async (membership?: Membership) => {
    const s = setup(membership);
    const model = new PetModel(s.session, s.membership, "p-1", s.facts, { now: s.clock.read });
    await model.load();
    return { ...s, model };
  };

  test("New photos belong to the latest visit that has begun", async () => {
    const { model } = await open();
    expect(model.latestVisit?.visitId).toBe("a-3");
  });

  test("Every photo of the pet is listed, the newest first, page after page", async () => {
    const s = setup(fx.salon, [maria], 2);
    const model = new PetModel(s.session, s.membership, "p-1", s.facts, { now: s.clock.read });
    await model.load();
    expect(model.photos?.map((one) => one.id)).toEqual(["f-1", "f-2"]);
    await model.loadMorePhotos();
    expect(model.photos?.map((one) => one.id)).toEqual(["f-1", "f-2", "f-3"]);
    expect(model.hasMorePhotos).toBe(false);
  });

  test("A photo added without a visit is on the page", async () => {
    const { model, api } = await open();
    api.stored.add("u-1");
    await api.apply({ kind: "addPhoto", petId: "p-1", photo: "report_card", uploadId: "u-1" }, "b-1", { key: "f-0", at: fx.morning });
    model.tookFile();
    await model.afterChange;
    expect(model.photos?.[0]).toMatchObject({ id: "f-0", kind: "report_card" });
  });

  test("An alert is offered once, except one the salon writes itself", async () => {
    const { model } = await open();
    expect(model.codesLeft("bites")).toBe(false);
    expect(model.codesLeft("other")).toBe(true);
    expect(await model.addAlert("bites", "", "es")).toBe(false);
    expect(clientsNotice(model.sender.trouble!).detail).toBe("This pet already has that alert.");
  });

  test("Only an owner sets a pet's prices, and a groomer edits no facts", async () => {
    expect((await open()).model.canSetPrices).toBe(true);
    const desk = (await open(fx.frontDesk)).model;
    expect([desk.canSetPrices, desk.canEdit]).toEqual([false, true]);
    expect((await open(fx.groomer)).model.canEdit).toBe(false);
  });

  test("A vaccination record is accepted with the date it expires", async () => {
    const { model } = await open();
    expect(await model.acceptDocument("d-1", undefined)).toBe(false);
    expect(clientsNotice(model.sender.trouble!).detail).toBe("Write the date the record expires.");
    expect(await model.acceptDocument("d-1", "2027-04-30")).toBe(true);
    await model.afterChange;
    expect(model.detail?.documents[0]?.state).toBe("accepted");
    expect(model.detail?.required[0]?.state).toBe("accepted");
  });

  test("A later answer about photos counts over an earlier one", async () => {
    const { model, api } = await open();
    expect(model.allows("report_card_photos")).toBe(false);
    api.allClients.set("c-1", {
      ...maria,
      consents: [
        { kind: "report_card_photos", granted: true, source: "in_person", at: fx.after(1) },
        { kind: "report_card_photos", granted: false, source: "in_person", at: fx.morning },
      ],
    });
    await model.load();
    expect(model.allows("report_card_photos")).toBe(true);
  });
});

describe("Files", () => {
  test("A file the server would refuse is drawn again smaller, or turned down with the reason", async () => {
    const small = async () => new Blob([new Uint8Array(10)]);
    expect(await readyFile(photo(), "image/jpeg", "photo", noRedraw)).toMatchObject({ type: "image/jpeg" });
    expect(await readyFile(photo(200), "image/jpeg", "photo", small, 100)).toMatchObject({ type: "image/jpeg", bytes: { size: 10 } });
    expect(await readyFile(photo(200), "image/jpeg", "photo", noRedraw, 100)).toBe("tooLarge");
    expect(await readyFile(photo(), "image/webp", "photo", small)).toMatchObject({ type: "image/jpeg" });
    expect(await readyFile(photo(), "image/webp", "photo", noRedraw)).toBe("wrongType");
    expect(await readyFile(photo(), "image/heic", "photo", small)).toMatchObject({ type: "image/jpeg" });
    expect(await readyFile(photo(), "image/heic", "photo", noRedraw)).toMatchObject({ type: "image/heic" });
    expect(await readyFile(photo(), "application/pdf", "document", noRedraw)).toMatchObject({ type: "application/pdf" });
    expect(await readyFile(photo(200), "application/pdf", "document", noRedraw, 100)).toBe("tooLarge");
    expect(await readyFile(photo(), "application/pdf", "photo", noRedraw)).toBe("wrongType");
    expect(await readyFile(photo(), "text/plain", "document", noRedraw)).toBe("wrongType");
    expect(await readyFile(photo(0), "image/jpeg", "photo", noRedraw)).toBe("unreadable");
    expect(typeOf("", "record.HEIC")).toBe("image/heic");
  });

  const document = (uploadId: string): ClientsChange => ({ kind: "addDocument", petId: "p-1", document: "vaccination_record", uploadId });
  const chosen = async () => {
    const s = setup();
    const model = new FileModel(s.session, s.membership, "document", noRedraw);
    await model.choose(photo(), "image/jpeg");
    return { ...s, model };
  };

  test("A file is sent first, and then the record that keeps it", async () => {
    const { model, api } = await chosen();
    expect(model.step).toBe("ready");
    expect(await model.send(document)).toBe(true);
    expect(model.step).toBe("saved");
    expect(api.calls).toEqual(["openUpload", "sendFile", "apply"]);
  });

  test("When the connection drops the file stays, and trying again finishes it", async () => {
    const { model, api } = await chosen();
    api.fail("sendFile", { kind: "noAnswer" });
    expect(await model.send(document)).toBe(false);
    expect(model.step).toBe("failed");
    expect(model.file).toBeDefined();
    // The file never arrived whole, so nothing was saved.
    expect(model.maybeSaved).toBe(false);
    api.succeed("sendFile");
    expect(await model.send(document)).toBe(true);
    // The address still worked, so it was asked for once.
    expect(api.opened).toHaveLength(1);
  });

  test("A file that arrived is not sent again when only its record failed", async () => {
    const { model, api } = await chosen();
    api.loseAnswers(1);
    expect(await model.send(document)).toBe(false);
    expect(model.maybeSaved).toBe(true);
    expect(await model.send(document)).toBe(true);
    expect(api.calls.filter((call) => call === "sendFile")).toHaveLength(1);
    expect(api.received[0]?.attempt).toEqual(api.received[1]?.attempt);
    expect(api.allPets.get("p-1")?.documents).toHaveLength(2);
  });

  test("A file the server cannot find goes up again from the start", async () => {
    const { model, api } = await chosen();
    api.fail("apply", { kind: "invalid", fields: ["uploadId"] });
    expect(await model.send(document)).toBe(false);
    api.succeed("apply");
    expect(await model.send(document)).toBe(true);
    expect(new Set(api.opened).size).toBe(2);
  });
});

describe("Client calls", () => {
  const attempt = { key: "0b7f6c1e-2d4a-4a57-9f0e-6f0f3a2f1c11", at: new Date("2026-12-24T13:05:00.000Z") };

  test("Each change goes to its own address, and a new record is named by the try", () => {
    const at = (change: ClientsChange) => {
      const { method, path } = requestFor(change, attempt);
      return `${method} ${path}`;
    };
    expect(at({ kind: "mergeClient", clientId: "c-2", intoId: "c-1" })).toBe("POST /customers/c-2/merge");
    expect(at({ kind: "removeAlert", petId: "p-1", alertId: "x-1" })).toBe("POST /pets/p-1/alerts/x-1/remove");
    expect(at({ kind: "setPrices", petId: "p-1", prices: [] })).toBe("PUT /pets/p-1/service-prices");
    expect(requestFor({ kind: "refuseDocument", documentId: "d-1", reason: "Blurry" }, attempt)).toEqual({
      method: "POST",
      path: "/documents/d-1/review",
      body: { decision: "rejected", rejectionReason: "Blurry" },
    });
    expect(requestFor({ kind: "addPhoto", petId: "p-1", photo: "condition", uploadId: "u-1", visitId: "a-1" }, attempt).body).toEqual({
      id: attempt.key,
      kind: "condition",
      uploadId: "u-1",
      takenAt: "2026-12-24T13:05:00.000Z",
      appointmentId: "a-1",
    });
  });

  test("A cleared field is sent as nothing, so the server forgets it", () => {
    const contact = contactFields({ ...contactDraft(maria.contacts[0], "es"), email: "", channel: undefined })!;
    expect(requestFor({ kind: "editContact", clientId: "c-1", contactId: "k-1", version: 1, contact }, attempt).body).toMatchObject({ email: null, channel: null, phone: "+17875550142" });
  });

  test("The search and the page go in the address, and empty ones are left out", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (address: string) => {
      asked.push(address);
      return new Response(JSON.stringify({ items: [{ id: "c-1", name: "Ana", archivedAt: null, primaryContact: null, pets: [] }], nextCursor: null }), { status: 200 });
    });
    const page = await liveClients.clients("Ana & Max", "next", "b-1");
    await liveClients.clients("", undefined, "b-1");
    vi.unstubAllGlobals();
    expect(asked).toEqual(["/api/v1/businesses/b-1/customers?search=Ana+%26+Max&cursor=next", "/api/v1/businesses/b-1/customers"]);
    expect(page).toEqual({ items: [{ id: "c-1", name: "Ana", isArchived: false, phone: undefined, pets: [] }], next: undefined });
  });

  test("The unpaid visits come with the client, and are missing for a groomer", async () => {
    const client = { id: "c-1", name: "Ana", archivedAt: null, mergedIntoId: null, version: 1, contacts: [], pets: [], noShowCount: 0, consents: [] };
    const answers = [[{ appointmentId: "a-1", serviceDate: "2026-12-14", petName: "Max", dueCents: 4500 }], null];
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ...client, unpaidVisits: answers.shift() }), { status: 200 }));
    const owing = await liveClients.client("c-1", "b-1");
    const forGroomer = await liveClients.client("c-1", "b-1");
    vi.unstubAllGlobals();
    expect(owing.unpaid).toEqual([{ id: "a-1", serviceDate: "2026-12-14", petName: "Max", dueCents: 4500 }]);
    expect(forGroomer.unpaid).toBeUndefined();
  });
});

describe("the options of a contact", () => {
  const carlos = { id: "k-1", name: "Carlos", phone: "+17875550177", email: "carlos@santiago.example", language: "en", isPrimary: false, mayPickUp: true, isEmergency: true, isArchived: false, version: 1 } as const;
  const shown = (contact: Parameters<typeof contactWays>[0]) => contactWays(contact).map((way) => ("href" in way ? [way.title, way.href] : [way.title, way.copies]));

  test("Calling, writing and copying the number come in one order, each only when it applies", () => {
    expect(shown({ ...carlos, channel: "sms" })).toEqual([
      ["Call (787) 555-0177", "tel:+17875550177"],
      ["Send a text message", "sms:+17875550177"],
      ["Email carlos@santiago.example", "mailto:carlos@santiago.example"],
      ["Copy the number", "(787) 555-0177"],
    ]);
    expect(shown({ ...carlos, phone: undefined })).toEqual([["Email carlos@santiago.example", "mailto:carlos@santiago.example"]]);
    expect(shown({ ...carlos, phone: undefined, email: undefined })).toEqual([]);
  });

  test("A person who chose WhatsApp is written to there", () => {
    expect(shown({ ...carlos, email: undefined, channel: "whatsapp" })[1]).toEqual(["Send a WhatsApp message", "https://wa.me/17875550177"]);
  });
});
