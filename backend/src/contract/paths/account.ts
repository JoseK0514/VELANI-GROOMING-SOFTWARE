import {
  accessSchema,
  businessSchema,
  createBusinessBodySchema,
  meSchema,
  requestSignInCodeBodySchema,
  sessionBodySchema,
  signInBodySchema,
  signedInSchema,
  updateMeBodySchema,
} from "../schemas";
import { type Api, everyone } from "./api";

export function registerAccountPaths({ op }: Api): void {
  op({
    method: "post",
    path: "/auth/codes",
    scope: "user",
    access: "open",
    operationId: "requestSignInCode",
    tag: "account",
    summary: "Emails a six-digit sign-in code.",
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
    summary: "Signs a person in with their email and the code.",
    description:
      "Proves the person owns the email. A first sign-in creates the person, in the language the code was requested in and with the name from a salon's invitation, or an empty name until they set one with `updateMe`. Invitations sent to this email become active memberships. A code works once: if the answer is lost, the app asks for a new code.",
    roles: [],
    unauthorized: ["invalid_code", "code_attempts_exceeded"],
    body: signInBodySchema,
    ok: { status: 201, description: "The tokens and the signed-in person.", schema: signedInSchema },
  });

  op({
    method: "post",
    path: "/auth/access",
    scope: "user",
    access: "open",
    operationId: "renewAccess",
    tag: "account",
    summary: "Exchanges the session token for a new access token.",
    description:
      "The app calls this when it opens and shortly before the access token ends. It also renews the session's 7 days, and turns an invitation sent since the last sign-in into an active membership. Answers `unauthorized` once the session has ended or the person signed out; the app then shows the sign-in screen and keeps changes that are waiting to send.",
    roles: [],
    unauthorized: ["unauthorized"],
    body: sessionBodySchema,
    ok: { description: "A new access token.", schema: accessSchema },
  });

  op({
    method: "post",
    path: "/auth/sign-out",
    scope: "user",
    access: "open",
    operationId: "signOut",
    tag: "account",
    summary: "Ends the session on this device.",
    description:
      "The session token stops working at once. An access token already issued stops within 15 minutes. Signing out twice is not an error.",
    roles: [],
    body: sessionBodySchema,
    ok: { status: 204, description: "Signed out." },
  });

  op({
    method: "post",
    path: "/businesses",
    scope: "user",
    operationId: "createBusiness",
    tag: "account",
    summary: "Creates a salon with its first location and makes the caller its owner.",
    description:
      "Open to any signed-in person. The salon, the location and the owner's membership are created together, or nothing is. Every other setting starts at its default and is changed with `updateBusiness`.",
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
    description: "Open to any signed-in person, whatever their roles.",
    roles: everyone,
    ok: { description: "The signed-in person and their memberships.", schema: meSchema },
  });

  op({
    method: "patch",
    path: "/me",
    scope: "user",
    operationId: "updateMe",
    tag: "account",
    summary: "Changes the signed-in person's name or language.",
    roles: everyone,
    body: updateMeBodySchema,
    ok: { description: "The person after the change.", schema: meSchema },
  });
}
