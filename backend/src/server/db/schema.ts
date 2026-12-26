import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * The database for everything from booking through pickup.
 *
 * Conventions that hold for every table below, except `users`:
 * - `business_id` is part of the primary key, and every link to another
 *   table carries it, so a row can never point into another salon.
 * - Row-level security is switched on in the next migration
 *   (drizzle/0002_row_security.sql), not here.
 * - Money is whole cents. Times are UTC. Ids are created by whichever side
 *   creates the record.
 */

// ── Shared column builders ────────────────────────────────────────────────

const businessId = () =>
  uuid("business_id")
    .notNull()
    .references((): AnyPgColumn => businesses.id);
const id = () => uuid("id").notNull().defaultRandom();
const instant = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => instant("created_at").notNull().defaultNow();
const updatedAt = () => instant("updated_at").notNull().defaultNow();
/** Raised by one on every update. An edit must send the version it read. */
const version = () => integer("version").notNull().default(1);

/** A link to a row of the same salon: (business_id, x) → (business_id, id). */
const link = (
  name: string,
  columns: [AnyPgColumn, AnyPgColumn],
  target: { businessId: AnyPgColumn; id: AnyPgColumn },
) => foreignKey({ name, columns, foreignColumns: [target.businessId, target.id] });

// ── Fixed lists ───────────────────────────────────────────────────────────

export const language = pgEnum("language", ["en", "es"]);
export const businessStatus = pgEnum("business_status", ["active", "suspended"]);
export const membershipStatus = pgEnum("membership_status", ["invited", "active", "removed"]);
export const contactChannel = pgEnum("contact_channel", ["whatsapp", "sms", "email"]);
export const species = pgEnum("species", ["dog", "cat", "other"]);
export const petSize = pgEnum("pet_size", ["small", "medium", "large", "extra_large"]);
export const petStatus = pgEnum("pet_status", ["active", "archived", "deceased"]);
export const alertCode = pgEnum("alert_code", [
  "bites",
  "nervous",
  "aggressive_with_dogs",
  "escape_risk",
  "sensitive_handling",
  "senior",
  "heart_condition",
  "seizures",
  "allergies",
  "skin_condition",
  "joint_pain",
  "other",
]);
export const documentKind = pgEnum("document_kind", ["vaccination_record", "other"]);
export const documentStatus = pgEnum("document_status", ["submitted", "accepted", "rejected"]);
export const serviceKind = pgEnum("service_kind", ["main", "add_on"]);
export const agreementKind = pgEnum("agreement_kind", [
  "matted_pet_release",
  "emergency_vet_authorization",
  "photo_consent",
  "cancellation_policy",
  "other",
]);
export const signatureMethod = pgEnum("signature_method", ["on_device", "paper"]);
export const consentKind = pgEnum("consent_kind", [
  "appointment_messages",
  "marketing_messages",
  "report_card_photos",
  "marketing_photos",
]);
export const consentSource = pgEnum("consent_source", ["in_person", "phone", "written"]);
export const appointmentStatus = pgEnum("appointment_status", [
  "scheduled",
  "checked_in",
  "in_progress",
  "ready",
  "completed",
  "cancelled",
  "no_show",
]);
export const serviceOutcome = pgEnum("service_outcome", ["complete", "partial", "not_performed"]);
export const confirmationSource = pgEnum("confirmation_source", ["customer", "staff"]);
export const acceptanceMethod = pgEnum("acceptance_method", ["in_person", "phone", "message"]);
export const priceLineKind = pgEnum("price_line_kind", [
  "service",
  "surcharge",
  "discount",
  "adjustment",
]);
export const noteKind = pgEnum("note_kind", [
  "instructions",
  "internal",
  "condition",
  "incident",
  "report_card",
]);
export const photoKind = pgEnum("photo_kind", ["condition", "report_card"]);
export const paymentKind = pgEnum("payment_kind", [
  "payment",
  "deposit",
  "tip",
  "refund",
  "reversal",
]);
export const paymentMethod = pgEnum("payment_method", [
  "cash",
  "ath_movil",
  "card",
  "bank_transfer",
  "check",
  "other",
]);
export const messageEvent = pgEnum("message_event", [
  "booking",
  "reminder",
  "reschedule",
  "ready",
  "receipt",
  /** Tells the customer a pet announced as ready needs more time. */
  "ready_withdrawn",
]);
export const messageStatus = pgEnum("message_status", [
  "queued",
  "sent",
  "delivered",
  "failed",
  /** Withdrawn before it was sent, because the status it announced was corrected. */
  "cancelled",
]);
export const changeOutcome = pgEnum("change_outcome", ["applied", "flagged", "resolved"]);

// ── People who sign in ────────────────────────────────────────────────────

/** A person who signs in. The only table that belongs to no salon. */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    language: language("language").notNull().default("en"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [uniqueIndex("users_email_key").on(sql`lower(${t.email})`)],
);

// ── Business and people ───────────────────────────────────────────────────

