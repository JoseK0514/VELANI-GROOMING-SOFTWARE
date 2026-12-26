import {
  calendarDaySchema,
  countSchema,
  emailSchema,
  idSchema,
  instantSchema,
  languageSchema,
  listOf,
  nameSchema,
  signedCentsSchema,
  z,
} from "./common";
import { deviceSchema } from "./device";

/** Passwords, recovery, the person's devices, a salon's shared devices, and leaving. */

// ── What a person types ───────────────────────────────────────────────────

/** Not trimmed: a space someone put in a password is part of it. */
export const newPasswordSchema = z.string().min(10).max(128).openapi({
  description:
    "10 to 128 characters, any of them. The person's own email and the best-known passwords are refused with `validation_failed` and the field code `too_common`.",
});
const typedPasswordSchema = z.string().min(1).max(128);
const emailedCodeSchema = z.string().regex(/^\d{8}$/).openapi({ description: "The eight digits from the email." });
export const pinSchema = z.string().regex(/^\d{4}$/).openapi({
  description:
    "Four digits. Four of the same digit and four in a row, such as 1234, are refused when a PIN is set, with the field code `too_common`.",
});
const recoveryCodeSchema = z.string().trim().min(20).max(40).openapi({
  description: "Twenty letters and digits. Capitals, spaces and dashes make no difference.",
});

const stayInput = z.boolean().optional().openapi({
  description:
    "True when the person chose to stay signed in on this device. Without it the session ends 12 hours after its last use. Ignored on a salon's shared device.",
});

// ── Ways in ───────────────────────────────────────────────────────────────

export const signInWithPasswordBodySchema = z
  .object({ email: emailSchema, password: typedPasswordSchema, stay: stayInput, device: deviceSchema.optional() })
  .openapi("SignInWithPasswordBody");

export const requestPasswordCodeBodySchema = z
  .object({ email: emailSchema, language: languageSchema.optional() })
  .openapi("RequestPasswordCodeBody");

export const resetPasswordBodySchema = z
  .object({
    email: emailSchema,
    code: emailedCodeSchema,
    newPassword: newPasswordSchema,
    stay: stayInput,
    device: deviceSchema.optional(),
  })
  .openapi("ResetPasswordBody");

export const signInWithRecoveryCodeBodySchema = z
  .object({ email: emailSchema, recoveryCode: recoveryCodeSchema, stay: stayInput, device: deviceSchema.optional() })
  .openapi("SignInWithRecoveryCodeBody");

// ── The person's own security ─────────────────────────────────────────────

export const accountSecuritySchema = z
  .object({
    emailVerified: z.boolean().openapi({ description: "Always true today: every way in proves the email first." }),
    hasPassword: z.boolean(),
    passwordChangedAt: instantSchema.nullable(),
    recoveryCodeCreatedAt: instantSchema.nullable().openapi({
      description: "When the emergency code that works now was made. Null when there is none, because none was made, it was used, or the password was set, changed or reset after it.",
    }),
    identityConfirmedUntil: instantSchema.nullable().openapi({
      description:
        "Until when this session may make sensitive changes without asking again. Null when the person has to confirm it is them with `confirmIdentity`.",
    }),
  })
  .openapi("AccountSecurity");
export type AccountSecurity = z.infer<typeof accountSecuritySchema>;

export const confirmIdentityBodySchema = z
  .object({ password: typedPasswordSchema.optional(), code: emailedCodeSchema.optional() })
  .refine((body) => (body.password === undefined) !== (body.code === undefined), { path: ["password"] })
  .openapi("ConfirmIdentityBody", { description: "Exactly one of the two." });

export const setPasswordBodySchema = z.object({ newPassword: newPasswordSchema }).openapi("SetPasswordBody");

export const recoveryCodeCreatedSchema = z
  .object({
    recoveryCode: z.string().openapi({
      description: "Four groups of five, such as `K7QM2-9XTRB-4HWDN-P6VCA`. The server keeps only a hash and never shows it again.",
    }),
    createdAt: instantSchema,
  })
  .openapi("RecoveryCodeCreated");

export const requestEmailChangeBodySchema = z.object({ email: emailSchema }).openapi("RequestEmailChangeBody");
export const changeEmailBodySchema = z.object({ email: emailSchema, code: emailedCodeSchema }).openapi("ChangeEmailBody");

