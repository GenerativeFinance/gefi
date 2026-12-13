CREATE FUNCTION gefi_governance_decision_binding() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE reviewed governance_reviews;
BEGIN
 SELECT * INTO reviewed FROM governance_reviews WHERE id=NEW.review_id AND organization_id=NEW.organization_id;
 IF NOT FOUND OR NEW.actor_id=reviewed.requested_by OR NOT (reviewed.reviewer_ids ? NEW.actor_id)
 OR NEW.payload->>'scopeHash' IS DISTINCT FROM reviewed.scope_hash
 OR COALESCE(NEW.payload->>'decision', '') NOT IN ('approve', 'reject')
 THEN RAISE EXCEPTION 'decision differs from its independent review scope' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER governance_decision_binding BEFORE INSERT ON governance_events
 FOR EACH ROW WHEN (NEW.kind='decision.recorded') EXECUTE FUNCTION gefi_governance_decision_binding();
--> statement-breakpoint
CREATE FUNCTION gefi_release_review_binding() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE reviewed governance_reviews;
DECLARE current_version integer;
BEGIN
 SELECT * INTO reviewed FROM governance_reviews WHERE id=NEW.review_id AND organization_id=NEW.organization_id;
 IF NOT FOUND
 OR NEW.monitoring_policy_digest IS DISTINCT FROM reviewed.scope->'observation'->>'monitoringPolicyDigest'
 OR EXISTS (
   SELECT 1 FROM jsonb_array_elements_text(reviewed.reviewer_ids) AS members(reviewer_id)
   WHERE NOT EXISTS (
     SELECT 1 FROM governance_events e
     WHERE e.review_id=reviewed.id AND e.organization_id=reviewed.organization_id AND e.actor_id=members.reviewer_id
       AND e.kind='decision.recorded' AND e.payload->>'decision'='approve'
       AND e.payload->>'scopeHash'=reviewed.scope_hash
   )
 )
 THEN RAISE EXCEPTION 'release differs from the approved review scope' USING ERRCODE='23514'; END IF;

 -- Historical rollback is revalidated by the API against its original review, policy and target.
 IF NEW.action <> 'rollback' THEN
   SELECT version INTO current_version FROM models
   WHERE id=reviewed.model_id AND organization_id=reviewed.organization_id FOR SHARE;
   IF NOT FOUND OR current_version::text IS DISTINCT FROM reviewed.scope->>'modelVersion'
   THEN RAISE EXCEPTION 'release model version is stale' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER release_review_binding BEFORE INSERT ON release_authorizations
 FOR EACH ROW WHEN (NEW.status='authorized') EXECUTE FUNCTION gefi_release_review_binding();
