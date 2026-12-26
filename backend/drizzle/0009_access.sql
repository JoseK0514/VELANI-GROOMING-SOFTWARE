-- Passwords, recovery, trusted devices, staff PINs, leaving and closing.
-- See docs/decisions/0017-access.md and 0018-leaving.md.
--
-- Additive: empty columns, two tables and a few functions. The sign-in tables
-- are written by hand, as in 0005; only `businesses` comes from schema.ts.

-- When an owner closed the salon. It can be opened again for 30 days.
ALTER TABLE "businesses" ADD COLUMN "closed_at" timestamp with time zone;
--> statement-breakpoint

-- ── A salon's shared devices and its staff's PINs ──────────────────────────
-- They are ways in, so they live beside the sessions, out of reach of the
-- role that serves salon data. Both hold hashes and never what was typed.
CREATE TABLE sign_in.shared_device (
  business_id uuid NOT NULL,
  id uuid NOT NULL,
  name text NOT NULL,
  device_kind text NOT NULL,
  device_name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  -- The owner's name when the device was set up.
  authorized_by text NOT NULL,
  authorized_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  PRIMARY KEY (business_id, id)
);
--> statement-breakpoint
CREATE TABLE sign_in.staff_pin (
  business_id uuid NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES sign_in."user" ("id") ON DELETE CASCADE,
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, member_id)
);
--> statement-breakpoint
CREATE INDEX staff_pin_user_idx ON sign_in.staff_pin (user_id);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON sign_in.shared_device, sign_in.staff_pin TO app_auth;
--> statement-breakpoint

-- ── What a session knows about itself ──────────────────────────────────────
ALTER TABLE sign_in."session"
  -- The person chose to stay signed in, until this moment at the latest.
  ADD COLUMN "trustedUntil" timestamptz,
  -- When the person last proved it is them. Signing in counts.
  ADD COLUMN "confirmedAt" timestamptz,
  ADD COLUMN "deviceKind" text,
  ADD COLUMN "deviceName" text,
  -- Both set on a staff session, which a PIN opened on a shared device.
  -- Removing the device ends its sessions with it.
  ADD COLUMN "businessId" uuid,
  ADD COLUMN "sharedDeviceId" uuid,
  ADD CONSTRAINT session_staff CHECK (("businessId" IS NULL) = ("sharedDeviceId" IS NULL)),
  ADD CONSTRAINT session_shared_device FOREIGN KEY ("businessId", "sharedDeviceId")
    REFERENCES sign_in.shared_device (business_id, id) ON DELETE CASCADE;
--> statement-breakpoint
CREATE INDEX session_shared_device_idx ON sign_in."session" ("businessId", "sharedDeviceId");
--> statement-breakpoint
-- People who are signed in today stay signed in for 30 more days.
UPDATE sign_in."session" SET "trustedUntil" = now() + interval '30 days' WHERE "expiresAt" > now();
--> statement-breakpoint
-- `account` holds one row for each way in besides the emailed code: the
-- password under `credential` and the emergency code under `recovery`.
CREATE UNIQUE INDEX account_one_of_each ON sign_in."account" ("userId", "providerId");
--> statement-breakpoint

