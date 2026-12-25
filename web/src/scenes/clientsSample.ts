import type { AgreementSignature, ClientContact, ClientDetail, GroomCard, PetDetail, PetNote, PetPhoto, PetRow, SalonAgreement, SalonService, UnpaidVisit } from "@/core/clients";
import type { ClientsScript } from "@/core/clientsScripted";
import { type MoneyEntry, noMoney } from "@/core/paymentsMoney";
import { balanceOf } from "@/core/paymentsScript";
import type { DayVisit, VisitDetail, VisitStatus } from "@/core/salon";
import * as sample from "./sample";

/** Made-up clients for the scenes. Nobody here is real, and the iPhone app shows the same ones. */

const day = (daysFromNow: number, hour = 9): Date => sample.at(hour, 0, -daysFromNow);
/** "2026-12-24", some days from today. */
const date = (daysFromNow: number): string => day(daysFromNow, 12).toISOString().slice(0, 10);

const pet = (id: string, name: string, some: Partial<PetRow> = {}): PetRow => ({ id, name, species: "dog", size: "medium", status: "active", alerts: [], ...some });
export const maxRow = pet("scene-pet-max", "Max", { size: "large", alerts: ["bites", "senior"] });
export const newRow = pet("scene-pet-lola", "Lola", { species: "cat", size: "small" });
export const longRow = pet("scene-pet-long", "Princesa Wilhelmina Esmeralda de los Ángeles", { size: "extra_large", alerts: ["sensitive_handling", "aggressive_with_dogs", "skin_condition"] });

const contact = (id: string, name: string, phone: string, some: Partial<ClientContact> = {}): ClientContact => ({
  id,
  name,
  phone,
  language: "es",
  channel: "sms",
  isPrimary: true,
  mayPickUp: true,
  isEmergency: false,
  isArchived: false,
  version: 1,
  ...some,
});
const client = (id: string, name: string, phone: string, pets: PetRow[], some: Partial<ClientDetail> = {}): ClientDetail => ({
  id,
  name,
  isArchived: false,
  version: 1,
  contacts: [contact(`${id}-contact`, name, phone)],
  pets,
  noShows: 0,
  consents: [],
  ...some,
});

export const carlos = contact("scene-carlos", "Carlos Santiago", "+17875550177", { isPrimary: false, language: "en", channel: "email", email: "carlos@santiago.example", isEmergency: true });
export const maria = client("scene-client-maria", "María Santiago", "+17875550142", [maxRow, newRow], {
  contacts: [contact("scene-maria", "María Santiago", "+17875550142"), carlos],
  noShows: 1,
  consents: [
    { kind: "appointment_messages", granted: true, source: "in_person", at: day(-200), contactId: "scene-maria" },
    { kind: "report_card_photos", granted: true, source: "in_person", at: day(-200) },
    { kind: "marketing_photos", granted: false, source: "phone", at: day(-40) },
  ],
});
export const twin = client("scene-client-twin", "Maria Santiago Ortiz", "+17875550142", [pet("scene-pet-twin", "Max", { size: "large" })]);
export const long = client("scene-client-long", "Maximiliana Fernández-Villanueva de la Concepción", "+17875550199", [longRow], {
  contacts: [
    contact("scene-long", "Maximiliana Fernández-Villanueva de la Concepción", "+17875550199", { channel: "whatsapp", email: "maximiliana.fernandez.villanueva@concepcion.example", isEmergency: true }),
  ],
});
const everyone = [
  maria,
  twin,
  long,
  client("scene-client-ana", "Ana Rivera", "+17875550163", [pet("scene-pet-coco", "Coco")]),
  client("scene-client-angel", "Ángel Torres", "+17875550118", [pet("scene-pet-kira", "Kira"), pet("scene-pet-nieve", "Nieve", { species: "cat", size: "small" })]),
  client("scene-client-elena", "Elena Cruz", "+17875550184", [pet("scene-pet-toby", "Toby", { size: "small" })]),
  client("scene-client-javier", "Javier Rivera", "+17875550121", [pet("scene-pet-luna", "Luna")]),
  client("scene-client-luis", "Luis Ortiz", "+17875550135", [pet("scene-pet-nala", "Nala", { size: "small" })]),
  client("scene-client-pedro", "Pedro Morales", "+17875550156", [pet("scene-pet-bella", "Bella")], { isArchived: true }),
  client("scene-client-rosa", "Rosa Vélez", "+17875550109", [pet("scene-pet-simba", "Simba", { species: "cat", size: "medium" })]),
];

