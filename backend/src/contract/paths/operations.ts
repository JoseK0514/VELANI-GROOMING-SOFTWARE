import {
  auditEntryPageSchema,
  changePageSchema,
  changeSchema,
  commissionReportSchema,
  getCommissionReportQuerySchema,
  listAuditLogQuerySchema,
  listFlaggedChangesQuerySchema,
  listMessagesQuerySchema,
  messagePageSchema,
  messageSchema,
  offlineBundleSchema,
  recordPaymentBodySchema,
  recordedPaymentSchema,
  resolveChangeBodySchema,
} from "../schemas";
import { type Api, everyone, ids, office, ownerOnly } from "./api";

export function registerPaymentPaths({ op }: Api): void {
  op({
    method: "post",
    path: "/appointments/{appointmentId}/payments",
    operationId: "recordPayment",
    tag: "payments",
    summary: "Records money received or returned for an appointment.",
    description:
      "The app records payments; it does not process them, and an entry can be recorded at any status of the appointment. Entries are added and never changed: a mistake is corrected with a `reversal` that names the entry it answers. A reversal takes back one whole entry, for the same amount, once, and a reversal is not itself reversed. A payment is not reversed while money returned from it is on the books: the refund is reversed first. A `refund` may be recorded only by an owner, as may the reversal of a refund. A refund is never more than the money still on the books, and one that names an entry is never more than what is left of that entry. A `tip` names the staff member it belongs to. A groomer may record entries only on their own assignments.",
    roles: everyone,
    params: ids("appointmentId"),
    body: recordPaymentBodySchema,
    ok: {
      status: 201,
      description: "The new entry and the balance after it.",
      schema: recordedPaymentSchema,
    },
  });
}

export function registerMessagePaths({ op }: Api): void {
  op({
    method: "get",
    path: "/messages",
    operationId: "listMessages",
    tag: "messages",
    summary: "Lists the messages sent to customers and what happened to each.",
    description: "Newest first.",
    roles: office,
    query: listMessagesQuerySchema,
    ok: { description: "One page of messages.", schema: messagePageSchema },
  });

  op({
    method: "post",
    path: "/messages/{messageId}/retry",
    operationId: "retryMessage",
    tag: "messages",
    summary: "Tries again to send a message that failed.",
    description:
      "Only a failed message can be retried; any other is refused with `message_already_sent`. The same message is sent again, so a status change never gets a second message.",
    roles: office,
    params: ids("messageId"),
    conflicts: ["message_already_sent"],
    ok: { description: "The message, queued again.", schema: messageSchema },
  });
}

export function registerSyncPaths({ op }: Api): void {
  op({
    method: "get",
    path: "/locations/{locationId}/offline-bundle",
    operationId: "getOfflineBundle",
    tag: "sync",
    summary: "Gives a device what it needs to keep working without a connection.",
    description:
      "Today's and tomorrow's appointment rows at the location, with the alerts and the groom card of each pet on them. Never documents or agreement texts. A groomer receives only their own assignments.",
    roles: everyone,
    params: ids("locationId"),
    ok: { description: "The bundle for today and tomorrow.", schema: offlineBundleSchema },
  });

  op({
    method: "get",
    path: "/changes",
    operationId: "listFlaggedChanges",
    tag: "sync",
    summary: "Lists changes made offline that could not be applied and need a person.",
    description: "Newest first. Changes that were applied are not listed.",
    roles: office,
    query: listFlaggedChangesQuerySchema,
    ok: { description: "One page of changes.", schema: changePageSchema },
  });

  op({
    method: "post",
    path: "/changes/{changeId}/resolve",
    operationId: "resolveChange",
    tag: "sync",
    summary: "Marks a flagged change as looked at and dealt with.",
    description:
      "Resolving does not apply the change. Staff make whatever correction is needed as a new change, and the note is kept in the audit log.",
    roles: office,
    params: ids("changeId"),
    body: resolveChangeBodySchema,
    ok: { description: "The change, now resolved.", schema: changeSchema },
  });
}

export function registerReportPaths({ op }: Api): void {
  op({
    method: "get",
    path: "/reports/commission",
    operationId: "getCommissionReport",
    tag: "reports",
    summary: "Shows each groomer's completed work, commission and tips between two dates.",
    description:
      "Counts appointments completed with a service date in the range. Commission uses the rate copied to each appointment when it completed, before or after discounts as the salon has set. An owner receives every line. A groomer receives only their own line. Front desk cannot read this report: what each person earns stays with the owner.",
    roles: ["owner", "groomer"],
    query: getCommissionReportQuerySchema,
    ok: { description: "One line for each groomer.", schema: commissionReportSchema },
  });

  op({
    method: "get",
    path: "/audit-log",
    operationId: "listAuditLog",
    tag: "reports",
    summary: "Shows who changed settings, roles, prices and records, and when.",
    description: "Newest first.",
    roles: ownerOnly,
    query: listAuditLogQuerySchema,
    ok: { description: "One page of entries.", schema: auditEntryPageSchema },
  });
}
