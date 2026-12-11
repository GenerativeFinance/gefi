ALTER TABLE "models" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "models" ADD COLUMN "input_hash" text;--> statement-breakpoint
ALTER TABLE "models" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "model_idempotency_complete" CHECK ((idempotency_key IS NULL) = (input_hash IS NULL));--> statement-breakpoint
CREATE UNIQUE INDEX "model_creation_idempotency" ON "models" ("organization_id", "created_by", "idempotency_key") NULLS NOT DISTINCT WHERE idempotency_key IS NOT NULL;--> statement-breakpoint
ALTER TABLE "scenarios" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "scenarios" ADD COLUMN "input_hash" text;--> statement-breakpoint
ALTER TABLE "scenarios" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "scenarios" ADD CONSTRAINT "scenario_idempotency_complete" CHECK ((idempotency_key IS NULL) = (input_hash IS NULL));--> statement-breakpoint
CREATE UNIQUE INDEX "scenario_creation_idempotency" ON "scenarios" ("model_id", "created_by", "idempotency_key") NULLS NOT DISTINCT WHERE idempotency_key IS NOT NULL;