const visit = (id: string, petName: string, status: VisitStatus, daysFromNow: number): DayVisit => ({
  ...sample.max,
  id,
  petName,
  status,
  alerts: [],
  dropOffFrom: day(daysFromNow),
  dropOffTo: new Date(day(daysFromNow).getTime() + 30 * 60_000),
  statusSince: day(daysFromNow, 12),
  isConfirmed: true,
  isPriceAccepted: status === "completed",
});

/** A visit from before that the pet went home from with money still owed. */
const unpaidVisit = (visit: DayVisit, totalCents: number, dueCents: number): VisitDetail => {
  const entries: MoneyEntry[] = [{ id: `${visit.id}-paid`, kind: "payment", cents: totalCents - dueCents, method: "cash", byId: sample.andres.id, at: visit.statusSince }];
  return {
    ...sample.bellaInFull,
    visit: { ...visit, customerName: "María Santiago", dueCents },
    contacts: sample.maxInFull.contacts,
    events: [{ id: `${visit.id}-left`, status: "completed", from: "ready", at: visit.statusSince, actorId: sample.andres.id }],
    acceptedTotalCents: totalCents,
    money: { ...noMoney, entries, balance: balanceOf(totalCents, entries), release: { name: "María Santiago" } },
  };
};
export const unpaidVisits = [
  unpaidVisit(visit("scene-v3", "Lola", "completed", -120), 4000, 1500),
  unpaidVisit(visit("scene-v6", "Max", "completed", -56), 7000, 3000),
];
const owed = (visitId: string, petName: string, daysFromNow: number, dueCents: number): UnpaidVisit => ({ id: visitId, serviceDate: date(daysFromNow), petName, dueCents });
const mariaOwes = [owed("scene-v3", "Lola", -120, 1500), owed("scene-v6", "Max", -56, 3000)];
/** More visits than show at first. */
const longOwes = [-210, -168, -126, -84, -42].map((days, index) => owed(`scene-long-${index}`, longRow.name, days, 123_456));

const mariaVisits = [
  visit("scene-v1", "Max", "completed", -196),
  visit("scene-v2", "Max", "completed", -154),
  visit("scene-v3", "Lola", "completed", -120),
  visit("scene-v4", "Max", "no_show", -112),
  visit("scene-v5", "Max", "completed", -98),
  visit("scene-v6", "Max", "completed", -56),
  { ...sample.max, alerts: [] },
  visit("scene-v7", "Max", "scheduled", 42),
];

