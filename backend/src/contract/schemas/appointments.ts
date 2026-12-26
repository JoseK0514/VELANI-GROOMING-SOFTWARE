import {
  acceptanceMethodSchema,
  appointmentStatusSchema,
  calendarDaySchema,
  centsSchema,
  confirmationSourceSchema,
  countSchema,
  documentKindSchema,
  idSchema,
  instantSchema,
  languageSchema,
  localizedNameSchema,
  longTextSchema,
  memberRefSchema,
  nameSchema,
  orNull,
  pageOf,
  pageQuery,
  paymentKindSchema,
  paymentMethodSchema,
  petSizeSchema,
  priceLineKindSchema,
  serviceKindSchema,
  serviceOutcomeSchema,
  paymentTextSchema,
  shortTextSchema,
  speciesSchema,
  timeOfDaySchema,
  versionSchema,
  z,
  messageEventSchema,
  messageStatusSchema,
} from "./common";
import { agreementSignatureSchema, contactSchema } from "./clients";
import { alertSummarySchema, noteSchema, photoSchema } from "./pets";

// ── Money on an appointment ───────────────────────────────────────────────

export const paymentStatusSchema = z
  .enum(["unpaid", "partially_paid", "paid", "partially_refunded", "refunded"])
  .openapi("PaymentStatus");

/** Where an appointment stands on money, worked out from its entries. */
export const balanceSchema = z
  .object({
    chargeCents: centsSchema.openapi({
      description: "The accepted price in force. Zero until a price is accepted.",
    }),
    paidCents: centsSchema.openapi({
      description: "Payments and deposits recorded, less the ones reversed.",
    }),
    tipCents: centsSchema.openapi({
      description: "Tips recorded, less the ones reversed. Never counted toward the charge.",
    }),
    refundedCents: centsSchema,
    dueCents: centsSchema.openapi({ 
      description:
        "What is still to pay. Never below zero. A refund does not add to it, unless the money went back before the price in force was accepted.",
    }),
    paymentStatus: paymentStatusSchema,
  })
  .openapi("Balance");

/** Money that was recorded, never processed. Corrected by adding entries. */
export const paymentSchema = z
  .object({
    id: idSchema,
    appointmentId: idSchema,
    kind: paymentKindSchema,
    amountCents: z.int().min(1).max(2_000_000_000),
    method: paymentMethodSchema,
    reference: z.string().nullable(),
    tipForId: idSchema.nullable(),
    answersId: idSchema.nullable(),
    note: z.string().nullable(),
    recordedBy: idSchema,
    receivedAt: instantSchema,
    recordedAt: instantSchema,
  })
  .openapi("Payment");

export const recordPaymentBodySchema = z
  .object({
    id: idSchema,
    kind: paymentKindSchema,
    amountCents: z.int().min(1).max(2_000_000_000).openapi({ description: "Always more than zero, for every kind." }),
    method: paymentMethodSchema,
    reference: paymentTextSchema.optional().openapi({
      description:
        "The reference the payer or the bank gave, if any. Never a card number: 13 or more digits in a row are refused, with or without spaces, dots or dashes between them.",
    }),
    tipForId: idSchema.optional().openapi({
      description: "For a tip, and only for a tip: the staff member it belongs to.",
    }),
    answersId: idSchema.optional().openapi({
      description:
        "The entry a refund or a reversal answers, on the same appointment. Required for a reversal. Not allowed for any other kind.",
    }),
    note: paymentTextSchema.optional().openapi({ description: "Never a card number, as in `reference`." }),
    receivedAt: instantSchema.openapi({
      description: "When the money changed hands. Never stored later than the moment the server received it.",
    }),
  })
  .openapi("RecordPaymentBody");

export const recordedPaymentSchema = z
  .object({ payment: paymentSchema, balance: balanceSchema })
  .openapi("RecordedPayment");

// ── Price acceptance. Added, never changed. ───────────────────────────────