export const signedInDeviceSchema = z
  .object({
    id: idSchema,
    device: deviceSchema,
    signedInAt: instantSchema,
    lastUsedAt: instantSchema.openapi({ description: "Accurate to the hour." }),
    trustedUntil: instantSchema.nullable().openapi({
      description: "When a device the person chose to stay signed in on has to sign in again. Null on any other device.",
    }),
    isCurrent: z.boolean(),
    isShared: z.boolean().openapi({ description: "Opened with a PIN on a salon's shared device." }),
  })
  .openapi("SignedInDevice");
export const signedInDeviceListSchema = listOf("SignedInDeviceList", signedInDeviceSchema);

export const setTrustBodySchema = z.object({ trusted: z.boolean() }).openapi("SetTrustBody");
export const signedOutDevicesSchema = z.object({ signedOut: countSchema }).openapi("SignedOutDevices");

// ── A salon's shared devices and PINs ─────────────────────────────────────

export const sharedDeviceSchema = z
  .object({
    id: idSchema,
    name: nameSchema,
    device: deviceSchema,
    authorizedBy: z.string().openapi({ description: "The owner's name when the device was set up." }),
    authorizedAt: instantSchema,
    lastUsedAt: instantSchema.nullable(),
  })
  .openapi("SharedDevice");
export const sharedDeviceListSchema = listOf("SharedDeviceList", sharedDeviceSchema);

export const authorizeSharedDeviceBodySchema = z
  .object({ id: idSchema, name: nameSchema, device: deviceSchema })
  .openapi("AuthorizeSharedDeviceBody");
export const sharedDeviceAuthorizedSchema = z
  .object({
    sharedDevice: sharedDeviceSchema,
    deviceToken: z.string().min(1).openapi({
      description: "Sent as `X-PomBop-Device`. It opens the list of staff and nothing else. The app keeps it in the Keychain.",
    }),
  })
  .openapi("SharedDeviceAuthorized");

export const sharedDeviceStaffSchema = z
  .object({
    id: idSchema,
    name: nameSchema,
    businessId: idSchema,
    businessName: z.string(),
    staff: z.array(
      z
        .object({
          memberId: idSchema,
          name: z.string(),
          hasPin: z.boolean().openapi({ description: "Someone without a PIN signs in with their own email first and then makes one." }),
          lockedUntil: instantSchema.nullable().openapi({ description: "After five wrong PINs in a row, for 15 minutes." }),
        })
        .openapi("SharedDevicePerson"),
    ),
  })
  .openapi("SharedDeviceStaff");

export const signInWithPinBodySchema = z.object({ memberId: idSchema, pin: pinSchema }).openapi("SignInWithPinBody");
export const setPinBodySchema = z.object({ pin: pinSchema }).openapi("SetPinBody");
export const pinStateSchema = z.object({ hasPin: z.boolean() }).openapi("PinState");

// ── Leaving ───────────────────────────────────────────────────────────────

export const accountDeletionPreviewSchema = z
  .object({
    salons: z.array(
      z
        .object({
          businessId: idSchema,
          businessName: z.string(),
          isOwner: z.boolean(),
          isOnlyOwner: z.boolean().openapi({
            description: "The account cannot be deleted until another person is an owner here or the salon is closed.",
          }),
          otherMembers: countSchema,
          openAppointments: countSchema.openapi({
            description: "Appointments still open, today or later, that name this person as groomer or bather. They stay on the calendar and the salon is asked to reassign them.",
          }),
          nextServiceDate: calendarDaySchema.nullable(),
        })
        .openapi("DeletionSalon"),
    ),
  })
  .openapi("AccountDeletionPreview");

export const salonClosurePreviewSchema = z
  .object({
    openAppointments: countSchema,
    nextServiceDate: calendarDaySchema.nullable(),
    balanceDueCents: signedCentsSchema.openapi({ description: "What clients still owe for past visits." }),
    clients: countSchema,
    pets: countSchema,
    otherMembers: countSchema,
  })
  .openapi("SalonClosurePreview");

export type SalonClosurePreview = z.infer<typeof salonClosurePreviewSchema>;

export const closeSalonBodySchema = z
  .object({
    businessName: nameSchema.openapi({ description: "The salon's name as the person typed it. It has to match, ignoring capitals." }),
  })
  .openapi("CloseSalonBody");
export const salonClosedSchema = z.object({ closedAt: instantSchema, erasedAfter: instantSchema }).openapi("SalonClosed");
