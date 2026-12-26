import {
  createTimeOffBodySchema,
  inviteMemberBodySchema,
  listTimeOffQuerySchema,
  memberListSchema,
  memberSchema,
  replaceMemberServicesBodySchema,
  replaceMemberShiftsBodySchema,
  timeOffListSchema,
  timeOffSchema,
  updateMemberBodySchema,
} from "../schemas";
import { type Api, everyone, ids, office, ownerOnly } from "./api";

export function registerTeamPaths({ op }: Api): void {
  op({
    method: "get",
    path: "/members",
    operationId: "listMembers",
    tag: "team",
    summary: "Lists the people who work at the salon.",
    description:
      "An owner and front desk receive every entry as a `Member`. A groomer receives a `MemberSummary` (name and roles) for everyone else, and a `Member` for themselves. Removed members stay in the list, marked by their status, so that old records still show a name.",
    roles: everyone,
    ok: { description: "Every member of the salon.", schema: memberListSchema },
  });

  op({
    method: "post",
    path: "/members",
    personal: true,
    operationId: "inviteMember",
    tag: "team",
    summary: "Invites a person to work at the salon.",
    description:
      "No email goes out until `sendInvitation`. After signing in with this email the person sees the invitation, with the salon's name and the name and email of the owner who sent it, and joins by accepting it with `acceptInvitation`. Until then they are listed as `invited` and can do nothing in the salon. A declined invitation shows as `removed` with no `acceptedAt`. An email already used by a member of this salon is refused with `validation_failed` and the field code `taken`. Inviting an owner needs a recent proof of who is asking: without one it is refused with `identity_required`.",
    roles: ownerOnly,
    forbidden: ["identity_required"],
    body: inviteMemberBodySchema,
    ok: { status: 201, description: "The invited member.", schema: memberSchema },
  });

  op({
    method: "post",
    path: "/members/{memberId}/invitation",
    personal: true,
    operationId: "sendInvitation",
    tag: "team",
    summary: "Emails an invited person that their invitation is waiting.",
    description:
      "`inviteMember` records the invitation and this sends it, the first time or again. The email names the salon and the owner who sent it, in the language the person uses in the app, or in both when they have never used it. When it cannot be sent the answer is 503 `service_unavailable`, the invitation stays and `invitationSentAt` does not change. Refused with `validation_failed` on `memberId` when the person already joined (`joined`) or was removed (`removed`). An invitation to be an owner is refused with `identity_required` without a recent proof.",
    roles: ownerOnly,
    forbidden: ["identity_required"],
    params: ids("memberId"),
    limited: "One email address is written to at most 3 times an hour, and one owner sends at most 20 invitations an hour.",
    ok: { description: "The member, with the time the invitation went out.", schema: memberSchema },
  });

  op({
    method: "get",
    path: "/members/{memberId}",
    operationId: "getMember",
    tag: "team",
    summary: "Shows one staff member with their limits, shifts and services.",
    description: "A groomer may read only their own entry.",
    roles: everyone,
    params: ids("memberId"),
    ok: { description: "The member.", schema: memberSchema },
  });

  op({
    method: "patch",
    path: "/members/{memberId}",
    personal: true,
    operationId: "updateMember",
    tag: "team",
    summary: "Changes a staff member's name, roles, limits or commission.",
    description:
      "The salon must keep at least one active owner: taking the owner role from the last one is refused with `validation_failed` and the field code `last_owner` on `isOwner`. A removed member cannot be changed (`validation_failed`, `memberId`, `removed`). Giving or taking the owner role is refused with `identity_required` without a recent proof.",
    roles: ownerOnly,
    forbidden: ["identity_required"],
    params: ids("memberId"),
    body: updateMemberBodySchema,
    ok: { description: "The member after the change.", schema: memberSchema },
  });

  op({
    method: "post",
    path: "/members/{memberId}/remove",
    personal: true,
    operationId: "removeMember",
    tag: "team",
    summary: "Removes a person from the salon.",
    description:
      "The person can no longer sign in to this salon. Everything they recorded stays. The salon must keep at least one active owner: removing the last one is refused with `validation_failed` and the field code `last_owner` on `memberId`. Removing someone already removed changes nothing. Refused with `member_has_appointments` while the person is the groomer or the bather of an appointment that is still open, today or later: the owner reassigns those first, and `listAppointments` with `groomerId` finds them. Removing an owner is refused with `identity_required` without a recent proof.",
    roles: ownerOnly,
    forbidden: ["identity_required"],
    params: ids("memberId"),
    conflicts: ["member_has_appointments"],
    ok: { description: "The member, now removed.", schema: memberSchema },
  });

  op({
    method: "put",
    path: "/members/{memberId}/shifts",
    personal: true,
    operationId: "replaceMemberShifts",
    tag: "team",
    summary: "Sets the weekly shifts a staff member works.",
    description:
      "Takes the full week. Appointments already booked are not moved. A shift at a location that is not this salon's, or one that ends before it starts, is refused with `validation_failed`.",
    roles: ownerOnly,
    params: ids("memberId"),
    body: replaceMemberShiftsBodySchema,
    ok: { description: "The member with their new shifts.", schema: memberSchema },
  });

  op({
    method: "put",
    path: "/members/{memberId}/services",
    personal: true,
    operationId: "replaceMemberServices",
    tag: "team",
    summary: "Sets which services a staff member performs.",
    description:
      "Takes the full list. Appointments already booked are not changed. A service that is not this salon's is refused with `validation_failed`.",
    roles: ownerOnly,
    params: ids("memberId"),
    body: replaceMemberServicesBodySchema,
    ok: { description: "The member with their new services.", schema: memberSchema },
  });

  op({
    method: "get",
    path: "/time-off",
    operationId: "listTimeOff",
    tag: "team",
    summary: "Lists the days staff are away between two dates.",
    description: "A groomer receives only their own days off.",
    roles: everyone,
    query: listTimeOffQuerySchema,
    ok: { description: "Every time off that touches the range.", schema: timeOffListSchema },
  });

  op({
    method: "post",
    path: "/time-off",
    operationId: "createTimeOff",
    tag: "team",
    summary: "Records days a staff member will be away.",
    description:
      "The person cannot be booked on those days. Appointments already booked with them are not moved.",
    roles: office,
    body: createTimeOffBodySchema,
    ok: { status: 201, description: "The time off.", schema: timeOffSchema },
  });

  op({
    method: "delete",
    path: "/time-off/{timeOffId}",
    operationId: "deleteTimeOff",
    tag: "team",
    summary: "Removes time off so the staff member can be booked again.",
    roles: office,
    params: ids("timeOffId"),
    ok: { status: 204, description: "The time off is removed." },
  });
}