export const priceLineSchema = z
  .object({
    id: idSchema,
    kind: priceLineKindSchema,
    serviceId: idSchema.nullable(),
    surchargeId: idSchema.nullable(),
    labelEn: z.string(),
    labelEs: z.string(),
    amountCents: z.int().min(-2_000_000_000).max(2_000_000_000).openapi({ description: "Negative for a discount." }),
    reason: z.string().nullable(),
    approvedBy: idSchema.nullable().openapi({
      description: "The owner who approved a line outside the catalog rules.",
    }),
    position: z.int().min(0).max(1000),
  })
  .openapi("PriceLine");

/** The customer's acceptance of the final price, with the range quoted at booking beside it. */
export const priceAcceptanceSchema = z
  .object({
    id: idSchema,
    appointmentId: idSchema,
    quotedFromCents: centsSchema,
    quotedToCents: centsSchema,
    subtotalCents: centsSchema,
    discountCents: centsSchema,
    totalCents: centsSchema,
    acceptedByContactId: idSchema.nullable(),
    acceptedByName: z.string(),
    method: acceptanceMethodSchema,
    acceptedAt: instantSchema,
    recordedBy: idSchema,
    recordedAt: instantSchema,
    lines: z.array(priceLineSchema),
  })
  .openapi("PriceAcceptance");

export const newPriceLineSchema = z
  .object({
    kind: priceLineKindSchema,
    serviceId: idSchema.optional().openapi({ description: "Required for a `service` line." }),
    surchargeId: idSchema.optional().openapi({ description: "Required for a `surcharge` line." }),
    amountCents: z.int().min(-2_000_000_000).max(2_000_000_000).openapi({
      description: "Negative for a discount. Zero or more for a service or a surcharge. Never zero for an adjustment.",
    }),
    reason: shortTextSchema.optional().openapi({
      description: "Required for every line that is not a `service`.",
    }),
  })
  .openapi("NewPriceLine");

export const acceptPriceBodySchema = z
  .object({
    id: idSchema,
    lines: z.array(newPriceLineSchema).min(1).max(50).openapi({
      description: "The whole price, line by line, in the order to show them. A service or a surcharge appears once.",
    }),
    acceptedByContactId: idSchema.optional(),
    acceptedByName: nameSchema,
    method: acceptanceMethodSchema,
    acceptedAt: instantSchema.openapi({
      description: "When the customer accepted, on the device. Never stored later than the moment the server received it.",
    }),
  })
  .openapi("AcceptPriceBody");

// ── The appointment row, shared by every list and the Today screen ────────

export const nextActionSchema = z
  .enum([
    "check_in",
    "accept_price",
    "start",
    "mark_ready",
    "pick_up",
    "cancel",
    "mark_no_show",
    "reschedule",
    "change_services",
    "return_to_grooming",
    "lower_price",
  ])
  .openapi("NextAction", {
    description: "A step that is valid now for the person asking. The app shows only these.",
  });

export const appointmentPetSchema = z
  .object({
    id: idSchema,
    name: z.string(),
    species: speciesSchema,
    size: petSizeSchema,
    breed: z.string().optional().openapi({ description: "Not there when nobody wrote one." }),
    photoId: idSchema.optional().openapi({
      description:
        "A photo to recognise the pet by: the newest one made for the customer, or else the newest there is. Not there when the pet has none. Its file is fetched through a short-lived address, as every photo's is.",
    }),
    alerts: z.array(alertSummarySchema),
  })
  .openapi("AppointmentPet");

/** The standing preference on the pet's groom card, and when it was written. */
export const groomPreferenceSchema = z
  .object({
    text: z.string(),
    language: languageSchema,
    translation: z.string().nullable(),
    writtenAt: instantSchema.openapi({ description: "When this text was last changed." }),
  })
  .openapi("GroomPreference");

export const customerRefSchema = z
  .object({ id: idSchema, name: z.string() })
  .openapi("CustomerRef");

export const appointmentRowSchema = z
  .object({
    id: idSchema,
    version: versionSchema,
    status: appointmentStatusSchema,
    statusSince: instantSchema.openapi({
      description:
        "When the latest status change happened: the check-in, the moment it was marked ready, the pickup. For an appointment nobody has moved yet, when it was booked.",
    }),
    locationId: idSchema,
    serviceDate: calendarDaySchema,
    dropOffFrom: instantSchema,
    dropOffTo: instantSchema.openapi({
      description: "Equal to `dropOffFrom` for an exact time; later for a drop-off window.",
    }),
    expectedPickupAt: instantSchema,
    pet: appointmentPetSchema,
    customer: customerRefSchema,
    groomer: memberRefSchema,
    bather: orNull(memberRefSchema),
    serviceNames: z.array(localizedNameSchema),
    quotedFromCents: centsSchema,
    quotedToCents: centsSchema,
    confirmed: z.boolean(),
    priceAccepted: z.boolean(),
    dueCents: centsSchema,
    nextActions: z.array(nextActionSchema),
  })
  .openapi("AppointmentRow");

