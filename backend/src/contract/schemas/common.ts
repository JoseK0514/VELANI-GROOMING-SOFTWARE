import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import * as db from "../../server/db/schema";

extendZodWithOpenApi(z);

/** Every contract file takes `z` from here, so the OpenAPI extension is always loaded first. */
export { z };

// ── Building blocks ───────────────────────────────────────────────────────

/**
 * Ids are UUIDs, and the app creates them. They are compared in lower case,
 * so an id sent in capitals (as Swift writes them) is the same id.
 */
export const idSchema = z.uuid().toLowerCase();
/** Years the database and every calendar agree on. */
const sensibleYear = (value: string) => value >= "1900" && value < "2200";
/** A moment in time: ISO 8601, always UTC. */
export const instantSchema = z.iso.datetime().refine(sensibleYear);
/** A calendar day at the location: YYYY-MM-DD, from 1900 through 2199. */
export const calendarDaySchema = z.iso.date().refine(sensibleYear);
/** A time of day at the location: HH:MM in 24-hour form. */
export const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .openapi({ description: "A time of day at the location, HH:MM in 24-hour form." });
/** Money is whole cents. */
export const centsSchema = z.int().min(0).max(2_000_000_000);
/** Money that can be below zero, such as a day with more refunds than payments. */
export const signedCentsSchema = z.int().min(-2_000_000_000).max(2_000_000_000);
/** A count of pets or places. */
export const countSchema = z.int().min(0);
export const versionSchema = z.int().min(1).openapi({
  description:
    "Raised by one on every change. An edit sends the version it read; an older one is refused with `version_conflict`.",
});

const text = (max: number) => z.string().trim().min(1).max(max);
export const nameSchema = text(120);
export const shortTextSchema = text(500);
export const longTextSchema = text(4000);
/**
 * Short text beside a payment. A card number is never kept, so 13 digits in a
 * row are refused, with spaces, dots or dashes between them or not. Both apps
 * refuse the same before they send it.
 */
export const paymentTextSchema = shortTextSchema.refine((value) => !/(?:\d[\s.\-\u2010-\u2015]*){13}/.test(value));
export const phoneSchema = z
  .string()
  .regex(/^\+[1-9]\d{6,14}$/)
  .openapi({ description: "With country code, such as +17875550123." });
export const emailSchema = z.email().max(254);

/**
 * A reference to a named shape that may be empty. Named shapes must use this
 * instead of `.nullable()`, which would mark the shared shape itself as empty.
 */
export const orNull = <T extends z.ZodType>(schema: T) => z.union([schema, z.null()]);

/** A list that can grow: one page and the cursor for the next. */
export const pageOf = <T extends z.ZodType>(name: string, item: T) =>
  z
    .object({
      items: z.array(item),
      nextCursor: z
        .string()
        .nullable()
        .openapi({ description: "Send as `cursor` to read the next page. Null on the last page." }),
    })
    .openapi(name);

/** A short list that is always returned whole. */
export const listOf = <T extends z.ZodType>(name: string, item: T) =>
  z.object({ items: z.array(item) }).openapi(name);

/** The two query fields every growing list accepts. */
export const pageQuery = {
  cursor: z
    .string()
    .optional()
    .openapi({ description: "The `nextCursor` of the page before." }),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};

// ── Fixed lists. They come from the database schema so the two cannot drift. ──

export const languageSchema = z.enum(db.language.enumValues).openapi("Language");
export type Language = z.infer<typeof languageSchema>;
export const businessStatusSchema = z.enum(db.businessStatus.enumValues).openapi("BusinessStatus");
export const membershipStatusSchema = z
  .enum(db.membershipStatus.enumValues)
  .openapi("MembershipStatus");
export const contactChannelSchema = z.enum(db.contactChannel.enumValues).openapi("ContactChannel");
export const speciesSchema = z.enum(db.species.enumValues).openapi("Species");
export const petSizeSchema = z.enum(db.petSize.enumValues).openapi("PetSize");
export const petStatusSchema = z.enum(db.petStatus.enumValues).openapi("PetStatus");
export const alertCodeSchema = z.enum(db.alertCode.enumValues).openapi("AlertCode");
export const documentKindSchema = z.enum(db.documentKind.enumValues).openapi("DocumentKind");
export const serviceKindSchema = z.enum(db.serviceKind.enumValues).openapi("ServiceKind");
export const agreementKindSchema = z.enum(db.agreementKind.enumValues).openapi("AgreementKind");
export const signatureMethodSchema = z
  .enum(db.signatureMethod.enumValues)
  .openapi("SignatureMethod");
export const consentKindSchema = z.enum(db.consentKind.enumValues).openapi("ConsentKind");
export const consentSourceSchema = z.enum(db.consentSource.enumValues).openapi("ConsentSource");
export const appointmentStatusSchema = z
  .enum(db.appointmentStatus.enumValues)
  .openapi("AppointmentStatus");
export const serviceOutcomeSchema = z.enum(db.serviceOutcome.enumValues).openapi("ServiceOutcome");
export const confirmationSourceSchema = z
  .enum(db.confirmationSource.enumValues)
  .openapi("ConfirmationSource");
export const acceptanceMethodSchema = z
  .enum(db.acceptanceMethod.enumValues)
  .openapi("AcceptanceMethod");
