-- #1274 PR 2: forced row-level security for the tables 0035 left as temporary
-- exceptions. None of them has an organization_id column, so each policy
-- derives the tenant from the row it hangs off. The tenant comes from the
-- transaction-local setting gefi.organization_id (see repository.ts); with no
-- setting every policy evaluates to NULL and the row is invisible and unwritable.
--
-- organizations: a tenant sees and may update only its own row. No INSERT or
-- DELETE is possible for gefi_app: creating or removing an organization is
-- provisioning and runs as gefi_operator / gefi_migrator (BYPASSRLS).
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organizations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "organizations"
  USING ("id" = nullif(current_setting('gefi.organization_id', true), '')::uuid)
  WITH CHECK ("id" = nullif(current_setting('gefi.organization_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "gefi_tenant_no_insert" ON "organizations" AS RESTRICTIVE FOR INSERT WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "gefi_tenant_no_delete" ON "organizations" AS RESTRICTIVE FOR DELETE USING (false);--> statement-breakpoint
-- users: a user row is visible to a tenant only through a membership of that
-- tenant. A user can belong to several organizations, so the row is shared,
-- and gefi_app may neither create nor delete it: identity administration is a
-- provisioning action (repository.ts already refuses users/memberships changes
-- with identity_administration_requires_dedicated_repository).
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "gefi_tenant_isolation" ON "users"
  USING (EXISTS (SELECT 1 FROM "memberships" m WHERE m."user_id" = "users"."id"
    AND m."organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid))
  WITH CHECK (EXISTS (SELECT 1 FROM "memberships" m WHERE m."user_id" = "users"."id"
    AND m."organization_id" = nullif(current_setting('gefi.organization_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "gefi_tenant_no_insert" ON "users" AS RESTRICTIVE FOR INSERT WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "gefi_tenant_no_delete" ON "users" AS RESTRICTIVE FOR DELETE USING (false);--> statement-breakpoint
-- Legacy model children: the tenant is the owning model's organization.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['model_versions','scenarios','assumptions','calculations','training_rounds','privacy_budgets','budget_reservations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY gefi_tenant_isolation ON %1$I
      USING (EXISTS (SELECT 1 FROM models m WHERE m.id = %1$I.model_id
        AND m.organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid))
      WITH CHECK (EXISTS (SELECT 1 FROM models m WHERE m.id = %1$I.model_id
        AND m.organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid))$p$, t);
  END LOOP;
END $$;--> statement-breakpoint
-- Legacy round children: the tenant is the organization of the round's model.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['round_manifests','round_roster','client_updates','update_commitments','aggregation_commitments','proof_artifacts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY gefi_tenant_isolation ON %1$I
      USING (EXISTS (SELECT 1 FROM training_rounds r JOIN models m ON m.id = r.model_id WHERE r.id = %1$I.round_id
        AND m.organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid))
      WITH CHECK (EXISTS (SELECT 1 FROM training_rounds r JOIN models m ON m.id = r.model_id WHERE r.id = %1$I.round_id
        AND m.organization_id = nullif(current_setting('gefi.organization_id', true), '')::uuid))$p$, t);
  END LOOP;
END $$;