export const appointmentRowPageSchema = pageOf("AppointmentRowPage", appointmentRowSchema);

// ── The full appointment ──────────────────────────────────────────────────

/** A service on an appointment, with the name, time and price as quoted. */
export const appointmentServiceSchema = z
  .object({
    serviceId: idSchema,
    kind: serviceKindSchema,
    nameEn: z.string(),
    nameEs: z.string(),
    bathMinutes: z.int().min(0).max(1440),
    finishMinutes: z.int().min(0).max(1440),
    quotedFromCents: centsSchema,
    quotedToCents: centsSchema,
  })
  .openapi("AppointmentService");

export const confirmationSchema = z
  .object({
    confirmedAt: instantSchema,
    confirmedBy: confirmationSourceSchema,
  })
  .openapi("Confirmation");

/** Who took the pet home. */
export const releaseSchema = z
  .object({
    releasedToContactId: idSchema.nullable(),
    releasedToName: z.string(),
    releaseAuthorizedBy: z.string().nullable(),
    releasedAt: instantSchema,
  })
  .openapi("Release");

/** One status change: who made it and when. */
export const appointmentEventSchema = z
  .object({
    id: idSchema,
    fromStatus: orNull(appointmentStatusSchema),
    toStatus: appointmentStatusSchema,
    actorId: idSchema,
    occurredAt: instantSchema.openapi({
      description: "When it happened on the device, which can be before it was received.",
    }),
    recordedAt: instantSchema,
    exceptionReason: z.string().nullable(),
    correctionReason: z.string().nullable().openapi({
      description:
        "Set when this change corrects an earlier one: an undone check-in, or a ready pet returned to grooming.",
    }),
  })
  .openapi("AppointmentEvent");

/** A message to the customer about this appointment, and what happened to it. */
export const appointmentMessageSchema = z
  .object({
    id: idSchema,
    event: messageEventSchema,
    status: messageStatusSchema,
    appointmentEventId: idSchema.nullable().openapi({
      description: "The status change this message announces, when it announces one.",
    }),
    createdAt: instantSchema,
    sentAt: instantSchema.nullable(),
  })
  .openapi("AppointmentMessage");

export const missingAgreementSchema = z
  .object({ agreementId: idSchema, nameEn: z.string(), nameEs: z.string() })
  .openapi("MissingAgreement");

/** What still stands between this appointment and the start of grooming. */
export const requirementsSchema = z
  .object({
    priceAccepted: z.boolean(),
    missingAgreements: z.array(missingAgreementSchema),
    missingDocuments: z.array(documentKindSchema),
  })
  .openapi("Requirements");

export const appointmentSchema = appointmentRowSchema
  .extend({
    locationId: idSchema,
    groupId: idSchema.nullable().openapi({
      description: "Shared by pets of one household that come in together.",
    }),
    depositRequiredCents: centsSchema,
    groomPreference: groomPreferenceSchema.optional().openapi({
      description: "Not there when the pet's card says nothing about how to groom it.",
    }),
    contacts: z.array(contactSchema).openapi({
      description:
        "The household's contacts that are not archived. Those with `mayPickUp` may collect the pet.",
    }),
    services: z.array(appointmentServiceSchema),
    confirmation: orNull(confirmationSchema),
    outcome: orNull(serviceOutcomeSchema),
    outcomeReason: z.string().nullable(),
    cancellationReason: z.string().nullable(),
    release: orNull(releaseSchema),
    events: z.array(appointmentEventSchema).openapi({
      description: "Every status change, oldest first. Corrections are added; nothing is removed.",
    }),
    messages: z.array(appointmentMessageSchema).openapi({
      description:
        "Messages to the customer about this appointment, oldest first. The app reads this to know whether the customer was already told the pet is ready.",
    }),
    priceAcceptances: z.array(priceAcceptanceSchema).openapi({
      description: "Oldest first. The last one is the price in force.",
    }),
    signatures: z.array(agreementSignatureSchema),
    notes: z.array(noteSchema),
    photos: z.array(photoSchema),
    payments: z.array(paymentSchema),
    balance: balanceSchema,
    requirements: requirementsSchema,
  })
  .openapi("Appointment");

