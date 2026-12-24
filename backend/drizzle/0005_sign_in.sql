CREATE INDEX "memberships_invited_email_idx" ON "memberships" USING btree (lower("email")) WHERE "memberships"."user_id" is null and "memberships"."status" = 'invited';
--> statement-breakpoint

-- Sign-in. The tables below belong to the sign-in library (Better Auth) and
-- keep its column names. They live in their own schema, reached only through
-- app_auth. The schema is not named `auth` because Neon's own extensions use
-- that name. The API's ordinary role, app_api, has no rights here, so a query
-- in a salon route can never read a session or a code.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_auth') THEN
    CREATE ROLE app_auth NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
CREATE SCHEMA sign_in;
--> statement-breakpoint
CREATE TABLE sign_in."user" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL,
  "image" text,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE sign_in."session" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  "expiresAt" timestamptz NOT NULL,
  "token" text NOT NULL UNIQUE,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "userId" uuid NOT NULL REFERENCES sign_in."user" ("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE sign_in."account" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" uuid NOT NULL REFERENCES sign_in."user" ("id") ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE TABLE sign_in."verification" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON sign_in."session" ("userId");
--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON sign_in."account" ("userId");
--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON sign_in."verification" ("identifier");
--> statement-breakpoint

-- Counts requests so that codes cannot be requested or guessed without limit.
-- `key` is a kind and a SHA-256 hash, such as `code:email:<hash>`; no email or
-- address is stored in the clear. One row holds one window of one hour.
CREATE TABLE sign_in.throttle (
  key text PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  count integer NOT NULL,
  -- The language the last code for this email was requested in.
  language text CHECK (language IN ('en', 'es'))
);
--> statement-breakpoint
CREATE INDEX throttle_window_idx ON sign_in.throttle (window_started_at);
--> statement-breakpoint
GRANT USAGE ON SCHEMA sign_in TO app_auth;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA sign_in TO app_auth;
--> statement-breakpoint

-- ── A person outside a salon ───────────────────────────────────────────────
-- The policies that let a signed-in person see their own memberships and
-- salons apply only while no salon is chosen. Inside a salon's scope a query
-- sees that salon and nothing else, whoever is asking.
ALTER POLICY own_memberships ON memberships
  USING (current_business_id() IS NULL AND user_id = current_user_id());
--> statement-breakpoint
ALTER POLICY member_salons ON businesses
  USING (current_business_id() IS NULL AND EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.business_id = businesses.id
      AND m.user_id = current_user_id()
      AND m.status = 'active'
  ));
--> statement-breakpoint

-- ── Invitations ────────────────────────────────────────────────────────────
-- A signed-in person can see and accept an invitation addressed to their own
-- email. Their email in `users` is written once, from a sign-in that proved
-- they own it, and the API role cannot change it afterwards.
CREATE POLICY own_invitations ON memberships FOR SELECT
  USING (
    current_business_id() IS NULL
    AND user_id IS NULL AND status = 'invited'
    AND lower(email) = (SELECT lower(u.email) FROM users u WHERE u.id = current_user_id())
  );
--> statement-breakpoint
CREATE POLICY accept_invitation ON memberships FOR UPDATE
  USING (
    current_business_id() IS NULL
    AND user_id IS NULL AND status = 'invited'
    AND lower(email) = (SELECT lower(u.email) FROM users u WHERE u.id = current_user_id())
  )
  WITH CHECK (user_id = current_user_id() AND status = 'active');
--> statement-breakpoint
-- A person can find the record of a salon they created themselves by its key,
-- so one key never creates two salons. No other change is visible out here.
CREATE POLICY own_salon_creation ON client_changes FOR SELECT
  USING (current_business_id() IS NULL AND operation = 'createBusiness' AND EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.business_id = client_changes.business_id
      AND m.id = client_changes.membership_id
      AND m.user_id = current_user_id()
  ));
--> statement-breakpoint
-- Accepting changes who the invitation belongs to and nothing else. For a
-- signed-in person acting outside a salon's own scope, every other field of a
-- membership is frozen.
CREATE FUNCTION guard_invitation_accept() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  open_fields text[] := ARRAY['user_id', 'status', 'accepted_at', 'version', 'updated_at'];
BEGIN
  IF (to_jsonb(NEW) - open_fields) IS DISTINCT FROM (to_jsonb(OLD) - open_fields) THEN
    RAISE EXCEPTION 'a membership can only be edited inside its salon'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_invitation_accept BEFORE UPDATE ON memberships
  FOR EACH ROW
  WHEN (
    current_user_id() IS NOT NULL
    AND (current_business_id() IS DISTINCT FROM NEW.business_id
      OR current_business_id() IS DISTINCT FROM OLD.business_id)
  )
  EXECUTE FUNCTION guard_invitation_accept();
--> statement-breakpoint
REVOKE UPDATE ON users FROM app_api;
--> statement-breakpoint
GRANT UPDATE (name, language) ON users TO app_api;
