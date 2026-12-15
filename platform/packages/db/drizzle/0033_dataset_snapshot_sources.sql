-- #1252: the source-terms register entry, terms version and retrieval each new snapshot was admitted under.
-- SnapshotBody and its digest are unchanged; snapshots admitted before this table read "source not recorded".
CREATE TABLE "domain_dataset_snapshot_sources" (
	"id" text NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"dataset_id" text NOT NULL,
	"source_id" text NOT NULL CHECK ("source_id" ~ '^[A-Za-z0-9_-]{1,128}$'),
	"terms_version" text NOT NULL CHECK ("terms_version" ~ '^[A-Za-z0-9_-]{1,128}$'),
	"retrieved_at" timestamp with time zone NOT NULL,
	"retrieved_by" text NOT NULL CHECK (length("retrieved_by") BETWEEN 1 AND 256),
	"locator" text NOT NULL CHECK (length("locator") BETWEEN 1 AND 2048),
	"retrieved_sha256" text NOT NULL CHECK ("retrieved_sha256" ~ '^[a-f0-9]{64}$'),
	"recorded_by" text NOT NULL CHECK (length("recorded_by") > 0),
	CONSTRAINT "domain_dataset_snapshot_sources_organization_id_id_pk" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "domain_dataset_snapshot_source_snapshot" FOREIGN KEY ("organization_id","project_id","dataset_id","id")
		REFERENCES "public"."domain_dataset_snapshots"("organization_id","project_id","dataset_id","id")
);
--> statement-breakpoint
CREATE TRIGGER domain_dataset_snapshot_source_owner BEFORE INSERT ON domain_dataset_snapshot_sources
  FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER domain_dataset_snapshot_source_immutable BEFORE UPDATE OR DELETE ON domain_dataset_snapshot_sources
  FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