// ── Booking ───────────────────────────────────────────────────────────────

export const dropOffChoiceSchema = z
  .union([
    z.strictObject({ windowId: idSchema }).openapi("DropOffWindowChoice"),
    z
      .strictObject({
        exactTime: instantSchema.openapi({
          description: "A moment on the service date at the location.",
        }),
      })
      .openapi("DropOffExactTime"),
  ])
  .openapi(
    "DropOffChoice",
    { description: "One of the salon's drop-off windows, or an exact time." },
    { unionPreferredType: "oneOf" },
  );

const serviceIdsSchema = z.array(idSchema).min(1).max(20).openapi({
  description: "The services, each one once.",
});

export const createAppointmentBodySchema = z
  .object({
    id: idSchema,
    locationId: idSchema,
    petId: idSchema,
    serviceIds: serviceIdsSchema,
    groomerId: idSchema,
    batherId: idSchema.optional(),
    serviceDate: calendarDaySchema,
    dropOff: dropOffChoiceSchema,
    depositRequiredCents: centsSchema.optional(),
    groupId: idSchema.optional().openapi({
      description: "The same id on each pet of one household that comes in together.",
    }),
    instructions: z
      .object({ body: longTextSchema, language: languageSchema })
      .optional()
      .openapi({ description: "Kept as a note of kind `instructions` on this appointment." }),
  })
  .openapi("CreateAppointmentBody");

export const rescheduleAppointmentBodySchema = z
  .object({
    serviceDate: calendarDaySchema,
    dropOff: dropOffChoiceSchema,
    groomerId: idSchema.optional().openapi({
      description: "A different groomer for the new time. Left out, the groomer stays.",
    }),
    batherId: idSchema.nullable().optional().openapi({
      description: "Left out, the bather stays, unless they have left the salon. Null removes the bather.",
    }),
  })
  .openapi("RescheduleAppointmentBody");

export const reassignAppointmentBodySchema = z
  .object({
    groomerId: idSchema,
    batherId: idSchema.nullable().optional().openapi({
      description: "Left out, the bather stays. Null removes the bather.",
    }),
  })
  .openapi("ReassignAppointmentBody");

export const replaceAppointmentServicesBodySchema = z
  .object({ serviceIds: serviceIdsSchema })
  .openapi("ReplaceAppointmentServicesBody");

export const cancelAppointmentBodySchema = z
  .object({ reason: shortTextSchema })
  .openapi("CancelAppointmentBody");

export const listAppointmentsQuerySchema = z.object({
  from: calendarDaySchema.optional().openapi({ description: "First service date to include." }),
  to: calendarDaySchema.optional().openapi({ description: "Last service date to include." }),
  locationId: idSchema.optional(),
  groomerId: idSchema.optional(),
  petId: idSchema.optional(),
  customerId: idSchema.optional(),
  status: z.array(appointmentStatusSchema).optional().openapi({
    description: "Repeat the parameter to ask for more than one status.",
  }),
  ...pageQuery,
});

// ── Availability ──────────────────────────────────────────────────────────

const placesLeftSchema = z.int().min(1).openapi({
  description:
    "Places still free under the tightest limit that applies, before this pet is booked. A large dog can take two.",
});

export const availableWindowSchema = z
  .object({
    windowId: idSchema,
    dropOffFrom: instantSchema,
    dropOffTo: instantSchema,
    placesLeft: placesLeftSchema,
  })
  .openapi("AvailableWindow");

export const availableExactTimeSchema = z
  .object({
    exactTime: instantSchema,
    placesLeft: placesLeftSchema,
  })
  .openapi("AvailableExactTime");

