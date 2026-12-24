-- Status corrections, approved on 2026-12-24.
--
-- What changes:
-- 1. Authorized staff can undo an accidental check-in, and can return a ready
--    pet to grooming. Each correction is a new history entry with a reason.
--    Nothing is erased. Completed, cancelled and no-show stay final.
-- 2. The database now holds the full list of allowed status steps. Before,
--    it held only the floor and left the list to the API.
-- 3. A status cannot change without a history entry written in the same
--    transaction, and a history entry cannot name anyone but the signed-in
--    employee.
-- 4. A message belongs to the status change it announces, so a pet made
--    ready a second time can be announced again, once. A ready message that
--    was queued and never sent can be cancelled.
--
-- The tables and checks below come from src/server/db/schema.ts. The rules
-- after them are written by hand.

ALTER TYPE "public"."message_event" ADD VALUE 'ready_withdrawn';--> statement-breakpoint
ALTER TYPE "public"."message_status" ADD VALUE 'cancelled';--> statement-breakpoint
ALTER TABLE "message_log" DROP CONSTRAINT "message_log_once_key";--> statement-breakpoint
ALTER TABLE "appointment_events" ADD COLUMN "correction_reason" text;--> statement-breakpoint
ALTER TABLE "message_log" ADD COLUMN "appointment_event_id" uuid;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_event" FOREIGN KEY ("business_id","appointment_event_id") REFERENCES "public"."appointment_events"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "message_log_once_per_status_change_key" ON "message_log" USING btree ("business_id","appointment_event_id") WHERE "message_log"."appointment_event_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "message_log_once_key" ON "message_log" USING btree ("business_id","appointment_id","event") WHERE "message_log"."appointment_event_id" is null;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_correction" CHECK (coalesce(("appointment_events"."from_status" = 'checked_in' and "appointment_events"."to_status" = 'scheduled') or ("appointment_events"."from_status" = 'ready' and "appointment_events"."to_status" = 'in_progress'), false) = ("appointment_events"."correction_reason" is not null));--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_correction_reason" CHECK ("appointment_events"."correction_reason" is null or btrim("appointment_events"."correction_reason") <> '');--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_ready_names_its_event" CHECK ("message_log"."event" <> 'ready' or "message_log"."appointment_event_id" is not null);
--> statement-breakpoint

-- ── Allowed status steps ───────────────────────────────────────────────────
-- Forward:     scheduled → checked_in → in_progress → ready → completed
--              checked_in → ready (a service that could not start)
--              scheduled → cancelled, scheduled → no_show
-- Corrections: checked_in → scheduled, only while no price has been accepted
--              ready → in_progress
-- Everything else is refused, whoever asks.
CREATE OR REPLACE FUNCTION guard_appointment_status() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF OLD.status IN ('completed', 'cancelled', 'no_show') THEN
    RAISE EXCEPTION 'appointment % is % and cannot change status', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'checked_in' AND NEW.status = 'scheduled' THEN
    IF EXISTS (
      SELECT 1 FROM price_acceptances p
      WHERE p.business_id = OLD.business_id AND p.appointment_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'appointment % has an accepted price, so its check-in cannot be undone', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('checked_in', 'in_progress', 'ready')
     AND NEW.status IN ('scheduled', 'cancelled', 'no_show') THEN
    RAISE EXCEPTION 'appointment % is checked in and can only end completed', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (
       (OLD.status = 'scheduled'   AND NEW.status IN ('checked_in', 'cancelled', 'no_show'))
    OR (OLD.status = 'checked_in'  AND NEW.status IN ('in_progress', 'ready'))
    OR (OLD.status = 'in_progress' AND NEW.status = 'ready')
    OR (OLD.status = 'ready'       AND NEW.status IN ('completed', 'in_progress'))
  ) THEN
    RAISE EXCEPTION 'appointment % cannot move from % to %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint

-- ── No status change without its history entry ─────────────────────────────
-- Checked when the transaction commits, so the API can update the
-- appointment and write the entry in either order.
CREATE FUNCTION require_status_event() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM appointment_events e
    WHERE e.business_id = NEW.business_id
      AND e.appointment_id = NEW.id
      AND e.from_status = OLD.status
      AND e.to_status = NEW.status
      AND e.recorded_at = transaction_timestamp()
  ) THEN
    RAISE EXCEPTION 'appointment % moved from % to % without a history entry', NEW.id, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER require_status_event
  AFTER UPDATE OF status ON appointments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION require_status_event();
--> statement-breakpoint

-- ── History names the signed-in employee ───────────────────────────────────
-- The employee a history row names must be an active member of the salon
-- and the person signed in for this transaction. The column that holds the
-- employee is passed as the trigger's argument.
CREATE FUNCTION require_signed_in_employee() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  named uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.business_id = NEW.business_id
      AND m.id = named
      AND m.status = 'active'
      AND m.user_id = current_user_id()
  ) THEN
    RAISE EXCEPTION '% must name the signed-in employee', TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER require_signed_in_employee AFTER INSERT ON appointment_events
  FOR EACH ROW EXECUTE FUNCTION require_signed_in_employee('actor_id');
--> statement-breakpoint
CREATE TRIGGER require_signed_in_employee AFTER INSERT ON price_acceptances
  FOR EACH ROW EXECUTE FUNCTION require_signed_in_employee('recorded_by');
--> statement-breakpoint
CREATE TRIGGER require_signed_in_employee AFTER INSERT ON payments
  FOR EACH ROW EXECUTE FUNCTION require_signed_in_employee('recorded_by');
--> statement-breakpoint
CREATE TRIGGER require_signed_in_employee AFTER INSERT ON agreement_signatures
  FOR EACH ROW EXECUTE FUNCTION require_signed_in_employee('recorded_by');
--> statement-breakpoint
CREATE TRIGGER require_signed_in_employee AFTER INSERT ON consents
  FOR EACH ROW EXECUTE FUNCTION require_signed_in_employee('recorded_by');
--> statement-breakpoint
CREATE TRIGGER require_signed_in_employee AFTER INSERT ON notes
  FOR EACH ROW EXECUTE FUNCTION require_signed_in_employee('author_id');
--> statement-breakpoint
CREATE TRIGGER require_signed_in_employee AFTER INSERT ON photos
  FOR EACH ROW EXECUTE FUNCTION require_signed_in_employee('taken_by');
--> statement-breakpoint

-- ── Who may correct a status ───────────────────────────────────────────────
-- A correction is written by an Owner or Front desk. A Groomer cannot.
CREATE FUNCTION require_correction_role() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.business_id = NEW.business_id
      AND m.id = NEW.actor_id
      AND (m.is_owner OR m.is_front_desk)
  ) THEN
    RAISE EXCEPTION 'only an owner or front desk can correct a status'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER require_correction_role AFTER INSERT ON appointment_events
  FOR EACH ROW WHEN (NEW.correction_reason IS NOT NULL)
  EXECUTE FUNCTION require_correction_role();
