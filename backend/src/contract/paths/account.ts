import { meSchema, updateMeBodySchema } from "../schemas";
import { type Api, everyone } from "./api";

export function registerAccountPaths({ op }: Api): void {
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
