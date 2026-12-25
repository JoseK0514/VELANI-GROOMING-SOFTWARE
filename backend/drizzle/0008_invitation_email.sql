-- An invitation is emailed. Additive: one empty column and one function.

-- When the invitation last went out, so the owner can see that one did not.
ALTER TABLE "memberships" ADD COLUMN "invitation_sent_at" timestamp with time zone;--> statement-breakpoint

-- The language of a person a salon has invited and who already uses the app.
-- The salon's own role cannot read another person's row in `users`. This
-- answers one word, for a waiting invitation of the salon in scope only, and
-- it is used for the email and never shown to the salon. Like my_invitations(),
-- it reads as its owner, which 0006 already requires to have BYPASSRLS.
CREATE FUNCTION invited_language(invited_member uuid) RETURNS language
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.language
  FROM memberships m
  JOIN users u ON lower(u.email) = lower(m.email)
  WHERE m.business_id = current_business_id()
    AND m.id = invited_member
    AND m.status = 'invited'
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION invited_language(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION invited_language(uuid) TO app_api;
