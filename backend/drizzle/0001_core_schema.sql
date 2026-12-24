CREATE TYPE "public"."acceptance_method" AS ENUM('in_person', 'phone', 'message');--> statement-breakpoint
CREATE TYPE "public"."agreement_kind" AS ENUM('matted_pet_release', 'emergency_vet_authorization', 'photo_consent', 'cancellation_policy', 'other');--> statement-breakpoint
CREATE TYPE "public"."alert_code" AS ENUM('bites', 'nervous', 'aggressive_with_dogs', 'escape_risk', 'sensitive_handling', 'senior', 'heart_condition', 'seizures', 'allergies', 'skin_condition', 'joint_pain', 'other');--> statement-breakpoint
CREATE TYPE "public"."appointment_status" AS ENUM('scheduled', 'checked_in', 'in_progress', 'ready', 'completed', 'cancelled', 'no_show');--> statement-breakpoint
CREATE TYPE "public"."business_status" AS ENUM('active', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."change_outcome" AS ENUM('applied', 'flagged', 'resolved');--> statement-breakpoint
CREATE TYPE "public"."confirmation_source" AS ENUM('customer', 'staff');--> statement-breakpoint
CREATE TYPE "public"."consent_kind" AS ENUM('appointment_messages', 'marketing_messages', 'report_card_photos', 'marketing_photos');--> statement-breakpoint
CREATE TYPE "public"."consent_source" AS ENUM('in_person', 'phone', 'written');--> statement-breakpoint
CREATE TYPE "public"."contact_channel" AS ENUM('whatsapp', 'sms', 'email');--> statement-breakpoint
CREATE TYPE "public"."document_kind" AS ENUM('vaccination_record', 'other');--> statement-breakpoint
CREATE TYPE "public"."document_status" AS ENUM('submitted', 'accepted', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."language" AS ENUM('en', 'es');--> statement-breakpoint
CREATE TYPE "public"."membership_status" AS ENUM('invited', 'active', 'removed');--> statement-breakpoint
CREATE TYPE "public"."message_event" AS ENUM('booking', 'reminder', 'reschedule', 'ready', 'receipt');--> statement-breakpoint
CREATE TYPE "public"."message_status" AS ENUM('queued', 'sent', 'delivered', 'failed');--> statement-breakpoint
CREATE TYPE "public"."note_kind" AS ENUM('instructions', 'internal', 'condition', 'incident', 'report_card');--> statement-breakpoint
CREATE TYPE "public"."payment_kind" AS ENUM('payment', 'deposit', 'tip', 'refund', 'reversal');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('cash', 'ath_movil', 'card', 'bank_transfer', 'check', 'other');--> statement-breakpoint
CREATE TYPE "public"."pet_size" AS ENUM('small', 'medium', 'large', 'extra_large');--> statement-breakpoint
CREATE TYPE "public"."pet_status" AS ENUM('active', 'archived', 'deceased');--> statement-breakpoint
CREATE TYPE "public"."photo_kind" AS ENUM('condition', 'report_card');--> statement-breakpoint
CREATE TYPE "public"."price_line_kind" AS ENUM('service', 'surcharge', 'discount', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."service_kind" AS ENUM('main', 'add_on');--> statement-breakpoint
CREATE TYPE "public"."service_outcome" AS ENUM('complete', 'partial', 'not_performed');--> statement-breakpoint
CREATE TYPE "public"."signature_method" AS ENUM('on_device', 'paper');--> statement-breakpoint
CREATE TYPE "public"."species" AS ENUM('dog', 'cat', 'other');--> statement-breakpoint
CREATE TABLE "agreement_signatures" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"agreement_version_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"contact_id" uuid,
	"pet_id" uuid,
	"appointment_id" uuid,
	"signed_name" text NOT NULL,
	"language" "language" NOT NULL,
	"method" "signature_method" NOT NULL,
	"file_key" text,
	"signed_at" timestamp with time zone NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agreement_signatures_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "agreement_versions" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"agreement_id" uuid NOT NULL,
	"number" smallint NOT NULL,
	"text_en" text NOT NULL,
	"text_es" text NOT NULL,
	"published_by" uuid NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agreement_versions_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "agreement_versions_number_key" UNIQUE("business_id","agreement_id","number")
);
--> statement-breakpoint
CREATE TABLE "agreements" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"kind" "agreement_kind" NOT NULL,
	"name_en" text NOT NULL,
	"name_es" text NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "agreements_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "appointment_events" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"appointment_id" uuid NOT NULL,
	"from_status" "appointment_status",
	"to_status" "appointment_status" NOT NULL,
	"actor_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"exception_reason" text,
	CONSTRAINT "appointment_events_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "appointment_services" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"appointment_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"name_en" text NOT NULL,
	"name_es" text NOT NULL,
	"bath_minutes" smallint NOT NULL,
	"finish_minutes" smallint NOT NULL,
	"quoted_from_cents" integer NOT NULL,
	"quoted_to_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointment_services_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "appointment_services_once_key" UNIQUE("business_id","appointment_id","service_id"),
	CONSTRAINT "appointment_services_quote" CHECK ("appointment_services"."quoted_from_cents" >= 0 and "appointment_services"."quoted_to_cents" >= "appointment_services"."quoted_from_cents")
);
--> statement-breakpoint
CREATE TABLE "appointments" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"pet_id" uuid NOT NULL,
	"groomer_id" uuid NOT NULL,
	"bather_id" uuid,
	"status" "appointment_status" DEFAULT 'scheduled' NOT NULL,
	"service_date" date NOT NULL,
	"drop_off_from" timestamp with time zone NOT NULL,
	"drop_off_to" timestamp with time zone NOT NULL,
	"expected_pickup_at" timestamp with time zone NOT NULL,
	"capacity_units" smallint DEFAULT 1 NOT NULL,
	"quoted_from_cents" integer NOT NULL,
	"quoted_to_cents" integer NOT NULL,
	"deposit_required_cents" integer DEFAULT 0 NOT NULL,
	"group_id" uuid,
	"confirmed_at" timestamp with time zone,
	"confirmed_by" "confirmation_source",
	"outcome" "service_outcome",
	"outcome_reason" text,
	"cancellation_reason" text,
	"released_to_contact_id" uuid,
	"released_to_name" text,
	"release_authorized_by" text,
	"released_at" timestamp with time zone,
	"commission_bps" integer,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "appointments_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "appointments_times" CHECK ("appointments"."drop_off_to" >= "appointments"."drop_off_from" and "appointments"."expected_pickup_at" > "appointments"."drop_off_to"),
	CONSTRAINT "appointments_capacity_units" CHECK ("appointments"."capacity_units" in (1, 2)),
	CONSTRAINT "appointments_quote" CHECK ("appointments"."quoted_from_cents" >= 0 and "appointments"."quoted_to_cents" >= "appointments"."quoted_from_cents" and "appointments"."deposit_required_cents" >= 0),
	CONSTRAINT "appointments_outcome_reason" CHECK ("appointments"."outcome" is null or "appointments"."outcome" = 'complete' or "appointments"."outcome_reason" is not null),
	CONSTRAINT "appointments_completed_has_release" CHECK ("appointments"."status" <> 'completed' or ("appointments"."outcome" is not null and "appointments"."released_at" is not null and "appointments"."released_to_name" is not null))
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"changes" jsonb,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_log_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "businesses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"status" "business_status" DEFAULT 'active' NOT NULL,
	"language" "language" NOT NULL,
	"offers_drop_off_windows" boolean DEFAULT true NOT NULL,
	"offers_exact_times" boolean DEFAULT true NOT NULL,
	"large_dogs_count_double" boolean DEFAULT false NOT NULL,
	"commission_after_discounts" boolean DEFAULT true NOT NULL,
	"tips_go_to_groomer" boolean DEFAULT true NOT NULL,
	"requires_vaccination_record" boolean DEFAULT false NOT NULL,
	"no_show_limit" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "businesses_booking_mode" CHECK ("businesses"."offers_drop_off_windows" or "businesses"."offers_exact_times"),
	CONSTRAINT "businesses_no_show_limit" CHECK ("businesses"."no_show_limit" is null or "businesses"."no_show_limit" > 0)
);
--> statement-breakpoint
CREATE TABLE "client_changes" (
	"business_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"request" jsonb,
	"response" jsonb,
	"outcome" "change_outcome" NOT NULL,
	"flag_reason" text,
	"device_time" timestamp with time zone,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "client_changes_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"contact_id" uuid,
	"pet_id" uuid,
	"kind" "consent_kind" NOT NULL,
	"granted" boolean NOT NULL,
	"source" "consent_source" NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consents_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "customer_contacts" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"email" text,
	"channel" "contact_channel",
	"language" "language" NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"may_pick_up" boolean DEFAULT false NOT NULL,
	"is_emergency" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "customer_contacts_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "customer_contacts_channel" CHECK ("customer_contacts"."channel" is null or ("customer_contacts"."channel" = 'email' and "customer_contacts"."email" is not null) or ("customer_contacts"."channel" in ('whatsapp', 'sms') and "customer_contacts"."phone" is not null))
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"archived_at" timestamp with time zone,
	"merged_into_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "customers_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "customers_not_merged_into_self" CHECK ("customers"."merged_into_id" <> "customers"."id")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"kind" "document_kind" NOT NULL,
	"label" text,
	"file_key" text NOT NULL,
	"status" "document_status" DEFAULT 'submitted' NOT NULL,
	"expires_on" date,
	"rejection_reason" text,
	"uploaded_by" uuid NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "documents_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "drop_off_windows" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"opens_at" time NOT NULL,
	"closes_at" time NOT NULL,
	CONSTRAINT "drop_off_windows_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "drop_off_windows_order" CHECK ("drop_off_windows"."closes_at" > "drop_off_windows"."opens_at")
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"time_zone" text NOT NULL,
	"holding_places" smallint NOT NULL,
	"address" text,
	"phone" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "locations_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "locations_holding_places" CHECK ("locations"."holding_places" > 0)
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"status" "membership_status" DEFAULT 'invited' NOT NULL,
	"is_owner" boolean DEFAULT false NOT NULL,
	"is_front_desk" boolean DEFAULT false NOT NULL,
	"is_groomer" boolean DEFAULT false NOT NULL,
	"max_pets_per_day" smallint,
	"max_pets_at_once" smallint,
	"commission_bps" integer,
	"accepted_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "memberships_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "memberships_has_role" CHECK ("memberships"."is_owner" or "memberships"."is_front_desk" or "memberships"."is_groomer"),
	CONSTRAINT "memberships_limits" CHECK (("memberships"."max_pets_per_day" is null or "memberships"."max_pets_per_day" > 0) and ("memberships"."max_pets_at_once" is null or "memberships"."max_pets_at_once" > 0)),
	CONSTRAINT "memberships_commission" CHECK ("memberships"."commission_bps" is null or "memberships"."commission_bps" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE "message_log" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"contact_id" uuid,
	"appointment_id" uuid,
	"event" "message_event" NOT NULL,
	"channel" "contact_channel" NOT NULL,
	"language" "language" NOT NULL,
	"status" "message_status" DEFAULT 'queued' NOT NULL,
	"provider_message_id" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "message_log_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "message_log_once_key" UNIQUE("business_id","appointment_id","event")
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"appointment_id" uuid,
	"kind" "note_kind" NOT NULL,
	"body" text NOT NULL,
	"language" "language" NOT NULL,
	"translation" text,
	"translated_at" timestamp with time zone,
	"author_id" uuid NOT NULL,
	"written_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"appointment_id" uuid NOT NULL,
	"kind" "payment_kind" NOT NULL,
	"amount_cents" integer NOT NULL,
	"method" "payment_method" NOT NULL,
	"reference" text,
	"tip_for_id" uuid,
	"answers_id" uuid,
	"note" text,
	"recorded_by" uuid NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "payments_amount" CHECK ("payments"."amount_cents" > 0),
	CONSTRAINT "payments_tip_owner" CHECK (("payments"."kind" = 'tip') = ("payments"."tip_for_id" is not null)),
	CONSTRAINT "payments_reversal_answers" CHECK ("payments"."kind" <> 'reversal' or "payments"."answers_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "pet_alerts" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"code" "alert_code" NOT NULL,
	"detail" text,
	"detail_language" "language",
	"detail_translation" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_by" uuid,
	"removed_at" timestamp with time zone,
	CONSTRAINT "pet_alerts_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "pet_alerts_other_needs_detail" CHECK ("pet_alerts"."code" <> 'other' or "pet_alerts"."detail" is not null),
	CONSTRAINT "pet_alerts_detail_language" CHECK ("pet_alerts"."detail" is null or "pet_alerts"."detail_language" is not null)
);
--> statement-breakpoint
CREATE TABLE "pet_service_prices" (
	"business_id" uuid NOT NULL,
	"pet_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"price_cents" integer,
	"duration_minutes" smallint,
	CONSTRAINT "pet_service_prices_business_id_pet_id_service_id_pk" PRIMARY KEY("business_id","pet_id","service_id"),
	CONSTRAINT "pet_service_prices_has_value" CHECK ("pet_service_prices"."price_cents" is not null or "pet_service_prices"."duration_minutes" is not null),
	CONSTRAINT "pet_service_prices_values" CHECK (("pet_service_prices"."price_cents" is null or "pet_service_prices"."price_cents" >= 0) and ("pet_service_prices"."duration_minutes" is null or "pet_service_prices"."duration_minutes" > 0))
);
--> statement-breakpoint
CREATE TABLE "pets" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"species" "species" NOT NULL,
	"size" "pet_size" NOT NULL,
	"breed" text,
	"coat_type" text,
	"weight_grams" integer,
	"birth_date" date,
	"birth_date_is_approximate" boolean DEFAULT false NOT NULL,
	"status" "pet_status" DEFAULT 'active' NOT NULL,
	"preferences" text,
	"preferences_language" "language",
	"preferences_translation" text,
	"preferred_groomer_id" uuid,
	"usual_interval_weeks" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "pets_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "pets_household_key" UNIQUE("business_id","id","customer_id"),
	CONSTRAINT "pets_weight" CHECK ("pets"."weight_grams" is null or "pets"."weight_grams" > 0),
	CONSTRAINT "pets_interval" CHECK ("pets"."usual_interval_weeks" is null or "pets"."usual_interval_weeks" > 0),
	CONSTRAINT "pets_preferences_language" CHECK ("pets"."preferences" is null or "pets"."preferences_language" is not null)
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"appointment_id" uuid,
	"kind" "photo_kind" NOT NULL,
	"file_key" text NOT NULL,
	"taken_by" uuid NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "photos_business_id_id_pk" PRIMARY KEY("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "price_acceptance_lines" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"acceptance_id" uuid NOT NULL,
	"kind" "price_line_kind" NOT NULL,
	"service_id" uuid,
	"surcharge_id" uuid,
	"label_en" text NOT NULL,
	"label_es" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"reason" text,
	"approved_by" uuid,
	"position" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "price_acceptance_lines_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "price_acceptance_lines_sign" CHECK (("price_acceptance_lines"."kind" = 'discount' and "price_acceptance_lines"."amount_cents" < 0) or ("price_acceptance_lines"."kind" in ('service', 'surcharge') and "price_acceptance_lines"."amount_cents" >= 0) or "price_acceptance_lines"."kind" = 'adjustment'),
	CONSTRAINT "price_acceptance_lines_reason" CHECK ("price_acceptance_lines"."kind" = 'service' or "price_acceptance_lines"."reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "price_acceptances" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"appointment_id" uuid NOT NULL,
	"quoted_from_cents" integer NOT NULL,
	"quoted_to_cents" integer NOT NULL,
	"subtotal_cents" integer NOT NULL,
	"discount_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer NOT NULL,
	"accepted_by_contact_id" uuid,
	"accepted_by_name" text NOT NULL,
	"method" "acceptance_method" NOT NULL,
	"accepted_at" timestamp with time zone NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_acceptances_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "price_acceptances_total" CHECK ("price_acceptances"."subtotal_cents" >= 0 and "price_acceptances"."discount_cents" >= 0 and "price_acceptances"."total_cents" = "price_acceptances"."subtotal_cents" - "price_acceptances"."discount_cents" and "price_acceptances"."total_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "service_prices" (
	"business_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"size" "pet_size" NOT NULL,
	"price_from_cents" integer NOT NULL,
	"price_to_cents" integer NOT NULL,
	CONSTRAINT "service_prices_business_id_service_id_size_pk" PRIMARY KEY("business_id","service_id","size"),
	CONSTRAINT "service_prices_range" CHECK ("service_prices"."price_from_cents" >= 0 and "service_prices"."price_to_cents" >= "service_prices"."price_from_cents")
);
--> statement-breakpoint
CREATE TABLE "services" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"name_en" text NOT NULL,
	"name_es" text NOT NULL,
	"kind" "service_kind" NOT NULL,
	"bath_minutes" smallint DEFAULT 0 NOT NULL,
	"finish_minutes" smallint DEFAULT 0 NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "services_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "services_duration" CHECK ("services"."bath_minutes" >= 0 and "services"."finish_minutes" >= 0 and "services"."bath_minutes" + "services"."finish_minutes" > 0)
);
--> statement-breakpoint
CREATE TABLE "staff_services" (
	"business_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	CONSTRAINT "staff_services_business_id_membership_id_service_id_pk" PRIMARY KEY("business_id","membership_id","service_id")
);
--> statement-breakpoint
CREATE TABLE "staff_shifts" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"starts_at" time NOT NULL,
	"ends_at" time NOT NULL,
	CONSTRAINT "staff_shifts_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "staff_shifts_weekday" CHECK ("staff_shifts"."weekday" between 0 and 6),
	CONSTRAINT "staff_shifts_order" CHECK ("staff_shifts"."ends_at" > "staff_shifts"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "surcharges" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"name_en" text NOT NULL,
	"name_es" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "surcharges_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "surcharges_amount" CHECK ("surcharges"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "time_off" (
	"business_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"first_day" date NOT NULL,
	"last_day" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_off_business_id_id_pk" PRIMARY KEY("business_id","id"),
	CONSTRAINT "time_off_order" CHECK ("time_off"."last_day" >= "time_off"."first_day")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"language" "language" DEFAULT 'en' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agreement_signatures" ADD CONSTRAINT "agreement_signatures_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_signatures" ADD CONSTRAINT "agreement_signatures_version" FOREIGN KEY ("business_id","agreement_version_id") REFERENCES "public"."agreement_versions"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_signatures" ADD CONSTRAINT "agreement_signatures_customer" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_signatures" ADD CONSTRAINT "agreement_signatures_contact" FOREIGN KEY ("business_id","contact_id") REFERENCES "public"."customer_contacts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_signatures" ADD CONSTRAINT "agreement_signatures_pet" FOREIGN KEY ("business_id","pet_id") REFERENCES "public"."pets"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_signatures" ADD CONSTRAINT "agreement_signatures_appointment" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_signatures" ADD CONSTRAINT "agreement_signatures_recorder" FOREIGN KEY ("business_id","recorded_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_versions" ADD CONSTRAINT "agreement_versions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_versions" ADD CONSTRAINT "agreement_versions_agreement" FOREIGN KEY ("business_id","agreement_id") REFERENCES "public"."agreements"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_versions" ADD CONSTRAINT "agreement_versions_publisher" FOREIGN KEY ("business_id","published_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_appointment" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_actor" FOREIGN KEY ("business_id","actor_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_appointment" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_service" FOREIGN KEY ("business_id","service_id") REFERENCES "public"."services"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_location" FOREIGN KEY ("business_id","location_id") REFERENCES "public"."locations"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_pet_of_household" FOREIGN KEY ("business_id","pet_id","customer_id") REFERENCES "public"."pets"("business_id","id","customer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_groomer" FOREIGN KEY ("business_id","groomer_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_bather" FOREIGN KEY ("business_id","bather_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_released_to" FOREIGN KEY ("business_id","released_to_contact_id") REFERENCES "public"."customer_contacts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_creator" FOREIGN KEY ("business_id","created_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor" FOREIGN KEY ("business_id","actor_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_changes" ADD CONSTRAINT "client_changes_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_changes" ADD CONSTRAINT "client_changes_member" FOREIGN KEY ("business_id","membership_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_changes" ADD CONSTRAINT "client_changes_resolver" FOREIGN KEY ("business_id","resolved_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_customer" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_contact" FOREIGN KEY ("business_id","contact_id") REFERENCES "public"."customer_contacts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_pet" FOREIGN KEY ("business_id","pet_id") REFERENCES "public"."pets"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_recorder" FOREIGN KEY ("business_id","recorded_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_contacts" ADD CONSTRAINT "customer_contacts_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_contacts" ADD CONSTRAINT "customer_contacts_customer" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_merged_into" FOREIGN KEY ("business_id","merged_into_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_pet" FOREIGN KEY ("business_id","pet_id") REFERENCES "public"."pets"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploader" FOREIGN KEY ("business_id","uploaded_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_reviewer" FOREIGN KEY ("business_id","reviewed_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drop_off_windows" ADD CONSTRAINT "drop_off_windows_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drop_off_windows" ADD CONSTRAINT "drop_off_windows_location" FOREIGN KEY ("business_id","location_id") REFERENCES "public"."locations"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_customer" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_contact" FOREIGN KEY ("business_id","contact_id") REFERENCES "public"."customer_contacts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_appointment" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_pet" FOREIGN KEY ("business_id","pet_id") REFERENCES "public"."pets"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_appointment" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_author" FOREIGN KEY ("business_id","author_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_appointment" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_tip_for" FOREIGN KEY ("business_id","tip_for_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorder" FOREIGN KEY ("business_id","recorded_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_answers" FOREIGN KEY ("business_id","answers_id") REFERENCES "public"."payments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_alerts" ADD CONSTRAINT "pet_alerts_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_alerts" ADD CONSTRAINT "pet_alerts_pet" FOREIGN KEY ("business_id","pet_id") REFERENCES "public"."pets"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_alerts" ADD CONSTRAINT "pet_alerts_creator" FOREIGN KEY ("business_id","created_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_alerts" ADD CONSTRAINT "pet_alerts_remover" FOREIGN KEY ("business_id","removed_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_service_prices" ADD CONSTRAINT "pet_service_prices_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_service_prices" ADD CONSTRAINT "pet_service_prices_pet" FOREIGN KEY ("business_id","pet_id") REFERENCES "public"."pets"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_service_prices" ADD CONSTRAINT "pet_service_prices_service" FOREIGN KEY ("business_id","service_id") REFERENCES "public"."services"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pets" ADD CONSTRAINT "pets_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pets" ADD CONSTRAINT "pets_customer" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pets" ADD CONSTRAINT "pets_preferred_groomer" FOREIGN KEY ("business_id","preferred_groomer_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_pet" FOREIGN KEY ("business_id","pet_id") REFERENCES "public"."pets"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_appointment" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_taker" FOREIGN KEY ("business_id","taken_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptance_lines" ADD CONSTRAINT "price_acceptance_lines_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptance_lines" ADD CONSTRAINT "price_acceptance_lines_acceptance" FOREIGN KEY ("business_id","acceptance_id") REFERENCES "public"."price_acceptances"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptance_lines" ADD CONSTRAINT "price_acceptance_lines_service" FOREIGN KEY ("business_id","service_id") REFERENCES "public"."services"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptance_lines" ADD CONSTRAINT "price_acceptance_lines_surcharge" FOREIGN KEY ("business_id","surcharge_id") REFERENCES "public"."surcharges"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptance_lines" ADD CONSTRAINT "price_acceptance_lines_approver" FOREIGN KEY ("business_id","approved_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptances" ADD CONSTRAINT "price_acceptances_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptances" ADD CONSTRAINT "price_acceptances_appointment" FOREIGN KEY ("business_id","appointment_id") REFERENCES "public"."appointments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptances" ADD CONSTRAINT "price_acceptances_contact" FOREIGN KEY ("business_id","accepted_by_contact_id") REFERENCES "public"."customer_contacts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_acceptances" ADD CONSTRAINT "price_acceptances_recorder" FOREIGN KEY ("business_id","recorded_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_prices" ADD CONSTRAINT "service_prices_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_prices" ADD CONSTRAINT "service_prices_service" FOREIGN KEY ("business_id","service_id") REFERENCES "public"."services"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_member" FOREIGN KEY ("business_id","membership_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_service" FOREIGN KEY ("business_id","service_id") REFERENCES "public"."services"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_member" FOREIGN KEY ("business_id","membership_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_location" FOREIGN KEY ("business_id","location_id") REFERENCES "public"."locations"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surcharges" ADD CONSTRAINT "surcharges_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_member" FOREIGN KEY ("business_id","membership_id") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agreement_signatures_customer_idx" ON "agreement_signatures" USING btree ("business_id","customer_id");--> statement-breakpoint
CREATE INDEX "appointment_events_appointment_idx" ON "appointment_events" USING btree ("business_id","appointment_id","occurred_at");--> statement-breakpoint
CREATE INDEX "appointments_day_idx" ON "appointments" USING btree ("business_id","location_id","service_date");--> statement-breakpoint
CREATE INDEX "appointments_groomer_day_idx" ON "appointments" USING btree ("business_id","groomer_id","service_date");--> statement-breakpoint
CREATE INDEX "appointments_pet_idx" ON "appointments" USING btree ("business_id","pet_id");--> statement-breakpoint
CREATE INDEX "appointments_customer_idx" ON "appointments" USING btree ("business_id","customer_id");--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("business_id","entity","entity_id");--> statement-breakpoint
CREATE INDEX "audit_log_time_idx" ON "audit_log" USING btree ("business_id","occurred_at");--> statement-breakpoint
CREATE INDEX "client_changes_flagged_idx" ON "client_changes" USING btree ("business_id","received_at") WHERE "client_changes"."outcome" = 'flagged';--> statement-breakpoint
CREATE INDEX "consents_latest_idx" ON "consents" USING btree ("business_id","customer_id","kind","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_contacts_primary_key" ON "customer_contacts" USING btree ("business_id","customer_id") WHERE "customer_contacts"."is_primary" and "customer_contacts"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "customer_contacts_customer_idx" ON "customer_contacts" USING btree ("business_id","customer_id");--> statement-breakpoint
CREATE INDEX "customer_contacts_phone_idx" ON "customer_contacts" USING btree ("business_id","phone");--> statement-breakpoint
CREATE INDEX "customer_contacts_email_idx" ON "customer_contacts" USING btree ("business_id",lower("email"));--> statement-breakpoint
CREATE INDEX "documents_pet_idx" ON "documents" USING btree ("business_id","pet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_email_key" ON "memberships" USING btree ("business_id",lower("email")) WHERE "memberships"."status" <> 'removed';--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_user_key" ON "memberships" USING btree ("business_id","user_id") WHERE "memberships"."user_id" is not null and "memberships"."status" <> 'removed';--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "message_log_failed_idx" ON "message_log" USING btree ("business_id","created_at") WHERE "message_log"."status" = 'failed';--> statement-breakpoint
CREATE INDEX "notes_pet_idx" ON "notes" USING btree ("business_id","pet_id","written_at");--> statement-breakpoint
CREATE INDEX "notes_appointment_idx" ON "notes" USING btree ("business_id","appointment_id");--> statement-breakpoint
CREATE INDEX "payments_appointment_idx" ON "payments" USING btree ("business_id","appointment_id");--> statement-breakpoint
CREATE INDEX "payments_received_idx" ON "payments" USING btree ("business_id","received_at");--> statement-breakpoint
CREATE INDEX "pet_alerts_pet_idx" ON "pet_alerts" USING btree ("business_id","pet_id");--> statement-breakpoint
CREATE INDEX "pets_customer_idx" ON "pets" USING btree ("business_id","customer_id");--> statement-breakpoint
CREATE INDEX "photos_pet_idx" ON "photos" USING btree ("business_id","pet_id","taken_at");--> statement-breakpoint
CREATE INDEX "photos_appointment_idx" ON "photos" USING btree ("business_id","appointment_id");--> statement-breakpoint
CREATE INDEX "price_acceptance_lines_acceptance_idx" ON "price_acceptance_lines" USING btree ("business_id","acceptance_id");--> statement-breakpoint
CREATE INDEX "price_acceptances_appointment_idx" ON "price_acceptances" USING btree ("business_id","appointment_id","accepted_at");--> statement-breakpoint
CREATE INDEX "staff_shifts_member_idx" ON "staff_shifts" USING btree ("business_id","membership_id");--> statement-breakpoint
CREATE INDEX "time_off_member_idx" ON "time_off" USING btree ("business_id","membership_id","first_day");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_key" ON "users" USING btree (lower("email"));