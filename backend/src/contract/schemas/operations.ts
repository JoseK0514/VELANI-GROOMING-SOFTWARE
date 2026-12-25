import {
  calendarDaySchema,
  centsSchema,
  changeOutcomeSchema,
  contactChannelSchema,
  countSchema,
  idSchema,
  instantSchema,
  languageSchema,
  memberRefSchema,
  messageEventSchema,
  messageStatusSchema,
  paymentMethodSchema,
  signedCentsSchema,
  pageOf,
  pageQuery,
  shortTextSchema,
  z,
} from "./common";
import { appointmentRowSchema } from "./appointments";
import { contactSchema } from "./clients";
import { groomCardSchema } from "./pets";

// ── Messages ──────────────────────────────────────────────────────────────

/** A message to a customer, with what happened to it. */
export const messageSchema = z
  .object({
    id: idSchema,
    customerId: idSchema,
    contactId: idSchema.nullable(),
    appointmentId: idSchema.nullable(),
    appointmentEventId: idSchema.nullable().openapi({
      description: "The status change this message announces, when it announces one.",
    }),
    changeId: idSchema.nullable().openapi({
      description:
        "With `reschedule`: the `Idempotency-Key` of the request that moved the appointment. Each move sends one message.",
    }),
    event: messageEventSchema,
    channel: contactChannelSchema,
    language: languageSchema,
    status: messageStatusSchema,
    error: z.string().nullable(),
    createdAt: instantSchema,
    sentAt: instantSchema.nullable(),
  })
  .openapi("Message");

export const messagePageSchema = pageOf("MessagePage", messageSchema);

export const listMessagesQuerySchema = z.object({
  status: messageStatusSchema.optional(),
  appointmentId: idSchema.optional(),
  ...pageQuery,
});

// ── Offline ───────────────────────────────────────────────────────────────

export const bundleHouseholdSchema = z
  .object({ customerId: idSchema, contacts: z.array(contactSchema) })
  .openapi("BundleHousehold");

/** What a device keeps to work without a connection. Never documents or agreement texts. */
export const offlineBundleSchema = z
  .object({
    locationId: idSchema,
    generatedAt: instantSchema,
    serviceDates: z.array(calendarDaySchema).openapi({
      description: "Today and tomorrow at the location.",
    }),
    appointments: z.array(appointmentRowSchema),
    groomCards: z.array(groomCardSchema).openapi({
      description: "One for each pet in `appointments`.",
    }),
    households: z.array(bundleHouseholdSchema).openapi({
      description:
        "One for each household in `appointments`, so that a pickup recorded offline can name a listed contact.",
    }),
  })
  .openapi("OfflineBundle");

/** A change an app sent. A flagged one was made offline and was no longer a valid step. */
export const changeSchema = z
  .object({
    id: idSchema.openapi({ description: "The `Idempotency-Key` the app sent with it." }),
    memberId: idSchema,
    operation: z.string().openapi({ description: "The operation it called, such as `checkIn`." }),
    request: z
      .object({
        path: z.string().openapi({ description: "The address the request was sent to, in lower case." }),
        body: z.unknown().openapi({ description: "The body the app sent. Null when there was none." }),
      })
      .nullable()
      .openapi({ description: "What the app sent." }),
    appointmentId: idSchema.nullable().openapi({
      description: "The appointment it was about, read from the stored request.",
    }),
    outcome: changeOutcomeSchema,
    flagReason: z.string().nullable(),
    deviceTime: instantSchema.nullable(),
    receivedAt: instantSchema,
    resolvedBy: idSchema.nullable(),
    resolvedAt: instantSchema.nullable(),
  })
  .openapi("Change");

export const changePageSchema = pageOf("ChangePage", changeSchema);

export const listFlaggedChangesQuerySchema = z.object({
  outcome: z.enum(["flagged", "resolved"]).default("flagged"),
  ...pageQuery,
});

export const resolveChangeBodySchema = z
  .object({ note: shortTextSchema.optional() })
  .openapi("ResolveChangeBody");

// ── Reports ───────────────────────────────────────────────────────────────

export const commissionLineSchema = z
  .object({
    groomer: memberRefSchema,
    completedAppointments: countSchema,
    chargeCents: centsSchema,
    commissionCents: centsSchema,
    tipCents: centsSchema,
  })
  .openapi("CommissionLine");

export const commissionReportSchema = z
  .object({
    from: calendarDaySchema,
    to: calendarDaySchema,
    items: z.array(commissionLineSchema),
  })
  .openapi("CommissionReport");

export const getCommissionReportQuerySchema = z.object({
  from: calendarDaySchema.openapi({ description: "First service date to include." }),
  to: calendarDaySchema.openapi({ description: "Last service date to include." }),
  memberId: idSchema.optional(),
});

/** Money that came in and went back on one day with one way of paying. */
export const dayMethodSchema = z
  .object({
    method: paymentMethodSchema,
    paymentCents: centsSchema,
    tipCents: centsSchema,
    refundCents: centsSchema,
    netCents: signedCentsSchema.openapi({
      description: "Payments and tips less refunds. Below zero when more went back than came in.",
    }),
  })
  .openapi("DayMethod");

export const dayMoneySchema = z
  .object({
    locationId: idSchema,
    serviceDate: calendarDaySchema,
    methods: z.array(dayMethodSchema).openapi({ description: "Only the ways of paying that were used that day." }),
    paymentCents: centsSchema,
    tipCents: centsSchema,
    refundCents: centsSchema,
    netCents: signedCentsSchema,
  })
  .openapi("DayMoney");

/** Who changed what and when. */
export const auditEntrySchema = z
  .object({
    id: idSchema,
    actorId: idSchema.nullable(),
    action: z.string(),
    entity: z.string(),
    entityId: idSchema,
    changes: z.record(z.string(), z.unknown()).nullable(),
    occurredAt: instantSchema,
  })
  .openapi("AuditEntry");

export const auditEntryPageSchema = pageOf("AuditEntryPage", auditEntrySchema);

export const listAuditLogQuerySchema = z.object({
  entity: z.string().min(1).max(64).optional(),
  entityId: idSchema.optional(),
  ...pageQuery,
});
