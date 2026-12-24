-- Security foundation for multi-tenant data.
--
-- The running API connects with a login role that is a member of app_api.
-- app_api owns no tables and cannot bypass row-level security, so every
-- policy applies to every query the API makes. Migrations run as the owner.
-- Each later migration grants app_api only the rights a table needs:
-- append-only history tables get SELECT and INSERT, never UPDATE or DELETE.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_api') THEN
    CREATE ROLE app_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_api;
--> statement-breakpoint
-- The business the current transaction is scoped to, or NULL when none is set.
-- Policies compare business_id to this, so an unscoped query matches no rows.
CREATE FUNCTION current_business_id() RETURNS uuid
  LANGUAGE sql
  STABLE
  RETURN nullif(current_setting('app.business_id', true), '')::uuid;
