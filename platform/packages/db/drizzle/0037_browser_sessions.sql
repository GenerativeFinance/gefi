-- #1273: one server-side record per browser sign-in. The sealed web cookie carries the id; the API refuses a session
-- that is unknown, expired or revoked. No bearer or ID token is stored: sign_in_digest is the SHA-256 of the identity
-- token's nonce, and its unique constraint lets one sign-in open one session only.
CREATE TABLE "browser_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"user_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"identity_subject" text NOT NULL,
	"sign_in_digest" text NOT NULL CHECK ("sign_in_digest" ~ '^[a-f0-9]{64}$'),
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text CHECK ("revoked_reason" IN ('signed_out', 'replaced', 'administrator', 'membership_removed', 'user_disabled')),
	"revoked_by" uuid REFERENCES "public"."users"("id"),
	"notice_version" text,
	"notice_acknowledged_at" timestamp with time zone,
	CONSTRAINT "browser_sessions_sign_in_once" UNIQUE("organization_id","sign_in_digest"),
	CONSTRAINT "browser_sessions_lifetime" CHECK ("expires_at" > "created_at" AND "expires_at" <= "created_at" + interval '3600 seconds'),
	CONSTRAINT "browser_sessions_revocation" CHECK (("revoked_at" IS NULL) = ("revoked_reason" IS NULL) AND ("revoked_by" IS NULL OR "revoked_at" IS NOT NULL)),
	CONSTRAINT "browser_sessions_notice" CHECK (("notice_version" IS NULL) = ("notice_acknowledged_at" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "browser_sessions_user" ON "browser_sessions" ("user_id") WHERE "revoked_at" IS NULL;
--> statement-breakpoint
-- Rows are never deleted. The revocation and the notice acknowledgement may each be set once; nothing else changes.
CREATE FUNCTION gefi_browser_session_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'browser sessions are not deleted' USING ERRCODE = '23514';
  END IF;
  IF (NEW.id, NEW.organization_id, NEW.user_id, NEW.identity_subject, NEW.sign_in_digest, NEW.created_at, NEW.expires_at)
      IS DISTINCT FROM (OLD.id, OLD.organization_id, OLD.user_id, OLD.identity_subject, OLD.sign_in_digest, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'browser session identity is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at, NEW.revoked_reason, NEW.revoked_by)
      IS DISTINCT FROM (OLD.revoked_at, OLD.revoked_reason, OLD.revoked_by) THEN
    RAISE EXCEPTION 'browser session revocation is final' USING ERRCODE = '23514';
  END IF;
  IF OLD.notice_version IS NOT NULL AND (NEW.notice_version, NEW.notice_acknowledged_at)
      IS DISTINCT FROM (OLD.notice_version, OLD.notice_acknowledged_at) THEN
    RAISE EXCEPTION 'browser session notice is final' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER browser_sessions_guard BEFORE UPDATE OR DELETE ON "browser_sessions"
FOR EACH ROW EXECUTE FUNCTION gefi_browser_session_guard();
--> statement-breakpoint
-- Removing a membership or disabling a user ends their sessions in the same transaction, whoever runs it, so adding
-- the member back within the hour does not revive an old cookie.
CREATE FUNCTION gefi_revoke_member_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE browser_sessions SET revoked_at = now(), revoked_reason = 'membership_removed'
    WHERE user_id = OLD.user_id AND organization_id = OLD.organization_id AND revoked_at IS NULL;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER memberships_revoke_sessions AFTER DELETE ON "memberships"
FOR EACH ROW EXECUTE FUNCTION gefi_revoke_member_sessions();
--> statement-breakpoint
CREATE FUNCTION gefi_revoke_disabled_user_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE browser_sessions SET revoked_at = now(), revoked_reason = 'user_disabled'
    WHERE user_id = NEW.id AND revoked_at IS NULL;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER users_revoke_sessions AFTER UPDATE OF "disabled_at" ON "users"
FOR EACH ROW WHEN (NEW.disabled_at IS NOT NULL) EXECUTE FUNCTION gefi_revoke_disabled_user_sessions();
--> statement-breakpoint
ALTER TABLE "browser_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "browser_sessions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "browser_sessions"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid);
