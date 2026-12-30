-- #1548: the exact input of a project backtest, stored before review so that the reviewer approves what will run.
-- Rows are named by their own digest. A saved definition pins that digest, and domain_approved_runs refuses any other.
CREATE TABLE "domain_backtest_inputs" (
	"organization_id" uuid NOT NULL,
	"project_id" text NOT NULL,
	"input_sha256" text NOT NULL,
	"input" text NOT NULL CHECK (octet_length("input") <= 229376),
	"actor_id" uuid NOT NULL REFERENCES "public"."users"("id"),
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "domain_backtest_inputs_pk" PRIMARY KEY ("organization_id","project_id","input_sha256"),
	CONSTRAINT "domain_backtest_inputs_digest" CHECK ("input_sha256" = encode(sha256(convert_to("input", 'UTF8')), 'hex')),
	CONSTRAINT "domain_backtest_inputs_project" FOREIGN KEY ("organization_id","project_id") REFERENCES "public"."domain_projects"("organization_id","id")
);
--> statement-breakpoint
CREATE FUNCTION gefi_backtest_input_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'backtest inputs are append-only' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER gefi_backtest_input_append_only BEFORE UPDATE OR DELETE ON "domain_backtest_inputs" FOR EACH ROW EXECUTE FUNCTION gefi_backtest_input_append_only();--> statement-breakpoint
ALTER TABLE "domain_backtest_inputs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "domain_backtest_inputs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON "domain_backtest_inputs" USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
--> statement-breakpoint
-- #1518: a leaving organisation prepares no new backtest after its cutoff (0079).
CREATE TRIGGER gefi_refuse_new_work AFTER INSERT ON "domain_backtest_inputs" FOR EACH ROW EXECUTE FUNCTION gefi_refuse_new_work();