export const groomerAvailabilitySchema = z
  .object({
    groomer: memberRefSchema,
    windows: z.array(availableWindowSchema).openapi({
      description: "Empty when the salon does not offer drop-off windows.",
    }),
    exactTimes: z.array(availableExactTimeSchema).openapi({
      description: "Empty when the salon does not offer exact times.",
    }),
  })
  .openapi("GroomerAvailability");

export const availabilitySchema = z
  .object({
    locationId: idSchema,
    serviceDate: calendarDaySchema,
    petId: idSchema,
    quotedFromCents: centsSchema,
    quotedToCents: centsSchema,
    totalMinutes: z.int().min(1),
    groomers: z.array(groomerAvailabilitySchema).openapi({
      description:
        "Each groomer who performs every service asked for and works that day. A groomer with no room has two empty lists.",
    }),
  })
  .openapi("Availability");

export const getAvailabilityQuerySchema = z.object({
  locationId: idSchema,
  serviceDate: calendarDaySchema,
  petId: idSchema,
  serviceIds: z.array(idSchema).min(1).max(20).openapi({
    description: "Repeat the parameter for each service.",
  }),
  groomerId: idSchema.optional().openapi({ description: "Limits the answer to one groomer." }),
  batherId: idSchema.optional().openapi({
    description:
      "The bather who would take the bath part. Named, a time is listed only when the bather also has room for it.",
  }),
  movingAppointmentId: idSchema.optional().openapi({
    description:
      "The appointment being moved. The places it holds now are counted as free, so its own time and day stay open to it. The services it already has keep the time and the price quoted when they were booked, even when one has left the catalog since.",
  }),
});

export const findOpenDaysBodySchema = z
  .object({
    locationId: idSchema,
    from: calendarDaySchema.openapi({ description: "The first day to look at. A day already gone counts as today." }),
    pets: z
      .array(
        z.object({
          petId: idSchema,
          serviceIds: serviceIdsSchema,
          groomerId: idSchema.optional().openapi({
            description: "Only days with room for this groomer. Left out, any groomer who performs the services will do.",
          }),
          near: z
            .object({
              time: timeOfDaySchema,
              isWindow: z.boolean().openapi({ description: "Drop-off windows come before exact times, or the other way round." }),
            })
            .optional()
            .openapi({ description: "The drop-off to stay near, such as the one of the last visit. Left out, the earliest." }),
        }),
      )
      .min(1)
      .max(10)
      .openapi({ description: "The pets that come together, each one once." }),
  })
  .openapi("FindOpenDaysBody");

export const openDaysSchema = z
  .object({
    from: calendarDaySchema.openapi({ description: "The first day looked at." }),
    until: calendarDaySchema.openapi({
      description: "The last day looked at. Later than the last day found only when fewer than three were found.",
    }),
    pets: z
      .array(
        z.object({
          petId: idSchema,
          quotedFromCents: centsSchema,
          quotedToCents: centsSchema,
          totalMinutes: z.int().min(1),
        }),
      )
      .openapi({ description: "What each pet's services cost and take, by today's catalog." }),
    days: z.array(
      z.object({
        serviceDate: calendarDaySchema,
        pets: z
          .array(
            z.object({
              petId: idSchema,
              groomer: memberRefSchema,
              windowId: idSchema.nullable().openapi({ description: "Null for an exact time." }),
              dropOffFrom: instantSchema,
              dropOffTo: instantSchema.openapi({ description: "The same as `dropOffFrom` for an exact time." }),
            }),
          )
          .openapi({ description: "One open time for each pet, in the order asked. All of them fit together." }),
      }),
    ),
  })
  .openapi("OpenDays");

// ── The Today screen ──────────────────────────────────────────────────────

export const occupancySchema = z
  .object({
    holdingPlaces: countSchema.openapi({ description: "How many pets the location can hold." }),
    plannedPeakPlaces: countSchema.openapi({
      description: "The most places booked at any one moment of the day, from the calendar.",
    }),
    occupiedPlaces: countSchema.openapi({
      description: "Places taken right now by pets that are checked in and not yet picked up.",
    }),
  })
  .openapi("Occupancy");

