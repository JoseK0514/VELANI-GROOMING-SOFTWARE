import {
  auditEntryPageSchema,
  changePageSchema,
  changeSchema,
  calendarDaySchema,
  commissionReportSchema,
  dayMoneySchema,
  getCommissionReportQuerySchema,
  idSchema,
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
      "The app records payments; it does not process them, and an entry can be recorded at any status of the appointment. Entries are added and never changed: a mistake is corrected with a `reversal` that names the entry it answers. A reversal takes back one whole entry, for the same amount, once, and a reversal is not itself reversed. A payment is not reversed while money returned from it is on the books: the refund is reversed first. A `refund` may be recorded only by an owner, as may the reversal of a refund. A refund is never more than the money still on the books, and one that names an entry is never more than what is left of that entry. Once a price is accepted, a payment or a deposit is never more than what is still owed: it is refused on `amountCents` with `above_owed`, because anything extra is a tip or change. A `tip` names the staff member it belongs to. A groomer may record entries only on their own assignments.",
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
      "Only a failed message can be retried; any other is refused with `message_already_sent`. The same message is sent again, so a status change never gets a second message. It goes to whoever the household's messages go to now: its primary contact, on that contact's current channel. When that contact has no channel or has not agreed to appointment messages, the retry is refused with `recipient_unavailable`. A message is withdrawn (`cancelled`), failed ones included, once it has nothing left to say: every message about an appointment that was cancelled or marked a no-show, a booking notice, reminder or notice of a new time once the pet is checked in, and those plus any ready message once the pet is picked up. A withdrawn message cannot be retried.",
    roles: office,
    params: ids("messageId"),
    conflicts: ["message_already_sent", "recipient_unavailable"],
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
      "Today's and tomorrow's appointment rows at the location, with the alerts and the groom card of each pet on them. Today is the location's own day. Cancelled appointments are included, as on the day view. Each household comes with the contacts it has not archived. Never documents or agreement texts. A groomer receives only their own assignments.",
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
      "Resolving does not apply the change. Staff make whatever correction is needed as a new change, and the note is kept in the audit log. A change that is already resolved is answered as it stands: whoever dealt with it first stays on the record. A change that was applied answers 404 `not_found`.",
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
      "Counts appointments completed with a service date in the range, both ends included, to the groomer of each. The charge is the price the customer accepted last. Commission uses the rate copied to each appointment when it completed, before or after discounts as the salon has set, and is rounded to the cent for each appointment. A tip counts for the person it names, less any reversal. An owner receives a line for everyone who grooms and has not been removed, and for anyone else with work or tips in the range, or one line with `memberId`. A groomer receives only their own line, and is refused with 403 when `memberId` names someone else. Front desk cannot read this report: what each person earns stays with the owner. The range covers at most 366 days: a longer one is refused on `to` with `too_long`, and a `to` before `from` with `invalid`.",
    roles: ["owner", "groomer"],
    query: getCommissionReportQuerySchema,
    ok: { description: "One line for each groomer.", schema: commissionReportSchema },
  });

  op({
    method: "get",
    path: "/locations/{locationId}/days/{serviceDate}/money",
    operationId: "getDayMoney",
    tag: "reports",
    summary: "Shows the money received on one day at a location, by way of paying.",
    description:
      "For counting the cash and closing the day. Money counts on the day it was received at the location, whatever day the visit was for. An entry that was taken back with a `reversal` was a mistake and counts nowhere. Deposits count as payments. Groomers cannot read it.",
    roles: office,
    params: { locationId: idSchema, serviceDate: calendarDaySchema },
    ok: { description: "The day's money.", schema: dayMoneySchema },
  });

  op({
    method: "get",
    path: "/audit-log",
    personal: true,
    operationId: "listAuditLog",
    tag: "reports",
    summary: "Shows who changed settings, roles, prices and records, and when.",
    description: "Newest first.",
    roles: ownerOnly,
    query: listAuditLogQuerySchema,
    ok: { description: "One page of entries.", schema: auditEntryPageSchema },
  });
}
