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
import { currentSessionSchema, deviceSchema } from "./device";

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

/** A salon its owner closed. It can be opened again until its records are erased. */
export const closedSalonSchema = z
  .object({ businessId: idSchema, businessName: z.string(), erasedAfter: instantSchema })
  .openapi("ClosedSalon");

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
    email: emailSchema.nullable().openapi({
      description: "The email the person signs in with. Null in a staff session, which a PIN opened on a shared device.",
    }),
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
    closedSalons: z.array(closedSalonSchema).openapi({
      description: "Salons this person owned when they were closed and that can still be opened again with `reopenSalon`.",
    }),
    session: currentSessionSchema,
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
    stay: z.boolean().optional().openapi({
      description:
        "True when the person chose to stay signed in on this device. Without it the session ends 12 hours after its last use. Ignored on a salon's shared device.",
    }),
    device: deviceSchema.optional(),
  })
  .openapi("SignInBody");

export const signedInSchema = z
  .object({
    token: z.string().min(1).openapi({
      description:
        "Sent as `Authorization: Bearer` on every other operation. On a device the person chose to stay signed in on it stops 30 days after its last use and 90 days after they signed in, whichever comes first. On any other device it stops 12 hours after its last use. It stops at sign-out. The app keeps it in the Keychain.",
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
