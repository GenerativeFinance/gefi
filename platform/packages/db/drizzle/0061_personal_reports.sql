-- #1256: stored private report drafts for My workspace, and the self-check a person records for one. Synthetic figures only.
-- Owner's answer 4 of 25 Dec 2026: reports are stored for the "Only you" audience only. Counsel has not reviewed it.
-- NUMBERING: 0061 is a working number. Renumber at the final rebase to one above the highest entry on main, after
-- 0060_personal_workspace, and give the journal entry a `when` above every entry on main.
--
-- A report version is a record of choices: the saved run version it cites, that version's result digest and the fixed
-- parts of the report. It holds no figure, no title and no free text. The document is rebuilt from the cited run each
-- time it is exported, so erasing that run's figures (0060, gefi_personal_run_guard) leaves no figure here either.
-- The owner rule is the one of 0060: organization_id is the storage partition, identity_subject is the owner, and the
-- policies need gefi.personal_subject, which only the personal unit of work sets. An organisation request reads no row.
CREATE TABLE "personal_reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"workspace_id" uuid NOT NULL,
	"identity_subject" text NOT NULL,
	"report_number" integer NOT NULL CHECK ("report_number" > 0),
	"version" integer NOT NULL CHECK ("version" > 0),
	"previous_id" uuid,
	"run_id" uuid NOT NULL,
	"run_number" integer NOT NULL,
	"run_version" integer NOT NULL,
	"run_result_digest" text NOT NULL CHECK ("run_result_digest" ~ '^[a-f0-9]{64}$'),
	"contents" jsonb NOT NULL,
	"audience" text NOT NULL CHECK ("audience" = 'only_you'),
	"request_key_digest" text NOT NULL CHECK ("request_key_digest" ~ '^[a-f0-9]{64}$'),
	"request_digest" text NOT NULL CHECK ("request_digest" ~ '^[a-f0-9]{64}$'),
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "personal_reports_version_once" UNIQUE("workspace_id","report_number","version"),
	CONSTRAINT "personal_reports_request_once" UNIQUE("workspace_id","request_key_digest"),
	CONSTRAINT "personal_reports_version_key" UNIQUE("id","workspace_id","report_number"),
	CONSTRAINT "personal_reports_owner_key" UNIQUE("id","organization_id","identity_subject"),
	-- The report belongs to the workspace's owner, in the workspace's partition.
	CONSTRAINT "personal_reports_workspace" FOREIGN KEY ("workspace_id","organization_id","identity_subject")
		REFERENCES "public"."personal_workspaces"("id","organization_id","identity_subject"),
	-- The previous version is a version of the same report in the same workspace.
	CONSTRAINT "personal_reports_previous" FOREIGN KEY ("previous_id","workspace_id","report_number")
		REFERENCES "public"."personal_reports"("id","workspace_id","report_number"),
	-- The cited run version is a run of the same workspace, so of the same person.
	CONSTRAINT "personal_reports_run" FOREIGN KEY ("run_id","workspace_id","run_number")
		REFERENCES "public"."personal_runs"("id","workspace_id","run_number"),
	CONSTRAINT "personal_reports_first_version" CHECK (("version" = 1) = ("previous_id" IS NULL)),
	-- Fixed choices in their fixed order, the two required parts always present, none twice. Nothing else can be stored:
	-- no title, no note, no name. (jsonb prints an array as ["a", "b"].)
	CONSTRAINT "personal_reports_contents" CHECK (jsonb_typeof("contents") = 'array'
		AND "contents"::text ~ '^\["answer"(, "inputs")?(, "monthly")?(, "difference")?, "limits"\]$'),
	-- The first version of a run has no version before it to compare with.
	CONSTRAINT "personal_reports_difference" CHECK ("run_version" > 1 OR NOT ("contents" @> '["difference"]'::jsonb))
);
--> statement-breakpoint
-- One self-check for one report version, by its owner: the four fixed checks, all of them. It is not an independent review.
CREATE TABLE "personal_report_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"identity_subject" text NOT NULL,
	"report_id" uuid NOT NULL CONSTRAINT "personal_report_checks_once" UNIQUE,
	"checks" jsonb NOT NULL CHECK ("checks" = '["source", "figures", "synthetic", "unreviewed"]'::jsonb),
	"created_at" timestamp with time zone NOT NULL,
	-- The check belongs to the report's owner, in the report's partition.
	CONSTRAINT "personal_report_checks_report" FOREIGN KEY ("report_id","organization_id","identity_subject")
		REFERENCES "public"."personal_reports"("id","organization_id","identity_subject")
);
--> statement-breakpoint
-- A report version is never rewritten or deleted; a change is a new version that follows the version before it. It must
-- cite a saved run version of the same workspace by id, number, version and result digest, and that version must still
-- hold its figures.
CREATE FUNCTION gefi_personal_report_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'a personal report version is never rewritten or deleted' USING ERRCODE = '23514';
  END IF;
  IF NEW.previous_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.personal_reports p
      WHERE p.id = NEW.previous_id AND p.workspace_id = NEW.workspace_id AND p.report_number = NEW.report_number AND p.version = NEW.version - 1) THEN
    RAISE EXCEPTION 'a new report version follows the version before it' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.personal_runs r
      WHERE r.id = NEW.run_id AND r.workspace_id = NEW.workspace_id AND r.run_number = NEW.run_number AND r.version = NEW.run_version
        AND r.result_digest = NEW.run_result_digest AND r.erased_at IS NULL) THEN
    RAISE EXCEPTION 'a personal report cites a saved run version that still holds its figures, by id, version and result digest' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER personal_reports_guard BEFORE INSERT OR UPDATE OR DELETE ON "personal_reports"
FOR EACH ROW EXECUTE FUNCTION gefi_personal_report_guard();
--> statement-breakpoint
-- A self-check is recorded once and never rewritten or deleted. The owner compares figures with the saved run, so none
-- is recorded once that run's figures are erased.
CREATE FUNCTION gefi_personal_report_check_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'a self-check of a personal report is never rewritten or deleted' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.personal_reports p JOIN public.personal_runs r ON r.id = p.run_id
      WHERE p.id = NEW.report_id AND r.erased_at IS NULL) THEN
    RAISE EXCEPTION 'a self-check needs a report whose cited run still holds its figures' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER personal_report_checks_guard BEFORE INSERT OR UPDATE OR DELETE ON "personal_report_checks"
FOR EACH ROW EXECUTE FUNCTION gefi_personal_report_check_guard();
--> statement-breakpoint
ALTER TABLE "personal_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_reports" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_report_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_report_checks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- One policy per table, under the name the catalogue test requires, in the shape of personal_runs: the partition AND
-- the owner. With gefi.personal_subject unset the comparison is NULL, so no row. No RESTRICTIVE policy: that list is pinned.
CREATE POLICY "gefi_tenant_isolation" ON "personal_reports"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''))
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''));
--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "personal_report_checks"
  USING ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''))
  WITH CHECK ("organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid
    AND "identity_subject" = nullif(current_setting('gefi.personal_subject', true), ''));
