-- Three contract decisions, approved on 2026-12-24.
--
-- What changes:
-- 1. A location has opening hours for each day of the week. A weekday with
--    no row is a day the location is closed.
-- 2. A reschedule message belongs to the move it announces. An appointment
--    moved twice sends two messages, one per move, and never two for the
--    same move. Before, only the first move was announced.
-- 3. A staff member with appointments still open, today or later, cannot be
--    removed until those appointments have another groomer or bather.
--
-- The tables and checks below come from src/server/db/schema.ts. The rules
-- after them are written by hand.

CREATE TABLE "location_hours" (
	"business_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"opens_at" time NOT NULL,
	"closes_at" time NOT NULL,
	CONSTRAINT "location_hours_business_id_location_id_weekday_pk" PRIMARY KEY("business_id","location_id","weekday"),
	CONSTRAINT "location_hours_weekday" CHECK ("location_hours"."weekday" between 0 and 6),
	CONSTRAINT "location_hours_order" CHECK ("location_hours"."closes_at" > "location_hours"."opens_at")
);
--> statement-breakpoint
DROP INDEX "message_log_once_key";--> statement-breakpoint
ALTER TABLE "message_log" ADD COLUMN "client_change_id" uuid;--> statement-breakpoint
ALTER TABLE "location_hours" ADD CONSTRAINT "location_hours_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_hours" ADD CONSTRAINT "location_hours_location" FOREIGN KEY ("business_id","location_id") REFERENCES "public"."locations"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_change" FOREIGN KEY ("business_id","client_change_id") REFERENCES "public"."client_changes"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "message_log_once_per_move_key" ON "message_log" USING btree ("business_id","client_change_id") WHERE "message_log"."client_change_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "message_log_once_key" ON "message_log" USING btree ("business_id","appointment_id","event") WHERE "message_log"."appointment_event_id" is null and "message_log"."client_change_id" is null;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_reschedule_names_its_change" CHECK (("message_log"."event" = 'reschedule') = ("message_log"."client_change_id" is not null));
--> statement-breakpoint

-- ── Opening hours follow the rules of every salon table ────────────────────
ALTER TABLE location_hours ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE location_hours FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY business_isolation ON location_hours
  USING (business_id = current_business_id())
  WITH CHECK (business_id = current_business_id());
--> statement-breakpoint
-- Small settings rows, replaced when the hours change.
GRANT SELECT, INSERT, UPDATE, DELETE ON location_hours TO app_api;
--> statement-breakpoint

-- ── Staff with open appointments cannot be removed ─────────────────────────
-- Open means scheduled, checked in, in progress or ready, on a day that is
-- today or later at the appointment's location. The owner reassigns those
-- first. The API holds the staff member's row while it books, so a booking
-- and a removal cannot pass each other.
CREATE FUNCTION guard_member_removal() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  open_count integer;
BEGIN
  SELECT count(*) INTO open_count
  FROM appointments a
  JOIN locations l ON l.business_id = a.business_id AND l.id = a.location_id
  WHERE a.business_id = NEW.business_id
    AND (a.groomer_id = NEW.id OR a.bather_id = NEW.id)
    AND a.status IN ('scheduled', 'checked_in', 'in_progress', 'ready')
    AND a.service_date >= (now() AT TIME ZONE l.time_zone)::date;
  IF open_count > 0 THEN
    RAISE EXCEPTION 'member % has % open appointments and cannot be removed', NEW.id, open_count
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_member_removal BEFORE UPDATE OF status ON memberships
  FOR EACH ROW WHEN (NEW.status = 'removed' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION guard_member_removal();