export const groomerLoadSchema = z
  .object({
    groomer: memberRefSchema,
    bookedPlaces: countSchema.openapi({
      description: "Places booked with this person for the day.",
    }),
    maxPetsPerDay: z.int().min(1).nullable(),
    inCarePlaces: countSchema.openapi({
      description: "Places taken by pets that are checked in and not yet ready.",
    }),
    maxPetsAtOnce: z.int().min(1).nullable(),
  })
  .openapi("GroomerLoad");

export const attentionKindSchema = z
  .enum([
    "unconfirmed_appointment",
    "failed_message",
    "flagged_change",
    "pet_on_site_after_closing",
    "groomer_left",
  ])
  .openapi("AttentionKind", {
    description:
      "`groomer_left`: the groomer or the bather has left the salon and someone else has to take the appointment, with `reassignAppointment`. Today's list also has the ones on later days.",
  });

/** Something on the day that needs a person to look at it. */
export const attentionItemSchema = z
  .object({
    kind: attentionKindSchema,
    appointmentId: idSchema.nullable().openapi({
      description: "The appointment it is about, when there is one.",
    }),
    messageId: idSchema.nullable().openapi({ description: "Set for `failed_message`." }),
    changeId: idSchema.nullable().openapi({ description: "Set for `flagged_change`." }),
    appointment: orNull(appointmentRowSchema).openapi({
      description: "Set for `groomer_left`, because the appointment can be on another day than the one asked for.",
    }),
  })
  .openapi("AttentionItem");

export const daySchema = z
  .object({
    locationId: idSchema,
    serviceDate: calendarDaySchema,
    appointments: z.array(appointmentRowSchema).openapi({ description: "In drop-off order." }),
    occupancy: occupancySchema,
    groomers: z.array(groomerLoadSchema).openapi({
      description: "One entry for each person with pets that day, as groomer or as bather.",
    }),
    attention: z.array(attentionItemSchema),
  })
  .openapi("Day");

// ── Day workflow ──────────────────────────────────────────────────────────

const occurredAtSchema = instantSchema.openapi({
  description:
    "When it happened on the device, which can be before the server received it. A time later than the server's clock is a device clock running fast, and is stored as the moment the server received it.",
});

export const checkInBodySchema = z.object({ occurredAt: occurredAtSchema }).openapi("CheckInBody");

export const startGroomingBodySchema = z
  .object({
    occurredAt: occurredAtSchema,
    exceptionReason: shortTextSchema.optional().openapi({
      description:
        "An owner's reason for starting without an accepted price, a required agreement or a required document.",
    }),
  })
  .openapi("StartGroomingBody");

export const markReadyBodySchema = z
  .object({
    occurredAt: occurredAtSchema,
    outcome: serviceOutcomeSchema,
    outcomeReason: shortTextSchema.optional().openapi({
      description: "Required when the outcome is not `complete`.",
    }),
    notifyCustomer: z.boolean().openapi({
      description: "True sends the ready message. It is never sent without this choice.",
    }),
  })
  .openapi("MarkReadyBody");

export const sendReadyMessageBodySchema = z
  .object({})
  .openapi("SendReadyMessageBody", { description: "Nothing to send; the path names the appointment." });

const correctionReasonSchema = shortTextSchema.openapi({
  description: "Why the correction is needed. Kept with the status change and shown in the history.",
});

export const undoCheckInBodySchema = z
  .object({ occurredAt: occurredAtSchema, reason: correctionReasonSchema })
  .openapi("UndoCheckInBody");

export const returnToGroomingBodySchema = z
  .object({
    occurredAt: occurredAtSchema,
    reason: correctionReasonSchema,
    notifyCustomer: z.boolean().openapi({
      description:
        "True sends one message that the pet needs more time. It has an effect only when the customer was already told the pet is ready.",
    }),
  })
  .openapi("ReturnToGroomingBody");

export const completePickupBodySchema = z
  .object({
    occurredAt: occurredAtSchema,
    releasedToContactId: idSchema.optional().openapi({
      description: "The listed contact who took the pet.",
    }),
    releasedToName: nameSchema,
    releaseAuthorizedBy: nameSchema.optional().openapi({
      description:
        "Who authorized the release. Required when the pet goes to someone who is not a contact marked `mayPickUp`, or to a contact the household has since removed.",
    }),
  })
  .openapi("CompletePickupBody");
