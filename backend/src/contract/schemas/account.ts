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

export const meSchema = z
  .object({
    id: idSchema,
    email: emailSchema,
    name: z.string(),
    language: languageSchema,
    version: versionSchema,
    memberships: z.array(meMembershipSchema).openapi({
      description:
        "Salons this person works in. An invitation becomes a membership when the person signs in, so none is left waiting here. Removed memberships are left out.",
    }),
  })
  .openapi("Me");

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

const sessionTokenSchema = z.string().min(1).max(1024).openapi({
  description:
    "Keeps the person signed in on this device. It lasts 7 days and each use renews it. The app keeps it in the Keychain and sends it only to the sign-in operations, never to any other.",
});
const accessTokenSchema = z.string().min(1).openapi({
  description:
    "Sent as `Authorization: Bearer` on every other operation. It lasts 15 minutes; the app renews it shortly before it ends.",
});

export const signInBodySchema = z
  .object({
    email: emailSchema,
    code: z.string().regex(/^\d{6}$/).openapi({ description: "The six digits from the email." }),
  })
  .openapi("SignInBody");

export const accessSchema = z
  .object({
    accessToken: accessTokenSchema,
    accessTokenExpiresAt: instantSchema,
  })
  .openapi("Access");

export const signedInSchema = z
  .object({
    sessionToken: sessionTokenSchema,
    accessToken: accessTokenSchema,
    accessTokenExpiresAt: instantSchema,
    me: meSchema,
  })
  .openapi("SignedIn");

export const sessionBodySchema = z.object({ sessionToken: sessionTokenSchema }).openapi("SessionBody");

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

export const updateMeBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    language: languageSchema.optional(),
  })
  .openapi("UpdateMeBody");