-- Whether the session a change came with is still open, for a change to the
-- salon's own tables, whose role cannot see sessions. It is asked last, and
-- the session cannot end before the change is written: either the change came
-- first, or it is refused.
CREATE FUNCTION keep_session(session uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM sign_in."session" s
    WHERE s.id = keep_session.session AND s."userId" = current_user_id() AND s."expiresAt" > now() FOR KEY SHARE;
  RETURN FOUND;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION keep_session(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION keep_session(uuid) TO app_api;
--> statement-breakpoint

-- ── Invitations of a salon that closed ─────────────────────────────────────
-- They wait unseen while it is closed. Nor is a person asked to join a salon
-- they already work in, which can happen when they change their email.
CREATE OR REPLACE FUNCTION my_invitations() RETURNS TABLE (
  business_id uuid,
  business_name text,
  member_id uuid,
  is_owner boolean,
  is_front_desk boolean,
  is_groomer boolean,
  invited_by_name text,
  invited_by_email text,
  invited_at timestamptz
)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT m.business_id, b.name, m.id, m.is_owner, m.is_front_desk, m.is_groomer,
         sender.name, sender_user.email, m.created_at
  FROM users me
  JOIN memberships m ON lower(m.email) = lower(me.email)
  JOIN businesses b ON b.id = m.business_id
  JOIN memberships sender ON sender.business_id = m.business_id AND sender.id = m.invited_by
  JOIN users sender_user ON sender_user.id = sender.user_id
  WHERE me.id = current_user_id()
    AND m.user_id IS NULL
    AND m.status = 'invited'
    AND b.closed_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM memberships already
      WHERE already.business_id = m.business_id AND already.user_id = me.id AND already.status = 'active'
    )
  ORDER BY m.created_at, m.id
$$;
--> statement-breakpoint

-- ── Leaving never waits for appointments ───────────────────────────────────
-- An owner who removes someone still gives their appointments to another
-- person first. A person who leaves by themself does not: release_member()
-- below names them in `app.leaving`, and the salon is asked to choose again.
CREATE OR REPLACE FUNCTION guard_member_removal() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  open_count integer;
BEGIN
  IF current_setting('app.leaving', true) = NEW.id::text THEN
    RETURN NEW;
  END IF;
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

-- ── What the sign-in role may do to a person outside its own schema ────────
-- Changing an email, leaving and deleting touch the sign-in tables and the
-- salon tables together, and must happen whole or not at all. No login role
-- reaches both. These functions run with their owner's rights, do one thing
-- each, and can be called by app_auth alone.

-- Moves the account to an email the caller has proved. `taken` when someone
-- else has it. Where a salon already invited the new address, the person
-- keeps the old one on that salon's record, and nothing is lost.
CREATE FUNCTION sign_in.move_email(person uuid, new_email text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users WHERE id = person FOR UPDATE;
  IF EXISTS (SELECT 1 FROM sign_in."user" u WHERE u.email = lower(new_email) AND u.id <> person)
     OR EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = lower(new_email) AND u.id <> person) THEN
    RETURN 'taken';
  END IF;
  UPDATE sign_in."user" SET email = lower(new_email), "emailVerified" = true, "updatedAt" = now() WHERE id = person;
  UPDATE users SET email = lower(new_email) WHERE id = person;
  UPDATE memberships m SET email = lower(new_email)
    WHERE m.user_id = person AND m.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM memberships other
        WHERE other.business_id = m.business_id AND other.id <> m.id
          AND other.status <> 'removed' AND lower(other.email) = lower(new_email)
      );
  RETURN 'moved';
END $$;
--> statement-breakpoint

-- Takes one person out of one salon: `left`, `only_owner` when an open salon
-- would have no owner, or `not_found`. The lock on the salon is the one that
-- every change to its owners takes, so two owners cannot both be the one
-- who leaves the other in charge.
CREATE FUNCTION sign_in.release_member(person uuid, salon uuid) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  leaving memberships%ROWTYPE;
  closed boolean;
BEGIN
  SELECT closed_at IS NOT NULL INTO closed FROM businesses WHERE id = salon FOR NO KEY UPDATE;
  SELECT * INTO leaving FROM memberships
    WHERE business_id = salon AND user_id = person AND status = 'active' FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN CASE WHEN EXISTS (SELECT 1 FROM memberships WHERE business_id = salon AND user_id = person)
      THEN 'left' ELSE 'not_found' END;
  END IF;
  IF leaving.is_owner AND NOT closed AND NOT EXISTS (
    SELECT 1 FROM memberships
    WHERE business_id = salon AND is_owner AND status = 'active' AND id <> leaving.id
  ) THEN
    RETURN 'only_owner';
  END IF;
  PERFORM set_config('app.leaving', leaving.id::text, true);
  UPDATE memberships SET status = 'removed', removed_at = now() WHERE business_id = salon AND id = leaving.id;
  PERFORM set_config('app.leaving', '', true);
  INSERT INTO audit_log (business_id, actor_id, action, entity, entity_id, changes)
    VALUES (salon, leaving.id, 'left', 'member', leaving.id, '{"status":{"from":"active","to":"removed"}}');
  DELETE FROM sign_in.staff_pin WHERE business_id = salon AND member_id = leaving.id;
  DELETE FROM sign_in."session" WHERE "userId" = person AND "businessId" = salon;
  RETURN 'left';
END $$;
--> statement-breakpoint

-- Deletes a person: `gone`, or `only_owner` with nothing changed. What they
-- did in a salon stays the salon's record, under the name the salon wrote.
CREATE FUNCTION sign_in.erase_account(person uuid) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  salon uuid;
  address text;
