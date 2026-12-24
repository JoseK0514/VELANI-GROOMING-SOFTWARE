import {
  agreementKindSchema,
  centsSchema,
  idSchema,
  instantSchema,
  listOf,
  nameSchema,
  petSizeSchema,
  serviceKindSchema,
  versionSchema,
  z,
} from "./common";

/** The price of a service for one pet size. Equal ends mean a fixed price. */
export const servicePriceSchema = z
  .object({
    size: petSizeSchema,
    priceFromCents: centsSchema,
    priceToCents: centsSchema,
  })
  .openapi("ServicePrice");

const bathMinutesSchema = z.int().min(0).max(1440).openapi({
  description: "With a bather assigned, the bath part counts against the bather.",
});
const finishMinutesSchema = z.int().min(0).max(1440);
const positionSchema = z.int().min(0).max(1000).openapi({
  description: "Where it sits in the salon's list.",
});
const pricesSchema = z.array(servicePriceSchema).max(10).openapi({
  description: "One entry for each pet size the service applies to. Always the full list.",
});

export const serviceSchema = z
  .object({
    id: idSchema,
    nameEn: z.string(),
    nameEs: z.string(),
    kind: serviceKindSchema,
    bathMinutes: bathMinutesSchema,
    finishMinutes: finishMinutesSchema,
    position: positionSchema,
    retiredAt: instantSchema.nullable(),
    version: versionSchema,
    prices: pricesSchema,
  })
  .openapi("Service");

export const serviceListSchema = listOf("ServiceList", serviceSchema);

export const includeRetiredQuerySchema = z.object({
  includeRetired: z.boolean().default(false),
});

export const createServiceBodySchema = z
  .object({
    id: idSchema,
    nameEn: nameSchema,
    nameEs: nameSchema,
    kind: serviceKindSchema,
    bathMinutes: bathMinutesSchema,
    finishMinutes: finishMinutesSchema,
    position: positionSchema.optional(),
    prices: pricesSchema,
  })
  .openapi("CreateServiceBody", {
    description: "The bath and finish minutes together must be more than zero.",
  });

export const updateServiceBodySchema = z
  .object({
    version: versionSchema,
    nameEn: nameSchema.optional(),
    nameEs: nameSchema.optional(),
    kind: serviceKindSchema.optional(),
    bathMinutes: bathMinutesSchema.optional(),
    finishMinutes: finishMinutesSchema.optional(),
    position: positionSchema.optional(),
    prices: pricesSchema.optional(),
    retired: z.boolean().optional(),
  })
  .openapi("UpdateServiceBody");

const surchargeAmountSchema = z.int().min(1).max(2_000_000_000);

/** An extra charge the salon defines, such as matting. */
export const surchargeSchema = z
  .object({
    id: idSchema,
    nameEn: z.string(),
    nameEs: z.string(),
    amountCents: surchargeAmountSchema,
    retiredAt: instantSchema.nullable(),
    version: versionSchema,
  })
  .openapi("Surcharge");

export const surchargeListSchema = listOf("SurchargeList", surchargeSchema);

export const createSurchargeBodySchema = z
  .object({
    id: idSchema,
    nameEn: nameSchema,
    nameEs: nameSchema,
    amountCents: surchargeAmountSchema,
  })
  .openapi("CreateSurchargeBody");

export const updateSurchargeBodySchema = z
  .object({
    version: versionSchema,
    nameEn: nameSchema.optional(),
    nameEs: nameSchema.optional(),
    amountCents: surchargeAmountSchema.optional(),
    retired: z.boolean().optional(),
  })
  .openapi("UpdateSurchargeBody");

const agreementTextSchema = z.string().trim().min(1).max(20000);

/** The text of an agreement. Never edited: a change publishes a new version. */
export const agreementVersionSchema = z
  .object({
    id: idSchema,
    number: z.int().min(1),
    textEn: z.string(),
    textEs: z.string(),
    publishedAt: instantSchema,
  })
  .openapi("AgreementVersion");

export const agreementSchema = z
  .object({
    id: idSchema,
    kind: agreementKindSchema,
    nameEn: z.string(),
    nameEs: z.string(),
    required: z.boolean().openapi({
      description: "Grooming cannot start until a required agreement is signed.",
    }),
    retiredAt: instantSchema.nullable(),
    version: versionSchema,
    currentVersion: agreementVersionSchema,
  })
  .openapi("Agreement");

export const agreementListSchema = listOf("AgreementList", agreementSchema);

/** A new text in both languages, each reviewed by a person. */
export const agreementVersionInputSchema = z
  .object({
    id: idSchema,
    textEn: agreementTextSchema,
    textEs: agreementTextSchema,
  })
  .openapi("AgreementVersionInput");

export const createAgreementBodySchema = z
  .object({
    id: idSchema,
    kind: agreementKindSchema,
    nameEn: nameSchema,
    nameEs: nameSchema,
    required: z.boolean().default(false),
    firstVersion: agreementVersionInputSchema,
  })
  .openapi("CreateAgreementBody");

export const updateAgreementBodySchema = z
  .object({
    version: versionSchema,
    nameEn: nameSchema.optional(),
    nameEs: nameSchema.optional(),
    required: z.boolean().optional(),
    retired: z.boolean().optional(),
  })
  .openapi("UpdateAgreementBody");
