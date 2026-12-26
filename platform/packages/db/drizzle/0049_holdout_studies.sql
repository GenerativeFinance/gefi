-- #1547: the durable final-holdout register. A study freezes its protocol before any label is released; the final
-- evaluation is reserved once; every access is an event that is never changed. Reference: evaluation/holdout_register.py.
CREATE TABLE "domain_holdout_studies" (
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"id" text NOT NULL CHECK ("id" ~ '^[A-Za-z0-9_-]{1,128}$'),
	"protocol" text NOT NULL,
	"protocol_sha256" text NOT NULL CHECK ("protocol_sha256" ~ '^[a-f0-9]{64}$'),
	"labels_sha256" text NOT NULL CHECK ("labels_sha256" ~ '^[a-f0-9]{64}$'),
	"cohort_entities" text[] NOT NULL CHECK (cardinality("cohort_entities") > 0),
	"cohort_from" date NOT NULL,
	"cohort_to" date NOT NULL,
	"attempt_ids" text[] NOT NULL CHECK (cardinality("attempt_ids") > 0),
	"parent_id" text,
	"registered_by" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_holdout_studies_pk" PRIMARY KEY ("organization_id","project_id","id"),
	CONSTRAINT "domain_holdout_studies_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id"),
	CONSTRAINT "domain_holdout_studies_parent" FOREIGN KEY ("organization_id","project_id","parent_id") REFERENCES "public"."domain_holdout_studies"("organization_id","project_id","id"),
	CONSTRAINT "domain_holdout_studies_not_own_parent" CHECK ("parent_id" IS DISTINCT FROM "id"),
	CONSTRAINT "domain_holdout_studies_window" CHECK ("cohort_from" < "cohort_to")
);
--> statement-breakpoint
CREATE TABLE "domain_holdout_events" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"study_id" text NOT NULL,
	"event" text NOT NULL CHECK ("event" IN ('registered', 'reserved', 'labels_read', 'outcome', 'cohort_approved', 'retired')),
	"actor_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"attempt_id" text,
	"request_id" text,
	"purpose" text CHECK ("purpose" IN ('evaluation', 'reproduction')),
	"reproduces" text,
	"status" text CHECK ("status" IN ('completed', 'failed', 'cancelled', 'inconclusive', 'abandoned')),
	"reason" text,
	-- The writing transaction, set by the trigger. Labels are visible only once it has committed.
	"recorded_xact" xid8 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_holdout_events_study" FOREIGN KEY ("organization_id","project_id","study_id") REFERENCES "public"."domain_holdout_studies"("organization_id","project_id","id"),
	CONSTRAINT "domain_holdout_events_shape" CHECK (CASE "event"
		WHEN 'reserved' THEN "attempt_id" IS NOT NULL AND "request_id" IS NOT NULL AND "purpose" IS NOT NULL
			AND ("purpose" = 'reproduction') = ("reproduces" IS NOT NULL) AND "status" IS NULL AND "reason" IS NULL
		WHEN 'labels_read' THEN "attempt_id" IS NOT NULL AND "request_id" IS NOT NULL AND "purpose" IS NULL AND "reproduces" IS NULL AND "status" IS NULL AND "reason" IS NULL
		WHEN 'outcome' THEN "attempt_id" IS NOT NULL AND "status" IS NOT NULL AND ("status" = 'completed' OR "reason" IS NOT NULL)
			AND "request_id" IS NULL AND "purpose" IS NULL AND "reproduces" IS NULL
		WHEN 'retired' THEN "reason" IS NOT NULL AND "attempt_id" IS NULL AND "request_id" IS NULL AND "purpose" IS NULL AND "reproduces" IS NULL AND "status" IS NULL
		ELSE "attempt_id" IS NULL AND "request_id" IS NULL AND "purpose" IS NULL AND "reproduces" IS NULL AND "status" IS NULL AND "reason" IS NULL END)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "domain_holdout_request_once" ON "domain_holdout_events" ("organization_id","project_id","study_id","request_id") WHERE "event" = 'reserved';--> statement-breakpoint
