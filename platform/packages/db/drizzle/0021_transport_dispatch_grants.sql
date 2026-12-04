CREATE TABLE "transport_dispatch_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"grant_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"attempt_number" integer NOT NULL,
	"nonce_hash" text NOT NULL,
	"transport_epoch" text NOT NULL,
	"opened_by" text NOT NULL,
	"lease_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "transport_dispatch_attempt_fence" UNIQUE("grant_id","attempt_number"),
	CONSTRAINT "transport_dispatch_attempt_nonce" UNIQUE("nonce_hash"),
	CONSTRAINT "transport_dispatch_attempt_owner" UNIQUE("id","organization_id","grant_id")
);
--> statement-breakpoint
CREATE TABLE "transport_dispatch_grants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"grant_key" text NOT NULL,
	"input_hash" text NOT NULL,
	"binding" jsonb NOT NULL,
	"binding_hash" text NOT NULL,
	"artifact_digest" text NOT NULL,
	"recipient_fingerprint" text NOT NULL,
	"worker_subject" text NOT NULL,
	"max_attempts" integer NOT NULL,
	"issued_by" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "transport_dispatch_grant_key" UNIQUE("release_id","grant_key"),
	CONSTRAINT "transport_dispatch_grant_owner" UNIQUE("id","organization_id","release_id")
);
--> statement-breakpoint
CREATE TABLE "transport_dispatch_outcomes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"grant_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"detail_code" text NOT NULL,
	"recorded_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "transport_dispatch_outcome_attempt" UNIQUE("attempt_id")
);
--> statement-breakpoint
ALTER TABLE "transport_dispatch_attempts" ADD CONSTRAINT "transport_dispatch_attempts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_dispatch_attempts" ADD CONSTRAINT "transport_dispatch_attempt_grant" FOREIGN KEY ("grant_id","organization_id","release_id") REFERENCES "public"."transport_dispatch_grants"("id","organization_id","release_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_dispatch_grants" ADD CONSTRAINT "transport_dispatch_grants_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_dispatch_grants" ADD CONSTRAINT "transport_dispatch_grants_issued_by_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_dispatch_grants" ADD CONSTRAINT "transport_dispatch_grant_release" FOREIGN KEY ("release_id","organization_id","scope_id") REFERENCES "public"."privacy_releases"("id","organization_id","scope_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_dispatch_outcomes" ADD CONSTRAINT "transport_dispatch_outcomes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_dispatch_outcomes" ADD CONSTRAINT "transport_dispatch_outcome_owner" FOREIGN KEY ("attempt_id","organization_id","grant_id") REFERENCES "public"."transport_dispatch_attempts"("id","organization_id","grant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Public transport dispatch grants (#79/#76). Every row is append-only. A grant can exist only once its
-- privacy release is already charged as possible or disclosed, so no attempt can open without a committed
-- exposure. Attempts and outcomes are observations: they never confirm, cancel or refund the release.
ALTER TABLE "transport_dispatch_grants" ADD CONSTRAINT "valid_transport_dispatch_grant" CHECK ((
  grant_key ~ '^[A-Za-z0-9:_-]{1,128}$' AND input_hash ~ '^[a-f0-9]{64}$' AND binding_hash ~ '^[a-f0-9]{64}$'
  AND artifact_digest ~ '^[a-f0-9]{64}$' AND recipient_fingerprint ~ '^[a-f0-9]{64}$'
  AND worker_subject ~ '^github\|[1-9][0-9]*$' AND max_attempts BETWEEN 1 AND 5
  AND expires_at > created_at AND expires_at <= created_at + interval '24 hours'
  AND jsonb_typeof(binding) = 'object' AND NOT jsonb_path_exists(binding, '$.* ? (@.type() != "string")')
  AND binding ?& ARRAY['profile','transportRoundId','contextDigest','rosterDigest','policyDigest','coordinatorFingerprint',
    'recipientRole','recipientFingerprint','artifactDigest','relation','transportReleaseId','ledgerReleaseId']
  AND binding - ARRAY['profile','transportRoundId','contextDigest','rosterDigest','policyDigest','coordinatorFingerprint',
    'recipientRole','recipientFingerprint','artifactDigest','relation','transportReleaseId','ledgerReleaseId'] = '{}'::jsonb
  AND binding->>'profile' = 'public-artifact-transport-component-v1'
  AND binding->>'relation' = 'transported_bytes_only_unverified_relation'
  AND binding->>'transportReleaseId' = 'public-transport-delivery-v1'
  AND binding->>'transportRoundId' ~ '^[A-Za-z0-9_-]{1,128}$'
  AND binding->>'contextDigest' ~ '^[a-f0-9]{64}$' AND binding->>'rosterDigest' ~ '^[a-f0-9]{64}$'
  AND binding->>'policyDigest' ~ '^[a-f0-9]{64}$' AND binding->>'coordinatorFingerprint' ~ '^[a-f0-9]{64}$'
  AND binding->>'recipientRole' IN ('recipient-1','recipient-2','recipient-3')
  AND binding->>'recipientFingerprint' = recipient_fingerprint
  AND binding->>'coordinatorFingerprint' <> recipient_fingerprint
  AND binding->>'artifactDigest' = artifact_digest
  AND binding->>'ledgerReleaseId' = release_id::text
) IS TRUE);
--> statement-breakpoint
ALTER TABLE "transport_dispatch_attempts" ADD CONSTRAINT "valid_transport_dispatch_attempt" CHECK ((
  attempt_number BETWEEN 1 AND 5 AND nonce_hash ~ '^[a-f0-9]{64}$' AND transport_epoch ~ '^[a-f0-9]{32}$'
  AND opened_by ~ '^github\|[1-9][0-9]*$'
  AND lease_until > created_at AND lease_until <= created_at + interval '30 seconds'
) IS TRUE);
--> statement-breakpoint
ALTER TABLE "transport_dispatch_outcomes" ADD CONSTRAINT "valid_transport_dispatch_outcome" CHECK ((
  outcome IN ('not_sent','handed_off','send_error','lease_expired_unknown') AND detail_code ~ '^[a-z_]{1,64}$'
  AND recorded_by ~ '^(github\|[1-9][0-9]*|system:lease_expiry)$'
  AND (outcome = 'lease_expired_unknown') = (recorded_by = 'system:lease_expiry')
) IS TRUE);
--> statement-breakpoint
CREATE FUNCTION gefi_transport_grant_admission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF abs(extract(epoch FROM NEW.created_at - clock_timestamp())) > 120
    OR NEW.expires_at > clock_timestamp() + interval '24 hours' THEN
    RAISE EXCEPTION 'transport grant time is not current' USING ERRCODE = '23514';
  END IF;
  -- The exposure is charged before any grant: the release must already be possible or disclosed.
  IF NOT EXISTS (
    SELECT 1 FROM privacy_releases release
    WHERE release.id = NEW.release_id AND release.organization_id = NEW.organization_id AND release.scope_id = NEW.scope_id
      AND release.state IN ('possible','disclosed') AND release.artifact_digest = NEW.artifact_digest
  ) THEN
    RAISE EXCEPTION 'transport grant requires a charged release for the same artifact' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.organization_id = NEW.organization_id AND m.user_id = NEW.issued_by AND m.role IN ('owner','admin','developer')
      AND u.disabled_at IS NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.organization_id = NEW.organization_id AND u.identity_subject = NEW.worker_subject AND u.disabled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'transport grant issuer or worker is not a current member' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE FUNCTION gefi_transport_attempt_admission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target transport_dispatch_grants;
BEGIN
  SELECT * INTO target FROM transport_dispatch_grants
    WHERE id = NEW.grant_id AND organization_id = NEW.organization_id AND release_id = NEW.release_id;
  IF NOT FOUND OR NEW.opened_by <> target.worker_subject OR NEW.attempt_number > target.max_attempts
    OR clock_timestamp() >= target.expires_at OR abs(extract(epoch FROM NEW.created_at - clock_timestamp())) > 120 THEN
    RAISE EXCEPTION 'transport attempt is outside its grant' USING ERRCODE = '23514';
  END IF;
  -- The lease is bounded by the database clock, whatever the API host's clock says.
  IF NEW.lease_until <= clock_timestamp() OR NEW.lease_until > clock_timestamp() + interval '30 seconds' THEN
    RAISE EXCEPTION 'transport attempt lease is not current' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.organization_id = NEW.organization_id AND u.identity_subject = NEW.opened_by AND u.disabled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'transport attempt worker is not a current member' USING ERRCODE = '23514';
  END IF;
  -- The fence is dense, and every earlier attempt is settled before the next one opens.
  IF NEW.attempt_number <> 1 + (SELECT count(*) FROM transport_dispatch_attempts WHERE grant_id = NEW.grant_id)
    OR EXISTS (
      SELECT 1 FROM transport_dispatch_attempts earlier
      WHERE earlier.grant_id = NEW.grant_id
        AND NOT EXISTS (SELECT 1 FROM transport_dispatch_outcomes o WHERE o.attempt_id = earlier.id)
    ) THEN
    RAISE EXCEPTION 'transport attempt fence is not current' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM privacy_releases release
    WHERE release.id = NEW.release_id AND release.organization_id = NEW.organization_id AND release.state IN ('possible','disclosed')
  ) THEN
    RAISE EXCEPTION 'transport attempt requires a charged release' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE FUNCTION gefi_transport_outcome_admission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target transport_dispatch_attempts;
BEGIN
  SELECT * INTO target FROM transport_dispatch_attempts
    WHERE id = NEW.attempt_id AND organization_id = NEW.organization_id AND grant_id = NEW.grant_id;
  IF NOT FOUND OR abs(extract(epoch FROM NEW.created_at - clock_timestamp())) > 120 THEN
    RAISE EXCEPTION 'transport outcome has no attempt' USING ERRCODE = '23514';
  END IF;
  -- Only the lease holder reports an outcome; the server records unknown only after the lease has expired.
  IF (NEW.outcome = 'lease_expired_unknown' AND clock_timestamp() < target.lease_until)
    OR (NEW.outcome <> 'lease_expired_unknown' AND NEW.recorded_by <> target.opened_by) THEN
    RAISE EXCEPTION 'transport outcome is not admissible for this attempt' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['transport_dispatch_grants', 'transport_dispatch_attempts', 'transport_dispatch_outcomes'] LOOP
    EXECUTE format('CREATE TRIGGER transport_dispatch_owner BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gefi_governance_scope()', table_name);
    EXECUTE format('CREATE TRIGGER transport_dispatch_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gefi_immutable_receipt()', table_name);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE TRIGGER transport_dispatch_grant_admission BEFORE INSERT ON transport_dispatch_grants
  FOR EACH ROW EXECUTE FUNCTION gefi_transport_grant_admission();
--> statement-breakpoint
CREATE TRIGGER transport_dispatch_attempt_admission BEFORE INSERT ON transport_dispatch_attempts
  FOR EACH ROW EXECUTE FUNCTION gefi_transport_attempt_admission();
--> statement-breakpoint
CREATE TRIGGER transport_dispatch_outcome_admission BEFORE INSERT ON transport_dispatch_outcomes
  FOR EACH ROW EXECUTE FUNCTION gefi_transport_outcome_admission();
