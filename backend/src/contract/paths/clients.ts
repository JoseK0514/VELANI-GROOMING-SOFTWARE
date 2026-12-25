import {
  agreementSignaturePageSchema,
  agreementSignatureSchema,
  consentSchema,
  contactSchema,
  createContactBodySchema,
  createCustomerBodySchema,
  createdCustomerSchema,
  customerPageSchema,
  customerSchema,
  fileUrlSchema,
  listCustomerSignaturesQuerySchema,
  listCustomersQuerySchema,
  mergeCustomersBodySchema,
  recordConsentBodySchema,
  signAgreementBodySchema,
  updateContactBodySchema,
  updateCustomerBodySchema,
} from "../schemas";
import { type Api, everyone, ids, office } from "./api";
import { uploadRule } from "./documents";

const groomerLimit =
  "A groomer may read only the households of pets on their own assignments, and sees only those pets in them.";
const mergedLimit =
  "A household that was merged into another takes no more changes: the request is refused with `validation_failed`, the field `customerId` and the code `merged`.";

export function registerClientPaths({ op }: Api): void {
  op({
    method: "get",
    path: "/customers",
    operationId: "listCustomers",
    tag: "clients",
    summary: "Finds households by name, contact, phone, email or pet.",
    description: `Households that were merged into another are left out. Archived households are included, each with its \`archivedAt\`. Accents do not count in names: "munoz" finds "Muñoz". ${groomerLimit}`,
    roles: everyone,
    query: listCustomersQuerySchema,
    ok: { description: "One page of households, by name.", schema: customerPageSchema },
  });

  op({
    method: "post",
    path: "/customers",
    operationId: "createCustomer",
    tag: "clients",
    summary: "Adds a household with its contacts and, if wanted, its pets.",
    description:
      "A phone or an email that another household already has never blocks the new one. The answer lists those households so staff can decide whether to merge.",
    roles: office,
    body: createCustomerBodySchema,
    ok: {
      status: 201,
      description: "The new household and any possible duplicates.",
      schema: createdCustomerSchema,
    },
  });

  op({
    method: "get",
    path: "/customers/{customerId}",
    operationId: "getCustomer",
    tag: "clients",
    summary: "Shows a household with its contacts, pets, no-shows and consents.",
    description: groomerLimit,
    roles: everyone,
    params: ids("customerId"),
    ok: { description: "The household.", schema: customerSchema },
  });

  op({
    method: "patch",
    path: "/customers/{customerId}",
    operationId: "updateCustomer",
    tag: "clients",
    summary: "Renames a household, or archives it and brings it back.",
    description: mergedLimit,
    roles: office,
    params: ids("customerId"),
    body: updateCustomerBodySchema,
    ok: { description: "The household after the change.", schema: customerSchema },
  });

  op({
    method: "post",
    path: "/customers/{customerId}/merge",
    operationId: "mergeCustomers",
    tag: "clients",
    summary: "Folds a duplicate household into the one that stays.",
    description:
      "The household in the path is merged into `intoCustomerId`: its contacts, pets and history are then found under that household. Nothing is deleted, and the merged household keeps a pointer to where it went. Consents, signatures and no-shows recorded for it count for the household that stays, which keeps its own primary contact. A household cannot be merged into itself, into one that was merged away (`merged`) or into an archived one (`archived`): the field is `intoCustomerId`.",
    roles: office,
    params: ids("customerId"),
    body: mergeCustomersBodySchema,
    ok: {
      description: "The household that stays, with everything merged in.",
      schema: customerSchema,
    },
  });

  op({
    method: "post",
    path: "/customers/{customerId}/contacts",
    operationId: "createContact",
    tag: "clients",
    summary: "Adds a person to a household.",
    description: mergedLimit,
    roles: office,
    params: ids("customerId"),
    body: createContactBodySchema,
    ok: { status: 201, description: "The new contact.", schema: contactSchema },
  });

  op({
    method: "patch",
    path: "/customers/{customerId}/contacts/{contactId}",
    operationId: "updateContact",
    tag: "clients",
    summary: "Changes a contact's details, or archives the contact.",
    description:
      "A household always keeps one primary contact that is not archived. Making another contact primary takes the mark off the current one. Taking the mark off the primary contact, or archiving it, is refused with `validation_failed` and the code `last_primary`: make another contact primary first.",
    roles: office,
    params: ids("customerId", "contactId"),
    body: updateContactBodySchema,
    ok: { description: "The contact after the change.", schema: contactSchema },
  });

  op({
    method: "post",
    path: "/customers/{customerId}/consents",
    operationId: "recordConsent",
    tag: "clients",
    summary: "Records a customer's yes or no to messages or photos.",
    description:
      "Answers are added and never changed. The latest answer for a kind and its subject is the one in force. A `contactId` or `petId` must belong to this household.",
    roles: office,
    params: ids("customerId"),
    body: recordConsentBodySchema,
    ok: { status: 201, description: "The recorded answer.", schema: consentSchema },
  });

  op({
    method: "get",
    path: "/customers/{customerId}/signatures",
    operationId: "listCustomerSignatures",
    tag: "clients",
    summary: "Lists what a household has signed.",
    description:
      "Newest first, on any version of an agreement. Signatures recorded for a household that was merged into this one are included. `versionNumber` beside the agreement's current version says whether the text in force is the one that was signed.",
    roles: office,
    params: ids("customerId"),
    query: listCustomerSignaturesQuerySchema,
    ok: { description: "One page of signatures.", schema: agreementSignaturePageSchema },
  });

  op({
    method: "post",
    path: "/customers/{customerId}/signatures",
    operationId: "signAgreement",
    tag: "clients",
    summary: "Records a customer's signature on an agreement.",
    description:
      `The signature keeps the version and the language that were shown. Signatures are added and never changed. Any version the salon has published can be signed, because the customer signed what was on the screen, but only a signature on the text now in force counts toward starting a groom. \`contactId\` and \`petId\` must belong to this household, and \`appointmentId\` must be one of its appointments, for that pet when both are given. ${mergedLimit} A \`signedAt\` later than the server's clock is recorded as the server's time. With \`uploadId\`: ${uploadRule}`,
    roles: office,
    params: ids("customerId"),
    body: signAgreementBodySchema,
    ok: { status: 201, description: "The recorded signature.", schema: agreementSignatureSchema },
  });

  op({
    method: "get",
    path: "/signatures/{signatureId}/url",
    operationId: "getSignatureUrl",
    tag: "clients",
    summary: "Gives a short-lived address to view the drawn signature or the photo of the paper.",
    description:
      "Answers 404 `not_found` when the signature has no file (`hasFile` is false). The address works for five minutes.",
    roles: office,
    params: ids("signatureId"),
    ok: { description: "Where to fetch the file, and until when.", schema: fileUrlSchema },
  });
}
