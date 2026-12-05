CREATE TABLE "release_executions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"authorization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"action" text NOT NULL,
	"environment" text NOT NULL,
	"artifact_digest" text NOT NULL,
	"reported_artifact_digest" text,
	"deployment_ref" text,
	"detail_code" text NOT NULL,
	"recorded_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "release_executions" ADD CONSTRAINT "release_executions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "release_execution_dispatch_once" ON "release_executions" USING btree ("authorization_id") WHERE kind = 'dispatched';--> statement-breakpoint
CREATE UNIQUE INDEX "release_execution_outcome_once" ON "release_executions" USING btree ("authorization_id") WHERE kind <> 'dispatched';--> statement-breakpoint
-- #83: durable execution outcomes for release authorizations. Rows are append-only. A row can only describe
-- an authorized release, with that release's exact action, environment and artifact digest; an outcome needs
-- an earlier dispatch. "identity_mismatch" keeps what the adapter claimed without accepting it.
ALTER TABLE release_executions ADD CONSTRAINT release_execution_authorization FOREIGN KEY(authorization_id,organization_id) REFERENCES release_authorizations(id,organization_id);
--> statement-breakpoint
ALTER TABLE release_executions ADD CONSTRAINT release_execution_state CHECK(
 kind IN ('dispatched','completed','failed','identity_mismatch')
 AND action IN ('promote','retire','rollback') AND environment IN ('research','paper')
 AND artifact_digest ~ '^[0-9a-f]{64}$' AND (reported_artifact_digest IS NULL OR reported_artifact_digest ~ '^[0-9a-f]{64}$')
 AND detail_code ~ '^[a-z0-9_]{1,64}$'
 AND (kind <> 'dispatched' OR (deployment_ref IS NULL AND reported_artifact_digest IS NULL))
 AND (kind <> 'completed' OR (deployment_ref IS NOT NULL AND reported_artifact_digest IS NOT NULL AND deployment_ref ~ '^[A-Za-z0-9:._/-]{1,200}$' AND reported_artifact_digest = artifact_digest))
 AND (kind <> 'identity_mismatch' OR reported_artifact_digest IS NOT NULL OR deployment_ref IS NOT NULL));
--> statement-breakpoint
CREATE FUNCTION gefi_release_execution() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE granted release_authorizations;
BEGIN
 SELECT * INTO granted FROM release_authorizations WHERE id=NEW.authorization_id AND organization_id=NEW.organization_id;
 IF granted.status IS DISTINCT FROM 'authorized' OR NEW.action IS DISTINCT FROM granted.action
 OR NEW.environment IS DISTINCT FROM granted.environment OR NEW.artifact_digest IS DISTINCT FROM granted.artifact_digest
 THEN RAISE EXCEPTION 'release execution differs from its authorization' USING ERRCODE='23514'; END IF;
 IF NEW.kind <> 'dispatched' AND NOT EXISTS(SELECT 1 FROM release_executions e WHERE e.authorization_id=NEW.authorization_id AND e.kind='dispatched')
 THEN RAISE EXCEPTION 'release outcome without dispatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER release_execution_binding BEFORE INSERT ON release_executions FOR EACH ROW EXECUTE FUNCTION gefi_release_execution();
--> statement-breakpoint
CREATE TRIGGER governance_tenant BEFORE INSERT ON release_executions FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
--> statement-breakpoint
CREATE TRIGGER immutable_governance BEFORE UPDATE OR DELETE ON release_executions FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
