ALTER TABLE "memberships" ADD COLUMN "invited_by" uuid;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_invited_by" FOREIGN KEY ("business_id","invited_by") REFERENCES "public"."memberships"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_invitation_sender" CHECK ("memberships"."status" <> 'invited' or "memberships"."invited_by" is not null) NOT VALID;--> statement-breakpoint

-- ── A person answers an invitation themselves ──────────────────────────────
-- Being invited no longer makes someone a member. The invitation waits until
-- the person accepts or declines it. The check above is NOT VALID so that it
-- holds for every new invitation without judging rows written before it.

-- What the invited person is shown: the salon's name, the roles offered, and
-- the owner who sent it, by the email that owner proved by signing in. A
-- salon can call itself anything, so the sender is what tells a real
-- invitation from a lookalike. The function runs with its owner's rights
-- because the person cannot read the salon or its members yet, and it
-- returns only invitations addressed to the signed-in person's own email.
CREATE FUNCTION my_invitations() RETURNS TABLE (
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
  ORDER BY m.created_at, m.id
$$;
--> statement-breakpoint
-- The function reads through row security as its owner. An owner that could
-- not would list no invitations and raise no error, so stop here instead.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'the role that applies migrations must have BYPASSRLS: my_invitations() reads as that role';
  END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION my_invitations() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION my_invitations() TO app_api;
--> statement-breakpoint

-- Answering an invitation ties it to the person either way: accepted, it
-- becomes their membership; declined, it becomes a removed one that never
-- joined, which the owner sees.
ALTER POLICY accept_invitation ON memberships
  WITH CHECK (user_id = current_user_id() AND status IN ('active', 'removed'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION guard_invitation_accept() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  open_fields text[] := ARRAY['user_id', 'status', 'accepted_at', 'removed_at', 'version', 'updated_at'];
BEGIN
  IF (to_jsonb(NEW) - open_fields) IS DISTINCT FROM (to_jsonb(OLD) - open_fields) THEN
    RAISE EXCEPTION 'a membership can only be edited inside its salon'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