/** A salon. Its id is the business id every other table carries. */
export const businesses = pgTable(
  "businesses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    status: businessStatus("status").notNull().default("active"),
    /** Used for a customer whose own language is not known yet. */
    language: language("language").notNull(),
    offersDropOffWindows: boolean("offers_drop_off_windows").notNull().default(true),
    offersExactTimes: boolean("offers_exact_times").notNull().default(true),
    /** Large and extra-large dogs take two places against the limits. */
    largeDogsCountDouble: boolean("large_dogs_count_double").notNull().default(false),
    commissionAfterDiscounts: boolean("commission_after_discounts").notNull().default(true),
    tipsGoToGroomer: boolean("tips_go_to_groomer").notNull().default(true),
    requiresVaccinationRecord: boolean("requires_vaccination_record").notNull().default(false),
    /** Past this many no-shows a household needs a deposit or manual approval. */
    noShowLimit: smallint("no_show_limit"),
    /** When an owner closed the salon. It can be opened again for 30 days, then its records are erased. */
    closedAt: instant("closed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    check("businesses_booking_mode", sql`${t.offersDropOffWindows} or ${t.offersExactTimes}`),
    check("businesses_no_show_limit", sql`${t.noShowLimit} is null or ${t.noShowLimit} > 0`),
  ],
);

export const locations = pgTable(
  "locations",
  {
    businessId: businessId(),
    id: id(),
    name: text("name").notNull(),
    /** IANA name, such as America/Puerto_Rico. Every stored time is UTC. */
    timeZone: text("time_zone").notNull(),
    /** How many pets the salon can hold at once. */
    holdingPlaces: smallint("holding_places").notNull(),
    address: text("address"),
    phone: text("phone"),
    archivedAt: instant("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    check("locations_holding_places", sql`${t.holdingPlaces} > 0`),
  ],
);

/** A drop-off window the salon offers, such as 8:00 to 9:30. */
export const dropOffWindows = pgTable(
  "drop_off_windows",
  {
    businessId: businessId(),
    id: id(),
    locationId: uuid("location_id").notNull(),
    opensAt: time("opens_at").notNull(),
    closesAt: time("closes_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("drop_off_windows_location", [t.businessId, t.locationId], locations),
    check("drop_off_windows_order", sql`${t.closesAt} > ${t.opensAt}`),
  ],
);

/**
 * When a location is open, one row for each day of the week it opens.
 * A weekday with no row is a day the location is closed.
 */
export const locationHours = pgTable(
  "location_hours",
  {
    businessId: businessId(),
    locationId: uuid("location_id").notNull(),
    /** 0 is Sunday, 6 is Saturday. */
    weekday: smallint("weekday").notNull(),
    opensAt: time("opens_at").notNull(),
    closesAt: time("closes_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.locationId, t.weekday] }),
    link("location_hours_location", [t.businessId, t.locationId], locations),
    check("location_hours_weekday", sql`${t.weekday} between 0 and 6`),
    check("location_hours_order", sql`${t.closesAt} > ${t.opensAt}`),
  ],
);

/**
 * A person's place in one salon. The roles live here, and one person can
 * hold all three. An invited person has no user until they first sign in.
 */
export const memberships = pgTable(
  "memberships",
  {
    businessId: businessId(),
    id: id(),
    userId: uuid("user_id").references(() => users.id),
    email: text("email").notNull(),
    name: text("name").notNull(),
    status: membershipStatus("status").notNull().default("invited"),
    isOwner: boolean("is_owner").notNull().default(false),
    isFrontDesk: boolean("is_front_desk").notNull().default(false),
    isGroomer: boolean("is_groomer").notNull().default(false),
    /** The two limits the owner sets for a groomer. Empty means no limit. */
    maxPetsPerDay: smallint("max_pets_per_day"),
    maxPetsAtOnce: smallint("max_pets_at_once"),
    /** Commission in hundredths of a percent: 4000 is 40%. */
    commissionBps: integer("commission_bps"),
    /** The owner who sent the invitation, shown to the invited person. */
    invitedBy: uuid("invited_by"),
    /** When the invitation was last emailed. Empty when no email has gone out. */
    invitationSentAt: instant("invitation_sent_at"),
    acceptedAt: instant("accepted_at"),
    removedAt: instant("removed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    foreignKey({
      name: "memberships_invited_by",
      columns: [t.businessId, t.invitedBy],
      foreignColumns: [t.businessId, t.id],
    }),
    check("memberships_invitation_sender", sql`${t.status} <> 'invited' or ${t.invitedBy} is not null`),
    check("memberships_has_role", sql`${t.isOwner} or ${t.isFrontDesk} or ${t.isGroomer}`),
    check(
      "memberships_limits",
      sql`(${t.maxPetsPerDay} is null or ${t.maxPetsPerDay} > 0) and (${t.maxPetsAtOnce} is null or ${t.maxPetsAtOnce} > 0)`,
    ),
    check(
      "memberships_commission",
      sql`${t.commissionBps} is null or ${t.commissionBps} between 0 and 10000`,
    ),
    uniqueIndex("memberships_email_key")
      .on(t.businessId, sql`lower(${t.email})`)
      .where(sql`${t.status} <> 'removed'`),
    uniqueIndex("memberships_user_key")
      .on(t.businessId, t.userId)
      .where(sql`${t.userId} is not null and ${t.status} <> 'removed'`),
    index("memberships_user_idx").on(t.userId),
    /** Finds the invitations waiting for an email when its owner signs in. */
    index("memberships_invited_email_idx")
      .on(sql`lower(${t.email})`)
      .where(sql`${t.userId} is null and ${t.status} = 'invited'`),
  ],
);

/** A weekly working shift. */
export const staffShifts = pgTable(
  "staff_shifts",
  {
    businessId: businessId(),
    id: id(),
    membershipId: uuid("membership_id").notNull(),
    locationId: uuid("location_id").notNull(),
    /** 0 is Sunday, 6 is Saturday. */
    weekday: smallint("weekday").notNull(),
    startsAt: time("starts_at").notNull(),
    endsAt: time("ends_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("staff_shifts_member", [t.businessId, t.membershipId], memberships),
    link("staff_shifts_location", [t.businessId, t.locationId], locations),
    check("staff_shifts_weekday", sql`${t.weekday} between 0 and 6`),
    check("staff_shifts_order", sql`${t.endsAt} > ${t.startsAt}`),
    index("staff_shifts_member_idx").on(t.businessId, t.membershipId),
  ],
);

/** Whole days a staff member is away. */
export const timeOff = pgTable(
  "time_off",
  {
    businessId: businessId(),
    id: id(),
    membershipId: uuid("membership_id").notNull(),
    firstDay: date("first_day").notNull(),
    lastDay: date("last_day").notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("time_off_member", [t.businessId, t.membershipId], memberships),
    check("time_off_order", sql`${t.lastDay} >= ${t.firstDay}`),
    index("time_off_member_idx").on(t.businessId, t.membershipId, t.firstDay),
  ],
);

// ── Catalog ───────────────────────────────────────────────────────────────

export const services = pgTable(
  "services",
  {
    businessId: businessId(),
    id: id(),
    nameEn: text("name_en").notNull(),
    nameEs: text("name_es").notNull(),
    kind: serviceKind("kind").notNull(),
    /** With a bather assigned, the bath part counts against the bather. */
    bathMinutes: smallint("bath_minutes").notNull().default(0),
    finishMinutes: smallint("finish_minutes").notNull().default(0),
    position: smallint("position").notNull().default(0),
    retiredAt: instant("retired_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    check(
      "services_duration",
      sql`${t.bathMinutes} >= 0 and ${t.finishMinutes} >= 0 and ${t.bathMinutes} + ${t.finishMinutes} > 0`,
    ),
  ],
);

/** The price of a service for one pet size. Equal ends mean a fixed price. */
export const servicePrices = pgTable(
  "service_prices",
  {
    businessId: businessId(),
    serviceId: uuid("service_id").notNull(),
    size: petSize("size").notNull(),
    priceFromCents: integer("price_from_cents").notNull(),
    priceToCents: integer("price_to_cents").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.serviceId, t.size] }),
    link("service_prices_service", [t.businessId, t.serviceId], services),
    check(
      "service_prices_range",
      sql`${t.priceFromCents} >= 0 and ${t.priceToCents} >= ${t.priceFromCents}`,
    ),
  ],
);