BEGIN
  -- Nobody can join or open a salon as this person while this runs.
  PERFORM 1 FROM users WHERE id = person FOR UPDATE;
  SELECT email INTO address FROM sign_in."user" WHERE id = person;
  -- In order, so that two people who share salons never wait for each other.
  FOR salon IN SELECT business_id FROM memberships WHERE user_id = person AND status = 'active' ORDER BY business_id LOOP
    IF sign_in.release_member(person, salon) = 'only_owner' THEN
      -- Undoes the salons already left in this call.
      RAISE EXCEPTION USING ERRCODE = 'OWNER';
    END IF;
  END LOOP;
  -- The stored answers of team changes repeat the email they were asked with.
  UPDATE client_changes c
    SET request = CASE WHEN c.request #> '{body,email}' IS NULL THEN c.request
                       ELSE jsonb_set(c.request, '{body,email}', '"deleted@pombop.invalid"') END,
        response = jsonb_set(c.response, '{email}', '"deleted@pombop.invalid"')
    FROM memberships m
    WHERE m.user_id = person AND c.business_id = m.business_id
      AND c.response ->> 'id' = m.id::text AND c.response ? 'email';
  -- Invitations they sent stay open, from an owner who is still there.
  UPDATE memberships i
    SET invited_by = (
      SELECT o.id FROM memberships o
      WHERE o.business_id = i.business_id AND o.is_owner AND o.status = 'active' ORDER BY o.created_at, o.id LIMIT 1
    )
    WHERE i.status = 'invited'
      AND EXISTS (SELECT 1 FROM memberships s WHERE s.business_id = i.business_id AND s.id = i.invited_by AND s.user_id = person)
      AND EXISTS (SELECT 1 FROM memberships o WHERE o.business_id = i.business_id AND o.is_owner AND o.status = 'active');
  UPDATE memberships SET user_id = NULL, email = 'deleted-' || id || '@pombop.invalid' WHERE user_id = person;
  DELETE FROM users WHERE id = person;
  DELETE FROM sign_in.verification
    WHERE identifier LIKE '%-otp-' || person || ':%'
       OR identifier IN ('sign-in-otp-' || address, 'email-verification-otp-' || address, 'forget-password-otp-' || address);
  -- Takes the sessions, the password, the emergency code and the PINs with it.
  DELETE FROM sign_in."user" WHERE id = person;
  RETURN 'gone';
EXCEPTION WHEN SQLSTATE 'OWNER' THEN
  RETURN 'only_owner';
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION sign_in.move_email(uuid, text), sign_in.release_member(uuid, uuid), sign_in.erase_account(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION sign_in.move_email(uuid, text), sign_in.release_member(uuid, uuid), sign_in.erase_account(uuid) TO app_auth;
--> statement-breakpoint

-- ── Erasing a closed salon ─────────────────────────────────────────────────
-- Every salon whose 30 days are over.
CREATE FUNCTION salons_to_erase() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM businesses WHERE closed_at <= now() - interval '30 days' ORDER BY closed_at
$$;
--> statement-breakpoint

-- Removes every row of one salon. It checks for itself that the salon has
-- been closed for 30 days and does nothing to any other, whoever calls it.
-- Children come before what they point at. A test compares this list with the
-- tables that carry a business_id.
CREATE FUNCTION erase_salon(salon uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  t text;
BEGIN
  PERFORM 1 FROM businesses WHERE id = salon AND closed_at <= now() - interval '30 days' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  FOREACH t IN ARRAY ARRAY[
    'audit_log', 'message_log', 'client_changes', 'payments', 'photos', 'notes',
    'agreement_signatures', 'price_acceptance_lines', 'price_acceptances',
    'appointment_events', 'appointment_services', 'appointments',
    'consents', 'documents', 'pet_service_prices', 'pet_alerts', 'pets',
    'customer_contacts', 'customers', 'agreement_versions', 'agreements',
    'surcharges', 'staff_services', 'service_prices', 'services',
    'time_off', 'staff_shifts', 'location_hours', 'drop_off_windows',
    'memberships', 'locations'
  ] LOOP
    EXECUTE format('DELETE FROM public.%I WHERE business_id = $1', t) USING salon;
  END LOOP;
  DELETE FROM sign_in.staff_pin WHERE business_id = salon;
  -- Takes its staff sessions with it.
  DELETE FROM sign_in.shared_device WHERE business_id = salon;
  DELETE FROM businesses WHERE id = salon;
  RETURN true;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION salons_to_erase(), erase_salon(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION salons_to_erase(), erase_salon(uuid) TO app_api;
