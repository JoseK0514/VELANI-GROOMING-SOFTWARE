import {
  acceptPriceBodySchema,
  appointmentSchema,
  checkInBodySchema,
  completePickupBodySchema,
  markReadyBodySchema,
  priceAcceptanceSchema,
  returnToGroomingBodySchema,
  sendReadyMessageBodySchema,
  startGroomingBodySchema,
  undoCheckInBodySchema,
} from "../schemas";
import { type Api, everyone, ids, office } from "./api";

const who = "Open to an owner, front desk and the groomer assigned to the appointment.";
const flagged =
  "A step that is not the valid next step is refused with `invalid_transition`. When the visit is already at or past the status the step leads to, the work was done and nothing more happens. Any other step out of turn, such as a step on a cancelled appointment, is also kept as a flagged change for staff to look at: never dropped, never forced.";

export function registerDayPaths({ op }: Api): void {
  op({
    method: "post",
    path: "/appointments/{appointmentId}/check-in",
    operationId: "checkIn",
    tag: "day",
    summary: "Records that the pet has arrived at the salon.",
    description: `Check-in records arrival and nothing else. It is never blocked by the price, agreements or documents. A pet arrives on the day it is booked for: on any other day at the location it is refused with \`not_today\`, and staff move the appointment first. ${who} ${flagged}`,
    roles: everyone,
    params: ids("appointmentId"),
    body: checkInBodySchema,
    conflicts: ["invalid_transition", "not_today"],
    ok: { description: "The appointment, checked in.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/price-acceptances",
    operationId: "acceptPrice",
    tag: "day",
    summary: "Records that the customer accepted the final price.",
    description: `The app sends the lines; the server works out the labels, the subtotal, the discount and the total, and returns the stored acceptance. An acceptance is never edited: work added during the groom is a new acceptance with the whole price, and the latest one is the price in force. The visit follows the price: a service on it that was not booked joins the appointment, a booked one left out leaves it, and the expected pickup time moves with them. Allowed once the pet is checked in and until it is ready. While the pet is ready an owner can still lower the total with a discount, which leaves the services and the extra charges as they are. Any other price at that point, and any price at any other time, is refused with \`invalid_transition\` and always kept as a flagged change, so that a customer's acceptance is never lost. A service booked on the appointment is held to the range quoted at booking; a service added during the visit is held to the catalog as it is now for this pet, and must have a price for it. Only an owner takes away from what the visit was going to cost: for anyone else, everything on the price in force stays for as much or more and a discount stays as it was given, except that an add-on may be left out (one that comes back costs at least what it did) and main services may change for others that cost as much together. Before a price is accepted, the main services are held to what was quoted. A line outside the catalog rules (an adjustment, a discount, a service amount outside its range for this pet, or a surcharge amount that differs from the catalog) is refused with \`owner_approval_required\` unless an owner records it. A line of the price in force that is sent again unchanged keeps the approval it already has, whatever the catalog says since. ${who}`,
    roles: everyone,
    params: ids("appointmentId"),
    body: acceptPriceBodySchema,
    forbidden: ["owner_approval_required"],
    conflicts: ["invalid_transition", "service_retired"],
    ok: { status: 201, description: "The stored acceptance.", schema: priceAcceptanceSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/start",
    operationId: "startGrooming",
    tag: "day",
    summary: "Records that grooming has started.",
    description: `Grooming starts once the price is accepted and the required agreements and documents are in place; otherwise it is refused with \`price_not_accepted\`, \`agreement_missing\` or \`document_missing\`. When more than one is missing, the price is named first, then agreements, then documents; \`requirements\` on the appointment lists them all. An owner can start anyway by sending \`exceptionReason\`, which is kept with the status change and in the audit log. From anyone else the refusal stands. ${who} ${flagged}`,
    roles: everyone,
    params: ids("appointmentId"),
    body: startGroomingBodySchema,
    conflicts: [
      "invalid_transition",
      "price_not_accepted",
      "agreement_missing",
      "document_missing",
    ],
    ok: { description: "The appointment, in progress.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/ready",
    operationId: "markReady",
    tag: "day",
    summary: "Records that the pet is ready to go home, and tells the customer if asked.",
    description: `Follows the start of grooming. With the outcome \`not_performed\` it may also follow check-in directly, for a service that could not start. The ready message is queued only when \`notifyCustomer\` is true, a deliberate choice by staff, and it is sent at most once for each time the pet becomes ready. A message that the pet needs more time, when it has not reached the customer, is cancelled. The ready message goes to the household's primary contact; when that contact has no channel or has not agreed to appointment messages nothing is queued, and \`messages\` on the answer shows which happened. ${who} ${flagged}`,
    roles: everyone,
    params: ids("appointmentId"),
    body: markReadyBodySchema,
    conflicts: ["invalid_transition"],
    ok: { description: "The appointment, ready.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/pickup",
    operationId: "completePickup",
    tag: "day",
    summary: "Records who took the pet home and completes the appointment.",
    description: `The appointment completes even when a balance is still due. Completed is final and is never reopened. The groomer's commission rate is copied to the appointment at this moment. With \`releasedToContactId\`, the name kept is the contact's. A message that the pet is ready or needs more time, when it has not reached the customer, is cancelled, because the customer is here. ${who} ${flagged}`,
    roles: everyone,
    params: ids("appointmentId"),
    body: completePickupBodySchema,
    conflicts: ["invalid_transition"],
    ok: { description: "The completed appointment.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/ready-message",
    operationId: "sendReadyMessage",
    tag: "day",
    summary: "Tells the customer the pet is ready, when that was not done at the time.",
    description: `For a pet that was marked ready without telling the customer. Allowed only while the appointment is ready; otherwise \`invalid_transition\`. If a message exists for this time the pet became ready, whatever happened to it, it is refused with \`message_already_sent\`; one that failed is sent again with \`retryMessage\`. When the primary contact has no channel or has not agreed to appointment messages nothing is queued, and \`messages\` on the answer stays as it was. ${who}`,
    roles: everyone,
    params: ids("appointmentId"),
    body: sendReadyMessageBodySchema,
    conflicts: ["invalid_transition", "message_already_sent"],
    ok: { description: "The appointment, with the queued message in `messages`.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/check-in/undo",
    operationId: "undoCheckIn",
    tag: "day",
    summary: "Corrects an accidental check-in.",
    description:
      "Returns a checked-in appointment to scheduled. Allowed only while no price has been accepted and grooming has not begun; after that it is refused with `correction_not_allowed`. The correction is a new entry in `events` with the employee, the time and the reason; the original check-in stays in the history. Open to an owner and front desk. A groomer who checked in the wrong pet asks one of them.",
    roles: office,
    params: ids("appointmentId"),
    body: undoCheckInBodySchema,
    conflicts: ["invalid_transition", "correction_not_allowed"],
    ok: { description: "The appointment, scheduled again.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/return-to-grooming",
    operationId: "returnToGrooming",
    tag: "day",
    summary: "Returns a ready pet to grooming when more work is needed.",
    description:
      "Moves a ready appointment back to in progress. The correction is a new entry in `events` with the employee, the time and the reason; the original entries stay. What happens to the customer's ready message depends on where it is. Not asked for: nothing is sent. Queued and not yet sent, or failed: it is cancelled, and the customer hears nothing. Already sent: nothing more is sent unless `notifyCustomer` is true, which queues one message that the pet needs more time. Before calling, the app reads `messages` on the appointment to tell staff whether the customer was already told. When the pet becomes ready again, `markReady` can tell the customer again, once. The outcome recorded when the pet was marked ready is cleared. A pet that was marked ready because the service could not start was never groomed, so returning it starts the groom: the price, the agreements and the documents must be in place as for `startGrooming`, and it is refused with the same codes. For an owner the reason given for the correction also stands as the reason for starting without them. A completed appointment cannot be returned. Open to an owner and front desk.",
    roles: office,
    params: ids("appointmentId"),
    body: returnToGroomingBodySchema,
    conflicts: [
      "invalid_transition",
      "correction_not_allowed",
      "price_not_accepted",
      "agreement_missing",
      "document_missing",
    ],
    ok: { description: "The appointment, in progress again.", schema: appointmentSchema },
  });
}
