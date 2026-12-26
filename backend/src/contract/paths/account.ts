import {
  businessSchema,
  createBusinessBodySchema,
  meSchema,
  requestSignInCodeBodySchema,
  signInBodySchema,
  signedInSchema,
  updateMeBodySchema,
} from "../schemas";
import { type Api, everyone, ids } from "./api";

export function registerAccountPaths({ op }: Api): void {
  op({
    method: "post",
    path: "/auth/codes",
    scope: "user",
    access: "open",
    operationId: "requestSignInCode",
    tag: "account",
    summary: "Emails an eight-digit sign-in code.",
    description:
      "The answer is the same whether or not the email belongs to anyone, so it never reveals who has an account. A code lasts 5 minutes and stops working after three wrong tries. Asking again replaces the earlier code. Requests are limited for each email and each device.",
    roles: [],
    body: requestSignInCodeBodySchema,
    ok: { status: 202, description: "If the email can receive a code, one is on its way." },
  });

  op({
    method: "post",
    path: "/auth/sessions",
    scope: "user",
    access: "open",
    operationId: "signIn",
    tag: "account",
    summary: "Exchanges the email and the code for a token.",
    description:
      "Proves the person owns the email. A first sign-in creates the person, in the language the code was requested in and with an empty name until they set one with `updateMe` or accept an invitation. Invitations sent to this email are listed in `me.invitations` and wait for the person's answer. A code works once: if the answer is lost, the app asks for a new code.",
    roles: [],
    unauthorized: ["invalid_code", "code_attempts_exceeded"],
    body: signInBodySchema,
    ok: { status: 201, description: "The token and the signed-in person.", schema: signedInSchema },
  });

  op({
    method: "delete",
    path: "/auth/sessions/current",
    scope: "user",
    keyless: true,
    operationId: "signOut",
    tag: "account",
    summary: "Ends the session on this device.",
    description:
      "The token stops working at once. Sessions on the person's other devices carry on. A token that has already stopped answers `unauthorized`, which the app treats as signed out.",
    roles: everyone,
    ok: { status: 204, description: "Signed out." },
  });

  op({
    method: "post",
    path: "/businesses",
    scope: "user",
    personal: true,
    operationId: "createBusiness",
    tag: "account",
    summary: "Creates a salon with its first location and makes the caller its owner.",
    description:
      "Open to any signed-in person. The salon, the location and the owner's membership are created together, or nothing is. Every other setting starts at its default and is changed with `updateBusiness`. The caller must have set their name with `updateMe` first, because it becomes their name in the salon; without one the request is refused with `validation_failed` and the field `me.name`. An `id` that is already a salon is refused the same way, with the field code `taken`.",
    roles: everyone,
    body: createBusinessBodySchema,
    ok: { status: 201, description: "The new salon.", schema: businessSchema },
  });

  op({
    method: "get",
    path: "/me",
    scope: "user",
    operationId: "getMe",
    tag: "account",
    summary: "Shows who is signed in and which salons they work in.",
    description:
      "Open to any signed-in person, whatever their roles. Invitations sent to this person's email are listed in `invitations`. None becomes a membership until the person accepts it. A staff session gets that person in that salon only, without their email.",
    roles: everyone,
    ok: { description: "The signed-in person and their memberships.", schema: meSchema },
  });

  op({
    method: "post",
    path: "/me/invitations/{businessId}/accept",
    scope: "user",
    keyless: true,
    personal: true,
    operationId: "acceptInvitation",
    tag: "account",
    summary: "Joins a salon that invited the signed-in person.",
    description:
      "The person becomes an active member with the roles the invitation names. A person who has no name yet takes the one the salon wrote on the invitation. Accepting a salon the person already belongs to changes nothing. Without a waiting invitation from that salon the answer is `not_found`.",
    roles: everyone,
    params: ids("businessId"),
    ok: { description: "The person, with the salon now among their memberships.", schema: meSchema },
  });

  op({
    method: "post",
    path: "/me/invitations/{businessId}/decline",
    scope: "user",
    keyless: true,
    personal: true,
    operationId: "declineInvitation",
    tag: "account",
    summary: "Turns down a salon's invitation.",
    description:
      "The invitation leaves the person's list and shows to the salon's owner as a removed member who never joined. The owner can invite the same email again. Declining an invitation that is no longer waiting changes nothing.",
    roles: everyone,
    params: ids("businessId"),
    ok: { description: "The person, without that invitation.", schema: meSchema },
  });

  op({
    method: "patch",
    path: "/me",
    scope: "user",
    operationId: "updateMe",
    tag: "account",
    summary: "Changes the signed-in person's name or language.",
    description: "A staff session may change the language only. With a name it is refused with `personal_sign_in_required`.",
    roles: everyone,
    forbidden: ["personal_sign_in_required"],
    body: updateMeBodySchema,
    ok: { description: "The person after the change.", schema: meSchema },
  });
}