export const priceLineKindSchema = z.enum(db.priceLineKind.enumValues).openapi("PriceLineKind");
export const noteKindSchema = z.enum(db.noteKind.enumValues).openapi("NoteKind", {
  description: "Only `report_card` notes are ever shown to the customer.",
});
export const photoKindSchema = z.enum(db.photoKind.enumValues).openapi("PhotoKind", {
  description: "A `condition` photo is internal. A `report_card` photo needs the customer's consent.",
});
export const paymentKindSchema = z.enum(db.paymentKind.enumValues).openapi("PaymentKind");
export const paymentMethodSchema = z.enum(db.paymentMethod.enumValues).openapi("PaymentMethod");
export const messageEventSchema = z.enum(db.messageEvent.enumValues).openapi("MessageEvent");
export const messageStatusSchema = z.enum(db.messageStatus.enumValues).openapi("MessageStatus");
export const changeOutcomeSchema = z.enum(db.changeOutcome.enumValues).openapi("ChangeOutcome");

// ── Small shapes used everywhere ──────────────────────────────────────────

/** A staff member by id and name. The id is the id of their membership in this salon. */
export const memberRefSchema = z.object({ id: idSchema, name: z.string() }).openapi("MemberRef");

export const localizedNameSchema = z
  .object({ nameEn: z.string(), nameEs: z.string() })
  .openapi("LocalizedName");

/** A short-lived address for one private file. */
export const fileUrlSchema = z
  .object({ url: z.url(), expiresAt: instantSchema })
  .openapi("FileUrl");

// ── Errors ────────────────────────────────────────────────────────────────

export const problemCodeSchema = z
  .enum([
    "unauthorized",
    "invalid_code",
    "code_attempts_exceeded",
    "invalid_credentials",
    "invalid_recovery_code",
    "invalid_pin",
    "device_not_authorized",
    "identity_required",
    "personal_sign_in_required",
    "only_owner",
    "salon_closed",
    "forbidden",
    "not_found",
    "validation_failed",
    "version_conflict",
    "idempotency_key_reused",
    "capacity_full",
    "pet_overlap",
    "pet_not_bookable",
    "service_retired",
    "staff_cannot_perform_service",
    "outside_shift",
    "booking_mode_not_offered",
    "invalid_transition",
    "not_today",
    "correction_not_allowed",
    "price_not_accepted",
    "agreement_missing",
    "document_missing",
    "owner_approval_required",
    "deposit_required",
    "message_already_sent",
    "recipient_unavailable",
    "member_has_appointments",
    "subscription_suspended",
    "rate_limited",
    "service_unavailable",
    "internal_error",
  ])
  .openapi("ProblemCode", {
    description: "Stable error code. Apps map it to their own localized message.",
  });
export type ProblemCode = z.infer<typeof problemCodeSchema>;

export const problemFieldSchema = z
  .object({
    path: z.string().openapi({
      description: "Where the field sits in the request, such as `contacts.0.phone`.",
    }),
    code: z.string().openapi({
      description: "What is wrong with it, such as `required`, `too_long` or `taken`.",
    }),
  })
  .openapi("ProblemField");

export const problemSchema = z
  .object({
    code: problemCodeSchema,
    status: z.int().openapi({ description: "The HTTP status of this response." }),
    detail: z
      .string()
      .optional()
      .openapi({ description: "Developer detail. Never shown to users." }),
    fields: z
      .array(problemFieldSchema)
      .optional()
      .openapi({ description: "With `validation_failed`: one entry for each field at fault." }),
    data: z
      .record(z.string(), z.unknown())
      .optional()
      .openapi({
        description:
          "Facts the app needs to act on the error. With `capacity_full` it has the shape of `CapacityFullData`, and with `member_has_appointments` the shape of `MemberHasAppointmentsData`.",
      }),
  })
  .openapi("Problem");
export type Problem = z.infer<typeof problemSchema>;

export const capacityLimitSchema = z
  .enum(["groomer_day", "groomer_at_once", "location_places"])
  .openapi("CapacityLimit", {
    description:
      "Which limit is full: the groomer's pets per day, the groomer's pets in care at once, or the location's holding places.",
  });

export const capacityAlternativeSchema = z
  .object({
    serviceDate: calendarDaySchema,
    groomerId: idSchema,
    dropOffFrom: instantSchema,
    dropOffTo: instantSchema,
  })
  .openapi("CapacityAlternative");

/** The `data` of a `capacity_full` problem. */
export const capacityFullDataSchema = z
  .object({
    limit: capacityLimitSchema,
    alternatives: z.array(capacityAlternativeSchema).openapi({
      description: "Nearby times that still have room. Equal ends mean an exact time.",
    }),
  })
  .openapi("CapacityFullData");
export type CapacityFullData = z.infer<typeof capacityFullDataSchema>;

/** The `data` of a `member_has_appointments` problem. */
export const memberHasAppointmentsDataSchema = z
  .object({
    openAppointments: z.int().min(1).openapi({
      description:
        "How many appointments still name this person as groomer or bather: scheduled, checked in, in progress or ready, today or later.",
    }),
    nextServiceDate: calendarDaySchema.openapi({
      description: "The day of the earliest one.",
    }),
  })
  .openapi("MemberHasAppointmentsData");
export type MemberHasAppointmentsData = z.infer<typeof memberHasAppointmentsDataSchema>;

/** The `data` of an `invalid_transition` or `correction_not_allowed` problem. */
export const statusConflictDataSchema = z
  .object({
    currentStatus: appointmentStatusSchema.openapi({
      description: "The status the appointment has now.",
    }),
    changedBy: memberRefSchema.nullable().openapi({
      description: "Who made the latest status change.",
    }),
    changedAt: instantSchema.nullable().openapi({
      description: "When that change happened.",
    }),
    flagged: z.boolean().openapi({
      description: "True when the refused change was kept as a flagged change, for the app to show as needing review.",
    }),
  })
  .openapi("StatusConflictData");
export type StatusConflictData = z.infer<typeof statusConflictDataSchema>;

// ── System ────────────────────────────────────────────────────────────────

export const healthSchema = z
  .object({
    status: z.literal("ok"),
  })
  .openapi("Health");
export type Health = z.infer<typeof healthSchema>;
