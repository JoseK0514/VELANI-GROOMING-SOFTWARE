import {
  alertCodeSchema,
  calendarDaySchema,
  centsSchema,
  idSchema,
  instantSchema,
  languageSchema,
  listOf,
  localizedNameSchema,
  longTextSchema,
  nameSchema,
  noteKindSchema,
  orNull,
  pageOf,
  pageQuery,
  petSizeSchema,
  petStatusSchema,
  photoKindSchema,
  serviceOutcomeSchema,
  shortTextSchema,
  speciesSchema,
  versionSchema,
  z,
} from "./common";
import { documentSchema, requiredDocumentSchema } from "./documents";

// ── Alerts ────────────────────────────────────────────────────────────────

const alertText = {
  code: alertCodeSchema,
  detail: z.string().nullable(),
  detailLanguage: orNull(languageSchema),
  detailTranslation: z.string().nullable().openapi({
    description: "The automatic translation of `detail`, shown together with the original.",
  }),
};

/** An alert as it appears wherever the pet is shown. */
export const alertSummarySchema = z.object(alertText).openapi("AlertSummary");

/** A behavior or medical alert from the fixed list. */
export const petAlertSchema = z
  .object({
    id: idSchema,
    petId: idSchema,
    ...alertText,
    createdBy: idSchema,
    createdAt: instantSchema,
    removedBy: idSchema.nullable(),
    removedAt: instantSchema.nullable(),
  })
  .openapi("PetAlert");

export const addPetAlertBodySchema = z
  .object({
    id: idSchema,
    code: alertCodeSchema,
    detail: shortTextSchema.optional().openapi({
      description: "Required when the code is `other`.",
    }),
    detailLanguage: languageSchema.optional(),
  })
  .openapi("AddPetAlertBody", { description: "`detailLanguage` is required with `detail`." });

// ── Pets ──────────────────────────────────────────────────────────────────

/** A pet as it appears in lists of households. */
export const petSummarySchema = z
  .object({
    id: idSchema,
    name: z.string(),
    species: speciesSchema,
    size: petSizeSchema,
    status: petStatusSchema,
    alertCodes: z.array(alertCodeSchema),
  })
  .openapi("PetSummary");

const weightGramsSchema = z.int().min(1).max(1_000_000);
const usualIntervalWeeksSchema = z.int().min(1).max(520);
const preferencesSchema = longTextSchema.openapi({
  description: "Standing preferences: style, blade lengths and the like, as written.",
});

export const petSchema = z
  .object({
    id: idSchema,
    customerId: idSchema,
    name: z.string(),
    species: speciesSchema,
    size: petSizeSchema,
    breed: z.string().nullable(),
    coatType: z.string().nullable(),
    weightGrams: weightGramsSchema.nullable(),
    birthDate: calendarDaySchema.nullable(),
    birthDateIsApproximate: z.boolean(),
    status: petStatusSchema,
    preferences: z.string().nullable(),
    preferencesLanguage: orNull(languageSchema),
    preferencesTranslation: z.string().nullable(),
    preferredGroomerId: idSchema.nullable(),
    usualIntervalWeeks: usualIntervalWeeksSchema.nullable(),
    version: versionSchema,
  })
  .openapi("Pet");

export const createPetBodySchema = z
  .object({
    id: idSchema,
    name: nameSchema,
    species: speciesSchema,
    size: petSizeSchema,
    breed: nameSchema.optional(),
    coatType: nameSchema.optional(),
    weightGrams: weightGramsSchema.optional(),
    birthDate: calendarDaySchema.optional(),
    birthDateIsApproximate: z.boolean().default(false),
    preferences: preferencesSchema.optional(),
    preferencesLanguage: languageSchema.optional(),
    preferredGroomerId: idSchema.optional(),
    usualIntervalWeeks: usualIntervalWeeksSchema.optional(),
  })
  .openapi("NewPet", {
    description: "`preferencesLanguage` is required with `preferences`.",
  });

export const updatePetBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    species: speciesSchema.optional(),
    size: petSizeSchema.optional(),
    breed: nameSchema.nullable().optional(),
    coatType: nameSchema.nullable().optional(),
    weightGrams: weightGramsSchema.nullable().optional(),
    birthDate: calendarDaySchema.nullable().optional(),
    birthDateIsApproximate: z.boolean().optional(),
    status: petStatusSchema.optional(),
    preferences: preferencesSchema.nullable().optional(),
    preferencesLanguage: languageSchema.optional(),
    preferredGroomerId: idSchema.nullable().optional(),
    usualIntervalWeeks: usualIntervalWeeksSchema.nullable().optional(),
  })
  .openapi("UpdatePetBody", {
    description: "New `preferences` text must come with its `preferencesLanguage`.",
  });

