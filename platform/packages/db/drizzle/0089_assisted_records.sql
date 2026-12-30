-- #1575: revisions that a person accepted from a suggestion, their approvals, and what was decided. Append-only.
-- An actor or reviewer is always a user of the platform, so a model cannot be either. The triggers repeat the rules for a
-- direct writer, and each reads the real tables whatever the session put in front of them (#1274).
CREATE TABLE "domain_assisted_revisions" (
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"record_id" text NOT NULL CHECK ("record_id" ~ '^[A-Za-z0-9_-]{1,128}$'),
	"revision" integer NOT NULL CHECK ("revision" > 0),
	"kind" text NOT NULL CHECK ("kind" IN ('inputs', 'paragraph')),
	"content" text NOT NULL CHECK (octet_length("content") <= 262144),
	"content_sha256" text NOT NULL CHECK ("content_sha256" ~ '^[a-f0-9]{64}$'),
	"origin_kind" text NOT NULL CHECK ("origin_kind" IN ('person', 'model')),
	"model_id" text CHECK (char_length("model_id") BETWEEN 1 AND 128),
	"prompt_sha256" text CHECK ("prompt_sha256" ~ '^[a-f0-9]{64}$'),
	"actor_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "domain_assisted_revisions_pk" PRIMARY KEY ("organization_id","project_id","record_id","revision"),
	CONSTRAINT "domain_assisted_revisions_content" UNIQUE ("organization_id","project_id","record_id","revision","content_sha256"),
	CONSTRAINT "domain_assisted_revisions_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id"),
	CONSTRAINT "domain_assisted_revisions_origin" CHECK (("origin_kind" = 'model') = ("model_id" IS NOT NULL) AND ("origin_kind" = 'model') = ("prompt_sha256" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "domain_assisted_approvals" (
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"record_id" text NOT NULL,
	"revision" integer NOT NULL,
	-- The content the reviewer read. The foreign key ties the approval to exactly that text, its citations and their evidence.
	"content_sha256" text NOT NULL,
	"reviewer_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "domain_assisted_approvals_pk" PRIMARY KEY ("organization_id","project_id","record_id","revision"),
	CONSTRAINT "domain_assisted_approvals_revision" FOREIGN KEY ("organization_id","project_id","record_id","revision","content_sha256") REFERENCES "public"."domain_assisted_revisions"("organization_id","project_id","record_id","revision","content_sha256")
);
--> statement-breakpoint
CREATE TABLE "domain_assisted_events" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"record_id" text NOT NULL,
	"step" text NOT NULL,
	"outcome" text NOT NULL,
	"revision" integer NOT NULL CHECK ("revision" >= 0),
	"actor_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"origin" jsonb NOT NULL,
	"evidence" jsonb NOT NULL,
	"content_sha256" text CHECK ("content_sha256" ~ '^[a-f0-9]{64}$'),
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "domain_assisted_events_outcome" CHECK (("step" = 'field' AND "outcome" IN ('accepted', 'rejected'))
		OR ("step" = 'paragraph' AND "outcome" IN ('saved', 'approved', 'released', 'exported_as_draft'))),
	CONSTRAINT "domain_assisted_events_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id")
);
--> statement-breakpoint
CREATE FUNCTION gefi_assisted_revision_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE head record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || '/' || NEW.project_id || '/' || NEW.record_id, 1575));
  SELECT revision, kind INTO head FROM domain_assisted_revisions
    WHERE (organization_id, project_id, record_id) = (NEW.organization_id, NEW.project_id, NEW.record_id) ORDER BY revision DESC LIMIT 1;
  IF NEW.revision <> coalesce(head.revision, 0) + 1 OR NEW.kind <> coalesce(head.kind, NEW.kind) THEN
    RAISE EXCEPTION 'a revision follows the latest one' USING ERRCODE = '23514';
  END IF;
  IF NEW.content_sha256 <> encode(sha256(convert_to(NEW.content, 'UTF8')), 'hex') THEN
    RAISE EXCEPTION 'the digest is not that of the content' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE FUNCTION gefi_assisted_approval_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || '/' || NEW.project_id || '/' || NEW.record_id, 1575));
  IF EXISTS (SELECT 1 FROM domain_assisted_revisions WHERE (organization_id, project_id, record_id) = (NEW.organization_id, NEW.project_id, NEW.record_id)
      AND (actor_id = NEW.reviewer_id OR revision > NEW.revision OR kind <> 'paragraph')) THEN
    RAISE EXCEPTION 'the latest revision needs a reviewer who did not edit it' USING ERRCODE = '23514';
  END IF;
  -- Nobody approves content they wrote, under whichever record it was saved again.
  IF EXISTS (SELECT 1 FROM domain_assisted_revisions WHERE (organization_id, project_id, content_sha256, actor_id) = (NEW.organization_id, NEW.project_id, NEW.content_sha256, NEW.reviewer_id)) THEN
    RAISE EXCEPTION 'the reviewer wrote this content in another record' USING ERRCODE = '23514';
  END IF;
  -- Removing a member revokes their grants in the same commit (0047), so the grant is enough.
  IF NOT EXISTS (SELECT 1 FROM domain_project_grants g
      WHERE (g.organization_id, g.project_id, g.user_id) = (NEW.organization_id, NEW.project_id, NEW.reviewer_id) AND 'results:review' = ANY (g.permissions)
        AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())) THEN
    RAISE EXCEPTION 'the reviewer has no current review grant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- The log says only what the other two tables show: a revision's own actor made it, its reviewer approved it, and only the
