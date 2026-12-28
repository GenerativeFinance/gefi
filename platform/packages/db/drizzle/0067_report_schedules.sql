-- #1554: schedules for recurring reports, and the one report issued for each period. They use the report history table, under ids of
-- their own ("schedule-…"). Nothing here starts a job or sends anything.
ALTER TABLE domain_report_records DROP CONSTRAINT domain_report_record_shape;
--> statement-breakpoint
ALTER TABLE domain_report_records ADD CONSTRAINT domain_report_record_shape CHECK (
	"sequence" > 0 AND "report_id" ~ '^[A-Za-z0-9_-]{1,128}$' AND "idempotency_key" ~ '^[A-Za-z0-9:_-]{1,128}$'
	AND "record_digest" ~ '^[0-9a-f]{64}$' AND "input_hash" ~ '^[0-9a-f]{64}$'
	AND ("previous_digest" IS NULL) = ("sequence" = 1) AND ("previous_digest" IS NULL OR "previous_digest" ~ '^[0-9a-f]{64}$')
	AND "kind" IN ('issue','review','withdrawal','copy','copy_review','revocation','opening','acknowledgment','question','hold','release','schedule','occurrence')
	AND ("kind" IN ('schedule','occurrence')) = ("report_id" LIKE 'schedule-%')
	AND ("subject_digest" IS NULL OR "subject_digest" ~ '^[0-9a-f]{64}$')
	AND ("kind" IN ('issue','review','copy','copy_review','opening','hold','release','occurrence')) = ("subject_digest" IS NOT NULL)
	AND ("kind" IN ('copy','copy_review','revocation','opening','acknowledgment')) = ("copy_id" IS NOT NULL)
	AND ("kind" IN ('copy_review','opening','occurrence')) = ("outcome" IS NOT NULL)
	AND ("kind" <> 'copy_review' OR "outcome" IN ('approve','reject'))
	AND ("kind" <> 'occurrence' OR "outcome" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
	AND ("record" IS NULL OR jsonb_typeof("record") = 'object'));
--> statement-breakpoint
-- One report per schedule and period, however many processes ask for it.
CREATE UNIQUE INDEX "domain_report_record_period" ON "domain_report_records" ("organization_id","report_id","outcome") WHERE "kind" = 'occurrence';
--> statement-breakpoint
CREATE FUNCTION gefi_report_schedule_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous domain_report_records;
BEGIN
  IF NEW.record IS NULL THEN RAISE EXCEPTION 'a report record starts with its content' USING ERRCODE = '23514'; END IF;
  SELECT * INTO previous FROM domain_report_records
    WHERE organization_id = NEW.organization_id AND report_id = NEW.report_id ORDER BY sequence DESC LIMIT 1;
  IF NEW.sequence <> coalesce(previous.sequence, 0) + 1 OR NEW.previous_digest IS DISTINCT FROM previous.record_digest THEN
    RAISE EXCEPTION 'report history is sequential' USING ERRCODE = '23505';
  END IF;
  IF (previous.id IS NULL AND NEW.kind <> 'schedule') OR (previous.id IS NOT NULL AND previous.project_id <> NEW.project_id) THEN
    RAISE EXCEPTION 'a schedule starts with its terms and stays in its project' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'occurrence' AND (NEW.record->>'period' IS DISTINCT FROM NEW.outcome OR NOT EXISTS (SELECT 1 FROM domain_report_records issued
      WHERE issued.organization_id = NEW.organization_id AND issued.project_id = NEW.project_id AND issued.kind = 'issue'
      AND issued.report_id = NEW.record->>'reportId' AND issued.subject_digest = NEW.subject_digest)) THEN
    RAISE EXCEPTION 'a period names a report of this project' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER domain_report_record_rules ON domain_report_records;
--> statement-breakpoint
CREATE TRIGGER domain_report_record_rules BEFORE INSERT ON domain_report_records
  FOR EACH ROW WHEN (NEW.kind NOT IN ('schedule','occurrence')) EXECUTE FUNCTION gefi_report_record_rules();
--> statement-breakpoint
CREATE TRIGGER domain_report_schedule_rules BEFORE INSERT ON domain_report_records
  FOR EACH ROW WHEN (NEW.kind IN ('schedule','occurrence')) EXECUTE FUNCTION gefi_report_schedule_rules();
