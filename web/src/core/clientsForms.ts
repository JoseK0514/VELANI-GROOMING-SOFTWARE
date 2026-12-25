import type {
  ClientContact,
  ContactChannel,
  ContactFields,
  NewClient,
  NewPet,
  PetFacts,
  PetFields,
  PetPrice,
  PetSize,
  SalonService,
  Species,
} from "./clients";
import { phone as displayedPhone } from "./dayWords";
import type { Language } from "./words";

/**
 * A phone number the way the server keeps it, such as "+17875550142".
 * Ten digits are a number in Puerto Rico or the mainland. Any other country
 * needs its code, after a plus sign. Undefined when it is not a number yet.
 */
export function phoneNumber(text: string): string | undefined {
  const digits = text.replace(/\D/g, "");
  if (text.trim().startsWith("+")) return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : undefined;
  if (digits.length === 10 && digits[0] !== "0" && digits[0] !== "1") return `+1${digits}`;
  if (digits.length === 11 && digits[0] === "1") return `+${digits}`;
  return undefined;
}

/** What finds a phone number in the client search: its digits, without the country code of the United States. */
export const phoneDigits = (number: string): string => number.replace(/^\+1(?=\d{10}$)/, "").replace(/\D/g, "");

const filled = (text: string): string | undefined => text.trim() || undefined;
const looksLikeEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

const gramsInPound = 453.59237;

/** Pounds as a person writes them, "62" or "62.5", in grams. Undefined when it is not a weight. */
export function gramsFrom(pounds: string): number | undefined {
  const value = Number(pounds.trim().replace(",", "."));
  const grams = Math.round(value * gramsInPound);
  return pounds.trim() !== "" && Number.isFinite(value) && grams >= 1 && grams <= 1_000_000 ? grams : undefined;
}

/** Grams in pounds, with one decimal where it says something. */
export const poundsFrom = (grams: number): number => Math.round((grams / gramsInPound) * 10) / 10;

/** Dollars as a person writes them, "45" or "45.50", in cents. Undefined when it is not an amount. */
export function centsFrom(dollars: string): number | undefined {
  const text = dollars.trim().replace(/^\$/, "").replace(",", ".");
  return /^\d{1,7}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : undefined;
}

export const dollarsFrom = (cents: number): string => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

/** A whole number between two ends. Undefined when it is anything else. */
export function wholeNumber(text: string, from: number, to: number): number | undefined {
  const value = Number(text.trim());
  return /^\d+$/.test(text.trim()) && value >= from && value <= to ? value : undefined;
}

