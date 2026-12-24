import { createLocationBodySchema } from "./business";
import {
  emailSchema,
  idSchema,
  instantSchema,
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
    memberId: idSchema,
    status: membershipStatusSchema,
    isOwner: z.boolean(),
    isFrontDesk: z.boolean(),
    isGroomer: z.boolean(),
  })
  .openapi("MeMembership");

/** A salon that has invited the signed-in person and waits for their answer. */
export const meInvitationSchema = z
  .object({
    businessId: idSchema,
    businessName: z.string().openapi({
      description: "The name the salon gave itself. Anyone can choose any name, so the app shows `invitedBy` beside it.",
    }),
    memberId: idSchema,
    isOwner: z.boolean(),
    isFrontDesk: z.boolean(),
    isGroomer: z.boolean(),
    invitedBy: z
      .object({ name: z.string(), email: emailSchema })
      .openapi({
        description:
          "The owner who sent the invitation. The email is one that person proved they own by signing in with it.",
      }),
    invitedAt: instantSchema,
  })
  .openapi("MeInvitation");

export const meSchema = z
  .object({
    id: idSchema,
    email: emailSchema,
    name: z.string(),
    language: languageSchema,
    version: versionSchema,
    memberships: z.array(meMembershipSchema).openapi({
      description:
        "Salons this person works in. Removed memberships are left out.",
    }),
    invitations: z.array(meInvitationSchema).openapi({
      description:
        "Salons that have invited this person's email and wait for an answer. Until the person accepts, they are not a member: nothing inside the salon can be read and no operation in it is allowed.",
    }),
  })
  .openapi("Me");
export type Me = z.infer<typeof meSchema>;

// ── Sign-in ───────────────────────────────────────────────────────────────

export const requestSignInCodeBodySchema = z
  .object({
    email: emailSchema,
    language: languageSchema.optional().openapi({
      description:
        "The language of the email that carries the code, and of a person created by this sign-in. English when it is not sent.",
    }),
  })
  .openapi("RequestSignInCodeBody");

export const signInBodySchema = z
  .object({
    email: emailSchema,
    code: z.string().regex(/^\d{8}$/).openapi({ description: "The eight digits from the email." }),
  })
  .openapi("SignInBody");

export const signedInSchema = z
  .object({
    token: z.string().min(1).openapi({
      description:
        "Sent as `Authorization: Bearer` on every other operation. It stays valid for 30 days after its last use and stops at sign-out. The app keeps it in the Keychain.",
    }),
    me: meSchema,
  })
  .openapi("SignedIn");
export type SignedIn = z.infer<typeof signedInSchema>;

// ── A new salon ───────────────────────────────────────────────────────────

export const createBusinessBodySchema = z
  .object({
    id: idSchema,
    name: nameSchema,
    language: languageSchema.openapi({
      description: "Used for a customer whose own language is not known yet.",
    }),
    memberId: idSchema.openapi({ description: "The id of the creator's own membership, as owner." }),
    location: createLocationBodySchema,
  })
  .openapi("CreateBusinessBody");
export type CreateBusinessBody = z.infer<typeof createBusinessBodySchema>;

export const updateMeBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    language: languageSchema.optional(),
  })
  .openapi("UpdateMeBody");
