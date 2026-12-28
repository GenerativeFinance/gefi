-- #1276: member removal that keeps its row, and invitations by email. The API stores only the SHA-256 of an invitation's
-- token. An invited person's first sign-in may create their account, which row-level security otherwise forbids to the API.
ALTER TABLE "memberships" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
-- The role of a removed member is one that no version of the API accepts, so an older API refuses them after a rollback.
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_removed" CHECK (("removed_at" IS NOT NULL) = ("role" = 'removed'));--> statement-breakpoint
CREATE TABLE "organization_invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"email" text NOT NULL CHECK ("email" = lower("email") AND "email" ~ '^[^[:space:]@]+@[^[:space:]@]+$' AND length("email") <= 254),
	"role" text NOT NULL CHECK ("role" IN ('owner', 'admin', 'analyst', 'developer', 'regulator', 'viewer', 'reviewer', 'support')),
	"token_digest" text NOT NULL CONSTRAINT "organization_invitations_token_once" UNIQUE CHECK ("token_digest" ~ '^[a-f0-9]{64}$'),
	"invited_by" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid REFERENCES "public"."users"("id"),
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid REFERENCES "public"."users"("id"),
	CONSTRAINT "organization_invitations_lifetime" CHECK ("expires_at" > "created_at" AND "expires_at" <= "created_at" + interval '7 days'),
	CONSTRAINT "organization_invitations_outcome" CHECK (("accepted_at" IS NULL) = ("accepted_by" IS NULL)
		AND ("revoked_at" IS NULL) = ("revoked_by" IS NULL) AND ("accepted_at" IS NULL OR "revoked_at" IS NULL)
		AND "accepted_at" < "expires_at")
);
--> statement-breakpoint
CREATE INDEX "organization_invitations_organization" ON "organization_invitations" ("organization_id");--> statement-breakpoint
CREATE FUNCTION gefi_invitation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invitations are not deleted' USING ERRCODE = '23514';
  END IF;
  IF OLD.accepted_at IS NOT NULL OR OLD.revoked_at IS NOT NULL OR
      (NEW.id, NEW.organization_id, NEW.email, NEW.role, NEW.token_digest, NEW.invited_by, NEW.created_at, NEW.expires_at)
      IS DISTINCT FROM (OLD.id, OLD.organization_id, OLD.email, OLD.role, OLD.token_digest, OLD.invited_by, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'an invitation is accepted or revoked once and never edited' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER organization_invitations_guard BEFORE UPDATE OR DELETE ON "organization_invitations"
FOR EACH ROW EXECUTE FUNCTION gefi_invitation_guard();
--> statement-breakpoint
ALTER TABLE "organization_invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_invitations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "organization_invitations"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
-- Whoever removes a member, the member's sessions and project grants end with the same commit. It runs at the end of the
-- transaction, so the API's own revocations, which name the person who removed the member, come first.
CREATE FUNCTION gefi_end_removed_member_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE browser_sessions SET revoked_at = now(), revoked_reason = 'membership_removed'
    WHERE user_id = NEW.user_id AND organization_id = NEW.organization_id AND revoked_at IS NULL;
  UPDATE domain_project_grants SET revoked_at = now()
    WHERE user_id = NEW.user_id AND organization_id = NEW.organization_id AND revoked_at IS NULL;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER memberships_end_access AFTER UPDATE ON "memberships" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (NEW.removed_at IS NOT NULL AND OLD.removed_at IS NULL) EXECUTE FUNCTION gefi_end_removed_member_access();
--> statement-breakpoint
-- The only way the API's role can create an account: for an open invitation of the current organisation, with the invited
-- email. The API has checked that the caller proved that email. An account is found by its verified identity, never by its
-- email, so signing in with the same email at another issuer does not take an account over.
CREATE FUNCTION gefi_invited_user(invitation uuid, subject text, display_name text) RETURNS TABLE (user_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  invited text; person public.users%ROWTYPE;
BEGIN
  SELECT i.email INTO invited FROM public.organization_invitations i WHERE i.id = invitation
    AND i.organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > clock_timestamp();
  IF invited IS NULL OR subject IS NULL OR subject !~ '^[a-z0-9-]+[|].+$' THEN
    RETURN QUERY SELECT NULL::uuid, 'no_open_invitation'; RETURN;
  END IF;
  SELECT u.* INTO person FROM public.users u WHERE u.identity_subject = subject;
  IF person.id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.users u WHERE lower(u.email) = invited) THEN
      RETURN QUERY SELECT NULL::uuid, 'email_in_use'; RETURN;
    END IF;
    INSERT INTO public.users (email, display_name, identity_subject) VALUES (invited, display_name, subject) RETURNING * INTO person;
    RETURN QUERY SELECT person.id, 'created'; RETURN;
  END IF;
  RETURN QUERY SELECT person.id, CASE WHEN person.disabled_at IS NULL THEN 'existing' ELSE 'disabled' END;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION gefi_invited_user(uuid, text, text) FROM PUBLIC;
