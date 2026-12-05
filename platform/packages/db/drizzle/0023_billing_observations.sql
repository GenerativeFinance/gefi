CREATE TABLE "billing_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"account_id" text NOT NULL,
	"mode" text NOT NULL,
	"session_id" text NOT NULL,
	"subscription_id" text NOT NULL,
	"objects" jsonb NOT NULL,
	"observation" jsonb NOT NULL,
	"observation_hash" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"compared_to" uuid,
	"comparison" text NOT NULL,
	"decision" text NOT NULL,
	"reason" text NOT NULL,
	"effective" boolean NOT NULL,
	"entitlement" jsonb NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "billing_events" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_events" ADD COLUMN "next_attempt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "billing_observations" ADD CONSTRAINT "billing_observations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_observations" ADD CONSTRAINT "billing_observations_operation_id_billing_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."billing_operations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_observations" ADD CONSTRAINT "billing_observations_event_id_billing_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_observation_fence" ON "billing_observations" USING btree ("operation_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_observation_once" ON "billing_observations" USING btree ("event_id","observation_hash");--> statement-breakpoint
ALTER TABLE billing_events ADD CONSTRAINT billing_event_owner UNIQUE(id,organization_id,operation_id);
ALTER TABLE billing_events ADD CONSTRAINT billing_event_retry CHECK(attempts>=0 AND (state<>'accepted' OR next_attempt_at IS NULL));
ALTER TABLE billing_observations ADD CONSTRAINT billing_observation_owner UNIQUE(id,operation_id);
ALTER TABLE billing_observations ADD CONSTRAINT billing_observation_operation FOREIGN KEY(operation_id,organization_id) REFERENCES billing_operations(id,organization_id);
ALTER TABLE billing_observations ADD CONSTRAINT billing_observation_event FOREIGN KEY(event_id,organization_id,operation_id) REFERENCES billing_events(id,organization_id,operation_id);
ALTER TABLE billing_observations ADD CONSTRAINT billing_observation_compared FOREIGN KEY(compared_to,operation_id) REFERENCES billing_observations(id,operation_id);
ALTER TABLE billing_observations ADD CONSTRAINT billing_observation_state CHECK(
 revision>0 AND mode IN ('test','live') AND observation_hash ~ '^[0-9a-f]{64}$'
 AND length(account_id) BETWEEN 1 AND 128 AND length(session_id) BETWEEN 1 AND 128 AND length(subscription_id) BETWEEN 1 AND 128
 AND comparison IN ('first','newer','same','older','conflict','not_compared')
 AND decision IN ('granted','revoked','held','unchanged','stale_ignored','blocked')
 AND (compared_to IS NULL) = (comparison IN ('first','not_compared'))
 AND (NOT effective OR (comparison IN ('first','newer') AND decision<>'blocked'))
 AND (comparison<>'older' OR decision='stale_ignored') AND (comparison<>'conflict' OR decision IN ('held','blocked')));
CREATE TRIGGER billing_tenant BEFORE INSERT OR UPDATE ON billing_observations FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope();
CREATE TRIGGER immutable_billing_observation BEFORE UPDATE OR DELETE ON billing_observations FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
-- The fence is contiguous per operation: concurrent API processes serialize on the tenant lock, so a gap or reuse is a bug.
CREATE FUNCTION gefi_billing_observation_fence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.revision<>(SELECT coalesce(max(revision),0)+1 FROM billing_observations WHERE operation_id=NEW.operation_id) THEN
  RAISE EXCEPTION 'billing observation fence violation' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_observation_fence BEFORE INSERT ON billing_observations FOR EACH ROW EXECUTE FUNCTION gefi_billing_observation_fence();
-- An effective observation is the evidence behind the current subscription state: its trigger event must be accepted with it.
CREATE FUNCTION gefi_billing_effective_observation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.effective AND NOT EXISTS(SELECT 1 FROM billing_events e JOIN billing_subscriptions s ON s.operation_id=e.operation_id
   WHERE e.id=NEW.event_id AND e.state='accepted' AND s.provider_id=NEW.subscription_id AND s.sequence=(NEW.entitlement->>'sequence')::integer) THEN
  RAISE EXCEPTION 'effective observation lacks accepted event and subscription revision' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER billing_effective_observation AFTER INSERT ON billing_observations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_billing_effective_observation();
