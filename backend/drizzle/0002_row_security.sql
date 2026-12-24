-- Row-level security, permissions and the rules the database itself enforces.
-- The tables come from 0001_core_schema.sql.

-- The signed-in person, set by the API for one transaction like the business.
CREATE FUNCTION current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.user_id', true), '')::uuid;
--> statement-breakpoint

-- ── Salon isolation ────────────────────────────────────────────────────────
-- Every salon table gets the same policy: a row is visible and writable only
-- when its business_id is the business of the current transaction. FORCE
-- applies the policy to the table owner as well.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'locations', 'drop_off_windows', 'memberships', 'staff_shifts', 'time_off',
    'services', 'service_prices', 'staff_services', 'surcharges',
    'agreements', 'agreement_versions',
    'customers', 'customer_contacts', 'pets', 'pet_alerts', 'pet_service_prices',
    'documents', 'consents',
    'appointments', 'appointment_services',
    'appointment_events', 'price_acceptances', 'price_acceptance_lines',
    'agreement_signatures', 'notes', 'photos',
    'payments',
    'client_changes', 'message_log', 'audit_log'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY business_isolation ON %I
         USING (business_id = current_business_id())
         WITH CHECK (business_id = current_business_id())', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- A salon row is the business itself.
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY business_isolation ON businesses
  USING (id = current_business_id())
  WITH CHECK (id = current_business_id());
--> statement-breakpoint

-- Before a salon is chosen, a signed-in person can read their own
-- memberships and the salons they are an active member of. Nothing else.
CREATE POLICY own_memberships ON memberships FOR SELECT
  USING (user_id = current_user_id());
--> statement-breakpoint
CREATE POLICY member_salons ON businesses FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.business_id = businesses.id
      AND m.user_id = current_user_id()
      AND m.status = 'active'
  ));
--> statement-breakpoint

-- A person reads and edits only their own user row. Coworkers' names and
-- emails are read from memberships, which belong to the salon.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE users FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY own_user ON users
  USING (id = current_user_id())
  WITH CHECK (id = current_user_id());
--> statement-breakpoint

-- ── Permissions of the API role ────────────────────────────────────────────
-- Records that are edited and archived, never deleted.
GRANT SELECT, INSERT, UPDATE ON
  users, businesses, locations, memberships,
  services, surcharges, agreements,
  customers, customer_contacts, pets, documents,
  appointments, client_changes, message_log
TO app_api;
--> statement-breakpoint

-- Settings made of small rows that are replaced when they change.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  drop_off_windows, staff_shifts, time_off, service_prices, staff_services,
  pet_service_prices, appointment_services
TO app_api;
--> statement-breakpoint

-- History. Rows are added and never changed or removed.
GRANT SELECT, INSERT ON
  agreement_versions, consents,
  appointment_events, price_acceptances, price_acceptance_lines,
  agreement_signatures, photos, payments, audit_log,
  notes, pet_alerts
TO app_api;
--> statement-breakpoint

-- Two history tables have fields that are filled in later, and only those.
GRANT UPDATE (translation, translated_at) ON notes TO app_api;
--> statement-breakpoint
GRANT UPDATE (detail_translation, removed_by, removed_at) ON pet_alerts TO app_api;
--> statement-breakpoint

-- ── Versions ───────────────────────────────────────────────────────────────
-- Every update raises the version by one and stamps the time. An edit that
-- names an old version matches no row, so it cannot overwrite a newer one.
CREATE FUNCTION touch_row() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'businesses', 'locations', 'memberships',
    'services', 'surcharges', 'agreements',
    'customers', 'customer_contacts', 'pets', 'documents', 'appointments'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER touch_row BEFORE UPDATE ON %I
         FOR EACH ROW EXECUTE FUNCTION touch_row()', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- ── Appointment rules that must never break ────────────────────────────────
-- A pet cannot have two live appointments that overlap.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE appointments ADD CONSTRAINT appointments_pet_no_overlap
  EXCLUDE USING gist (
    business_id WITH =,
    pet_id WITH =,
    tstzrange(drop_off_from, expected_pickup_at) WITH &&
  ) WHERE (status NOT IN ('cancelled', 'no_show'));
--> statement-breakpoint

-- Completed, cancelled and no-show are final. Once a pet is checked in, the
-- appointment can only move forward to completed. The full list of allowed
-- steps is enforced by the API; this is the floor under it.
CREATE FUNCTION guard_appointment_status() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF OLD.status IN ('completed', 'cancelled', 'no_show') THEN
    RAISE EXCEPTION 'appointment % is % and cannot change status', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('checked_in', 'in_progress', 'ready')
     AND NEW.status IN ('scheduled', 'cancelled', 'no_show') THEN
    RAISE EXCEPTION 'appointment % is checked in and can only end completed', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_appointment_status BEFORE UPDATE OF status ON appointments
  FOR EACH ROW EXECUTE FUNCTION guard_appointment_status();
