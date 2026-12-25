import { and, desc, eq, or, sql } from "drizzle-orm";
import {
  addPhotoBodySchema,
  createDocumentBodySchema,
  createUploadBodySchema,
  listCustomerSignaturesQuerySchema,
  listPetPhotosQuerySchema,
  reviewDocumentBodySchema,
  signAgreementBodySchema,
} from "@/contract/schemas";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { type FilePurpose, fileKey, looksLike, opening, readAddress, uploadAddress } from "@/server/files/storage";
import { shownPhoto, shownSignature } from "./appointments";
import { exactMoment, momentCursor, readMomentCursor } from "./paging";
import { openCustomer, petFor, salonToday, shownDocument } from "./pets";
import { invalid, notFound, salonRoute, taken } from "./scope";
import { clockNow, noLater } from "./zone";

// ── Files ───────────────────────────────────────────────────────────────────

/** The records that keep a file of each purpose. */
const kept = { document: s.documents, photo: s.photos, signature: s.agreementSignatures } as const;

/** Whether a record already keeps this file. One file belongs to one record. */
async function inUse(tx: Transaction, businessId: string, purpose: FilePurpose, key: string): Promise<boolean> {
  const table = kept[purpose];
  const [row] = await tx
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.businessId, businessId), eq(table.fileKey, key)))
    .limit(1);
  return row !== undefined;
}

/**
 * The stored file an upload left behind, ready to be kept by a record. The
 * file has to be there, has to be free, and has to start the way a file of
 * its type does.
 */
async function filed(tx: Transaction, businessId: string, purpose: FilePurpose, uploadId: string): Promise<string> {
  const key = fileKey(businessId, purpose, uploadId);
  if (await inUse(tx, businessId, purpose, key)) throw taken("uploadId");
  const file = await opening(key);
  if (!file) throw invalid("uploadId", "not_uploaded");
  // Opening an upload already keeps a PDF to documents. This holds even for a file that got there another way.
  if (file.contentType === "application/pdf" && purpose !== "document") throw invalid("uploadId");
  if (!looksLike(file.contentType, file.bytes)) throw invalid("uploadId");
  return key;
}

const address = async (key: string) => {
  const { url, expiresAt } = await readAddress(key);
  return { url, expiresAt: expiresAt.toISOString() };
};

export const createUpload = salonRoute(
  "createUpload",
  { body: createUploadBodySchema },
  async ({ tx, businessId, body }) => {
    if (body.contentType === "application/pdf" && body.purpose !== "document") throw invalid("contentType");
    const key = fileKey(businessId, body.purpose, body.id);
    if (await inUse(tx, businessId, body.purpose, key)) throw taken("id");
    const upload = await uploadAddress(key, body.contentType, body.byteSize);
    return {
      uploadId: body.id,
      uploadUrl: upload.url,
      headers: upload.headers,
      expiresAt: upload.expiresAt.toISOString(),
    };
  },
);

// ── Documents ───────────────────────────────────────────────────────────────

export const createDocument = salonRoute(
  "createDocument",
  { ids: ["petId"], body: createDocumentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const pet = await petFor(tx, businessId, caller, ids.petId);
    const [existing] = await tx
      .select({ id: s.documents.id })
      .from(s.documents)
      .where(and(eq(s.documents.businessId, businessId), eq(s.documents.id, body.id)));
    if (existing) throw taken("id");
    const key = await filed(tx, businessId, "document", body.uploadId);
    const [row] = await tx
      .insert(s.documents)
      .values({
        businessId,
        id: body.id,
        petId: pet.id,
        kind: body.kind,
        label: body.label ?? null,
        fileKey: key,
        expiresOn: body.expiresOn ?? null,
        uploadedBy: caller.id,
      })
      .returning();
    await audit({ action: "document_filed", entity: "pet", entityId: pet.id, changes: { documentId: body.id, kind: body.kind } });
    return shownDocument(row!, await salonToday(tx, businessId));
  },
);

const oneDocument = (businessId: string, id: string) => and(eq(s.documents.businessId, businessId), eq(s.documents.id, id));

export const reviewDocument = salonRoute(
  "reviewDocument",
  { ids: ["documentId"], body: reviewDocumentBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const [before] = await tx.select().from(s.documents).where(oneDocument(businessId, ids.documentId)).for("no key update");
    if (!before) throw notFound();
    const accepted = body.decision === "accepted";
    if (!accepted && body.rejectionReason === undefined) throw invalid("rejectionReason", "required");
    const expiresOn = body.expiresOn ?? before.expiresOn;
    // A vaccination record counts until a day. Without the day it would count for good.
    if (accepted && before.kind === "vaccination_record" && expiresOn === null) throw invalid("expiresOn", "required");
    const [after] = await tx
      .update(s.documents)
      .set({
        status: body.decision,
        rejectionReason: accepted ? null : body.rejectionReason!,
        expiresOn,
        reviewedBy: caller.id,
        reviewedAt: await clockNow(tx),
        updatedAt: new Date(),
        version: before.version + 1,
      })
      .where(oneDocument(businessId, before.id))
      .returning();
    await audit({
      action: "document_reviewed",
      entity: "pet",
      entityId: before.petId,
      changes: {
        documentId: before.id,
        decision: body.decision,
        ...(accepted ? { expiresOn } : { rejectionReason: body.rejectionReason }),
      },
    });
    return shownDocument(after!, await salonToday(tx, businessId));
  },
);

