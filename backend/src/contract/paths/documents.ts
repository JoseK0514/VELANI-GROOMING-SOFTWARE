import {
  createDocumentBodySchema,
  createUploadBodySchema,
  documentSchema,
  fileUrlSchema,
  reviewDocumentBodySchema,
  uploadSchema,
} from "../schemas";
import { type Api, everyone, ids, office } from "./api";

export function registerDocumentPaths({ op }: Api): void {
  op({
    method: "post",
    path: "/uploads",
    operationId: "createUpload",
    tag: "documents",
    summary: "Opens a place to send one file: a document, a photo or a signature.",
    description:
      "The app sends the bytes to `uploadUrl`, then names the `uploadId` when it creates the document, photo or signature. This is the only place a storage address is given out for writing.",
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
      "The document starts as submitted and counts only once staff accept it. A groomer is limited to pets on their own assignments.",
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
      "A later review replaces the earlier decision, and each decision is kept in the audit log.",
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
    roles: office,
    params: ids("documentId"),
    ok: { description: "Where to fetch the document, and until when.", schema: fileUrlSchema },
  });
}
