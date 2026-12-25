import {
  createDocumentBodySchema,
  createUploadBodySchema,
  documentSchema,
  fileUrlSchema,
  reviewDocumentBodySchema,
  uploadSchema,
} from "../schemas";
import { type Api, everyone, ids, office } from "./api";

export const uploadRule =
  "The upload named by `uploadId` must have received its file: `validation_failed` on `uploadId` with the code `not_uploaded` when nothing arrived there (an upload opened for another purpose counts as nothing), `taken` when another record already keeps that file, and `invalid` when the file does not start the way a file of its declared type does.";

export function registerDocumentPaths({ op }: Api): void {
  op({
    method: "post",
    path: "/uploads",
    operationId: "createUpload",
    tag: "documents",
    summary: "Opens a place to send one file: a document, a photo or a signature.",
    description:
      "The app sends the bytes to `uploadUrl`, then names the `uploadId` when it creates the document, photo or signature. This is the only place a storage address is given out for writing. The storage refuses a file of another type or size than declared, and refuses a second file at the same address, so a file that was filed can never be replaced. When the app sends a file again because it never heard back, and the first try had arrived, the storage answers 412: the file is there, so go on and file it. A file that arrived wrong is left behind: open a new upload with a new id. Asking again with the same `Idempotency-Key` returns the same address, which stops working at `expiresAt`. An id whose file a record already keeps is refused with `validation_failed`, `id`, `taken`. Answers 503 `service_unavailable` when the salon's file storage is not set up.",
    roles: everyone,
    body: createUploadBodySchema,
    ok: {
      status: 201,
      description: "Where to send the file, and until when.",
      schema: uploadSchema,
    },
  });

  op({
    method: "post",
    path: "/pets/{petId}/documents",
    operationId: "createDocument",
    tag: "documents",
    summary: "Files an uploaded document, such as a vaccination record, for a pet.",
    description:
      `The document starts as submitted and counts only once staff accept it. A groomer is limited to pets on their own assignments. ${uploadRule}`,
    roles: everyone,
    params: ids("petId"),
    body: createDocumentBodySchema,
    ok: { status: 201, description: "The new document.", schema: documentSchema },
  });

  op({
    method: "post",
    path: "/documents/{documentId}/review",
    operationId: "reviewDocument",
    tag: "documents",
    summary: "Accepts or rejects a pet's document.",
    description:
      "A later review replaces the earlier decision, and each decision is kept in the audit log. A vaccination record is accepted only with the last day it counts, given here or already on the document: otherwise `validation_failed`, `expiresOn`, `required`.",
    roles: office,
    params: ids("documentId"),
    body: reviewDocumentBodySchema,
    ok: { description: "The document after the review.", schema: documentSchema },
  });

  op({
    method: "get",
    path: "/documents/{documentId}/url",
    operationId: "getDocumentUrl",
    tag: "documents",
    summary: "Gives a short-lived address to view one document.",
    description:
      "The address works for five minutes and needs nothing else to fetch the file. A groomer is limited to pets on their own assignments.",
    roles: everyone,
    params: ids("documentId"),
    ok: { description: "Where to fetch the document, and until when.", schema: fileUrlSchema },
  });
}
