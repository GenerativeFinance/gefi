-- #1542: saved runs of a calculation on an approved model definition. An attempt is recorded only while the approval
-- stands, under one lock with the reviews of that definition, so a withdrawal is either seen here or comes after the start.
CREATE TABLE "domain_approved_runs" (
	"id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"request_key" text NOT NULL CHECK ("request_key" ~ '^[A-Za-z0-9_-]{1,128}$'),
	"attempt" integer NOT NULL CHECK ("attempt" > 0),
	-- What the caller asked for: the same key with another request is refused, not answered with this run.
	"request_sha256" text NOT NULL CHECK ("request_sha256" ~ '^[a-f0-9]{64}$'),
	"definition_id" text NOT NULL,
	"version" integer NOT NULL,
	"dependency_id" text NOT NULL,
	"model_version" text NOT NULL,
	"input_sha256" text NOT NULL CHECK ("input_sha256" ~ '^[a-f0-9]{64}$'),
	"request" text NOT NULL CHECK (octet_length("request") <= 262144),
	"producer_sha256" text NOT NULL CHECK ("producer_sha256" ~ '^[a-f0-9]{64}$'),
	"environment_sha256" text NOT NULL CHECK ("environment_sha256" ~ '^[a-f0-9]{64}$'),
	-- The review that allowed this attempt. The trigger below sets it; a caller cannot.
	"approval_seq" bigint NOT NULL REFERENCES "public"."domain_model_definition_reviews"("seq"),
	"actor_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"started_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "domain_approved_runs_pk" PRIMARY KEY ("organization_id","id"),
	CONSTRAINT "domain_approved_runs_attempt" UNIQUE ("organization_id","project_id","request_key","attempt"),
	CONSTRAINT "domain_approved_runs_definition" FOREIGN KEY ("organization_id","project_id","definition_id","version") REFERENCES "public"."domain_model_definition_versions"("organization_id","project_id","definition_id","version")
);
--> statement-breakpoint
CREATE TABLE "domain_approved_run_outcomes" (
	"organization_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"status" text NOT NULL CHECK ("status" IN ('succeeded', 'failed')),
	"result" text CHECK (octet_length("result") <= 1048576),
	"result_sha256" text CHECK ("result_sha256" ~ '^[a-f0-9]{64}$'),
	"reason" text CHECK (char_length("reason") BETWEEN 1 AND 128),
	"finished_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "domain_approved_run_outcomes_pk" PRIMARY KEY ("organization_id","run_id"),
	CONSTRAINT "domain_approved_run_outcomes_run" FOREIGN KEY ("organization_id","run_id") REFERENCES "public"."domain_approved_runs"("organization_id","id"),
	CONSTRAINT "domain_approved_run_outcomes_shape" CHECK (("status" = 'succeeded') = ("result" IS NOT NULL) AND ("result" IS NULL) = ("result_sha256" IS NULL) AND ("status" = 'failed') = ("reason" IS NOT NULL))
);
--> statement-breakpoint
CREATE FUNCTION gefi_approved_run_lock(organization uuid, project text, definition text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended(organization::text || '/' || project || '/' || definition, 1542));
$$;
--> statement-breakpoint
CREATE FUNCTION gefi_approved_run_review_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM gefi_approved_run_lock(NEW.organization_id, NEW.project_id, NEW.definition_id);
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_approved_run_review_lock BEFORE INSERT ON "domain_model_definition_reviews" FOR EACH ROW EXECUTE FUNCTION gefi_approved_run_review_lock();--> statement-breakpoint
CREATE FUNCTION gefi_approved_run_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE latest record; pinned jsonb;
BEGIN
  PERFORM gefi_approved_run_lock(NEW.organization_id, NEW.project_id, NEW.definition_id);
  SELECT r.seq, r.decision INTO latest
    FROM domain_model_definition_versions v
    JOIN domain_model_definition_versions w ON (w.organization_id, w.project_id, w.definition_id, w.material_sha256) = (v.organization_id, v.project_id, v.definition_id, v.material_sha256)
    JOIN domain_model_definition_reviews r ON (r.organization_id, r.project_id, r.definition_id, r.version) = (w.organization_id, w.project_id, w.definition_id, w.version)
    WHERE (v.organization_id, v.project_id, v.definition_id, v.version) = (NEW.organization_id, NEW.project_id, NEW.definition_id, NEW.version)
    ORDER BY r.seq DESC LIMIT 1;
  IF latest.decision IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'model definition is not approved' USING ERRCODE = '23514';
  END IF;
  SELECT body::jsonb -> 'dependencies' INTO pinned FROM domain_model_definition_versions
    WHERE (organization_id, project_id, definition_id, version) = (NEW.organization_id, NEW.project_id, NEW.definition_id, NEW.version);
  IF NOT coalesce(pinned @> jsonb_build_array(jsonb_build_object('id', NEW.dependency_id, 'version', NEW.model_version, 'sha256', NEW.input_sha256)), false) THEN
    RAISE EXCEPTION 'calculation input is not the approved one' USING ERRCODE = '23514';
  END IF;
  NEW.approval_seq := latest.seq;
  NEW.started_at := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_approved_run_guard BEFORE INSERT ON "domain_approved_runs" FOR EACH ROW EXECUTE FUNCTION gefi_approved_run_guard();--> statement-breakpoint
CREATE FUNCTION gefi_approved_run_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'approved run history is append-only' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_approved_runs_append_only BEFORE UPDATE OR DELETE ON "domain_approved_runs" FOR EACH ROW EXECUTE FUNCTION gefi_approved_run_append_only();--> statement-breakpoint
CREATE TRIGGER gefi_approved_run_outcomes_append_only BEFORE UPDATE OR DELETE ON "domain_approved_run_outcomes" FOR EACH ROW EXECUTE FUNCTION gefi_approved_run_append_only();--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['domain_approved_runs','domain_approved_run_outcomes'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY gefi_tenant_isolation ON %I USING (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid)', t);
 END LOOP;
END $$;
--> statement-breakpoint
-- #1518: a leaving organisation starts no new run after its cutoff (0079). The outcome of a run that began before it is still recorded.
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_approved_runs" FOR EACH ROW EXECUTE FUNCTION gefi_refuse_new_work();