export const getDocumentUrl = salonRoute("getDocumentUrl", { ids: ["documentId"] }, async ({ tx, businessId, caller, ids }) => {
  const [document] = await tx
    .select({ petId: s.documents.petId, fileKey: s.documents.fileKey })
    .from(s.documents)
    .where(oneDocument(businessId, ids.documentId));
  if (!document) throw notFound();
  await petFor(tx, businessId, caller, document.petId);
  return address(document.fileKey);
});

// ── Signatures ──────────────────────────────────────────────────────────────

export const signAgreement = salonRoute(
  "signAgreement",
  { ids: ["customerId"], body: signAgreementBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const customer = await openCustomer(tx, businessId, ids.customerId);
    const [existing] = await tx
      .select({ id: s.agreementSignatures.id })
      .from(s.agreementSignatures)
      .where(and(eq(s.agreementSignatures.businessId, businessId), eq(s.agreementSignatures.id, body.id)));
    if (existing) throw taken("id");
    // Any version the salon ever published can be signed: the customer signed what they were shown.
    const [text] = await tx
      .select({ agreementId: s.agreementVersions.agreementId, number: s.agreementVersions.number })
      .from(s.agreementVersions)
      .where(and(eq(s.agreementVersions.businessId, businessId), eq(s.agreementVersions.id, body.agreementVersionId)));
    if (!text) throw invalid("agreementVersionId");
    if (body.contactId) {
      const [contact] = await tx
        .select({ id: s.customerContacts.id })
        .from(s.customerContacts)
        .where(
          and(
            eq(s.customerContacts.businessId, businessId),
            eq(s.customerContacts.customerId, customer.id),
            eq(s.customerContacts.id, body.contactId),
          ),
        );
      if (!contact) throw invalid("contactId");
    }
    if (body.petId) {
      const [pet] = await tx
        .select({ id: s.pets.id })
        .from(s.pets)
        .where(and(eq(s.pets.businessId, businessId), eq(s.pets.customerId, customer.id), eq(s.pets.id, body.petId)));
      if (!pet) throw invalid("petId");
    }
    if (body.appointmentId) {
      const [appointment] = await tx
        .select({ petId: s.appointments.petId })
        .from(s.appointments)
        .where(
          and(
            eq(s.appointments.businessId, businessId),
            eq(s.appointments.customerId, customer.id),
            eq(s.appointments.id, body.appointmentId),
          ),
        );
      if (!appointment || (body.petId && appointment.petId !== body.petId)) throw invalid("appointmentId");
    }
    const key = body.uploadId ? await filed(tx, businessId, "signature", body.uploadId) : null;
    const [row] = await tx
      .insert(s.agreementSignatures)
      .values({
        businessId,
        id: body.id,
        agreementVersionId: body.agreementVersionId,
        customerId: customer.id,
        contactId: body.contactId ?? null,
        petId: body.petId ?? null,
        appointmentId: body.appointmentId ?? null,
        signedName: body.signedName,
        language: body.language,
        method: body.method,
        fileKey: key,
        signedAt: noLater(body.signedAt, await clockNow(tx)),
        recordedBy: caller.id,
      })
      .returning();
    await audit({
      action: "agreement_signed",
      entity: "customer",
      entityId: customer.id,
      changes: { signatureId: body.id, agreementId: text.agreementId, versionNumber: text.number },
    });
    return shownSignature(row!, text.agreementId, text.number);
  },
);

