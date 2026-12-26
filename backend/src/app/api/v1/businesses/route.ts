import { createBusinessBodySchema } from "@/contract/schemas";
import { createBusiness } from "@/server/account/business";
import { personRoute } from "@/server/account/person";

export const dynamic = "force-dynamic";

/** createBusiness: a new salon, its first location and its owner. */
export const POST = personRoute("createBusiness", { body: createBusinessBodySchema }, ({ person, key, body }) =>
  createBusiness(person.userId, key, body),
);
