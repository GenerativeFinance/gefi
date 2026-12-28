-- #1256: My workspace. Three tables for a person who signs in without a membership. Synthetic figures only.
-- NUMBERING: 0060 is a working number. Renumber at the final rebase to one above the highest entry on main, and give the
-- journal entry a `when` above every entry on main.
--
-- organization_id is the deployment's storage partition (one API process serves one organisation). It is not a membership.
-- The owner is the verified identity subject. The API's personal unit of work (packages/db/src/personal-repository.ts) sets
-- gefi.personal_subject for one transaction; an organisation request never sets it, so the API's role then reads and
-- writes no personal row. No users row, no email, no bearer token, no free text and no upload is stored.
CREATE TABLE "personal_workspaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"identity_subject" text NOT NULL CHECK ("identity_subject" ~ '^[a-z0-9-]+[|].+$' AND length("identity_subject") <= 255),
	"name" text NOT NULL CHECK ("name" = 'My workspace'),
	"notice_version" text NOT NULL CHECK ("notice_version" ~ '^[a-z0-9][a-z0-9.-]{0,63}$'),
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "personal_workspaces_one_per_person" UNIQUE("organization_id","identity_subject"),
	CONSTRAINT "personal_workspaces_owner_key" UNIQUE("id","organization_id","identity_subject")
);
--> statement-breakpoint
-- One server-side record per personal sign-in, shaped like browser_sessions (0037) without the users row. sign_in_digest
-- is the SHA-256 of the identity token's nonce; no token is stored.
CREATE TABLE "personal_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"identity_subject" text NOT NULL CHECK ("identity_subject" ~ '^[a-z0-9-]+[|].+$' AND length("identity_subject") <= 255),
	"sign_in_digest" text NOT NULL CONSTRAINT "personal_sessions_sign_in_once" UNIQUE CHECK ("sign_in_digest" ~ '^[a-f0-9]{64}$'),
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text CHECK ("revoked_reason" IN ('signed_out', 'replaced')),
	CONSTRAINT "personal_sessions_lifetime" CHECK ("expires_at" > "created_at" AND "expires_at" <= "created_at" + interval '3600 seconds'),
	CONSTRAINT "personal_sessions_revocation" CHECK (("revoked_at" IS NULL) = ("revoked_reason" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "personal_sessions_subject" ON "personal_sessions" ("organization_id", "identity_subject") WHERE "revoked_at" IS NULL;
--> statement-breakpoint
-- One row per saved version. A change is a new row whose previous_id names the version before it.
CREATE TABLE "personal_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"workspace_id" uuid NOT NULL,
	"identity_subject" text NOT NULL,
	"run_number" integer NOT NULL CHECK ("run_number" > 0),
	"version" integer NOT NULL CHECK ("version" > 0),
	"previous_id" uuid,
	"engine" text NOT NULL CHECK ("engine" = 'example-runway-1'),
	"inputs" jsonb,
	"summary" jsonb,
	-- The random key of this version's digests. An erasure removes it with the figures, so a guess at them cannot be checked.
	"digest_key" text CHECK ("digest_key" ~ '^[a-f0-9]{64}$'),
	"input_digest" text NOT NULL CHECK ("input_digest" ~ '^[a-f0-9]{64}$'),
	"result_digest" text NOT NULL CHECK ("result_digest" ~ '^[a-f0-9]{64}$'),
	"data_class" text NOT NULL CHECK ("data_class" = 'synthetic'),
	"notice_version" text NOT NULL CHECK ("notice_version" ~ '^[a-z0-9][a-z0-9.-]{0,63}$'),
	"consented_at" timestamp with time zone NOT NULL,
	"request_key_digest" text NOT NULL CHECK ("request_key_digest" ~ '^[a-f0-9]{64}$'),
	"request_digest" text NOT NULL CHECK ("request_digest" ~ '^[a-f0-9]{64}$'),
	"created_at" timestamp with time zone NOT NULL,
	"erased_at" timestamp with time zone,
	CONSTRAINT "personal_runs_version_once" UNIQUE("workspace_id","run_number","version"),
	CONSTRAINT "personal_runs_request_once" UNIQUE("workspace_id","request_key_digest"),
	CONSTRAINT "personal_runs_version_key" UNIQUE("id","workspace_id","run_number"),
	-- The run belongs to the workspace's owner, in the workspace's partition.
	CONSTRAINT "personal_runs_workspace" FOREIGN KEY ("workspace_id","organization_id","identity_subject")
		REFERENCES "public"."personal_workspaces"("id","organization_id","identity_subject"),
	-- The previous version is a version of the same run in the same workspace.
	CONSTRAINT "personal_runs_previous" FOREIGN KEY ("previous_id","workspace_id","run_number")
		REFERENCES "public"."personal_runs"("id","workspace_id","run_number"),
	CONSTRAINT "personal_runs_first_version" CHECK (("version" = 1) = ("previous_id" IS NULL)),
	CONSTRAINT "personal_runs_erasure" CHECK (("erased_at" IS NULL) = ("inputs" IS NOT NULL AND "summary" IS NOT NULL AND "digest_key" IS NOT NULL)
		AND ("erased_at" IS NULL OR ("inputs" IS NULL AND "summary" IS NULL AND "digest_key" IS NULL))),
	-- Six numbers and nothing else: a label, a note or a seventh key is refused by the database as well as by the API.
	CONSTRAINT "personal_runs_six_inputs" CHECK ("inputs" IS NULL OR (jsonb_typeof("inputs") = 'object'
		AND "inputs" ?& ARRAY['A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06']
		AND "inputs" - ARRAY['A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06'] = '{}'::jsonb
		AND jsonb_typeof("inputs" -> 'A-01') = 'number' AND jsonb_typeof("inputs" -> 'A-02') = 'number'
		AND jsonb_typeof("inputs" -> 'A-03') = 'number' AND jsonb_typeof("inputs" -> 'A-04') = 'number'
		AND jsonb_typeof("inputs" -> 'A-05') = 'number' AND jsonb_typeof("inputs" -> 'A-06') = 'number')),
	-- The example's limits (USD 0 to 1e12, rates -1 to 1), widened to one range; the API applies the exact limit per input.
	CONSTRAINT "personal_runs_input_range" CHECK ("inputs" IS NULL OR NOT jsonb_path_exists("inputs", '$.* ? (@ < -1 || @ > 1000000000000)')),
	-- The summary is the engine's short answer: a flat object of numbers, booleans, nulls and month labels ("Dec 2028").
	-- No nested value and no other text, so a note or a name cannot be stored here either.
	CONSTRAINT "personal_runs_summary_object" CHECK ("summary" IS NULL OR (jsonb_typeof("summary") = 'object'
		AND octet_length("summary"::text) <= 1024
		AND NOT jsonb_path_exists("summary", '$.* ? (@.type() == "object" || @.type() == "array")')
		AND NOT jsonb_path_exists("summary", '$.* ? (@.type() == "string" && !(@ like_regex "^[A-Z][a-z]{2} 20[0-9]{2}$"))')))
);
--> statement-breakpoint
-- A workspace row never changes and is never deleted. Closing a workspace waits for the retention decision (#1253).
CREATE FUNCTION gefi_personal_workspace_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'a personal workspace is not changed or deleted' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER personal_workspaces_guard BEFORE UPDATE OR DELETE ON "personal_workspaces"
FOR EACH ROW EXECUTE FUNCTION gefi_personal_workspace_guard();
--> statement-breakpoint
-- Rows are never deleted. The revocation may be set once; nothing else changes. A sign-in that already opened an
-- organisation session in this partition opens no personal session: one identity token, one session. (The reverse is not
-- checked here: an organisation request cannot read personal_sessions, and browser_sessions belongs to another change.)
CREATE FUNCTION gefi_personal_session_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'personal sessions are not deleted' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'a personal session is opened unrevoked' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM public.browser_sessions b WHERE b.organization_id = NEW.organization_id AND b.sign_in_digest = NEW.sign_in_digest) THEN
      RAISE EXCEPTION 'this sign-in already opened a session' USING ERRCODE = '23505', CONSTRAINT = 'personal_sessions_sign_in_once';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.organization_id, NEW.identity_subject, NEW.sign_in_digest, NEW.created_at, NEW.expires_at)
      IS DISTINCT FROM (OLD.id, OLD.organization_id, OLD.identity_subject, OLD.sign_in_digest, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'personal session identity is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN
    RAISE EXCEPTION 'a personal session is revoked once and never edited' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER personal_sessions_guard BEFORE INSERT OR UPDATE OR DELETE ON "personal_sessions"
FOR EACH ROW EXECUTE FUNCTION gefi_personal_session_guard();
--> statement-breakpoint
-- A saved version is never rewritten or deleted. The one change allowed is erasing its figures once: inputs, summary
-- and the key of the digests become NULL and erased_at is set, while ids, numbers and digests stay. A new version must
-- follow the version before it, and an erased run gets none.
CREATE FUNCTION gefi_personal_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'personal runs are not deleted' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.erased_at IS NOT NULL THEN
      RAISE EXCEPTION 'a personal run is saved with its figures' USING ERRCODE = '23514';
    END IF;
    IF NEW.previous_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.personal_runs p
        WHERE p.id = NEW.previous_id AND p.workspace_id = NEW.workspace_id AND p.run_number = NEW.run_number AND p.version = NEW.version - 1 AND p.erased_at IS NULL) THEN
      RAISE EXCEPTION 'a new version follows the version before it, which still holds its figures' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.erased_at IS NOT NULL OR NEW.erased_at IS NULL OR NEW.inputs IS NOT NULL OR NEW.summary IS NOT NULL OR NEW.digest_key IS NOT NULL
      OR (NEW.id, NEW.organization_id, NEW.workspace_id, NEW.identity_subject, NEW.run_number, NEW.version, NEW.previous_id, NEW.engine,
          NEW.input_digest, NEW.result_digest, NEW.data_class, NEW.notice_version, NEW.consented_at, NEW.request_key_digest,
          NEW.request_digest, NEW.created_at)
      IS DISTINCT FROM (OLD.id, OLD.organization_id, OLD.workspace_id, OLD.identity_subject, OLD.run_number, OLD.version, OLD.previous_id, OLD.engine,
          OLD.input_digest, OLD.result_digest, OLD.data_class, OLD.notice_version, OLD.consented_at, OLD.request_key_digest,
          OLD.request_digest, OLD.created_at) THEN
    RAISE EXCEPTION 'a personal run is never rewritten; its figures may be erased once' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER personal_runs_guard BEFORE INSERT OR UPDATE OR DELETE ON "personal_runs"
FOR EACH ROW EXECUTE FUNCTION gefi_personal_run_guard();
--> statement-breakpoint
ALTER TABLE "personal_workspaces" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_workspaces" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_sessions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_runs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- One policy per table, under the name the catalogue test requires. No RESTRICTIVE policy: that list is pinned.
-- Runs and sessions: the partition AND the owner. With gefi.personal_subject unset the comparison is NULL, so no row.
CREATE POLICY "gefi_tenant_isolation" ON "personal_runs"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''))
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''));
--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "personal_sessions"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''))
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''));
--> statement-breakpoint
-- Workspaces: a personal request may count the partition's workspaces for the enrolment cap, so reading needs the
-- partition and some personal subject, not the row's own. A row can be written only for the current subject. An
-- organisation request sets no personal subject and reads none of these rows.
CREATE POLICY "gefi_tenant_isolation" ON "personal_workspaces"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND nullif(current_setting('gefi.personal_subject', true), '') IS NOT NULL)
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''));