/** Which services a staff member performs. */
export const staffServices = pgTable(
  "staff_services",
  {
    businessId: businessId(),
    membershipId: uuid("membership_id").notNull(),
    serviceId: uuid("service_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.membershipId, t.serviceId] }),
    link("staff_services_member", [t.businessId, t.membershipId], memberships),
    link("staff_services_service", [t.businessId, t.serviceId], services),
  ],
);

/** An extra charge the salon defines, such as matting. */
export const surcharges = pgTable(
  "surcharges",
  {
    businessId: businessId(),
    id: id(),
    nameEn: text("name_en").notNull(),
    nameEs: text("name_es").notNull(),
    amountCents: integer("amount_cents").notNull(),
    retiredAt: instant("retired_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    check("surcharges_amount", sql`${t.amountCents} > 0`),
  ],
);

export const agreements = pgTable(
  "agreements",
  {
    businessId: businessId(),
    id: id(),
    kind: agreementKind("kind").notNull(),
    nameEn: text("name_en").notNull(),
    nameEs: text("name_es").notNull(),
    /** Grooming cannot start until a required agreement is signed. */
    required: boolean("required").notNull().default(false),
    retiredAt: instant("retired_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.id] })],
);

/** The text of an agreement. Never edited: a change publishes a new version. */
export const agreementVersions = pgTable(
  "agreement_versions",
  {
    businessId: businessId(),
    id: id(),
    agreementId: uuid("agreement_id").notNull(),
    number: smallint("number").notNull(),
    textEn: text("text_en").notNull(),
    textEs: text("text_es").notNull(),
    publishedBy: uuid("published_by").notNull(),
    publishedAt: instant("published_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("agreement_versions_agreement", [t.businessId, t.agreementId], agreements),
    link("agreement_versions_publisher", [t.businessId, t.publishedBy], memberships),
    unique("agreement_versions_number_key").on(t.businessId, t.agreementId, t.number),
  ],
);

// ── Customers and pets ────────────────────────────────────────────────────

/** A household. */
export const customers = pgTable(
  "customers",
  {
    businessId: businessId(),
    id: id(),
    name: text("name").notNull(),
    archivedAt: instant("archived_at"),
    /** Set when staff merge a duplicate into another household. */
    mergedIntoId: uuid("merged_into_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    foreignKey({
      name: "customers_merged_into",
      columns: [t.businessId, t.mergedIntoId],
      foreignColumns: [t.businessId, t.id],
    }),
    check("customers_not_merged_into_self", sql`${t.mergedIntoId} <> ${t.id}`),
  ],
);

/**
 * A person in a household: someone who gets messages, someone who may
 * collect the pets, the emergency contact, or all of these.
 */
export const customerContacts = pgTable(
  "customer_contacts",
  {
    businessId: businessId(),
    id: id(),
    customerId: uuid("customer_id").notNull(),
    name: text("name").notNull(),
    /** With country code, such as +17875550123. */
    phone: text("phone"),
    email: text("email"),
    /** Where appointment messages go. Empty means this person gets none. */
    channel: contactChannel("channel"),
    language: language("language").notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    mayPickUp: boolean("may_pick_up").notNull().default(false),
    isEmergency: boolean("is_emergency").notNull().default(false),
    archivedAt: instant("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("customer_contacts_customer", [t.businessId, t.customerId], customers),
    check(
      "customer_contacts_channel",
      sql`${t.channel} is null or (${t.channel} = 'email' and ${t.email} is not null) or (${t.channel} in ('whatsapp', 'sms') and ${t.phone} is not null)`,
    ),
    uniqueIndex("customer_contacts_primary_key")
      .on(t.businessId, t.customerId)
      .where(sql`${t.isPrimary} and ${t.archivedAt} is null`),
    index("customer_contacts_customer_idx").on(t.businessId, t.customerId),
    index("customer_contacts_phone_idx").on(t.businessId, t.phone),
    index("customer_contacts_email_idx").on(t.businessId, sql`lower(${t.email})`),
  ],
);

export const pets = pgTable(
  "pets",
  {
    businessId: businessId(),
    id: id(),
    customerId: uuid("customer_id").notNull(),
    name: text("name").notNull(),
    species: species("species").notNull(),
    size: petSize("size").notNull(),
    breed: text("breed"),
    coatType: text("coat_type"),
    weightGrams: integer("weight_grams"),
    birthDate: date("birth_date"),
    birthDateIsApproximate: boolean("birth_date_is_approximate").notNull().default(false),
    status: petStatus("status").notNull().default("active"),
    /** Standing preferences: style, blade lengths and the like, as written. */
    preferences: text("preferences"),
    preferencesLanguage: language("preferences_language"),
    preferencesTranslation: text("preferences_translation"),
    preferredGroomerId: uuid("preferred_groomer_id"),
    usualIntervalWeeks: smallint("usual_interval_weeks"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("pets_customer", [t.businessId, t.customerId], customers),
    link("pets_preferred_groomer", [t.businessId, t.preferredGroomerId], memberships),
    // Lets an appointment prove that its pet belongs to its household.
    unique("pets_household_key").on(t.businessId, t.id, t.customerId),
    check("pets_weight", sql`${t.weightGrams} is null or ${t.weightGrams} > 0`),
    check(
      "pets_interval",
      sql`${t.usualIntervalWeeks} is null or ${t.usualIntervalWeeks} > 0`,
    ),
    check(
      "pets_preferences_language",
      sql`${t.preferences} is null or ${t.preferencesLanguage} is not null`,
    ),
    index("pets_customer_idx").on(t.businessId, t.customerId),
  ],
);

/** A behavior or medical alert from the fixed list, shown wherever the pet is. */
export const petAlerts = pgTable(
  "pet_alerts",
  {
    businessId: businessId(),
    id: id(),
    petId: uuid("pet_id").notNull(),
    code: alertCode("code").notNull(),
    detail: text("detail"),
    detailLanguage: language("detail_language"),
    detailTranslation: text("detail_translation"),
    createdBy: uuid("created_by").notNull(),
    createdAt: createdAt(),
    removedBy: uuid("removed_by"),
    removedAt: instant("removed_at"),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("pet_alerts_pet", [t.businessId, t.petId], pets),
    link("pet_alerts_creator", [t.businessId, t.createdBy], memberships),
    link("pet_alerts_remover", [t.businessId, t.removedBy], memberships),
    check("pet_alerts_other_needs_detail", sql`${t.code} <> 'other' or ${t.detail} is not null`),
    check(
      "pet_alerts_detail_language",
      sql`${t.detail} is null or ${t.detailLanguage} is not null`,
    ),
    index("pet_alerts_pet_idx").on(t.businessId, t.petId),
  ],
);

/** A price and duration agreed for one pet, which override the catalog. */
export const petServicePrices = pgTable(
  "pet_service_prices",
  {
    businessId: businessId(),
    petId: uuid("pet_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    priceCents: integer("price_cents"),
    durationMinutes: smallint("duration_minutes"),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.petId, t.serviceId] }),
    link("pet_service_prices_pet", [t.businessId, t.petId], pets),
    link("pet_service_prices_service", [t.businessId, t.serviceId], services),
    check(
      "pet_service_prices_has_value",
      sql`${t.priceCents} is not null or ${t.durationMinutes} is not null`,
    ),
    check(
      "pet_service_prices_values",
      sql`(${t.priceCents} is null or ${t.priceCents} >= 0) and (${t.durationMinutes} is null or ${t.durationMinutes} > 0)`,
    ),
  ],
);

/** A file kept for a pet, such as a vaccination record. Counts once accepted. */
export const documents = pgTable(
  "documents",
  {
    businessId: businessId(),
    id: id(),
    petId: uuid("pet_id").notNull(),
    kind: documentKind("kind").notNull(),
    label: text("label"),
    /** Where the file sits in private storage. Never a public address. */
    fileKey: text("file_key").notNull(),
    status: documentStatus("status").notNull().default("submitted"),
    expiresOn: date("expires_on"),
    rejectionReason: text("rejection_reason"),
    uploadedBy: uuid("uploaded_by").notNull(),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: instant("reviewed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("documents_pet", [t.businessId, t.petId], pets),
    link("documents_uploader", [t.businessId, t.uploadedBy], memberships),
    link("documents_reviewer", [t.businessId, t.reviewedBy], memberships),
    index("documents_pet_idx").on(t.businessId, t.petId),
    // One stored file belongs to one record.
    unique("documents_file_key").on(t.businessId, t.fileKey),
  ],
);

/** One answer to one consent question. The latest answer is the one in force. */
export const consents = pgTable(
  "consents",
  {
    businessId: businessId(),
    id: id(),
    customerId: uuid("customer_id").notNull(),
    contactId: uuid("contact_id"),
    petId: uuid("pet_id"),
    kind: consentKind("kind").notNull(),
    granted: boolean("granted").notNull(),
    source: consentSource("source").notNull(),
    recordedBy: uuid("recorded_by").notNull(),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("consents_customer", [t.businessId, t.customerId], customers),
    link("consents_contact", [t.businessId, t.contactId], customerContacts),
    link("consents_pet", [t.businessId, t.petId], pets),
    link("consents_recorder", [t.businessId, t.recordedBy], memberships),
    index("consents_latest_idx").on(t.businessId, t.customerId, t.kind, t.recordedAt),
  ],
);

// ── Booking ───────────────────────────────────────────────────────────────

/** One pet, at one location, on one day, with one or more services. */
export const appointments = pgTable(
  "appointments",
  {
    businessId: businessId(),
    id: id(),
    locationId: uuid("location_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    petId: uuid("pet_id").notNull(),
    groomerId: uuid("groomer_id").notNull(),
    batherId: uuid("bather_id"),
    status: appointmentStatus("status").notNull().default("scheduled"),
    /** The calendar day at the location. Capacity is counted per day. */
    serviceDate: date("service_date").notNull(),
    /** Equal ends mean an exact time; otherwise a drop-off window. */
    dropOffFrom: instant("drop_off_from").notNull(),
    dropOffTo: instant("drop_off_to").notNull(),
    expectedPickupAt: instant("expected_pickup_at").notNull(),
    /** Places this pet takes against the limits: 1, or 2 for a large dog. */
    capacityUnits: smallint("capacity_units").notNull().default(1),
    /** The price range the customer saw when booking. */
    quotedFromCents: integer("quoted_from_cents").notNull(),
    quotedToCents: integer("quoted_to_cents").notNull(),
    depositRequiredCents: integer("deposit_required_cents").notNull().default(0),
    /** Links pets of one household that come in together. */
    groupId: uuid("group_id"),
    confirmedAt: instant("confirmed_at"),
    confirmedBy: confirmationSource("confirmed_by"),
    outcome: serviceOutcome("outcome"),
    outcomeReason: text("outcome_reason"),
    cancellationReason: text("cancellation_reason"),
    /** Who took the pet. A listed collector, or a name with who authorized it. */
    releasedToContactId: uuid("released_to_contact_id"),
    releasedToName: text("released_to_name"),
    releaseAuthorizedBy: text("release_authorized_by"),
    releasedAt: instant("released_at"),
    /** The groomer's commission rate, copied when the appointment completes. */
    commissionBps: integer("commission_bps"),
    createdBy: uuid("created_by").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("appointments_location", [t.businessId, t.locationId], locations),
    foreignKey({
      name: "appointments_pet_of_household",
      columns: [t.businessId, t.petId, t.customerId],
      foreignColumns: [pets.businessId, pets.id, pets.customerId],
    }),
    link("appointments_groomer", [t.businessId, t.groomerId], memberships),
    link("appointments_bather", [t.businessId, t.batherId], memberships),
    link("appointments_released_to", [t.businessId, t.releasedToContactId], customerContacts),
    link("appointments_creator", [t.businessId, t.createdBy], memberships),
    check(
      "appointments_times",
      sql`${t.dropOffTo} >= ${t.dropOffFrom} and ${t.expectedPickupAt} > ${t.dropOffTo}`,
    ),
    check("appointments_capacity_units", sql`${t.capacityUnits} in (1, 2)`),
    check(
      "appointments_quote",
      sql`${t.quotedFromCents} >= 0 and ${t.quotedToCents} >= ${t.quotedFromCents} and ${t.depositRequiredCents} >= 0`,
    ),
    check(
      "appointments_outcome_reason",
      sql`${t.outcome} is null or ${t.outcome} = 'complete' or ${t.outcomeReason} is not null`,
    ),
    check(
      "appointments_completed_has_release",
      sql`${t.status} <> 'completed' or (${t.outcome} is not null and ${t.releasedAt} is not null and ${t.releasedToName} is not null)`,
    ),
    index("appointments_day_idx").on(t.businessId, t.locationId, t.serviceDate),
    index("appointments_groomer_day_idx").on(t.businessId, t.groomerId, t.serviceDate),
    index("appointments_pet_idx").on(t.businessId, t.petId),
    index("appointments_customer_idx").on(t.businessId, t.customerId),
  ],
);

/** A service on an appointment, with the name, time and price as quoted. */
export const appointmentServices = pgTable(
  "appointment_services",
  {
    businessId: businessId(),
    id: id(),
    appointmentId: uuid("appointment_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    nameEn: text("name_en").notNull(),
    nameEs: text("name_es").notNull(),
    bathMinutes: smallint("bath_minutes").notNull(),
    finishMinutes: smallint("finish_minutes").notNull(),
    quotedFromCents: integer("quoted_from_cents").notNull(),
    quotedToCents: integer("quoted_to_cents").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("appointment_services_appointment", [t.businessId, t.appointmentId], appointments),
    link("appointment_services_service", [t.businessId, t.serviceId], services),
    unique("appointment_services_once_key").on(t.businessId, t.appointmentId, t.serviceId),
    check(
      "appointment_services_quote",
      sql`${t.quotedFromCents} >= 0 and ${t.quotedToCents} >= ${t.quotedFromCents}`,
    ),
  ],
);

// ── Day workflow. Every table here is added to, never changed. ────────────

/**
 * One status change: who made it and when. The database refuses a status
 * change that has no entry here, and an entry that names anyone but the
 * signed-in employee (drizzle/0003_status_corrections.sql).
 */
export const appointmentEvents = pgTable(
  "appointment_events",
  {
    businessId: businessId(),
    id: id(),
    appointmentId: uuid("appointment_id").notNull(),
    fromStatus: appointmentStatus("from_status"),
    toStatus: appointmentStatus("to_status").notNull(),
    actorId: uuid("actor_id").notNull(),
    /** When it happened on the device, which can be before it was received. */
    occurredAt: instant("occurred_at").notNull(),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
    /** The Owner's reason for starting without a required price or document. */
    exceptionReason: text("exception_reason"),
    /**
     * Why a status was moved back. Required for the two corrections the salon
     * may make: undoing a check-in, and returning a ready pet to grooming.
     */
    correctionReason: text("correction_reason"),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("appointment_events_appointment", [t.businessId, t.appointmentId], appointments),
    link("appointment_events_actor", [t.businessId, t.actorId], memberships),
    check(
      "appointment_events_correction",
      sql`coalesce((${t.fromStatus} = 'checked_in' and ${t.toStatus} = 'scheduled') or (${t.fromStatus} = 'ready' and ${t.toStatus} = 'in_progress'), false) = (${t.correctionReason} is not null)`,
    ),
    check(
      "appointment_events_correction_reason",
      sql`${t.correctionReason} is null or btrim(${t.correctionReason}) <> ''`,
    ),
    index("appointment_events_appointment_idx").on(t.businessId, t.appointmentId, t.occurredAt),
  ],
);

/**
 * The customer's acceptance of the final price. Extra work adds a new one
 * that states the whole price again. The latest one is the price in force.
 */
export const priceAcceptances = pgTable(
  "price_acceptances",
  {
    businessId: businessId(),
    id: id(),
    appointmentId: uuid("appointment_id").notNull(),
    /** The range shown at booking, kept beside the final price. */
    quotedFromCents: integer("quoted_from_cents").notNull(),
    quotedToCents: integer("quoted_to_cents").notNull(),
    subtotalCents: integer("subtotal_cents").notNull(),
    discountCents: integer("discount_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull(),
    acceptedByContactId: uuid("accepted_by_contact_id"),
    acceptedByName: text("accepted_by_name").notNull(),
    method: acceptanceMethod("method").notNull(),
    acceptedAt: instant("accepted_at").notNull(),
    recordedBy: uuid("recorded_by").notNull(),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("price_acceptances_appointment", [t.businessId, t.appointmentId], appointments),
    link("price_acceptances_contact", [t.businessId, t.acceptedByContactId], customerContacts),
    link("price_acceptances_recorder", [t.businessId, t.recordedBy], memberships),
    check(
      "price_acceptances_total",
      sql`${t.subtotalCents} >= 0 and ${t.discountCents} >= 0 and ${t.totalCents} = ${t.subtotalCents} - ${t.discountCents} and ${t.totalCents} >= 0`,
    ),
    index("price_acceptances_appointment_idx").on(t.businessId, t.appointmentId, t.acceptedAt),
  ],
);

/** One line of an accepted price: a service, a surcharge or a discount. */
export const priceAcceptanceLines = pgTable(
  "price_acceptance_lines",
  {
    businessId: businessId(),
    id: id(),
    acceptanceId: uuid("acceptance_id").notNull(),
    kind: priceLineKind("kind").notNull(),
    serviceId: uuid("service_id"),
    surchargeId: uuid("surcharge_id"),
    labelEn: text("label_en").notNull(),
    labelEs: text("label_es").notNull(),
    /** Negative for a discount. */
    amountCents: integer("amount_cents").notNull(),
    reason: text("reason"),
    /** The Owner who approved a price outside the catalog rules. */
    approvedBy: uuid("approved_by"),
    position: smallint("position").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("price_acceptance_lines_acceptance", [t.businessId, t.acceptanceId], priceAcceptances),
    link("price_acceptance_lines_service", [t.businessId, t.serviceId], services),
    link("price_acceptance_lines_surcharge", [t.businessId, t.surchargeId], surcharges),
    link("price_acceptance_lines_approver", [t.businessId, t.approvedBy], memberships),
    check(
      "price_acceptance_lines_sign",
      sql`(${t.kind} = 'discount' and ${t.amountCents} < 0) or (${t.kind} in ('service', 'surcharge') and ${t.amountCents} >= 0) or ${t.kind} = 'adjustment'`,
    ),
    check(
      "price_acceptance_lines_reason",
      sql`${t.kind} = 'service' or ${t.reason} is not null`,
    ),
    index("price_acceptance_lines_acceptance_idx").on(t.businessId, t.acceptanceId),
  ],
);

/** A signature on one version of an agreement, in the language shown. */
export const agreementSignatures = pgTable(
  "agreement_signatures",
  {
    businessId: businessId(),
    id: id(),
    agreementVersionId: uuid("agreement_version_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    contactId: uuid("contact_id"),
    petId: uuid("pet_id"),
    appointmentId: uuid("appointment_id"),
    signedName: text("signed_name").notNull(),
    language: language("language").notNull(),
    method: signatureMethod("method").notNull(),
    /** The drawn signature or a photo of the paper, in private storage. */
    fileKey: text("file_key"),
    signedAt: instant("signed_at").notNull(),
    recordedBy: uuid("recorded_by").notNull(),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("agreement_signatures_version", [t.businessId, t.agreementVersionId], agreementVersions),
    link("agreement_signatures_customer", [t.businessId, t.customerId], customers),
    link("agreement_signatures_contact", [t.businessId, t.contactId], customerContacts),
    link("agreement_signatures_pet", [t.businessId, t.petId], pets),
    link("agreement_signatures_appointment", [t.businessId, t.appointmentId], appointments),
    link("agreement_signatures_recorder", [t.businessId, t.recordedBy], memberships),
    index("agreement_signatures_customer_idx").on(t.businessId, t.customerId),
    unique("agreement_signatures_file_key").on(t.businessId, t.fileKey),
  ],
);

/** Free text about a pet or a visit, kept as written with its translation. */
export const notes = pgTable(
  "notes",
  {
    businessId: businessId(),
    id: id(),
    petId: uuid("pet_id").notNull(),
    appointmentId: uuid("appointment_id"),
    /** Only report-card notes are ever shown to the customer. */
    kind: noteKind("kind").notNull(),
    body: text("body").notNull(),
    language: language("language").notNull(),
    /** The automatic translation into the other language, filled in once. */
    translation: text("translation"),
    translatedAt: instant("translated_at"),
    authorId: uuid("author_id").notNull(),
    writtenAt: instant("written_at").notNull(),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("notes_pet", [t.businessId, t.petId], pets),
    link("notes_appointment", [t.businessId, t.appointmentId], appointments),
    link("notes_author", [t.businessId, t.authorId], memberships),
    index("notes_pet_idx").on(t.businessId, t.petId, t.writtenAt),
    index("notes_appointment_idx").on(t.businessId, t.appointmentId),
  ],
);

export const photos = pgTable(
  "photos",
  {
    businessId: businessId(),
    id: id(),
    petId: uuid("pet_id").notNull(),
    appointmentId: uuid("appointment_id"),
    /** A condition photo is internal. A report-card photo needs consent. */
    kind: photoKind("kind").notNull(),
    fileKey: text("file_key").notNull(),
    takenBy: uuid("taken_by").notNull(),
    takenAt: instant("taken_at").notNull(),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("photos_pet", [t.businessId, t.petId], pets),
    link("photos_appointment", [t.businessId, t.appointmentId], appointments),
    link("photos_taker", [t.businessId, t.takenBy], memberships),
    index("photos_pet_idx").on(t.businessId, t.petId, t.takenAt),
    index("photos_appointment_idx").on(t.businessId, t.appointmentId),
    unique("photos_file_key").on(t.businessId, t.fileKey),
  ],
);

// ── Money ─────────────────────────────────────────────────────────────────

/**
 * Money that was recorded, never processed. A mistake is corrected by adding
 * a reversal that points at the wrong entry. Card numbers are never stored.
 */
export const payments = pgTable(
  "payments",
  {
    businessId: businessId(),
    id: id(),
    appointmentId: uuid("appointment_id").notNull(),
    kind: paymentKind("kind").notNull(),
    amountCents: integer("amount_cents").notNull(),
    method: paymentMethod("method").notNull(),
    /** The reference the payer or the bank gave, if any. */
    reference: text("reference"),
    /** For a tip: the staff member it belongs to. */
    tipForId: uuid("tip_for_id"),
    /** For a refund or reversal: the entry it answers. */
    answersId: uuid("answers_id"),
    note: text("note"),
    recordedBy: uuid("recorded_by").notNull(),
    receivedAt: instant("received_at").notNull(),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("payments_appointment", [t.businessId, t.appointmentId], appointments),
    link("payments_tip_for", [t.businessId, t.tipForId], memberships),
    link("payments_recorder", [t.businessId, t.recordedBy], memberships),
    foreignKey({
      name: "payments_answers",
      columns: [t.businessId, t.answersId],
      foreignColumns: [t.businessId, t.id],
    }),
    check("payments_amount", sql`${t.amountCents} > 0`),
    check("payments_tip_owner", sql`(${t.kind} = 'tip') = (${t.tipForId} is not null)`),
    check("payments_reversal_answers", sql`${t.kind} <> 'reversal' or ${t.answersId} is not null`),
    index("payments_appointment_idx").on(t.businessId, t.appointmentId),
    index("payments_received_idx").on(t.businessId, t.receivedAt),
  ],
);

// ── System ────────────────────────────────────────────────────────────────

/**
 * One row per change an app sends, keyed by the id the app gave it. Sending
 * the same change again returns the stored answer instead of repeating it.
 * An offline change that is no longer a valid step is kept here, flagged.
 */
export const clientChanges = pgTable(
  "client_changes",
  {
    businessId: businessId(),
    id: uuid("id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    operation: text("operation").notNull(),
    request: jsonb("request"),
    response: jsonb("response"),
    outcome: changeOutcome("outcome").notNull(),
    flagReason: text("flag_reason"),
    deviceTime: instant("device_time"),
    receivedAt: instant("received_at").notNull().defaultNow(),
    resolvedBy: uuid("resolved_by"),
    resolvedAt: instant("resolved_at"),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("client_changes_member", [t.businessId, t.membershipId], memberships),
    link("client_changes_resolver", [t.businessId, t.resolvedBy], memberships),
    index("client_changes_flagged_idx")
      .on(t.businessId, t.receivedAt)
      .where(sql`${t.outcome} = 'flagged'`),
  ],
);

/** Every message to a customer, with what happened to it. */
export const messageLog = pgTable(
  "message_log",
  {
    businessId: businessId(),
    id: id(),
    customerId: uuid("customer_id").notNull(),
    contactId: uuid("contact_id"),
    appointmentId: uuid("appointment_id"),
    /** The status change this message announces, for ready and its withdrawal. */
    appointmentEventId: uuid("appointment_event_id"),
    /** The move this message announces, for a reschedule. */
    clientChangeId: uuid("client_change_id"),
    event: messageEvent("event").notNull(),
    channel: contactChannel("channel").notNull(),
    language: language("language").notNull(),
    status: messageStatus("status").notNull().default("queued"),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    createdAt: createdAt(),
    sentAt: instant("sent_at"),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("message_log_customer", [t.businessId, t.customerId], customers),
    link("message_log_contact", [t.businessId, t.contactId], customerContacts),
    link("message_log_appointment", [t.businessId, t.appointmentId], appointments),
    link("message_log_event", [t.businessId, t.appointmentEventId], appointmentEvents),
    link("message_log_change", [t.businessId, t.clientChangeId], clientChanges),
    // A ready message always names the status change it announces.
    check(
      "message_log_ready_names_its_event",
      sql`${t.event} <> 'ready' or ${t.appointmentEventId} is not null`,
    ),
    // One message per status change. A pet made ready a second time, after a
    // correction, can be announced again, and only once.
    uniqueIndex("message_log_once_per_status_change_key")
      .on(t.businessId, t.appointmentEventId)
      .where(sql`${t.appointmentEventId} is not null`),
    // A reschedule message always names the move it announces, and nothing
    // else does. An appointment moved twice sends two messages, one per move.
    check(
      "message_log_reschedule_names_its_change",
      sql`(${t.event} = 'reschedule') = (${t.clientChangeId} is not null)`,
    ),
    uniqueIndex("message_log_once_per_move_key")
      .on(t.businessId, t.clientChangeId)
      .where(sql`${t.clientChangeId} is not null`),
    // Every other event sends at most one message per appointment.
    uniqueIndex("message_log_once_key")
      .on(t.businessId, t.appointmentId, t.event)
      .where(sql`${t.appointmentEventId} is null and ${t.clientChangeId} is null`),
    index("message_log_failed_idx")
      .on(t.businessId, t.createdAt)
      .where(sql`${t.status} = 'failed'`),
  ],
);

/** Who changed what and when, for settings, roles, prices and corrections. */
export const auditLog = pgTable(
  "audit_log",
  {
    businessId: businessId(),
    id: id(),
    actorId: uuid("actor_id"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: uuid("entity_id").notNull(),
    changes: jsonb("changes"),
    occurredAt: instant("occurred_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.id] }),
    link("audit_log_actor", [t.businessId, t.actorId], memberships),
    index("audit_log_entity_idx").on(t.businessId, t.entity, t.entityId),
    index("audit_log_time_idx").on(t.businessId, t.occurredAt),
  ],
);