-- latest revision, once approved, was released.
CREATE FUNCTION gefi_assisted_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE head record; reviewer uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || '/' || NEW.project_id || '/' || NEW.record_id, 1575));
  SELECT revision, kind, actor_id INTO head FROM domain_assisted_revisions
    WHERE (organization_id, project_id, record_id) = (NEW.organization_id, NEW.project_id, NEW.record_id) ORDER BY revision DESC LIMIT 1;
  SELECT reviewer_id INTO reviewer FROM domain_assisted_approvals
    WHERE (organization_id, project_id, record_id, revision) = (NEW.organization_id, NEW.project_id, NEW.record_id, NEW.revision);
  IF NEW.revision <> coalesce(head.revision, 0) OR (NEW.step = 'field') <> coalesce(head.kind = 'inputs', NEW.step = 'field')
    OR (NEW.outcome <> 'rejected' AND head.revision IS NULL)
    OR (NEW.outcome IN ('accepted', 'saved') AND head.actor_id <> NEW.actor_id)
    OR (NEW.outcome = 'approved' AND reviewer IS DISTINCT FROM NEW.actor_id)
    OR (NEW.outcome = 'released' AND reviewer IS NULL) THEN
    RAISE EXCEPTION 'the event does not match the stored revision and approval' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE FUNCTION gefi_assisted_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'assisted record history is append-only' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_assisted_revision_guard BEFORE INSERT ON "domain_assisted_revisions" FOR EACH ROW EXECUTE FUNCTION gefi_assisted_revision_guard();--> statement-breakpoint
CREATE TRIGGER gefi_assisted_approval_guard BEFORE INSERT ON "domain_assisted_approvals" FOR EACH ROW EXECUTE FUNCTION gefi_assisted_approval_guard();--> statement-breakpoint
CREATE TRIGGER gefi_assisted_event_guard BEFORE INSERT ON "domain_assisted_events" FOR EACH ROW EXECUTE FUNCTION gefi_assisted_event_guard();--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['domain_assisted_revisions','domain_assisted_approvals','domain_assisted_events'] LOOP
  EXECUTE format('CREATE TRIGGER gefi_assisted_append_only BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_assisted_append_only()', t);
  EXECUTE format('CREATE TRIGGER gefi_assisted_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION gefi_assisted_append_only()', t);
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY gefi_tenant_isolation ON %I USING (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid)', t);
 END LOOP;
END $$;
--> statement-breakpoint
-- A leaving organisation accepts no new content and releases none after its cutoff (#1518). A rejection, a review and a draft stay possible.
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_assisted_revisions" FOR EACH ROW EXECUTE FUNCTION gefi_refuse_new_work();
--> statement-breakpoint
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_assisted_events" FOR EACH ROW
  WHEN (NEW.outcome = 'released') EXECUTE FUNCTION gefi_refuse_new_work();