const names = { full: { en: "Full groom", es: "Grooming completo" }, bath: { en: "Bath and brush", es: "Baño y cepillado" }, nails: { en: "Nail trim", es: "Corte de uñas" } };
const services: SalonService[] = [
  { id: "scene-full", name: names.full, prices: [{ size: "large", fromCents: 6500, toCents: 8500 }, { size: "small", fromCents: 4500, toCents: 6000 }] },
  { id: "scene-bath", name: names.bath, prices: [{ size: "large", fromCents: 4000, toCents: 4000 }, { size: "small", fromCents: 2500, toCents: 2500 }] },
  { id: "scene-nails", name: names.nails, prices: [{ size: "large", fromCents: 1500, toCents: 1500 }, { size: "small", fromCents: 1200, toCents: 1200 }] },
];
export const waiver: SalonAgreement = {
  id: "scene-waiver",
  name: { en: "Grooming agreement", es: "Acuerdo de grooming" },
  isRequired: true,
  isRetired: false,
  versionId: "scene-waiver-2",
  text: {
    en: "The salon will call me before it changes the price or stops the groom.\n\nI told the salon about every health condition and past bite I know of.\n\nIf my pet needs a veterinarian, the salon may take my pet to the nearest one and I will pay for the visit.",
    es: "El salón me llamará antes de cambiar el precio o detener el grooming.\n\nLe informé al salón de toda condición de salud y mordida anterior que conozco.\n\nSi mi mascota necesita un veterinario, el salón puede llevarla al más cercano y yo pagaré la visita.",
  },
};
const agreements: SalonAgreement[] = [
  waiver,
  { id: "scene-photo-policy", name: { en: "Photo policy", es: "Política de fotos" }, isRequired: false, isRetired: true, versionId: "scene-photo-policy-1", text: { en: "The salon asks before it takes a photo.", es: "El salón pregunta antes de tomar una foto." } },
  { id: "scene-pickup", name: { en: "Late pickup policy", es: "Política de recogida tarde" }, isRequired: false, isRetired: false, versionId: "scene-pickup-1", text: { en: "Pets are picked up before closing.", es: "Las mascotas se recogen antes del cierre." } },
];

const signature = (id: string, agreementId: string, versionId: string, name: string, daysFromNow: number): AgreementSignature => ({ id, agreementId, versionId, name, at: day(daysFromNow, 9) });
const signatures: AgreementSignature[] = [
  signature("scene-signature-3", "scene-waiver", "scene-waiver-2", "María Santiago", -56),
  signature("scene-signature-2", "scene-photo-policy", "scene-photo-policy-1", "Carlos Santiago", -98),
  signature("scene-signature-1", "scene-waiver", "scene-waiver-1", "María Santiago", -196),
];

const note = (id: string, kind: PetNote["kind"], text: string, translation: string | undefined, daysFromNow: number): PetNote => ({
  id,
  kind,
  text,
  language: "es",
  translation,
  authorId: sample.kiara.id,
  at: day(daysFromNow, 13),
});
export const photos: PetPhoto[] = [
  { id: "scene-photo-after", kind: "report_card", at: sample.at(10, 40) },
  { id: "scene-photo-before", kind: "condition", at: sample.at(9, 15) },
  { id: "scene-photo-older", kind: "report_card", at: day(-56, 11) },
];
const maxNotes = [
  note("scene-note-1", "instructions", "Dejar la cola larga y las orejas redondas.", "Keep the tail long and the ears round.", -56),
  note("scene-note-2", "internal", "Se calma con la puerta cerrada.", "He calms down with the door closed.", -98),
];
const grooms = (outcome: "complete" | "partial" | "not_performed", daysFromNow: number, id: string) => ({ visitId: id, serviceDate: date(daysFromNow), outcome, services: [names.full] });
const maxCard: GroomCard = {
  latest: { ...grooms("complete", -56, "scene-v6"), notes: maxNotes, photos: [] },
  earlier: [grooms("partial", -98, "scene-v5"), grooms("not_performed", -154, "scene-v2"), { ...grooms("complete", -196, "scene-v1"), services: [names.bath, names.nails] }],
};

