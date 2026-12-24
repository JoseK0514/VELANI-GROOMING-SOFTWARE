import {
  emailSchema,
  idSchema,
  languageSchema,
  membershipStatusSchema,
  nameSchema,
  versionSchema,
  z,
} from "./common";

/** One salon the signed-in person belongs to, with their roles there. */
export const meMembershipSchema = z
  .object({
    businessId: idSchema,
    businessName: z.string(),
    membershipId: idSchema,
    status: membershipStatusSchema,
    isOwner: z.boolean(),
    isFrontDesk: z.boolean(),
    isGroomer: z.boolean(),
  })
  .openapi("MeMembership");

export const meSchema = z
  .object({
    id: idSchema,
    email: emailSchema,
    name: z.string(),
    language: languageSchema,
    version: versionSchema,
    memberships: z.array(meMembershipSchema).openapi({
      description: "Salons this person is invited to or active in. Removed memberships are left out.",
    }),
  })
  .openapi("Me");

export const updateMeBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    language: languageSchema.optional(),
  })
  .openapi("UpdateMeBody");
