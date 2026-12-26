import type { ConsentKind, ConsentSource, ContactChannel, DocumentState, NoteKind, PetDocument, PetRow, PetSize, PhotoKind, Species, UnpaidVisit } from "./clients";
import type { FileProblem } from "./clientsFile";
import { type Answer, poundsFrom } from "./clientsForms";
import type { ClientsTrouble, ClientsWork } from "./clientsSend";
import { documentName, type Line, money } from "./dayWords";
import { type Failure, mayHaveArrived } from "./failure";
import { type Notice, refusalText } from "./stepWords";
import { currentLanguage, currentLocale, type Language, t } from "./words";

export function speciesName(species: Species): string {
  switch (species) {
    case "dog":
      return t("Dog");
    case "cat":
      return t("Cat");
    case "other":
      return t("Another animal");
  }
}

export function sizeName(size: PetSize): string {
  switch (size) {
    case "small":
      return t("Small");
    case "medium":
      return t("Medium");
    case "large":
      return t("Large");
    case "extra_large":
      return t("Extra large");
  }
}

/** "Large dog", for the line under a pet's name. */
export function petLine(pet: { species: Species; size: PetSize; breed?: string }): string {
  return [speciesName(pet.species), sizeName(pet.size).toLocaleLowerCase(currentLocale()), pet.breed].filter(Boolean).join(", ");
}

/** The pets a client brings now, or that there are none. */
export function petNames(pets: PetRow[]): string {
  const names = pets.filter((pet) => pet.status === "active").map((pet) => pet.name);
  return names.length > 0 ? names.join(", ") : t("No pets");
}

export function statusName(pet: { status: PetRow["status"] }): string | undefined {
  switch (pet.status) {
    case "active":
      return undefined;
    case "archived":
      return t("No longer comes to the salon");
    case "deceased":
      return t("Passed away");
  }
}

export const languageName = (language: Language): string => (language === "es" ? "Español" : "English");

export function channelName(channel: ContactChannel | undefined): string {
  switch (channel) {
    case "sms":
      return t("Text message");
    case "whatsapp":
      return "WhatsApp";
    case "email":
      return t("Email");
    case undefined:
      return t("No messages");
  }
}

/** What a contact is to the pets, as one phrase: "Main contact, may pick up". */
export function contactRoles(contact: { isPrimary: boolean; mayPickUp: boolean; isEmergency: boolean }): string {
  const [first = "", ...rest] = [
    ...(contact.isPrimary ? [t("Main contact")] : []),
    contact.mayPickUp ? t("May pick up") : t("May not pick up"),
    ...(contact.isEmergency ? [t("For emergencies")] : []),
  ];
  return [first, ...rest.map((role) => role.toLocaleLowerCase(currentLocale()))].join(", ");
}

export function consentName(kind: ConsentKind): string {
  switch (kind) {
    case "appointment_messages":
      return t("Messages about appointments");
    case "marketing_messages":
      return t("Messages with offers and news");
    case "report_card_photos":
      return t("Photos for the report card");
    case "marketing_photos":
      return t("Photos in the salon's posts");
  }
}

export function consentQuestion(kind: ConsentKind): string {
  switch (kind) {
    case "appointment_messages":
      return t("May we send messages about appointments?");
    case "marketing_messages":
      return t("May we send offers and news?");
    case "report_card_photos":
      return t("May we take photos for the report card?");
    case "marketing_photos":
      return t("May we use photos in the salon's posts?");
  }
}

export function sourceName(source: ConsentSource): string {
  switch (source) {
    case "in_person":
      return t("In person");
    case "phone":
      return t("By phone");
    case "written":
      return t("In writing");
  }
}

export function answerName(answer: Answer): string {
  switch (answer) {
    case "notAsked":
      return t("Not asked yet");
    case "yes":
      return t("Yes");
    case "no":
      return t("No");
  }
}

