import {
  calendarDaySchema,
  documentKindSchema,
  idSchema,
  instantSchema,
  shortTextSchema,
  versionSchema,
  z,
} from "./common";

export const uploadPurposeSchema = z
  .enum(["document", "photo", "signature"])
  .openapi("UploadPurpose");

export const createUploadBodySchema = z
  .object({
    id: idSchema,
    purpose: uploadPurposeSchema,
    contentType: z
      .enum(["image/jpeg", "image/png", "image/heic", "application/pdf"])
      .openapi({ description: "`application/pdf` is accepted for documents only." }),
    byteSize: z.int().min(1).max(20_971_520),
  })
  .openapi("CreateUploadBody");

export const uploadSchema = z
  .object({
    uploadId: idSchema,
    uploadUrl: z.url().openapi({
      description:
        "Send the file here with PUT and the same content type, then refer to it by `uploadId`.",
    }),
    expiresAt: instantSchema,
  })
  .openapi("Upload");

export const documentStateSchema = z
  .enum(["missing", "submitted", "accepted", "rejected", "expired"])
  .openapi("DocumentState", {
    description:
      "Worked out when read. `expired` is an accepted document past its `expiresOn`. `missing` means nothing was uploaded, so it never appears on a stored document.",
  });

/** A file kept for a pet, such as a vaccination record. It counts once accepted. */
export const documentSchema = z
  .object({
    id: idSchema,
    petId: idSchema,
    kind: documentKindSchema,
    label: z.string().nullable(),
    state: documentStateSchema,
    expiresOn: calendarDaySchema.nullable(),
    rejectionReason: z.string().nullable(),
    uploadedBy: idSchema,
    reviewedBy: idSchema.nullable(),
    reviewedAt: instantSchema.nullable(),
    createdAt: instantSchema,
    version: versionSchema,
  })
  .openapi("Document");

/** Where a pet stands on one kind of document the salon requires. */
export const requiredDocumentSchema = z
  .object({
    kind: documentKindSchema,
    state: documentStateSchema,
  })
  .openapi("RequiredDocument");

export const createDocumentBodySchema = z
  .object({
    id: idSchema,
    kind: documentKindSchema,
    uploadId: idSchema,
    label: shortTextSchema.optional(),
    expiresOn: calendarDaySchema.optional(),
  })
  .openapi("CreateDocumentBody");

export const reviewDocumentBodySchema = z
  .object({
    decision: z.enum(["accepted", "rejected"]),
    rejectionReason: shortTextSchema.optional().openapi({
      description: "Required when the decision is `rejected`.",
    }),
    expiresOn: calendarDaySchema.optional(),
  })
  .openapi("ReviewDocumentBody");
