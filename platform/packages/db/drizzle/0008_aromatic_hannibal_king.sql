CREATE TABLE "billing_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"provider_event_id" text NOT NULL,
	"body_hash" text NOT NULL,
	"state" text NOT NULL,
	"reason" text NOT NULL,
	"receipt" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_events_provider_event_id_unique" UNIQUE("provider_event_id")
);
--> statement-breakpoint
CREATE TABLE "billing_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"provider_reference" text NOT NULL,
	"invoice_reference" text,
	"amount" integer NOT NULL,
	"currency" text NOT NULL,
	"units" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"state" text NOT NULL,
	"revision" integer NOT NULL,
	"lease_token" text,
	"lease_until" timestamp with time zone,
	"session_id" text,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"model_id" uuid,
	"kind" text NOT NULL,
	"tier" text NOT NULL,
	"price_id" text NOT NULL,
	"provider_product_id" text NOT NULL,
	"currency" text NOT NULL,
	"unit_amount" integer NOT NULL,
	"active" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"provider_id" text NOT NULL,
	"state" text NOT NULL,
	"sequence" integer NOT NULL,
	"paid" boolean NOT NULL,
	"held" boolean NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_subscriptions_operation_id_unique" UNIQUE("operation_id"),
	CONSTRAINT "billing_subscriptions_provider_id_unique" UNIQUE("provider_id")
);
--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_operation_id_billing_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."billing_operations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_ledger" ADD CONSTRAINT "billing_ledger_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_ledger" ADD CONSTRAINT "billing_ledger_operation_id_billing_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."billing_operations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_ledger" ADD CONSTRAINT "billing_ledger_subscription_id_billing_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."billing_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_operations" ADD CONSTRAINT "billing_operations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_operations" ADD CONSTRAINT "billing_operations_product_id_billing_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."billing_products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_products" ADD CONSTRAINT "billing_products_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_products" ADD CONSTRAINT "billing_products_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_operation_id_billing_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."billing_operations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_money_receipt" ON "billing_ledger" USING btree ("kind","provider_reference");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_operation_key" ON "billing_operations" USING btree ("organization_id","idempotency_key");
--> statement-breakpoint
ALTER TABLE billing_products ADD CONSTRAINT billing_product_owner UNIQUE(id,organization_id);
ALTER TABLE billing_products ADD CONSTRAINT billing_model_owner FOREIGN KEY(model_id,organization_id) REFERENCES models(id,organization_id);
ALTER TABLE billing_products ADD CONSTRAINT billing_product_price CHECK(kind IN ('platform','model','data') AND (kind='platform' AND model_id IS NULL OR kind IN ('model','data') AND model_id IS NOT NULL) AND currency ~ '^[A-Z]{3}$' AND unit_amount>=0 AND length(price_id) BETWEEN 1 AND 128 AND length(provider_product_id) BETWEEN 1 AND 128 AND length(tier) BETWEEN 1 AND 128);
ALTER TABLE billing_operations ADD CONSTRAINT billing_operation_owner UNIQUE(id,organization_id);
ALTER TABLE billing_operations ADD CONSTRAINT billing_operation_product FOREIGN KEY(product_id,organization_id) REFERENCES billing_products(id,organization_id);
ALTER TABLE billing_operations ADD CONSTRAINT billing_operation_state CHECK(state IN ('pending','inflight','uncertain','completed') AND revision>0 AND input_hash ~ '^[0-9a-f]{64}$' AND ((state='inflight' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (state<>'inflight' AND lease_token IS NULL AND lease_until IS NULL)) AND (state<>'completed' OR session_id IS NOT NULL AND result IS NOT NULL));
CREATE UNIQUE INDEX billing_session_once ON billing_operations(session_id) WHERE session_id IS NOT NULL;
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscription_owner UNIQUE(id,organization_id,operation_id);
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscription_operation FOREIGN KEY(operation_id,organization_id) REFERENCES billing_operations(id,organization_id);
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscription_state CHECK(state IN ('active','past_due','canceled','incomplete','unpaid') AND sequence>0);
ALTER TABLE billing_events ADD CONSTRAINT billing_event_operation FOREIGN KEY(operation_id,organization_id) REFERENCES billing_operations(id,organization_id);
ALTER TABLE billing_events ADD CONSTRAINT billing_event_state CHECK(state IN ('received','blocked','accepted') AND body_hash ~ '^[0-9a-f]{64}$' AND (state<>'accepted' OR receipt IS NOT NULL));
ALTER TABLE billing_ledger ADD CONSTRAINT billing_ledger_owner FOREIGN KEY(subscription_id,organization_id,operation_id) REFERENCES billing_subscriptions(id,organization_id,operation_id);
ALTER TABLE billing_ledger ADD CONSTRAINT billing_ledger_state CHECK(kind IN ('invoice','refund','usage','payout') AND amount>=0 AND units>=0 AND currency ~ '^[A-Z]{3}$' AND (kind='refund' AND invoice_reference IS NOT NULL OR kind<>'refund' AND invoice_reference IS NULL));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['billing_products','billing_operations','billing_subscriptions','billing_events','billing_ledger'] LOOP
 EXECUTE format('CREATE TRIGGER billing_tenant BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()',t);
 END LOOP;
END $$;
CREATE TRIGGER immutable_billing_ledger BEFORE UPDATE OR DELETE ON billing_ledger FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt();
CREATE FUNCTION gefi_billing_operation_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.state='completed' OR NEW.revision<=OLD.revision OR NEW.id<>OLD.id OR NEW.organization_id<>OLD.organization_id OR NEW.product_id<>OLD.product_id OR NEW.idempotency_key<>OLD.idempotency_key OR NEW.input_hash<>OLD.input_hash OR NEW.snapshot IS DISTINCT FROM OLD.snapshot THEN RAISE EXCEPTION 'billing operation history violation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_operation_history BEFORE UPDATE ON billing_operations FOR EACH ROW EXECUTE FUNCTION gefi_billing_operation_history();
CREATE FUNCTION gefi_billing_event_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.state='accepted' OR NEW.id<>OLD.id OR NEW.organization_id<>OLD.organization_id OR NEW.operation_id<>OLD.operation_id OR NEW.provider_event_id<>OLD.provider_event_id OR NEW.body_hash<>OLD.body_hash THEN RAISE EXCEPTION 'billing event history violation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_event_history BEFORE UPDATE ON billing_events FOR EACH ROW EXECUTE FUNCTION gefi_billing_event_history();
CREATE FUNCTION gefi_billing_subscription_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.id<>OLD.id OR NEW.organization_id<>OLD.organization_id OR NEW.operation_id<>OLD.operation_id OR NEW.provider_id<>OLD.provider_id OR NEW.sequence<OLD.sequence
 OR (OLD.state='canceled' AND NEW.state<>'canceled')
 OR (NEW.sequence=OLD.sequence AND (NEW.state<>OLD.state OR NEW.paid<>OLD.paid OR NEW.valid_until IS DISTINCT FROM OLD.valid_until OR OLD.held AND NOT NEW.held)) THEN RAISE EXCEPTION 'billing subscription order/history violation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_subscription_history BEFORE UPDATE ON billing_subscriptions FOR EACH ROW EXECUTE FUNCTION gefi_billing_subscription_history();
CREATE FUNCTION gefi_billing_paid_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM billing_events e WHERE e.operation_id=NEW.operation_id AND e.state='accepted' AND e.receipt->>'subscriptionId'=NEW.provider_id AND (e.receipt->>'sequence')::integer=NEW.sequence AND e.receipt->>'status'=NEW.state AND (e.receipt->>'paid')::boolean=NEW.paid AND (e.receipt->>'periodEnd')::bigint=extract(epoch from NEW.valid_until)::bigint AND (NOT NEW.paid OR EXISTS(SELECT 1 FROM billing_ledger money JOIN billing_operations op ON op.id=money.operation_id WHERE money.operation_id=NEW.operation_id AND money.kind='invoice' AND money.provider_reference=e.receipt->>'currentInvoiceReference' AND money.amount=(op.snapshot->>'unitAmount')::integer AND money.currency=op.snapshot->>'currency'))) THEN RAISE EXCEPTION 'subscription lacks accepted provider receipt' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER billing_paid_receipt AFTER INSERT OR UPDATE ON billing_subscriptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_billing_paid_receipt();
CREATE FUNCTION gefi_billing_refund_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE invoiced bigint; refunded bigint;
BEGIN
 IF NEW.kind='refund' THEN
 SELECT amount INTO invoiced FROM billing_ledger WHERE kind='invoice' AND provider_reference=NEW.invoice_reference AND operation_id=NEW.operation_id AND currency=NEW.currency;
 SELECT coalesce(sum(amount),0) INTO refunded FROM billing_ledger WHERE kind='refund' AND invoice_reference=NEW.invoice_reference;
 IF invoiced IS NULL OR refunded>invoiced THEN RAISE EXCEPTION 'refund exceeds accepted invoice' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER billing_refund_limit AFTER INSERT ON billing_ledger DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gefi_billing_refund_limit();
