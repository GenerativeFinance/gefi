-- #1525: the bytes of run outputs, kept beside the receipts that refer to them (decision 1256-7). A key ends in the
-- digest of its bytes and is written once, so nothing can put other bytes under a published key.
CREATE TABLE "domain_run_output_objects" (
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id"),
	"key" text NOT NULL CHECK ("key" ~ '^[a-f0-9]{64}/[a-f0-9]{64}/[a-f0-9]{64}$'),
	"bytes" bytea NOT NULL CHECK (octet_length("bytes") <= 33554432),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_run_output_objects_pk" PRIMARY KEY ("organization_id","key"),
	CONSTRAINT "domain_run_output_object_digest" CHECK (right("key", 64) = encode(sha256("bytes"), 'hex'))
);
--> statement-breakpoint
CREATE FUNCTION gefi_run_output_object_write_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'run output bytes are written once' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
-- Deleting stays possible: the clean-up removes bytes that no receipt refers to.
CREATE TRIGGER gefi_run_output_object_write_once BEFORE UPDATE ON "domain_run_output_objects" FOR EACH ROW EXECUTE FUNCTION gefi_run_output_object_write_once();--> statement-breakpoint
ALTER TABLE "domain_run_output_objects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "domain_run_output_objects" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY gefi_tenant_isolation ON "domain_run_output_objects"
	USING (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid)
	WITH CHECK (organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid);