/** "2026-12-24", when it is a real date. */
export function dateFrom(text: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
  const date = new Date(`${text}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text) ? text : undefined;
}

/** The answer to a question that may be left for later. */
export type Answer = "notAsked" | "yes" | "no";
export const answers: readonly Answer[] = ["notAsked", "yes", "no"];

/** A new pet, down to what a visit cannot be booked without. */
export interface PetDraft {
  name: string;
  species: Species;
  size?: PetSize;
}

export const emptyPet: PetDraft = { name: "", species: "dog" };

export function newPet(draft: PetDraft, id: string): NewPet | undefined {
  const name = filled(draft.name);
  return name && draft.size ? { id, name, species: draft.species, size: draft.size } : undefined;
}

/** The new-client form as it stands. */
export interface ClientDraft {
  name: string;
  phone: string;
  language: Language;
  pet: PetDraft;
  messages: Answer;
  /** How messages go out, once the client said yes to them. */
  channel: ContactChannel;
  photos: Answer;
}

export const emptyClient: ClientDraft = { name: "", phone: "", language: "es", pet: emptyPet, messages: "notAsked", channel: "sms", photos: "notAsked" };

/** What was typed in the search starts the form: a phone number, or else a name. */
export function draftFrom(search: string): ClientDraft {
  const text = search.trim();
  return /\d/.test(text) ? { ...emptyClient, phone: text } : { ...emptyClient, name: text };
}

export function newClient(draft: ClientDraft, ids: { client: string; contact: string; pet: string }): NewClient | undefined {
  const name = filled(draft.name);
  const phone = phoneNumber(draft.phone);
  const pet = newPet(draft.pet, ids.pet);
  if (!name || !phone || !pet) return undefined;
  return {
    id: ids.client,
    name,
    contact: { id: ids.contact, phone, language: draft.language, channel: draft.messages === "yes" ? draft.channel : undefined },
    pet,
  };
}

/** A contact as it stands in its form. */
export interface ContactDraft {
  name: string;
  phone: string;
  email: string;
  channel?: ContactChannel;
  language: Language;
  isPrimary: boolean;
  mayPickUp: boolean;
  isEmergency: boolean;
}

export const contactDraft = (contact: ClientContact | undefined, language: Language): ContactDraft =>
  contact
    ? {
        name: contact.name,
        phone: contact.phone ? displayedPhone(contact.phone) : "",
        email: contact.email ?? "",
        channel: contact.channel,
        language: contact.language,
        isPrimary: contact.isPrimary,
        mayPickUp: contact.mayPickUp,
        isEmergency: contact.isEmergency,
      }
    : { name: "", phone: "", email: "", language, isPrimary: false, mayPickUp: true, isEmergency: false };

export type ContactField = "name" | "phone" | "email" | "channel";

/** The fields that are not right yet. A message needs the phone or the email it goes to. */
export function contactProblems(draft: ContactDraft): ContactField[] {
  const problems: ContactField[] = [];
  if (!filled(draft.name)) problems.push("name");
  if (filled(draft.phone) && !phoneNumber(draft.phone)) problems.push("phone");
  if (filled(draft.email) && !looksLikeEmail(draft.email.trim())) problems.push("email");
  if (draft.channel && !filled(draft.channel === "email" ? draft.email : draft.phone)) problems.push("channel");
  return problems;
}

export function contactFields(draft: ContactDraft): ContactFields | undefined {
  if (contactProblems(draft).length > 0) return undefined;
  return {
    name: draft.name.trim(),
    phone: phoneNumber(draft.phone),
    email: filled(draft.email),
    channel: draft.channel,
    language: draft.language,
    isPrimary: draft.isPrimary,
    mayPickUp: draft.mayPickUp,
    isEmergency: draft.isEmergency,
  };
}

/** Everything about a pet as it stands in its form. */
export interface PetFactsDraft {
  name: string;
  species: Species;
  size: PetSize;
  breed: string;
  coat: string;
  pounds: string;
  birthDate: string;
  isBirthDateApproximate: boolean;
  preferences: string;
  preferencesLanguage: Language;
  preferredGroomerId?: string;
  weeks: string;
}

export const petFactsDraft = (pet: PetFacts, language: Language): PetFactsDraft => ({
  name: pet.name,
  species: pet.species,
  size: pet.size,
  breed: pet.breed ?? "",
  coat: pet.coat ?? "",
  pounds: pet.weightGrams === undefined ? "" : String(poundsFrom(pet.weightGrams)),
  birthDate: pet.birthDate ?? "",
  isBirthDateApproximate: pet.isBirthDateApproximate,
  preferences: pet.preferences ?? "",
  preferencesLanguage: pet.preferencesLanguage ?? language,
  preferredGroomerId: pet.preferredGroomerId,
  weeks: pet.intervalWeeks === undefined ? "" : String(pet.intervalWeeks),
});

export type PetField = "name" | "pounds" | "birthDate" | "weeks";

/** @param today The salon's date. No pet is born after it. */
export function petProblems(draft: PetFactsDraft, today: string): PetField[] {
  const problems: PetField[] = [];
  if (!filled(draft.name)) problems.push("name");
  if (filled(draft.pounds) && gramsFrom(draft.pounds) === undefined) problems.push("pounds");
  if (filled(draft.birthDate) && !(dateFrom(draft.birthDate) && draft.birthDate <= today)) problems.push("birthDate");
  if (filled(draft.weeks) && wholeNumber(draft.weeks, 1, 520) === undefined) problems.push("weeks");
  return problems;
}

export function petFields(draft: PetFactsDraft, before: PetFacts, today: string): PetFields | undefined {
  if (petProblems(draft, today).length > 0) return undefined;
  // Pounds round. A weight nobody touched goes back exactly as it was.
  const untouched = before.weightGrams !== undefined && draft.pounds === String(poundsFrom(before.weightGrams));
  const birthDate = dateFrom(draft.birthDate);
  const preferences = filled(draft.preferences);
  return {
    name: draft.name.trim(),
    species: draft.species,
    size: draft.size,
    breed: filled(draft.breed),
    coat: filled(draft.coat),
    weightGrams: untouched ? before.weightGrams : gramsFrom(draft.pounds),
    birthDate,
    isBirthDateApproximate: birthDate !== undefined && draft.isBirthDateApproximate,
    preferences,
    preferencesLanguage: preferences ? draft.preferencesLanguage : undefined,
    preferredGroomerId: draft.preferredGroomerId,
    intervalWeeks: wholeNumber(draft.weeks, 1, 520),
  };
}

/** The price and the time one service has for this pet, as typed. Empty means the catalog's. */
export interface PriceLineDraft {
  serviceId: string;
  dollars: string;
  minutes: string;
}

export const priceDraft = (services: SalonService[], prices: PetPrice[]): PriceLineDraft[] => {
  const line = (serviceId: string): PriceLineDraft => {
    const own = prices.find((price) => price.serviceId === serviceId);
    return {
      serviceId,
      dollars: own?.priceCents === undefined ? "" : dollarsFrom(own.priceCents),
      minutes: own?.minutes === undefined ? "" : String(own.minutes),
    };
  };
  return services.map((service) => line(service.id));
};

export const priceLineProblem = (line: PriceLineDraft): boolean =>
  (filled(line.dollars) !== undefined && centsFrom(line.dollars) === undefined) ||
  (filled(line.minutes) !== undefined && wholeNumber(line.minutes, 1, 1440) === undefined);

/**
 * The full list to save. The server replaces the whole list, so a price for a
 * service that is not on screen, such as a retired one, goes along as it was.
 */
export function pricesFrom(lines: PriceLineDraft[], before: PetPrice[]): PetPrice[] | undefined {
  if (lines.some(priceLineProblem)) return undefined;
  const shown = new Set(lines.map((line) => line.serviceId));
  const written = lines
    .map((line) => ({ serviceId: line.serviceId, priceCents: centsFrom(line.dollars), minutes: wholeNumber(line.minutes, 1, 1440) }))
    .filter((price) => price.priceCents !== undefined || price.minutes !== undefined);
  return [...before.filter((price) => !shown.has(price.serviceId)), ...written];
}