/** Signatures stay on the household they were given for, so those of the households merged into this one count too. */
export const listCustomerSignatures = salonRoute(
  "listCustomerSignatures",
  { ids: ["customerId"], query: listCustomerSignaturesQuerySchema },
  async ({ tx, businessId, ids, query }) => {
    const [customer] = await tx
      .select({ id: s.customers.id })
      .from(s.customers)
      .where(and(eq(s.customers.businessId, businessId), eq(s.customers.id, ids.customerId)));
    if (!customer) throw notFound();
    const after = query.cursor ? readMomentCursor(query.cursor) : undefined;
    const rows = await tx
      .select({
        signature: s.agreementSignatures,
        agreementId: s.agreementVersions.agreementId,
        number: s.agreementVersions.number,
        exact: exactMoment(s.agreementSignatures.signedAt),
      })
      .from(s.agreementSignatures)
      .innerJoin(
        s.agreementVersions,
        and(
          eq(s.agreementVersions.businessId, s.agreementSignatures.businessId),
          eq(s.agreementVersions.id, s.agreementSignatures.agreementVersionId),
        ),
      )
      .innerJoin(
        s.customers,
        and(eq(s.customers.businessId, s.agreementSignatures.businessId), eq(s.customers.id, s.agreementSignatures.customerId)),
      )
      .where(
        and(
          eq(s.agreementSignatures.businessId, businessId),
          or(eq(s.customers.id, customer.id), eq(s.customers.mergedIntoId, customer.id)),
          after
            ? sql`(${s.agreementSignatures.signedAt}, ${s.agreementSignatures.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(s.agreementSignatures.signedAt), desc(s.agreementSignatures.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => shownSignature(row.signature, row.agreementId, row.number)),
      nextCursor: rows.length > query.limit && last ? momentCursor(last.exact, last.signature.id) : null,
    };
  },
);

export const getSignatureUrl = salonRoute("getSignatureUrl", { ids: ["signatureId"] }, async ({ tx, businessId, ids }) => {
  const [signature] = await tx
    .select({ fileKey: s.agreementSignatures.fileKey })
    .from(s.agreementSignatures)
    .where(and(eq(s.agreementSignatures.businessId, businessId), eq(s.agreementSignatures.id, ids.signatureId)));
  if (!signature?.fileKey) throw notFound();
  return address(signature.fileKey);
});

// ── Photos ──────────────────────────────────────────────────────────────────

/** The visit a note or a photo is about has to be one of this pet's. */
export async function visitOf(tx: Transaction, businessId: string, petId: string, appointmentId: string | undefined) {
  if (appointmentId === undefined) return null;
  const [appointment] = await tx
    .select({ id: s.appointments.id })
    .from(s.appointments)
    .where(
      and(eq(s.appointments.businessId, businessId), eq(s.appointments.petId, petId), eq(s.appointments.id, appointmentId)),
    );
  if (!appointment) throw invalid("appointmentId");
  return appointment.id;
}

export const addPhoto = salonRoute(
  "addPhoto",
  { ids: ["petId"], body: addPhotoBodySchema },
  async ({ tx, businessId, caller, ids, body, audit }) => {
    const pet = await petFor(tx, businessId, caller, ids.petId);
    const [existing] = await tx
      .select({ id: s.photos.id })
      .from(s.photos)
      .where(and(eq(s.photos.businessId, businessId), eq(s.photos.id, body.id)));
    if (existing) throw taken("id");
    const appointmentId = await visitOf(tx, businessId, pet.id, body.appointmentId);
    const key = await filed(tx, businessId, "photo", body.uploadId);
    const [row] = await tx
      .insert(s.photos)
      .values({
        businessId,
        id: body.id,
        petId: pet.id,
        appointmentId,
        kind: body.kind,
        fileKey: key,
        takenBy: caller.id,
        takenAt: noLater(body.takenAt, await clockNow(tx)),
      })
      .returning();
    await audit({ action: "photo_added", entity: "pet", entityId: pet.id, changes: { photoId: body.id, kind: body.kind } });
    return shownPhoto(row!);
  },
);

export const listPetPhotos = salonRoute(
  "listPetPhotos",
  { ids: ["petId"], query: listPetPhotosQuerySchema },
  async ({ tx, businessId, caller, ids, query }) => {
    const pet = await petFor(tx, businessId, caller, ids.petId);
    const after = query.cursor ? readMomentCursor(query.cursor) : undefined;
    const rows = await tx
      .select({ photo: s.photos, exact: exactMoment(s.photos.takenAt) })
      .from(s.photos)
      .where(
        and(
          eq(s.photos.businessId, businessId),
          eq(s.photos.petId, pet.id),
          after ? sql`(${s.photos.takenAt}, ${s.photos.id}) < (${after.at}::timestamptz, ${after.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(s.photos.takenAt), desc(s.photos.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => shownPhoto(row.photo)),
      nextCursor: rows.length > query.limit && last ? momentCursor(last.exact, last.photo.id) : null,
    };
  },
);

export const getPhotoUrl = salonRoute("getPhotoUrl", { ids: ["photoId"] }, async ({ tx, businessId, caller, ids }) => {
  const [photo] = await tx
    .select({ petId: s.photos.petId, fileKey: s.photos.fileKey })
    .from(s.photos)
    .where(and(eq(s.photos.businessId, businessId), eq(s.photos.id, ids.photoId)));
  if (!photo) throw notFound();
  await petFor(tx, businessId, caller, photo.petId);
  return address(photo.fileKey);
});