export function noteName(kind: NoteKind): string {
  switch (kind) {
    case "instructions":
      return t("Client's instructions");
    case "internal":
      return t("For the team");
    case "condition":
      return t("How the pet arrived");
    case "incident":
      return t("Incident");
    case "report_card":
      return t("For the report card");
  }
}

export function photoName(kind: PhotoKind): string {
  return kind === "condition" ? t("Before grooming") : t("After grooming");
}

/** The month as a word, so nobody reads 06/07 as the wrong one. */
const dayParts = { year: "numeric", month: "short", day: "numeric" } as const;

/** "Apr 30, 2027", for a day that belongs to no time zone. */
export function dayText(date: string): string {
  return new Intl.DateTimeFormat(currentLocale(), { ...dayParts, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

/** "Owes $45.00" for every unpaid visit together. Nothing when nothing is owed, or when the person may not see it. */
export function owesTitle(visits: UnpaidVisit[] | undefined): string | undefined {
  const cents = (visits ?? []).reduce((sum, visit) => sum + visit.dueCents, 0);
  return cents > 0 ? t("Owes %@", money(cents)) : undefined;
}

/** The date of a moment on the salon's calendar. */
export function dayOf(moment: Date, zone: string): string {
  return new Intl.DateTimeFormat(currentLocale(), { ...dayParts, timeZone: zone }).format(moment);
}

export const weightText = (grams: number): string => t("%@ lb", new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1 }).format(poundsFrom(grams)));

/** How old a pet is on a date: in months under two years, then in years. */
export function ageText(birthDate: string, today: string, isApproximate: boolean): string {
  const [birthYear = 0, birthMonth = 0, birthDay = 0] = birthDate.split("-").map(Number);
  const [year = 0, month = 0, day = 0] = today.split("-").map(Number);
  const months = Math.max(0, (year - birthYear) * 12 + month - birthMonth - (day < birthDay ? 1 : 0));
  const age = months < 24 ? t("%lld months", months) : t("%lld years", Math.floor(months / 12));
  return isApproximate ? t("Around %@", age) : age;
}

export function documentTitle(document: PetDocument): string {
  return document.label ?? documentName(document.kind);
}

/** Where a document stands, and until when it counts. */
export function documentLine(state: DocumentState, expiresOn?: string): Line {
  switch (state) {
    case "missing":
      return { text: t("Missing"), tone: "bad" };
    case "submitted":
      return { text: t("Waiting for review"), tone: "warning" };
    case "accepted":
      return { text: expiresOn ? t("Accepted. Expires %@.", dayText(expiresOn)) : t("Accepted"), tone: "good" };
    case "rejected":
      return { text: t("Not accepted"), tone: "bad" };
    case "expired":
      return { text: expiresOn ? t("Expired %@", dayText(expiresOn)) : t("Expired"), tone: "bad" };
  }
}

/** Text in the reader's language first, with the words as they were written under it when a machine translated them. */
export function translated(text: string, language: Language | undefined, translation: string | undefined): { main: string; original?: string } {
  if (!language || language === currentLanguage() || !translation) return { main: text };
  return { main: translation, original: text };
}

// ── Changes on their way ────────────────────────────────────────────────────

/** Shown in the button's place until the server answers. */
export function clientsWorkLine(work: ClientsWork): string {
  switch (work) {
    case "addingClient":
      return t("Adding the client");
    case "savingAnswers":
      return t("Saving the answers");
    case "addingPet":
      return t("Adding the pet");
    case "savingClient":
      return t("Saving the client");
    case "savingContact":
      return t("Saving the contact");
    case "merging":
      return t("Merging the two clients");
    case "signing":
      return t("Saving the signature");
    case "savingPet":
      return t("Saving the pet");
    case "addingAlert":
      return t("Adding the alert");
    case "removingAlert":
      return t("Removing the alert");
    case "savingPrices":
      return t("Saving the prices");
    case "savingNote":
      return t("Saving the note");
    case "addingPhoto":
      return t("Saving the photo");
    case "addingDocument":
      return t("Saving the document");
    case "reviewing":
      return t("Saving the review");
  }
}

function notDone(work: ClientsWork): string {
  switch (work) {
    case "addingClient":
      return t("Client not added.");
    case "savingAnswers":
      return t("Answers not saved.");
    case "addingPet":
      return t("Pet not added.");
    case "merging":
      return t("Not merged.");
    case "signing":
      return t("Signature not saved.");
    case "addingAlert":
      return t("Alert not added.");
    case "removingAlert":
      return t("Alert not removed.");
    case "savingPrices":
      return t("Prices not saved.");
    case "savingNote":
      return t("Note not saved.");
    case "addingPhoto":
      return t("Photo not saved.");
    case "addingDocument":
      return t("Document not saved.");
    default:
      return t("Not saved.");
  }
}

/** Someone else got there first, so the person has to look before trying again. */
export const isClientsOvertaken = (trouble: ClientsTrouble): boolean => trouble.failure.kind === "conflict" || trouble.failure.kind === "notFound";

export function clientsNotice(trouble: ClientsTrouble): Notice {
  if (isClientsOvertaken(trouble)) {
    return { head: t("Already changed."), detail: t("Someone else changed this first. Close this to see how it stands now.") };
  }
  return mayHaveArrived(trouble.failure) ? notConfirmed() : { head: notDone(trouble.work), detail: reason(trouble.failure) };
}

/** The answer was lost, so nobody knows whether it is saved. */
export const notConfirmed = (): Notice => ({ head: t("Not confirmed."), detail: t("The server did not answer. Trying again cannot save it twice.") });

function reason(failure: Failure): string {
  switch (failure.kind) {
    case "offline":
      return t("This device has no connection.");
    case "wait":
      return t("The server is busy. Try again in a moment.");
    case "invalid":
      return invalidReason(failure.fields);
    case "refused":
      return refusalText(failure.reason);
    default:
      return notConfirmed().detail;
  }
}

function invalidReason(fields: string[]): string {
  const names = fields.map((field) => field.split(".").at(-1) ?? field);
  const has = (name: string) => names.includes(name);
  if (has("phone")) return t("The server did not accept that phone number.");
  if (has("email")) return t("The server did not accept that email.");
  if (has("channel")) return t("Messages need the phone or the email they go to.");
  if (has("code")) return t("This pet already has that alert.");
  if (has("isPrimary") || has("archived")) return t("Make another person the main contact first.");
  if (has("intoCustomerId") || has("customerId")) return t("That client was merged or archived.");
  if (has("expiresOn")) return t("Write the date the record expires.");
  if (has("uploadId")) return t("The file did not arrive whole. Try again to send it from the start.");
  return t("The server did not accept it. Check what you wrote.");
}

// ── Files ───────────────────────────────────────────────────────────────────

export function problemNotice(problem: FileProblem): Notice {
  switch (problem) {
    case "tooLarge":
      return { head: t("Too large."), detail: t("A file can hold up to 20 MB. Take a photo of it instead.") };
    case "wrongType":
      return { head: t("Not a photo or PDF."), detail: t("Choose a photo, or a PDF for a document.") };
    case "unreadable":
      return { head: t("Not readable."), detail: t("This file is empty or damaged. Choose another one.") };
  }
}

/** Why a file or its record was not saved. The file stays on screen. */
export function fileNotice(failure: Failure, work: ClientsWork): Notice {
  if (failure.kind === "unexpected") {
    return { head: notDone(work), detail: t("The file storage did not answer. The file is still here, so try again.") };
  }
  if (failure.kind === "offline") return { head: notDone(work), detail: t("This device has no connection. The file is still here.") };
  if (failure.kind === "noAnswer") return { head: notDone(work), detail: t("The connection was lost. The file is still here, so try again.") };
  return { head: notDone(work), detail: reason(failure) };
}

/** Why a list or a page could not be read. */
export function unreadNotice(failure: Failure): Notice {
  return failure.kind === "offline"
    ? { head: t("No connection."), detail: t("This part opens once the connection is back.") }
    : { head: t("The server did not answer."), detail: t("Try again in a moment.") };
}