/** A price and duration agreed for one pet, which override the catalog. */
export const petServicePriceSchema = z
  .object({
    serviceId: idSchema,
    priceCents: centsSchema.nullable(),
    durationMinutes: z.int().min(1).max(1440).nullable(),
  })
  .openapi("PetServicePrice", { description: "At least one of the two values is set." });

export const petServicePriceListSchema = listOf("PetServicePriceList", petServicePriceSchema);

export const replacePetServicePricesBodySchema = z
  .object({
    prices: z.array(petServicePriceSchema).max(200).openapi({
      description: "The full list. A service that is not sent goes back to the catalog.",
    }),
  })
  .openapi("ReplacePetServicePricesBody");

/** Everything on a pet's profile screen. */
export const petProfileSchema = z
  .object({
    pet: petSchema,
    alerts: z.array(petAlertSchema).openapi({ description: "Alerts that have not been removed." }),
    servicePrices: z.array(petServicePriceSchema),
    documents: z.array(documentSchema),
    requiredDocuments: z.array(requiredDocumentSchema).openapi({
      description:
        "One entry for each kind of document the salon requires, with the state that counts toward starting a groom. `missing` when nothing was uploaded.",
    }),
  })
  .openapi("PetProfile");

// ── Notes and photos. Added, never changed. ───────────────────────────────

/** Free text about a pet or a visit, kept as written with its translation. */
export const noteSchema = z
  .object({
    id: idSchema,
    petId: idSchema,
    appointmentId: idSchema.nullable(),
    kind: noteKindSchema,
    body: z.string(),
    language: languageSchema,
    translation: z.string().nullable().openapi({
      description:
        "The automatic translation into the other language. Null until it is ready. Show it marked as automatic, with the original at hand.",
    }),
    authorId: idSchema,
    writtenAt: instantSchema,
    recordedAt: instantSchema,
  })
  .openapi("Note");

export const notePageSchema = pageOf("NotePage", noteSchema);

export const listPetNotesQuerySchema = z.object({
  appointmentId: idSchema.optional(),
  kind: noteKindSchema.optional(),
  ...pageQuery,
});

export const addNoteBodySchema = z
  .object({
    id: idSchema,
    kind: noteKindSchema,
    body: longTextSchema,
    language: languageSchema,
    writtenAt: instantSchema.openapi({ description: "When it was written on the device." }),
    appointmentId: idSchema.optional(),
  })
  .openapi("AddNoteBody");

/** A photo of a pet. The file is fetched through a short-lived address. */
export const photoSchema = z
  .object({
    id: idSchema,
    petId: idSchema,
    appointmentId: idSchema.nullable(),
    kind: photoKindSchema,
    takenBy: idSchema,
    takenAt: instantSchema,
    recordedAt: instantSchema,
  })
  .openapi("Photo");

export const photoPageSchema = pageOf("PhotoPage", photoSchema);

export const listPetPhotosQuerySchema = z.object(pageQuery);

export const addPhotoBodySchema = z
  .object({
    id: idSchema,
    kind: photoKindSchema,
    uploadId: idSchema,
    takenAt: instantSchema.openapi({ description: "When it was taken on the device." }),
    appointmentId: idSchema.optional(),
  })
  .openapi("AddPhotoBody");

// ── Groom card ────────────────────────────────────────────────────────────

/** An earlier completed visit, with enough to recognise it. */
export const visitSummarySchema = z
  .object({
    appointmentId: idSchema,
    serviceDate: calendarDaySchema,
    outcome: orNull(serviceOutcomeSchema).openapi({
      description:
        "How the visit ended. `not_performed` means the pet went home without the services listed, so the card must not present it as a groom.",
    }),
    serviceNames: z.array(localizedNameSchema).openapi({ description: "The services that were booked." }),
  })
  .openapi("VisitSummary");

export const latestVisitSchema = visitSummarySchema
  .extend({
    notes: z.array(noteSchema),
    photos: z.array(photoSchema),
  })
  .openapi("LatestVisit");

/** What the groomer needs at the table: preferences, alerts and the last visit. */
export const groomCardSchema = z
  .object({
    petId: idSchema,
    preferences: z.string().nullable(),
    preferencesLanguage: orNull(languageSchema),
    preferencesTranslation: z.string().nullable(),
    preferredGroomerId: idSchema.nullable(),
    usualIntervalWeeks: usualIntervalWeeksSchema.nullable(),
    alerts: z.array(alertSummarySchema),
    latestVisit: orNull(latestVisitSchema).openapi({
      description: "The most recent completed visit. Null for a pet that has none.",
    }),
    earlierVisits: z.array(visitSummarySchema).openapi({
      description: "Completed visits before the latest one, newest first.",
    }),
  })
  .openapi("GroomCard");