export const submitted = { id: "scene-document", kind: "vaccination_record", state: "submitted", expiresOn: date(210), addedAt: day(-1) } as const;
export const maxInFull: PetDetail = {
  pet: {
    ...maxRow,
    clientId: maria.id,
    breed: "Goldendoodle",
    coat: "Rizado",
    weightGrams: 28_123,
    birthDate: "2016-04-30",
    isBirthDateApproximate: true,
    preferences: "Cuerpo a media pulgada, cara redonda.",
    preferencesLanguage: "es",
    preferencesTranslation: "Body at half an inch, round face.",
    preferredGroomerId: sample.kiara.id,
    intervalWeeks: 6,
    version: 3,
  },
  alerts: [
    { id: "scene-alert-1", code: "bites", detail: "Muerde al cortar las uñas", detailLanguage: "es", translation: "Bites during nail trims" },
    { id: "scene-alert-2", code: "senior" },
  ],
  prices: [{ serviceId: "scene-full", priceCents: 7500, minutes: 120 }],
  documents: [
    submitted,
    { id: "scene-document-2", kind: "vaccination_record", state: "expired", expiresOn: date(-30), addedAt: day(-390) },
    { id: "scene-document-3", kind: "other", label: "Carta del veterinario", state: "rejected", rejectionReason: "No se ve la firma", addedAt: day(-60) },
  ],
  required: [{ kind: "vaccination_record", state: "submitted" }],
};
const lola: PetDetail = {
  pet: { ...newRow, clientId: maria.id, isBirthDateApproximate: false, version: 1 },
  alerts: [],
  prices: [],
  documents: [],
  required: [{ kind: "vaccination_record", state: "missing" }],
};
const longInFull: PetDetail = {
  ...maxInFull,
  pet: { ...maxInFull.pet, ...longRow, clientId: long.id, breed: "Perro de agua portugués con mezcla de terranova", coat: "Largo, ondulado, con mucho pelo muerto" },
  alerts: [
    { id: "scene-alert-3", code: "sensitive_handling", detail: "No tolera que le toquen las patas traseras ni la barriga", detailLanguage: "es", translation: "Does not tolerate being touched on the back legs or the belly" },
    { id: "scene-alert-4", code: "aggressive_with_dogs" },
    { id: "scene-alert-5", code: "skin_condition" },
  ],
  prices: [{ serviceId: "scene-full", priceCents: 123_456 }],
};

/** A drawing that stands in for a photo of a dog. */
export const dogDrawing = (fur: string, ears: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#dfe6ea"/><ellipse cx="200" cy="330" rx="130" ry="110" fill="${fur}"/><circle cx="200" cy="150" r="78" fill="${fur}"/><ellipse cx="126" cy="150" rx="26" ry="56" fill="${ears}"/><ellipse cx="274" cy="150" rx="26" ry="56" fill="${ears}"/><circle cx="174" cy="140" r="8"/><circle cx="226" cy="140" r="8"/><ellipse cx="200" cy="172" rx="15" ry="11"/></svg>`;
const drawing = (fur: string, ears: string): string => `data:image/svg+xml,${encodeURIComponent(dogDrawing(fur, ears))}`;
const paper = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#eceae4"/><rect x="95" y="18" width="210" height="270" fill="#fff"/><g fill="#8b8f94"><rect x="120" y="44" width="110" height="12"/><rect x="120" y="80" width="160" height="6"/><rect x="120" y="98" width="140" height="6"/><rect x="120" y="116" width="150" height="6"/><rect x="120" y="156" width="70" height="6"/><rect x="210" y="156" width="70" height="6"/><rect x="120" y="180" width="70" height="6"/><rect x="210" y="180" width="70" height="6"/></g><path d="M125 250c20-30 25 12 45-6s18-10 40 2" fill="none" stroke="#2b4a8b" stroke-width="3"/></svg>`,
)}`;

export const script: ClientsScript = {
  clients: everyone,
  pets: [maxInFull, lola, longInFull],
  visits: { [maria.id]: mariaVisits, [long.id]: [{ ...visit("scene-v8", longRow.name, "completed", -30), customerName: long.name }] },
  cards: { [maxRow.id]: maxCard },
  notes: { [maxRow.id]: maxNotes },
  photos: { [maxRow.id]: photos },
  signatures: { [maria.id]: signatures, [long.id]: [{ ...signatures[2]!, id: "scene-signature-long", name: long.name }] },
  agreements,
  services,
  addresses: { "scene-photo-before": drawing("#b98a5a", "#93683d"), "scene-photo-after": drawing("#c99a69", "#a5764a"), "scene-photo-older": drawing("#b98a5a", "#93683d"), "scene-document": paper, "scene-document-2": paper, "scene-document-3": paper },
};

/** The same salon, where two clients still owe money. */
export const owing: ClientsScript = {
  ...script,
  clients: everyone.map((one) => (one.id === maria.id ? { ...one, unpaid: mariaOwes } : one.id === long.id ? { ...one, unpaid: longOwes } : one)),
};