CREATE UNIQUE INDEX "domain_holdout_attempt_once" ON "domain_holdout_events" ("organization_id","project_id","study_id","attempt_id") WHERE "event" = 'reserved';--> statement-breakpoint
CREATE UNIQUE INDEX "domain_holdout_outcome_once" ON "domain_holdout_events" ("organization_id","project_id","study_id","attempt_id") WHERE "event" = 'outcome';--> statement-breakpoint
-- Labels live apart from the study, so reading a study never reads them.
CREATE TABLE "domain_holdout_labels" (
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"study_id" text NOT NULL,
	"labels" text NOT NULL CHECK (octet_length("labels") <= 4194304),
	CONSTRAINT "domain_holdout_labels_pk" PRIMARY KEY ("organization_id","project_id","study_id"),
	CONSTRAINT "domain_holdout_labels_study" FOREIGN KEY ("organization_id","project_id","study_id") REFERENCES "public"."domain_holdout_studies"("organization_id","project_id","id")
);
--> statement-breakpoint
CREATE FUNCTION gefi_holdout_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'holdout records are append-only' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_holdout_studies_append_only BEFORE UPDATE OR DELETE ON "domain_holdout_studies" FOR EACH ROW EXECUTE FUNCTION gefi_holdout_append_only();--> statement-breakpoint
CREATE TRIGGER gefi_holdout_labels_append_only BEFORE UPDATE OR DELETE ON "domain_holdout_labels" FOR EACH ROW EXECUTE FUNCTION gefi_holdout_append_only();--> statement-breakpoint
-- The rules a caller cannot skip, checked under a lock on the study: one reservation holds the holdout, labels are
-- read only by the actor and request that reserved, and a closed attempt stays closed.
CREATE FUNCTION gefi_holdout_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE study domain_holdout_studies%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'holdout records are append-only' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('/', NEW.organization_id, NEW.project_id, NEW.study_id), 1547));
  NEW.recorded_xact := pg_current_xact_id();
  SELECT * INTO study FROM domain_holdout_studies s
    WHERE (s.organization_id, s.project_id, s.id) = (NEW.organization_id, NEW.project_id, NEW.study_id);
  IF NEW.event IN ('reserved', 'labels_read', 'retired', 'cohort_approved') AND EXISTS (SELECT 1 FROM domain_holdout_events e
      WHERE (e.organization_id, e.project_id, e.study_id, e.event) = (NEW.organization_id, NEW.project_id, NEW.study_id, 'retired')) THEN
    RAISE EXCEPTION 'holdout study is retired' USING ERRCODE = '23514';
  END IF;
  IF NEW.event IN ('labels_read', 'outcome') THEN
    IF NOT EXISTS (SELECT 1 FROM domain_holdout_events e WHERE (e.organization_id, e.project_id, e.study_id, e.event, e.attempt_id)
        = (NEW.organization_id, NEW.project_id, NEW.study_id, 'reserved', NEW.attempt_id)
        AND (NEW.event = 'outcome' OR (e.actor_id, e.request_id) = (NEW.actor_id, NEW.request_id))) THEN
      RAISE EXCEPTION 'holdout attempt has no matching reservation' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM domain_holdout_events e WHERE (e.organization_id, e.project_id, e.study_id, e.event, e.attempt_id)
        = (NEW.organization_id, NEW.project_id, NEW.study_id, 'outcome', NEW.attempt_id)) THEN
      RAISE EXCEPTION 'holdout attempt is closed' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.event = 'outcome' AND NEW.status = 'completed' AND NOT EXISTS (SELECT 1 FROM domain_holdout_events e
      WHERE (e.organization_id, e.project_id, e.study_id, e.event, e.attempt_id)
        = (NEW.organization_id, NEW.project_id, NEW.study_id, 'labels_read', NEW.attempt_id)) THEN
    RAISE EXCEPTION 'holdout attempt completed without labels' USING ERRCODE = '23514';
  END IF;
  IF NEW.event = 'reserved' AND NEW.purpose = 'evaluation' THEN
    IF NOT NEW.attempt_id = ANY (study.attempt_ids) THEN
      RAISE EXCEPTION 'holdout attempt was not declared' USING ERRCODE = '23514';
    END IF;
    -- A reservation gives the holdout back only when it was cancelled before its labels were read.
    IF EXISTS (SELECT 1 FROM domain_holdout_events r
        WHERE (r.organization_id, r.project_id, r.study_id, r.event, r.purpose) = (NEW.organization_id, NEW.project_id, NEW.study_id, 'reserved', 'evaluation')
          AND (EXISTS (SELECT 1 FROM domain_holdout_events l WHERE (l.organization_id, l.project_id, l.study_id, l.event, l.attempt_id)
                 = (r.organization_id, r.project_id, r.study_id, 'labels_read', r.attempt_id))
            OR NOT EXISTS (SELECT 1 FROM domain_holdout_events o WHERE (o.organization_id, o.project_id, o.study_id, o.event, o.attempt_id, o.status)
                 = (r.organization_id, r.project_id, r.study_id, 'outcome', r.attempt_id, 'cancelled')))) THEN
      RAISE EXCEPTION 'holdout is already reserved' USING ERRCODE = '23505';
    END IF;
  END IF;
  IF NEW.event = 'reserved' AND NEW.purpose = 'reproduction' AND NOT EXISTS (SELECT 1 FROM domain_holdout_events e
      WHERE (e.organization_id, e.project_id, e.study_id, e.event, e.attempt_id, e.status)
        = (NEW.organization_id, NEW.project_id, NEW.study_id, 'outcome', NEW.reproduces, 'completed')) THEN
    RAISE EXCEPTION 'holdout reproduction has no completed original' USING ERRCODE = '23514';
  END IF;
  IF NEW.event = 'cohort_approved' AND NEW.actor_id = study.registered_by THEN
    RAISE EXCEPTION 'holdout cohort needs an independent reviewer' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_holdout_event_guard BEFORE INSERT OR UPDATE OR DELETE ON "domain_holdout_events" FOR EACH ROW EXECUTE FUNCTION gefi_holdout_event_guard();--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['domain_holdout_studies','domain_holdout_events','domain_holdout_labels'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY gefi_tenant_isolation ON %I USING (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''gefi.organization_id'', true), '''')::uuid)', t);
 END LOOP;
END $$;
--> statement-breakpoint
-- Exposure first: a label row is readable only after a transaction that recorded the read has committed. A transaction
-- that records the read and then looks at the labels, meaning to roll back, sees nothing.
CREATE POLICY "gefi_holdout_labels_after_exposure" ON "domain_holdout_labels" AS RESTRICTIVE FOR SELECT USING (EXISTS (
  SELECT 1 FROM domain_holdout_events e WHERE e.organization_id = domain_holdout_labels.organization_id
    AND e.project_id = domain_holdout_labels.project_id AND e.study_id = domain_holdout_labels.study_id
    AND e.event = 'labels_read' AND e.recorded_xact <> pg_current_xact_id()));
