import {
  calendarDaySchema,
  centsSchema,
  consentKindSchema,
  consentSourceSchema,
  contactChannelSchema,
  countSchema,
  emailSchema,
  idSchema,
  instantSchema,
  languageSchema,
  nameSchema,
  orNull,
  pageOf,
  pageQuery,
  phoneSchema,
  signatureMethodSchema,
  versionSchema,
  z,
} from "./common";
import { createPetBodySchema, petSummarySchema } from "./pets";

// ── Contacts ──────────────────────────────────────────────────────────────

/** A person in a household: gets messages, may collect the pets, or both. */
export const contactSchema = z
  .object({
    id: idSchema,
    name: z.string(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    channel: orNull(contactChannelSchema).openapi({
      description: "Where appointment messages go. Null means this person gets none.",
    }),
    language: languageSchema,
    isPrimary: z.boolean(),
    mayPickUp: z.boolean(),
    isEmergency: z.boolean(),
    archivedAt: instantSchema.nullable(),
    version: versionSchema,
  })
  .openapi("Contact");

const contactFields = {
  name: nameSchema,
  phone: phoneSchema.optional(),
  email: emailSchema.optional(),
  channel: contactChannelSchema.optional(),
  language: languageSchema,
  mayPickUp: z.boolean().default(false),
  isEmergency: z.boolean().default(false),
};
const channelRule =
  "A `whatsapp` or `sms` channel needs a phone, and an `email` channel needs an email.";

export const newContactSchema = z
  .object({ id: idSchema, ...contactFields })
  .openapi("NewContact", { description: channelRule });

export const createContactBodySchema = z
  .object({
    id: idSchema,
    ...contactFields,
    isPrimary: z.boolean().default(false).openapi({
      description: "True makes this the primary contact in place of the current one.",
    }),
  })
  .openapi("CreateContactBody", { description: channelRule });

export const updateContactBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    phone: phoneSchema.nullable().optional(),
    email: emailSchema.nullable().optional(),
    channel: orNull(contactChannelSchema).optional(),
    language: languageSchema.optional(),
    isPrimary: z.boolean().optional(),
    mayPickUp: z.boolean().optional(),
    isEmergency: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .openapi("UpdateContactBody", { description: channelRule });

// ── Consents and signatures. Added, never changed. ────────────────────────

/** One answer to one consent question. The latest answer is the one in force. */
export const consentSchema = z
  .object({
    id: idSchema,
    customerId: idSchema,
    contactId: idSchema.nullable(),
    petId: idSchema.nullable(),
    kind: consentKindSchema,
    granted: z.boolean(),
    source: consentSourceSchema,
    recordedBy: idSchema,
    recordedAt: instantSchema,
  })
  .openapi("Consent");

export const recordConsentBodySchema = z
  .object({
    id: idSchema,
    kind: consentKindSchema,
    granted: z.boolean(),
    source: consentSourceSchema,
    contactId: idSchema.optional(),
    petId: idSchema.optional(),
  })
  .openapi("RecordConsentBody");

/** A signature on one version of an agreement, in the language shown. */
export const agreementSignatureSchema = z
  .object({
    id: idSchema,
    agreementId: idSchema,
    agreementVersionId: idSchema,
    versionNumber: z.int().min(1),
    customerId: idSchema,
    contactId: idSchema.nullable(),
    petId: idSchema.nullable(),
    appointmentId: idSchema.nullable(),
    signedName: z.string(),
    language: languageSchema,
    method: signatureMethodSchema,
    hasFile: z.boolean().openapi({
      description: "Whether a drawn signature or a photo of the paper is kept with it.",
    }),
    signedAt: instantSchema,
    recordedBy: idSchema,
    recordedAt: instantSchema,
  })
  .openapi("AgreementSignature");

export const agreementSignaturePageSchema = pageOf("AgreementSignaturePage", agreementSignatureSchema);

export const listCustomerSignaturesQuerySchema = z.object(pageQuery);

export const signAgreementBodySchema = z
  .object({
    id: idSchema,
    agreementVersionId: idSchema,
    contactId: idSchema.optional(),
    petId: idSchema.optional(),
    appointmentId: idSchema.optional(),
    signedName: nameSchema,
    language: languageSchema,
    method: signatureMethodSchema,
    uploadId: idSchema.optional().openapi({
      description: "The drawn signature or a photo of the paper, from an upload with purpose `signature`.",
    }),
    signedAt: instantSchema,
  })
  .openapi("SignAgreementBody");

// ── Households ────────────────────────────────────────────────────────────

/** A household as it appears in a list. */
export const customerSummarySchema = z
  .object({
    id: idSchema,
    name: z.string(),
    archivedAt: instantSchema.nullable(),
    primaryContact: z
      .object({ name: z.string(), phone: z.string().nullable() })
      .nullable(),
    pets: z.array(petSummarySchema),
  })
  .openapi("CustomerSummary");

export const customerPageSchema = pageOf("CustomerPage", customerSummarySchema);

export const listCustomersQuerySchema = z.object({
  search: z.string().trim().min(1).max(120).optional().openapi({
    description: "Matches the household name, a contact's name, phone or email, or a pet's name.",
  }),
  ...pageQuery,
});

/** A finished visit the household still owes money for. */
export const unpaidVisitSchema = z
  .object({
    appointmentId: idSchema,
    serviceDate: calendarDaySchema,
    petName: z.string(),
    dueCents: centsSchema,
  })
  .openapi("UnpaidVisit");

export const customerSchema = z
  .object({
    id: idSchema,
    name: z.string(),
    archivedAt: instantSchema.nullable(),
    mergedIntoId: idSchema.nullable().openapi({
      description: "Set when staff merged this household into another one.",
    }),
    version: versionSchema,
    contacts: z.array(contactSchema),
    pets: z.array(petSummarySchema),
    noShowCount: countSchema,
    consents: z.array(consentSchema).openapi({
      description: "The consents in force: the latest answer for each kind and subject.",
    }),
    unpaidVisits: z.array(unpaidVisitSchema).nullable().openapi({
      description:
        "Visits the pet went home from with money still owed, the oldest first. Null for a groomer, who does not see what a household owes.",
    }),
  })
  .openapi("Customer");

export const createCustomerBodySchema = z
  .object({
    id: idSchema,
    name: nameSchema,
    contacts: z.array(newContactSchema).min(1).max(20).openapi({
      description: "The first contact becomes the primary one.",
    }),
    pets: z.array(createPetBodySchema).max(20).optional(),
  })
  .openapi("CreateCustomerBody");

export const createdCustomerSchema = z
  .object({
    customer: customerSchema,
    possibleDuplicates: z.array(customerSummarySchema).openapi({
      description:
        "Other households that share a phone or an email with this one. A warning for staff, never a refusal.",
    }),
  })
  .openapi("CreatedCustomer");

export const updateCustomerBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    archived: z.boolean().optional(),
  })
  .openapi("UpdateCustomerBody");

export const mergeCustomersBodySchema = z
  .object({
    intoCustomerId: idSchema.openapi({ description: "The household that stays." }),
  })
  .openapi("MergeCustomersBody");
