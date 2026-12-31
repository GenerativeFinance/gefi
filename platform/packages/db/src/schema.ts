import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  doublePrecision,
  uniqueIndex,
  index,
  primaryKey,
  foreignKey,
  unique,
} from "drizzle-orm/pg-core";

/** Tenancy */
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** The cutoff of a leaving organisation: no new work or access after it (#1518). */
  frozenAt: timestamp("frozen_at", { withTimezone: true }),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  identitySubject: text("identity_subject").unique(),
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role").notNull(), // owner | admin | analyst | developer | regulator
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set, with the role `removed`, when the member is removed (#1276, migration 0047). */
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("membership_org_user").on(t.organizationId, t.userId)],
);

/** One browser sign-in (#1273, migration 0037). Triggers enforce set-once revocation and revoke on member removal. */
export const browserSessions = pgTable("browser_sessions", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  identitySubject: text("identity_subject").notNull(),
  signInDigest: text("sign_in_digest").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedReason: text("revoked_reason"),
  revokedBy: uuid("revoked_by").references(() => users.id),
  noticeVersion: text("notice_version"),
  noticeAcknowledgedAt: timestamp("notice_acknowledged_at", { withTimezone: true }),
}, table => [unique("browser_sessions_sign_in_once").on(table.organizationId, table.signInDigest)]);

/** One invitation by email (#1276, migration 0047). A trigger lets it be accepted or revoked once and never edited. */
export const organizationInvitations = pgTable("organization_invitations", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  email: text("email").notNull(),
  role: text("role").notNull(),
  tokenDigest: text("token_digest").notNull().unique("organization_invitations_token_once"),
  invitedBy: uuid("invited_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  acceptedBy: uuid("accepted_by").references(() => users.id),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: uuid("revoked_by").references(() => users.id),
}, table => [index("organization_invitations_organization").on(table.organizationId)]);

/** Track A — calculation graph */
export const models = pgTable("models", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  /** Project that owns the financial model; null only for legacy organization-level models. */
  projectId: text("project_id"),
  name: text("name").notNull(),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("draft"),
  contentHash: text("content_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Exactly-once creation (#82); unique per organization, creator and key (migration 0029). */
  idempotencyKey: text("idempotency_key"),
  inputHash: text("input_hash"),
  createdBy: text("created_by"),
}, table => [
  foreignKey({ name: "model_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

export const scenarios = pgTable("scenarios", {
  id: uuid("id").primaryKey().defaultRandom(),
  modelId: uuid("model_id")
    .notNull()
    .references(() => models.id),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Exactly-once creation (#82); unique per model, creator and key (migration 0029). */
  idempotencyKey: text("idempotency_key"),
  inputHash: text("input_hash"),
  createdBy: text("created_by"),
});

export const assumptions = pgTable("assumptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  modelId: uuid("model_id")
    .notNull()
    .references(() => models.id),
  scenarioId: uuid("scenario_id")
    .notNull()
    .references(() => scenarios.id),
  key: text("key").notNull(),
  value: jsonb("value").notNull(),
  unit: text("unit").notNull(),
  source: text("source"),
  confidence: doublePrecision("confidence"),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
});

export const calculations = pgTable("calculations", {
  id: uuid("id").primaryKey().defaultRandom(),
  modelId: uuid("model_id")
    .notNull()
    .references(() => models.id),
  scenarioId: uuid("scenario_id")
    .notNull()
    .references(() => scenarios.id),
  version: integer("version").notNull(),
  engine: text("engine").notNull(), // typescript | python
  metrics: jsonb("metrics").notNull(),
  series: jsonb("series"),
  warnings: jsonb("warnings").notNull().default([]),
  artifactUri: text("artifact_uri"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Track B — federated learning governance */
export const participants = pgTable("participants", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  displayName: text("display_name").notNull(),
  publicKey: text("public_key").notNull(),
  status: text("status").notNull().default("enrolled"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const modelVersions = pgTable("model_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  modelId: uuid("model_id")
    .notNull()
    .references(() => models.id),
  version: integer("version").notNull(),
  contentHash: text("content_hash").notNull(),
  artifactUri: text("artifact_uri"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const trainingRounds = pgTable("training_rounds", {
  id: uuid("id").primaryKey().defaultRandom(),
  modelId: uuid("model_id")
    .notNull()
    .references(() => models.id),
  modelVersionHash: text("model_version_hash").notNull(),
  status: text("status").notNull().default("pending"),
  protocolVersion: text("protocol_version").notNull(),
  minCohortSize: integer("min_cohort_size").notNull().default(3),
  privacy: jsonb("privacy").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const clientUpdates = pgTable("client_updates", {
  contributionDigest: text("contribution_digest"),
  signedContextDigest: text("signed_context_digest"),
  id: uuid("id").primaryKey().defaultRandom(),
  roundId: uuid("round_id")
    .notNull()
    .references(() => trainingRounds.id),
  participantId: uuid("participant_id")
    .notNull()
    .references(() => participants.id),
  /** Masked update URI only — never store unmasked gradients. */
  maskedUpdateUri: text("masked_update_uri"),
  updateCommitment: text("update_commitment").notNull(),
  datasetSnapshotCommitment: text("dataset_snapshot_commitment").notNull(),
  clipped: boolean("clipped").notNull().default(true),
  dpApplied: boolean("dp_applied").notNull(),
  signature: text("signature").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const updateCommitments = pgTable("update_commitments", {
  id: uuid("id").primaryKey().defaultRandom(),
  roundId: uuid("round_id")
    .notNull()
    .references(() => trainingRounds.id),
  participantId: uuid("participant_id")
    .notNull()
    .references(() => participants.id),
  modelVersionHash: text("model_version_hash").notNull(),
  updateCommitment: text("update_commitment").notNull(),
  datasetSnapshotCommitment: text("dataset_snapshot_commitment").notNull(),
  protocolVersion: text("protocol_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const aggregationCommitments = pgTable("aggregation_commitments", {
  id: uuid("id").primaryKey().defaultRandom(),
  roundId: uuid("round_id")
    .notNull()
    .references(() => trainingRounds.id),
  modelVersionHash: text("model_version_hash").notNull(),
  participantSetHash: text("participant_set_hash").notNull(),
  aggregateCommitment: text("aggregate_commitment").notNull(),
  cohortSize: integer("cohort_size").notNull(),
  minCohortSize: integer("min_cohort_size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const proofArtifacts = pgTable("proof_artifacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  roundId: uuid("round_id")
    .notNull()
    .references(() => trainingRounds.id),
  kind: text("kind").notNull(),
  prover: text("prover").notNull(),
  proofUri: text("proof_uri").notNull(),
  publicInputsHash: text("public_inputs_hash").notNull(),
  verified: boolean("verified").notNull().default(false),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const privacyBudgets = pgTable("privacy_budgets", {
  id: uuid("id").primaryKey().defaultRandom(),
  modelId: uuid("model_id")
    .notNull()
    .references(() => models.id),
  epsilonTotal: doublePrecision("epsilon_total").notNull(),
  epsilonSpent: doublePrecision("epsilon_spent").notNull().default(0),
  delta: doublePrecision("delta").notNull(),
  accountantVersion: text("accountant_version").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id),
  actorId: text("actor_id"),
  kind: text("kind").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // #1275: the per-organisation hash chain. Null only on rows from before migration 0038.
  sequence: integer("sequence"),
  previousHash: text("previous_hash"),
  hash: text("hash"),
  // Constraint audit_events_chained (0038): PostgreSQL refuses a new row without a sequence.
}, table => [unique("audit_events_sequence_once").on(table.organizationId, table.sequence)]);

/** Immutable round input contract, retained with accepted-state backups. */
export const roundManifests = pgTable("round_manifests", {
  id: uuid("id").primaryKey().defaultRandom(),
  roundId: uuid("round_id").notNull().unique().references(() => trainingRounds.id),
  manifest: jsonb("manifest").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const budgetReservations = pgTable("budget_reservations", {
  id: uuid("id").primaryKey().defaultRandom(),
  modelId: uuid("model_id").notNull().references(() => models.id),
  roundId: uuid("round_id").notNull().unique().references(() => trainingRounds.id),
  epsilon: doublePrecision("epsilon").notNull(),
  status: text("status").notNull().default("reserved"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A round's approved identities/keys are fixed at admission; no silent shrink. */
export const roundRoster = pgTable("round_roster", {
 id: uuid("id").primaryKey().defaultRandom(),
 roundId: uuid("round_id").notNull().references(() => trainingRounds.id),
 participantId: uuid("participant_id").notNull().references(() => participants.id),
 publicKey: text("public_key").notNull(),
 policyHash: text("policy_hash").notNull(),
 createdAt: timestamp("created_at", {withTimezone:true}).notNull().defaultNow(),
}, t => [uniqueIndex("roster_round_participant").on(t.roundId,t.participantId)]);
/** Proposal/review/application state; no external action is implied by a proposal. */
export const toolChanges = pgTable("tool_changes", {
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),
 modelId:uuid("model_id").references(()=>models.id),tool:text("tool").notNull(),args:jsonb("args").notNull(),
 inputHash:text("input_hash").notNull(),idempotencyKey:text("idempotency_key").notNull(),state:text("state").notNull(),
 proposedBy:text("proposed_by").notNull(),reviewedBy:text("reviewed_by"),reason:text("reason"),source:text("source"),
 expectedVersion:integer("expected_version"),result:jsonb("result"),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
}, t=>[uniqueIndex("tool_change_idempotency").on(t.organizationId,t.idempotencyKey)]);
/** Actual export/snapshot bytes, committed before an artifact receipt is returned. */
export const artifacts = pgTable("artifacts", {
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),
 modelId:uuid("model_id").notNull().references(()=>models.id),kind:text("kind").notNull(),modelVersion:integer("model_version").notNull(),
 content:text("content").notNull(),sha256:text("sha256").notNull(),mediaType:text("media_type").notNull(),
 createdBy:text("created_by").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
}, t=>[uniqueIndex("artifact_content_identity").on(t.organizationId,t.modelId,t.kind,t.sha256)]);

export const roundOperations = pgTable("round_operations", {
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),
 roundId:uuid("round_id").notNull().unique().references(()=>trainingRounds.id),idempotencyKey:text("idempotency_key").notNull(),
 inputHash:text("input_hash").notNull(),contextHash:text("context_hash").notNull(),stage:text("stage").notNull(),revision:integer("revision").notNull(),
 result:jsonb("result"),failure:text("failure"),httpStatus:integer("http_status").notNull(),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
}, t=>[uniqueIndex("round_operation_key").on(t.organizationId,t.idempotencyKey)]);
export const roundEffects = pgTable("round_effects", {
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),
 operationId:uuid("operation_id").notNull().references(()=>roundOperations.id),roundId:uuid("round_id").notNull().references(()=>trainingRounds.id),
 effectKey:text("effect_key").notNull().unique(),kind:text("kind").notNull(),state:text("state").notNull(),attempts:integer("attempts").notNull().default(0),
 leaseToken:text("lease_token"),leaseUntil:timestamp("lease_until",{withTimezone:true}),input:jsonb("input").notNull(),output:jsonb("output"),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
}, t=>[uniqueIndex("round_effect_kind").on(t.operationId,t.kind)]);
export const roundEvents = pgTable("round_events", {
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),
 operationId:uuid("operation_id").notNull().references(()=>roundOperations.id),roundId:uuid("round_id").notNull().references(()=>trainingRounds.id),
 kind:text("kind").notNull(),stage:text("stage").notNull(),revision:integer("revision").notNull(),payload:jsonb("payload").notNull(),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
}, t=>[uniqueIndex("round_event_revision").on(t.operationId,t.revision)]);
export const exposureEvents = pgTable("exposure_events", {
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),
 modelId:uuid("model_id").notNull().references(()=>models.id),roundId:uuid("round_id").notNull().references(()=>trainingRounds.id),
 operationId:uuid("operation_id").notNull().references(()=>roundOperations.id),effectKey:text("effect_key").notNull().unique(),
 epsilon:doublePrecision("epsilon").notNull(),accountantVersion:text("accountant_version").notNull(),mode:text("mode").notNull(),state:text("state").notNull(),
 artifactReferences:jsonb("artifact_references").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
});

export const governanceReviews = pgTable("governance_reviews", {
 id:uuid("id").primaryKey().defaultRandom(), organizationId:uuid("organization_id").notNull().references(()=>organizations.id),
 modelId:uuid("model_id").notNull().references(()=>models.id), artifactId:uuid("artifact_id").notNull().references(()=>artifacts.id),
 scopeHash:text("scope_hash").notNull(),scope:jsonb("scope").notNull(),requestedBy:text("requested_by").notNull(),reviewerIds:jsonb("reviewer_ids").notNull(),reason:text("reason").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});
export const governanceEvents = pgTable("governance_events", {
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),reviewId:uuid("review_id").notNull().references(()=>governanceReviews.id),actorId:text("actor_id").notNull(),kind:text("kind").notNull(),reason:text("reason").notNull(),payload:jsonb("payload").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});
export const releaseAuthorizations = pgTable("release_authorizations", {
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),reviewId:uuid("review_id").notNull().references(()=>governanceReviews.id),idempotencyKey:text("idempotency_key").notNull(),inputHash:text("input_hash").notNull(),action:text("action").notNull(),environment:text("environment").notNull(),status:text("status").notNull(),reason:text("reason").notNull(),artifactDigest:text("artifact_digest").notNull(),monitoringPolicyDigest:text("monitoring_policy_digest").notNull(),targetId:uuid("target_id"),authorizedBy:text("authorized_by").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
},t=>({key:uniqueIndex("release_authorization_key").on(t.organizationId,t.idempotencyKey)}));
// #83: what an authorized runtime deployment adapter reported for one release authorization. Append-only:
// one "dispatched" row before the adapter is called, then at most one outcome row.
export const releaseExecutions = pgTable("release_executions", {
 id:uuid("id").primaryKey(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),authorizationId:uuid("authorization_id").notNull(),kind:text("kind").notNull(),action:text("action").notNull(),environment:text("environment").notNull(),artifactDigest:text("artifact_digest").notNull(),reportedArtifactDigest:text("reported_artifact_digest"),deploymentRef:text("deployment_ref"),detailCode:text("detail_code").notNull(),recordedBy:text("recorded_by").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).notNull()
},t=>({dispatch:uniqueIndex("release_execution_dispatch_once").on(t.authorizationId).where(sql`kind = 'dispatched'`),outcome:uniqueIndex("release_execution_outcome_once").on(t.authorizationId).where(sql`kind <> 'dispatched'`)}));

export const billingProducts=pgTable("billing_products",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),modelId:uuid("model_id").references(()=>models.id),kind:text("kind").notNull(),tier:text("tier").notNull(),priceId:text("price_id").notNull(),providerProductId:text("provider_product_id").notNull(),currency:text("currency").notNull(),unitAmount:integer("unit_amount").notNull(),active:boolean("active").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});
export const billingOperations=pgTable("billing_operations",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),productId:uuid("product_id").notNull().references(()=>billingProducts.id),idempotencyKey:text("idempotency_key").notNull(),inputHash:text("input_hash").notNull(),snapshot:jsonb("snapshot").notNull(),state:text("state").notNull(),revision:integer("revision").notNull(),leaseToken:text("lease_token"),leaseUntil:timestamp("lease_until",{withTimezone:true}),sessionId:text("session_id"),result:jsonb("result"),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()
},t=>({key:uniqueIndex("billing_operation_key").on(t.organizationId,t.idempotencyKey)}));
export const billingSubscriptions=pgTable("billing_subscriptions",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),operationId:uuid("operation_id").notNull().unique().references(()=>billingOperations.id),providerId:text("provider_id").notNull().unique(),state:text("state").notNull(),sequence:integer("sequence").notNull(),paid:boolean("paid").notNull(),held:boolean("held").notNull(),validUntil:timestamp("valid_until",{withTimezone:true}).notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()
});
export const billingEvents=pgTable("billing_events",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),operationId:uuid("operation_id").notNull().references(()=>billingOperations.id),providerEventId:text("provider_event_id").notNull().unique(),bodyHash:text("body_hash").notNull(),state:text("state").notNull(),reason:text("reason").notNull(),receipt:jsonb("receipt"),attempts:integer("attempts").default(0).notNull(),nextAttemptAt:timestamp("next_attempt_at",{withTimezone:true}),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()
});
/** One row per independent provider read. Append-only; `revision` is the per-operation observation fence. */
export const billingObservations=pgTable("billing_observations",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),operationId:uuid("operation_id").notNull().references(()=>billingOperations.id),eventId:uuid("event_id").notNull().references(()=>billingEvents.id),revision:integer("revision").notNull(),accountId:text("account_id").notNull(),mode:text("mode").notNull(),sessionId:text("session_id").notNull(),subscriptionId:text("subscription_id").notNull(),objects:jsonb("objects").notNull(),observation:jsonb("observation").notNull(),observationHash:text("observation_hash").notNull(),evidence:jsonb("evidence").notNull(),comparedTo:uuid("compared_to"),comparison:text("comparison").notNull(),decision:text("decision").notNull(),reason:text("reason").notNull(),effective:boolean("effective").notNull(),entitlement:jsonb("entitlement").notNull(),observedAt:timestamp("observed_at",{withTimezone:true}).notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
},t=>({fence:uniqueIndex("billing_observation_fence").on(t.operationId,t.revision),once:uniqueIndex("billing_observation_once").on(t.eventId,t.observationHash)}));
export const billingLedger=pgTable("billing_ledger",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),operationId:uuid("operation_id").notNull().references(()=>billingOperations.id),subscriptionId:uuid("subscription_id").notNull().references(()=>billingSubscriptions.id),kind:text("kind").notNull(),providerReference:text("provider_reference").notNull(),invoiceReference:text("invoice_reference"),amount:integer("amount").notNull(),currency:text("currency").notNull(),units:integer("units").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
},t=>({receipt:uniqueIndex("billing_money_receipt").on(t.kind,t.providerReference)}));

export const verifierAdmissions=pgTable("verifier_admissions",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),roundId:uuid("round_id").notNull().references(()=>trainingRounds.id),modelId:uuid("model_id").notNull().references(()=>models.id),subject:text("subject").notNull(),applicationHash:text("application_hash").notNull(),request:jsonb("request").notNull(),expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});
export const numericVerifications=pgTable("numeric_verifications",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),admissionId:uuid("admission_id").notNull().references(()=>verifierAdmissions.id),status:text("status").notNull(),result:jsonb("result").notNull(),observation:jsonb("observation"),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});
export const verifierRevocations=pgTable("verifier_revocations",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),admissionId:uuid("admission_id").notNull().unique().references(()=>verifierAdmissions.id),reason:text("reason").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});

export const protectedPrivacyScopes=pgTable("protected_privacy_scopes",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),unitIdentityHash:text("unit_identity_hash").notNull().unique(),delta:doublePrecision("delta").notNull(),maxEpsilon:doublePrecision("max_epsilon").notNull(),accountantVersion:text("accountant_version").notNull(),revision:integer("revision").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});
export const modelPrivacyPolicies=pgTable("model_privacy_policies",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),scopeId:uuid("scope_id").notNull().references(()=>protectedPrivacyScopes.id),modelId:uuid("model_id").notNull().references(()=>models.id),version:integer("version").notNull(),policy:jsonb("policy").notNull(),policyHash:text("policy_hash").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
},t=>({version:uniqueIndex("privacy_policy_version").on(t.modelId,t.version)}));
export const privacyReleases=pgTable("privacy_releases",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),scopeId:uuid("scope_id").notNull().references(()=>protectedPrivacyScopes.id),modelId:uuid("model_id").notNull().references(()=>models.id),roundId:uuid("round_id").notNull().references(()=>trainingRounds.id),operationKey:text("operation_key").notNull(),inputHash:text("input_hash").notNull(),contextHash:text("context_hash").notNull(),policyId:uuid("policy_id").notNull().references(()=>modelPrivacyPolicies.id),artifactDigest:text("artifact_digest").notNull(),state:text("state").notNull(),reservedBound:doublePrecision("reserved_bound").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).defaultNow().notNull()
},t=>({key:uniqueIndex("privacy_release_key").on(t.scopeId,t.operationKey)}));
export const privacyReleaseEvents=pgTable("privacy_release_events",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),scopeId:uuid("scope_id").notNull().references(()=>protectedPrivacyScopes.id),releaseId:uuid("release_id").notNull().references(()=>privacyReleases.id),kind:text("kind").notNull(),actorId:text("actor_id").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});

export const domainRunManifests = pgTable("domain_run_manifests", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  manifest: jsonb("manifest").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_manifest_scope").on(table.organizationId, table.projectId, table.id),
]);

export const domainRunAttempts = pgTable("domain_run_attempts", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  manifestId: text("manifest_id").notNull(),
  runId: text("run_id").notNull(),
  parentAttemptId: text("parent_attempt_id"),
  attempt: jsonb("attempt").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_attempt_scope").on(table.organizationId, table.projectId, table.manifestId, table.runId, table.id),
  uniqueIndex("domain_attempt_one_root").on(table.organizationId, table.projectId, table.runId).where(sql`${table.parentAttemptId} is null`),
  foreignKey({
    name: "domain_attempt_manifest",
    columns: [table.organizationId, table.projectId, table.manifestId],
    foreignColumns: [domainRunManifests.organizationId, domainRunManifests.projectId, domainRunManifests.id],
  }),
  foreignKey({
    name: "domain_attempt_parent",
    columns: [table.organizationId, table.projectId, table.manifestId, table.runId, table.parentAttemptId],
    foreignColumns: [table.organizationId, table.projectId, table.manifestId, table.runId, table.id],
  }),
]);

export const domainRunOutputs = pgTable("domain_run_outputs", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  manifestId: text("manifest_id").notNull(),
  runId: text("run_id").notNull(),
  attemptId: text("attempt_id").notNull(),
  receipt: jsonb("receipt").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  foreignKey({
    name: "domain_output_attempt",
    columns: [table.organizationId, table.projectId, table.manifestId, table.runId, table.attemptId],
    foreignColumns: [domainRunAttempts.organizationId, domainRunAttempts.projectId, domainRunAttempts.manifestId, domainRunAttempts.runId, domainRunAttempts.id],
  }),
]);

export const domainRunOutputArtifacts = pgTable("domain_run_output_artifacts", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  artifactId: text("artifact_id").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  foreignKey({
    name: "domain_output_artifact_receipt",
    columns: [table.organizationId, table.id],
    foreignColumns: [domainRunOutputs.organizationId, domainRunOutputs.id],
  }),
]);

export const domainExperimentPlans = pgTable("domain_experiment_plans", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  manifestId: text("manifest_id").notNull(),
  plan: jsonb("plan").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_plan_scope").on(table.organizationId, table.projectId, table.manifestId, table.id),
  foreignKey({
    name: "domain_plan_manifest",
    columns: [table.organizationId, table.projectId, table.manifestId],
    foreignColumns: [domainRunManifests.organizationId, domainRunManifests.projectId, domainRunManifests.id],
  }),
]);

export const domainExperimentResults = pgTable("domain_experiment_results", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  manifestId: text("manifest_id").notNull(),
  planId: text("plan_id").notNull(),
  runId: text("run_id"),
  attemptId: text("attempt_id"),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_result_once_per_attempt").on(table.organizationId, table.attemptId),
  foreignKey({
    name: "domain_result_plan",
    columns: [table.organizationId, table.projectId, table.manifestId, table.planId],
    foreignColumns: [domainExperimentPlans.organizationId, domainExperimentPlans.projectId, domainExperimentPlans.manifestId, domainExperimentPlans.id],
  }),
  foreignKey({
    name: "domain_result_attempt",
    columns: [table.organizationId, table.projectId, table.manifestId, table.runId, table.attemptId],
    foreignColumns: [domainRunAttempts.organizationId, domainRunAttempts.projectId, domainRunAttempts.manifestId, domainRunAttempts.runId, domainRunAttempts.id],
  }),
]);

export const domainModelVersions = pgTable("domain_model_versions", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  definitionId: text("definition_id").notNull(),
  versionTag: text("version_tag").notNull(),
  body: jsonb("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_model_version_label").on(table.organizationId, table.projectId, table.definitionId, table.versionTag),
]);

export const domainJobs = pgTable("domain_jobs", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  manifestId: text("manifest_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  revision: integer("revision").notNull(),
  currentAttemptId: text("current_attempt_id"),
  workerSubject: text("worker_subject"),
  completedReceiptId: text("completed_receipt_id"),
  body: jsonb("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_job_idempotency").on(table.organizationId, table.projectId, table.idempotencyKey),
  foreignKey({
    name: "domain_job_manifest",
    columns: [table.organizationId, table.projectId, table.manifestId],
    foreignColumns: [domainRunManifests.organizationId, domainRunManifests.projectId, domainRunManifests.id],
  }),
]);

export const domainJobEvents = pgTable("domain_job_events", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  jobId: text("job_id").notNull(),
  revision: integer("revision").notNull(),
  attemptId: text("attempt_id"),
  event: jsonb("event").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_job_event_revision").on(table.organizationId, table.jobId, table.revision),
  unique("domain_job_attempt_reservation").on(table.organizationId, table.attemptId),
  foreignKey({
    name: "domain_job_event_job",
    columns: [table.organizationId, table.jobId],
    foreignColumns: [domainJobs.organizationId, domainJobs.id],
  }),
  foreignKey({
    name: "domain_job_event_attempt",
    columns: [table.organizationId, table.attemptId],
    foreignColumns: [domainRunAttempts.organizationId, domainRunAttempts.id],
  }),
]);

/** The exact worker subject and fence that held each reserved attempt. Written once at reservation. */
export const domainJobAttemptBindings = pgTable("domain_job_attempt_bindings", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  jobId: text("job_id").notNull(),
  attempt: integer("attempt").notNull(),
  workerSubject: text("worker_subject").notNull(),
  fence: integer("fence").notNull(),
  revision: integer("revision").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_job_attempt_binding_tuple").on(table.organizationId, table.id, table.jobId, table.workerSubject, table.fence),
  foreignKey({ name: "domain_job_attempt_binding_job", columns: [table.organizationId, table.jobId], foreignColumns: [domainJobs.organizationId, domainJobs.id] }),
  foreignKey({ name: "domain_job_attempt_binding_reservation", columns: [table.organizationId, table.id], foreignColumns: [domainJobEvents.organizationId, domainJobEvents.attemptId] }),
  foreignKey({ name: "domain_job_attempt_binding_revision", columns: [table.organizationId, table.jobId, table.revision], foreignColumns: [domainJobEvents.organizationId, domainJobEvents.jobId, domainJobEvents.revision] }),
]);

/** Evidence-only supervisor lifecycle observations. Nothing reads them for stop, completion or capacity. */
export const domainJobObservations = pgTable("domain_job_observations", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  jobId: text("job_id").notNull(),
  attemptId: text("attempt_id").notNull(),
  workerSubject: text("worker_subject").notNull(),
  fence: integer("fence").notNull(),
  sourceRevision: text("source_revision").notNull(),
  nativeBinarySha256: text("native_binary_sha256").notNull(),
  driverSha256: text("driver_sha256").notNull(),
  observationSequence: integer("observation_sequence").notNull(),
  event: text("event").notNull(),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_job_observation_sequence").on(table.organizationId, table.attemptId, table.observationSequence),
  foreignKey({ name: "domain_job_observation_binding",
    columns: [table.organizationId, table.attemptId, table.jobId, table.workerSubject, table.fence],
    foreignColumns: [domainJobAttemptBindings.organizationId, domainJobAttemptBindings.id, domainJobAttemptBindings.jobId,
      domainJobAttemptBindings.workerSubject, domainJobAttemptBindings.fence] }),
]);

/**
 * Immutable dispatch grant for one public transport release to one pinned recipient (#79/#76).
 * A grant only exists once its privacy release is already charged as possible or disclosed.
 */
export const transportDispatchGrants = pgTable("transport_dispatch_grants", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  scopeId: uuid("scope_id").notNull(),
  releaseId: uuid("release_id").notNull(),
  grantKey: text("grant_key").notNull(),
  inputHash: text("input_hash").notNull(),
  binding: jsonb("binding").notNull(),
  bindingHash: text("binding_hash").notNull(),
  artifactDigest: text("artifact_digest").notNull(),
  recipientFingerprint: text("recipient_fingerprint").notNull(),
  workerSubject: text("worker_subject").notNull(),
  maxAttempts: integer("max_attempts").notNull(),
  issuedBy: uuid("issued_by").notNull().references(() => users.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("transport_dispatch_grant_key").on(table.releaseId, table.grantKey),
  unique("transport_dispatch_grant_owner").on(table.id, table.organizationId, table.releaseId),
  foreignKey({ name: "transport_dispatch_grant_release", columns: [table.releaseId, table.organizationId, table.scopeId],
    foreignColumns: [privacyReleases.id, privacyReleases.organizationId, privacyReleases.scopeId] }),
]);

/** One immutable row per send attempt; the attempt number is the fence. */
export const transportDispatchAttempts = pgTable("transport_dispatch_attempts", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  grantId: uuid("grant_id").notNull(),
  releaseId: uuid("release_id").notNull(),
  attemptNumber: integer("attempt_number").notNull(),
  nonceHash: text("nonce_hash").notNull(),
  transportEpoch: text("transport_epoch").notNull(),
  openedBy: text("opened_by").notNull(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("transport_dispatch_attempt_fence").on(table.grantId, table.attemptNumber),
  unique("transport_dispatch_attempt_nonce").on(table.nonceHash),
  unique("transport_dispatch_attempt_owner").on(table.id, table.organizationId, table.grantId),
  foreignKey({ name: "transport_dispatch_attempt_grant", columns: [table.grantId, table.organizationId, table.releaseId],
    foreignColumns: [transportDispatchGrants.id, transportDispatchGrants.organizationId, transportDispatchGrants.releaseId] }),
]);

/** At most one immutable outcome per attempt. Outcomes never confirm, cancel or refund the release. */
export const transportDispatchOutcomes = pgTable("transport_dispatch_outcomes", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  grantId: uuid("grant_id").notNull(),
  attemptId: uuid("attempt_id").notNull(),
  outcome: text("outcome").notNull(),
  detailCode: text("detail_code").notNull(),
  recordedBy: text("recorded_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("transport_dispatch_outcome_attempt").on(table.attemptId),
  foreignKey({ name: "transport_dispatch_outcome_owner", columns: [table.attemptId, table.organizationId, table.grantId],
    foreignColumns: [transportDispatchAttempts.id, transportDispatchAttempts.organizationId, transportDispatchAttempts.grantId] }),
]);

export const domainCashRuns = pgTable("domain_cash_runs", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  modelId: uuid("model_id").notNull().references(() => models.id),
  scenarioId: uuid("scenario_id").notNull().references(() => scenarios.id),
  registryVersionId: text("registry_version_id").notNull(),
  manifestId: text("manifest_id").notNull(),
  attemptId: text("attempt_id").notNull(),
  resultId: text("result_id").notNull(),
  receiptId: text("receipt_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_cash_idempotency").on(table.organizationId, table.createdBy, table.idempotencyKey),
  foreignKey({ name: "domain_cash_manifest", columns: [table.organizationId, table.projectId, table.manifestId], foreignColumns: [domainRunManifests.organizationId, domainRunManifests.projectId, domainRunManifests.id] }),
  foreignKey({ name: "domain_cash_attempt", columns: [table.organizationId, table.attemptId], foreignColumns: [domainRunAttempts.organizationId, domainRunAttempts.id] }),
  foreignKey({ name: "domain_cash_result", columns: [table.organizationId, table.resultId], foreignColumns: [domainExperimentResults.organizationId, domainExperimentResults.id] }),
  foreignKey({ name: "domain_cash_receipt", columns: [table.organizationId, table.receiptId], foreignColumns: [domainRunOutputs.organizationId, domainRunOutputs.id] }),
  foreignKey({ name: "domain_cash_version", columns: [table.organizationId, table.registryVersionId], foreignColumns: [domainModelVersions.organizationId, domainModelVersions.id] }),
]);

export const domainCashReviews = pgTable("domain_cash_reviews", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  runId: uuid("run_id").notNull().references(() => domainCashRuns.id),
  manifestId: text("manifest_id").notNull(),
  attemptId: text("attempt_id").notNull(),
  resultId: text("result_id").notNull(),
  receiptId: text("receipt_id").notNull(),
  artifactSha256: text("artifact_sha256").notNull(),
  bindingDigest: text("binding_digest").notNull(),
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  reviewerIds: uuid("reviewer_ids").array().notNull(),
  reason: text("reason").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_cash_review_idempotency").on(table.organizationId, table.requestedBy, table.idempotencyKey),
  unique("domain_cash_review_scope").on(table.organizationId, table.projectId, table.id),
  foreignKey({ name: "domain_cash_review_receipt", columns: [table.organizationId, table.receiptId], foreignColumns: [domainRunOutputs.organizationId, domainRunOutputs.id] }),
]);

export const domainCashReviewDecisions = pgTable("domain_cash_review_decisions", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  reviewId: uuid("review_id").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  decision: text("decision").notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_cash_review_decision_once").on(table.reviewId, table.actorId),
  foreignKey({ name: "domain_cash_review_decision_review", columns: [table.organizationId, table.projectId, table.reviewId],
    foreignColumns: [domainCashReviews.organizationId, domainCashReviews.projectId, domainCashReviews.id] }),
]);

export const domainModelActivations = pgTable("domain_model_activations", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  definitionId: text("definition_id").notNull(),
  versionId: text("version_id").notNull(),
  capability: text("capability").notNull(),
  experimentId: text("experiment_id").notNull(),
  resultId: text("result_id").notNull(),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  approvedBy: uuid("approved_by").notNull().references(() => users.id),
  reason: text("reason").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_model_activation_idempotency").on(table.organizationId, table.approvedBy, table.idempotencyKey),
  unique("domain_model_activation_scope").on(table.organizationId, table.projectId, table.id),
  foreignKey({ name: "domain_model_activation_version", columns: [table.organizationId, table.versionId], foreignColumns: [domainModelVersions.organizationId, domainModelVersions.id] }),
  foreignKey({ name: "domain_model_activation_result", columns: [table.organizationId, table.resultId], foreignColumns: [domainExperimentResults.organizationId, domainExperimentResults.id] }),
]);

export const domainModelActivationRevocations = pgTable("domain_model_activation_revocations", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  activationId: uuid("activation_id").notNull(),
  revokedBy: uuid("revoked_by").notNull().references(() => users.id),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_model_activation_revoked_once").on(table.activationId),
  foreignKey({ name: "domain_model_activation_revocation_scope", columns: [table.organizationId, table.projectId, table.activationId],
    foreignColumns: [domainModelActivations.organizationId, domainModelActivations.projectId, domainModelActivations.id] }),
]);

/** The model-use register (#1543, migration 0050): append-only rows whose decision rules are triggers in the migration. */
const modelUseColumns = () => ({
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
});
const modelUseCreatedAt = () => timestamp("created_at", { withTimezone: true }).notNull();

export const domainModelUseThresholds = pgTable("domain_model_use_thresholds", {
  ...modelUseColumns(),
  modelClass: text("model_class").notNull(),
  setVersion: integer("set_version").notNull(),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  registeredBy: uuid("registered_by").notNull().references(() => users.id),
  createdAt: modelUseCreatedAt(),
}, table => [
  unique("domain_model_use_threshold_version").on(table.organizationId, table.projectId, table.modelClass, table.setVersion),
  unique("domain_model_use_threshold_scope").on(table.organizationId, table.projectId, table.id, table.modelClass),
]);

export const domainModelUses = pgTable("domain_model_uses", {
  ...modelUseColumns(),
  versionId: text("version_id").notNull(),
  activationId: uuid("activation_id").notNull(),
  capability: text("capability").notNull(),
  thresholdSetId: uuid("threshold_set_id").notNull(),
  modelClass: text("model_class").notNull(),
  claim: text("claim").notNull(),
  materiality: text("materiality").notNull(),
  decisionOwner: uuid("decision_owner").notNull().references(() => users.id),
  developer: uuid("developer").notNull().references(() => users.id),
  validator: uuid("validator").notNull().references(() => users.id),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  registeredBy: uuid("registered_by").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: modelUseCreatedAt(),
}, table => [
  unique("domain_model_use_idempotency").on(table.organizationId, table.registeredBy, table.idempotencyKey),
  unique("domain_model_use_scope").on(table.organizationId, table.projectId, table.id),
  unique("domain_model_use_threshold_binding").on(table.organizationId, table.projectId, table.id, table.thresholdSetId),
  foreignKey({ name: "domain_model_use_version", columns: [table.organizationId, table.versionId], foreignColumns: [domainModelVersions.organizationId, domainModelVersions.id] }),
  foreignKey({ name: "domain_model_use_activation", columns: [table.organizationId, table.projectId, table.activationId],
    foreignColumns: [domainModelActivations.organizationId, domainModelActivations.projectId, domainModelActivations.id] }),
  foreignKey({ name: "domain_model_use_thresholds", columns: [table.organizationId, table.projectId, table.thresholdSetId, table.modelClass],
    foreignColumns: [domainModelUseThresholds.organizationId, domainModelUseThresholds.projectId, domainModelUseThresholds.id, domainModelUseThresholds.modelClass] }),
]);

export const domainModelUseObservations = pgTable("domain_model_use_observations", {
  ...modelUseColumns(),
  useId: uuid("use_id").notNull(),
  thresholdSetId: uuid("threshold_set_id").notNull(),
  windowFrom: timestamp("window_from", { withTimezone: true }).notNull(),
  windowTo: timestamp("window_to", { withTimezone: true }).notNull(),
  outcome: text("outcome").notNull(),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: modelUseCreatedAt(),
}, table => [
  unique("domain_model_use_observation_idempotency").on(table.organizationId, table.useId, table.idempotencyKey),
  foreignKey({ name: "domain_model_use_observation_use", columns: [table.organizationId, table.projectId, table.useId, table.thresholdSetId],
    foreignColumns: [domainModelUses.organizationId, domainModelUses.projectId, domainModelUses.id, domainModelUses.thresholdSetId] }),
]);

export const domainModelUseEvents = pgTable("domain_model_use_events", {
  ...modelUseColumns(),
  useId: uuid("use_id").notNull(),
  sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(),
  caseId: uuid("case_id"),
  actorId: uuid("actor_id").references(() => users.id),
  observationId: uuid("observation_id").references(() => domainModelUseObservations.id),
  body: jsonb("body").notNull(),
  createdAt: modelUseCreatedAt(),
}, table => [
  unique("domain_model_use_event_order").on(table.useId, table.sequence),
  foreignKey({ name: "domain_model_use_event_use", columns: [table.organizationId, table.projectId, table.useId],
    foreignColumns: [domainModelUses.organizationId, domainModelUses.projectId, domainModelUses.id] }),
]);

export const domainModelUseReleases = pgTable("domain_model_use_releases", {
  ...modelUseColumns(),
  useId: uuid("use_id").notNull(),
  receiptId: text("receipt_id").notNull(),
  claimText: text("claim_text").notNull(),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  scheduledBy: uuid("scheduled_by").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: modelUseCreatedAt(),
}, table => [
  unique("domain_model_use_release_idempotency").on(table.organizationId, table.scheduledBy, table.idempotencyKey),
  unique("domain_model_use_release_scope").on(table.organizationId, table.projectId, table.id),
  foreignKey({ name: "domain_model_use_release_use", columns: [table.organizationId, table.projectId, table.useId],
    foreignColumns: [domainModelUses.organizationId, domainModelUses.projectId, domainModelUses.id] }),
  foreignKey({ name: "domain_model_use_release_receipt", columns: [table.organizationId, table.receiptId], foreignColumns: [domainRunOutputs.organizationId, domainRunOutputs.id] }),
]);

export const domainModelUseReleaseOutcomes = pgTable("domain_model_use_release_outcomes", {
  ...modelUseColumns(),
  releaseId: uuid("release_id").notNull(),
  outcome: text("outcome").notNull(),
  caseId: uuid("case_id").references(() => domainModelUseEvents.id),
  actorId: uuid("actor_id").references(() => users.id),
  createdAt: modelUseCreatedAt(),
}, table => [
  unique("domain_model_use_release_once").on(table.releaseId),
  foreignKey({ name: "domain_model_use_release_outcome_scope", columns: [table.organizationId, table.projectId, table.releaseId],
    foreignColumns: [domainModelUseReleases.organizationId, domainModelUseReleases.projectId, domainModelUseReleases.id] }),
]);

export const domainCashReplays = pgTable("domain_cash_replays", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  originalRunId: uuid("original_run_id").notNull().references(() => domainCashRuns.id),
  attemptId: text("attempt_id").notNull(),
  outputReceiptId: text("output_receipt_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  binding: jsonb("binding").notNull(),
  result: jsonb("result").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, table => [
  unique("domain_cash_replay_idempotency").on(table.organizationId, table.createdBy, table.idempotencyKey),
  foreignKey({ name: "domain_cash_replay_attempt", columns: [table.organizationId, table.attemptId], foreignColumns: [domainRunAttempts.organizationId, domainRunAttempts.id] }),
  foreignKey({ name: "domain_cash_replay_output", columns: [table.organizationId, table.outputReceiptId], foreignColumns: [domainRunOutputs.organizationId, domainRunOutputs.id] }),
]);

/** #1264: one request to review an exact evidence bundle for one use, and each reviewer's append-only decision. */
export const domainEvidenceReviews = pgTable("domain_evidence_reviews", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  subjectKind: text("subject_kind").notNull(),
  subjectId: text("subject_id").notNull(),
  resultId: text("result_id").notNull(),
  scope: text("scope").notNull(),
  subjectDigest: text("subject_digest").notNull(),
  runCreatedBy: uuid("run_created_by").notNull().references(() => users.id),
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  reviewerIds: uuid("reviewer_ids").array().notNull(),
  reason: text("reason").notNull(),
  protocol: text("protocol"),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_evidence_review_idempotency").on(table.organizationId, table.projectId, table.requestedBy, table.idempotencyKey),
  unique("domain_evidence_review_scope").on(table.organizationId, table.projectId, table.id),
  foreignKey({ name: "domain_evidence_review_result", columns: [table.organizationId, table.resultId],
    foreignColumns: [domainExperimentResults.organizationId, domainExperimentResults.id] }),
]);

export const domainEvidenceReviewDecisions = pgTable("domain_evidence_review_decisions", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  reviewId: uuid("review_id").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  actorRole: text("actor_role").notNull(),
  actorPermissions: text("actor_permissions").array().notNull(),
  decision: text("decision").notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_evidence_review_decision_once").on(table.reviewId, table.actorId),
  foreignKey({ name: "domain_evidence_review_decision_review", columns: [table.organizationId, table.projectId, table.reviewId],
    foreignColumns: [domainEvidenceReviews.organizationId, domainEvidenceReviews.projectId, domainEvidenceReviews.id] }),
]);

/** #1265: replays of a valuation run. Its trigger, runner checks and row-level security are in 0054. */
export const domainValuationReplays = pgTable("domain_valuation_replays", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  originalRunId: text("original_run_id").notNull(),
  originalAttemptId: text("original_attempt_id").notNull(),
  manifestId: text("manifest_id").notNull(),
  attemptId: text("attempt_id").notNull(),
  outputReceiptId: text("output_receipt_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  requestDigest: text("request_digest").notNull(),
  binding: jsonb("binding").notNull(),
  result: jsonb("result").notNull(),
  runnerSourceRevision: text("runner_source_revision"),
  runnerSourceDigest: text("runner_source_digest"),
  runnerEngineSha256: text("runner_engine_sha256"),
  runnerEnvironmentDigest: text("runner_environment_digest"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, table => [
  unique("domain_valuation_replay_idempotency").on(table.organizationId, table.createdBy, table.idempotencyKey),
  foreignKey({ name: "domain_valuation_replay_original", columns: [table.organizationId, table.originalAttemptId], foreignColumns: [domainRunAttempts.organizationId, domainRunAttempts.id] }),
  foreignKey({ name: "domain_valuation_replay_attempt", columns: [table.organizationId, table.attemptId], foreignColumns: [domainRunAttempts.organizationId, domainRunAttempts.id] }),
  foreignKey({ name: "domain_valuation_replay_output", columns: [table.organizationId, table.outputReceiptId], foreignColumns: [domainRunOutputs.organizationId, domainRunOutputs.id] }),
]);

const datasetScope = () => ({
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

export const domainDatasets = pgTable("domain_datasets", {
  ...datasetScope(),
  dataset: jsonb("dataset").notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_dataset_project").on(table.organizationId, table.projectId, table.id),
]);

export const domainDatasetPolicies = pgTable("domain_dataset_policies", {
  ...datasetScope(),
  datasetId: text("dataset_id").notNull(),
  version: integer("version").notNull(),
  policyDigest: text("policy_digest").notNull(),
  policy: jsonb("policy").notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_dataset_policy_version").on(table.organizationId, table.projectId, table.datasetId, table.version),
  unique("domain_dataset_policy_digest").on(table.organizationId, table.projectId, table.datasetId, table.policyDigest),
  foreignKey({ name: "domain_dataset_policy_parent", columns: [table.organizationId, table.projectId, table.datasetId],
    foreignColumns: [domainDatasets.organizationId, domainDatasets.projectId, domainDatasets.id] }),
]);

export const domainDatasetSnapshots = pgTable("domain_dataset_snapshots", {
  ...datasetScope(),
  datasetId: text("dataset_id").notNull(),
  policyDigest: text("policy_digest").notNull(),
  parentSnapshotId: text("parent_snapshot_id"),
  snapshotDigest: text("snapshot_digest").notNull(),
  body: jsonb("body").notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  unique("domain_dataset_snapshot_scope").on(table.organizationId, table.projectId, table.datasetId, table.id),
  foreignKey({ name: "domain_dataset_snapshot_policy", columns: [table.organizationId, table.projectId, table.datasetId, table.policyDigest],
    foreignColumns: [domainDatasetPolicies.organizationId, domainDatasetPolicies.projectId, domainDatasetPolicies.datasetId, domainDatasetPolicies.policyDigest] }),
  foreignKey({ name: "domain_dataset_snapshot_parent", columns: [table.organizationId, table.projectId, table.datasetId, table.parentSnapshotId],
    foreignColumns: [table.organizationId, table.projectId, table.datasetId, table.id] }),
]);

/**
 * #85: a lapsed dataset policy's existing-artifact action, recorded once per cash run and policy version when an
 * authorized read is refused. It records that the action is due, not that the bytes were deleted or quarantined.
 */
export const domainDatasetArtifactHandling = pgTable("domain_dataset_artifact_handling", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  cashRunId: uuid("cash_run_id").notNull().references(() => domainCashRuns.id),
  receiptId: text("receipt_id"),
  datasetId: text("dataset_id").notNull(),
  snapshotId: text("snapshot_id").notNull(),
  policyVersion: integer("policy_version").notNull(),
  policyDigest: text("policy_digest").notNull(),
  existingArtifactAction: text("existing_artifact_action").notNull(),
  reason: text("reason").notNull(),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_dataset_artifact_handling_once").on(table.organizationId, table.cashRunId, table.datasetId, table.policyDigest),
  foreignKey({ name: "domain_dataset_artifact_handling_receipt", columns: [table.organizationId, table.receiptId],
    foreignColumns: [domainRunOutputs.organizationId, domainRunOutputs.id] }),
  foreignKey({ name: "domain_dataset_artifact_handling_policy", columns: [table.organizationId, table.projectId, table.datasetId, table.policyDigest],
    foreignColumns: [domainDatasetPolicies.organizationId, domainDatasetPolicies.projectId, domainDatasetPolicies.datasetId, domainDatasetPolicies.policyDigest] }),
  foreignKey({ name: "domain_dataset_artifact_handling_snapshot", columns: [table.organizationId, table.projectId, table.datasetId, table.snapshotId],
    foreignColumns: [domainDatasetSnapshots.organizationId, domainDatasetSnapshots.projectId, domainDatasetSnapshots.datasetId, domainDatasetSnapshots.id] }),
]);

/**
 * #1252: the register entry, terms version and retrieval each new snapshot was admitted under. SnapshotBody and its
 * digest are unchanged; snapshots admitted before this table read "source not recorded".
 */
export const domainDatasetSnapshotSources = pgTable("domain_dataset_snapshot_sources", {
  ...datasetScope(),
  datasetId: text("dataset_id").notNull(),
  sourceId: text("source_id").notNull(),
  termsVersion: text("terms_version").notNull(),
  retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull(),
  retrievedBy: text("retrieved_by").notNull(),
  locator: text("locator").notNull(),
  retrievedSha256: text("retrieved_sha256").notNull(),
  recordedBy: text("recorded_by").notNull(),
}, table => [
  primaryKey({ columns: [table.organizationId, table.id] }),
  foreignKey({ name: "domain_dataset_snapshot_source_snapshot", columns: [table.organizationId, table.projectId, table.datasetId, table.id],
    foreignColumns: [domainDatasetSnapshots.organizationId, domainDatasetSnapshots.projectId, domainDatasetSnapshots.datasetId, domainDatasetSnapshots.id] }),
]);

export const domainProjects = pgTable("domain_projects", {
  id: text("id").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, table => [primaryKey({ columns: [table.organizationId, table.id] })]);

/** #82: append-only, revisioned display names for a project; the project id never changes. */
export const domainProjectNames = pgTable("domain_project_names", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  revision: integer("revision").notNull(),
  name: text("name").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  unique("domain_project_name_revision").on(table.organizationId, table.projectId, table.revision),
  foreignKey({ name: "domain_project_name_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

const authorityColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const domainProjectGrants = pgTable("domain_project_grants", {
  ...authorityColumns(),
  userId: uuid("user_id").notNull(),
  permissions: text("permissions").array().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
}, table => [
  unique("domain_project_grant_identity").on(table.organizationId, table.projectId, table.userId),
  foreignKey({ name: "domain_project_grant_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
  foreignKey({ name: "domain_project_grant_member", columns: [table.organizationId, table.userId],
    foreignColumns: [memberships.organizationId, memberships.userId] }).onDelete("cascade"),
]);

export const domainDatasetProviderGrants = pgTable("domain_dataset_provider_grants", {
  ...authorityColumns(),
  userId: uuid("user_id").notNull(),
  providerId: text("provider_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
}, table => [
  unique("domain_dataset_provider_grant_identity").on(table.organizationId, table.projectId, table.providerId, table.userId),
  foreignKey({ name: "domain_dataset_provider_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
  foreignKey({ name: "domain_dataset_provider_member", columns: [table.organizationId, table.userId],
    foreignColumns: [memberships.organizationId, memberships.userId] }).onDelete("cascade"),
]);

export const domainCashPolicies = pgTable("domain_cash_policies", {
  ...authorityColumns(),
  modelId: uuid("model_id").notNull().references(() => models.id),
  scenarioId: uuid("scenario_id").notNull().references(() => scenarios.id),
  modelVersion: integer("model_version").notNull(),
  currency: text("currency").notNull(),
  minorDigits: integer("minor_digits").notNull(),
  snapshotIds: text("snapshot_ids").array().notNull(),
}, table => [
  unique("domain_cash_policy_identity").on(table.organizationId, table.projectId, table.modelId, table.scenarioId, table.modelVersion),
  foreignKey({ name: "domain_cash_policy_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** One append-only history per grant application (#1569-#1573). Its rules are triggers in the migration. */
export const domainFundingRecords = pgTable("domain_funding_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  applicationId: text("application_id").notNull(),
  sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  record: jsonb("record"),
  recordDigest: text("record_digest").notNull(),
  previousDigest: text("previous_digest"),
  packageDigest: text("package_digest"),
  decision: text("decision"),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_funding_record_sequence").on(table.organizationId, table.projectId, table.applicationId, table.sequence),
  unique("domain_funding_record_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_funding_record_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** One append-only history per institutional report, and per run with a recorded error (#1551-#1553, #1556). Its rules are triggers in the migration. */
export const domainReportRecords = pgTable("domain_report_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  reportId: text("report_id").notNull(),
  sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  record: jsonb("record"),
  recordDigest: text("record_digest").notNull(),
  previousDigest: text("previous_digest"),
  subjectDigest: text("subject_digest"),
  copyId: uuid("copy_id"),
  outcome: text("outcome"),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_report_record_sequence").on(table.organizationId, table.reportId, table.sequence),
  unique("domain_report_record_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_report_record_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** One append-only history of obligations and controls per project (#1555). Its rules are triggers in the migration. */
export const domainControlRecords = pgTable("domain_control_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(),
  subjectId: text("subject_id").notNull(),
  outcome: text("outcome"),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  record: jsonb("record"),
  recordDigest: text("record_digest").notNull(),
  previousDigest: text("previous_digest"),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_control_record_sequence").on(table.organizationId, table.projectId, table.sequence),
  unique("domain_control_record_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_control_record_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** What was known here at a cutoff (#1538). Its rules are triggers in the migration. */
export const domainDatedViews = pgTable("domain_dated_views", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  datasetId: text("dataset_id").notNull(),
  purpose: text("purpose").notNull(),
  cutoff: timestamp("cutoff", { withTimezone: true }).notNull(),
  viewSha256: text("view_sha256").notNull(),
  recordSha256: text("record_sha256").notNull(),
  record: jsonb("record"),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_dated_view_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_dated_view_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** Funding gaps calculated from stored cash results (#1568). Its rules are triggers in the migration. */
export const domainFundingGaps = pgTable("domain_funding_gaps", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  calculationSha256: text("calculation_sha256").notNull(),
  datedRunId: uuid("dated_run_id").notNull().references(() => domainCashRuns.id),
  planRunId: uuid("plan_run_id").notNull().references(() => domainCashRuns.id),
  request: jsonb("request"),
  result: jsonb("result"),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_funding_gap_once").on(table.organizationId, table.projectId, table.calculationSha256),
  unique("domain_funding_gap_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_funding_gap_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** Ways to close a stored funding gap, compared by the API (#1568). Its rules are triggers in the migration. */
export const domainFinancingComparisons = pgTable("domain_financing_comparisons", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  gapId: uuid("gap_id").notNull().references(() => domainFundingGaps.id),
  comparisonSha256: text("comparison_sha256").notNull(),
  request: jsonb("request"),
  result: jsonb("result"),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_financing_comparison_once").on(table.organizationId, table.projectId, table.comparisonSha256),
  unique("domain_financing_comparison_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_financing_comparison_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** A project's facts, the calls it read, its private shortlist and saved searches (#1569). Its rules are triggers in the migration. */
export const domainGrantRecords = pgTable("domain_grant_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  kind: text("kind").notNull(),
  subjectId: text("subject_id").notNull(),
  sequence: integer("sequence").notNull(),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_grant_record_version").on(table.organizationId, table.projectId, table.kind, table.subjectId, table.sequence),
  unique("domain_grant_record_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_grant_record_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** The money side of an award: terms, receipts, costs, charges, reports, reviews and copies (#1573). Its rules are triggers in the migration. */
export const domainAwardRecords = pgTable("domain_award_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  kind: text("kind").notNull(),
  subjectId: text("subject_id").notNull(),
  sequence: integer("sequence").notNull(),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_award_record_version").on(table.organizationId, table.projectId, table.kind, table.subjectId, table.sequence),
  unique("domain_award_record_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_award_record_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** Sponsorships and bounties: their terms, the work and the documented amounts (#1570). Its rules are triggers in the migration. */
export const domainSponsoredRecords = pgTable("domain_sponsored_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  kind: text("kind").notNull(),
  subjectId: text("subject_id").notNull(),
  sequence: integer("sequence").notNull(),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_sponsored_record_version").on(table.organizationId, table.projectId, table.kind, table.subjectId, table.sequence),
  unique("domain_sponsored_record_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_sponsored_record_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** Questions about a cash result or a funding application (#1558). Its rules are triggers in the migration. */
export const domainProjectQuestions = pgTable("domain_project_questions", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  sequence: integer("sequence").notNull(),
  record: jsonb("record"),
  previousDigest: text("previous_digest"),
  recordDigest: text("record_digest").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_project_question_version").on(table.organizationId, table.projectId, table.subjectType, table.subjectId, table.sequence),
  unique("domain_project_question_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_project_question_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** Saved scenario comparisons and how far their runs came (#2310). Its rules are triggers in the migration. */
export const domainScenarioComparisonRecords = pgTable("domain_scenario_comparison_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  comparisonId: uuid("comparison_id").notNull(),
  sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(),
  record: jsonb("record"),
  previousDigest: text("previous_digest"),
  recordDigest: text("record_digest").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  idempotencyKey: text("idempotency_key"),
  inputHash: text("input_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_scenario_comparison_version").on(table.organizationId, table.comparisonId, table.sequence),
  unique("domain_scenario_comparison_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_scenario_comparison_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** What one change of a person's access ended (#1517). Its rules are triggers in the migration. */
export const domainAccessChangeReceipts = pgTable("domain_access_change_receipts", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  kind: text("kind").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  plan: jsonb("plan").notNull(),
  planSha256: text("plan_sha256").notNull(),
  sessionsEnded: integer("sessions_ended").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [unique("domain_access_change_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey)]);

/** Asking for, deciding on and ending the use of accepted files by a cash model (#1536). Its rules are triggers in the migration. */
export const domainCashDataChanges = pgTable("domain_cash_data_changes", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  changeId: uuid("change_id").notNull(),
  kind: text("kind").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  record: jsonb("record").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_cash_data_change_once").on(table.organizationId, table.changeId, table.kind),
  unique("domain_cash_data_change_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  uniqueIndex("domain_cash_data_change_decision").on(table.organizationId, table.changeId).where(sql`${table.kind} in ('approved','declined')`),
  foreignKey({ name: "domain_cash_data_change_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** Temporary access that a second person approves (#1517). Its rules are triggers in the migration. */
export const domainAccessElevations = pgTable("domain_access_elevations", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  elevationId: uuid("elevation_id").notNull(),
  kind: text("kind").notNull(),
  projectId: text("project_id").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  record: jsonb("record").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_access_elevation_once").on(table.organizationId, table.elevationId, table.kind),
  uniqueIndex("domain_access_elevation_decision").on(table.organizationId, table.elevationId).where(sql`${table.kind} in ('approved','declined')`),
  foreignKey({ name: "domain_access_elevation_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** Who may export audit events, and what each export froze (#1557). Its rules are triggers in the migration. */
export const domainAuditExportRecords = pgTable("domain_audit_export_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(),
  subjectId: text("subject_id").notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  record: jsonb("record").notNull(),
  recordDigest: text("record_digest").notNull(),
  previousDigest: text("previous_digest"),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_audit_export_record_sequence").on(table.organizationId, table.sequence),
  unique("domain_audit_export_record_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
]);

/** One append-only history per uploaded file (#1536). Its rules are triggers in the migration. The bytes are in
 * `domain_dataset_upload_objects`, which is read and written only through `UploadObjects`. */
export const domainDatasetUploadRecords = pgTable("domain_dataset_upload_records", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  projectId: text("project_id").notNull(),
  uploadId: uuid("upload_id").notNull(),
  sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(),
  outcome: text("outcome"),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  record: jsonb("record"),
  recordDigest: text("record_digest").notNull(),
  previousDigest: text("previous_digest"),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("domain_dataset_upload_record_sequence").on(table.organizationId, table.uploadId, table.sequence),
  unique("domain_dataset_upload_record_idempotency").on(table.organizationId, table.actorId, table.idempotencyKey),
  foreignKey({ name: "domain_dataset_upload_record_project", columns: [table.organizationId, table.projectId],
    foreignColumns: [domainProjects.organizationId, domainProjects.id] }),
]);

/** Internal orchestration records for grounded drafts (#188-#192); shared model/run/result envelopes stay unchanged. */
export const groundedRecords=pgTable("grounded_records",{
 id:uuid("id").primaryKey().defaultRandom(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id),modelId:uuid("model_id").notNull().references(()=>models.id),projectId:text("project_id").notNull(),kind:text("kind").notNull(),body:jsonb("body").notNull(),sha256:text("sha256").notNull(),createdBy:uuid("created_by").notNull().references(()=>users.id),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()
});

/** My workspace (#1256, migration 0060). Owned by a verified identity subject, never by a membership; organization_id is
 * the deployment's storage partition. Forced row-level security adds the owner condition (gefi.personal_subject), and
 * these tables are deliberately absent from the repository's table map: only the personal unit of work reads them. */
export const personalWorkspaces = pgTable("personal_workspaces", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  identitySubject: text("identity_subject").notNull(),
  name: text("name").notNull(),
  noticeVersion: text("notice_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("personal_workspaces_one_per_person").on(table.organizationId, table.identitySubject),
  unique("personal_workspaces_owner_key").on(table.id, table.organizationId, table.identitySubject),
]);

/** One server-side record per personal sign-in. A trigger lets the revocation be set once; rows are never deleted. */
export const personalSessions = pgTable("personal_sessions", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  identitySubject: text("identity_subject").notNull(),
  signInDigest: text("sign_in_digest").notNull().unique("personal_sessions_sign_in_once"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedReason: text("revoked_reason"),
});

/** One row per saved version of a run. A trigger refuses every rewrite except erasing the figures once. */
export const personalRuns = pgTable("personal_runs", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  workspaceId: uuid("workspace_id").notNull(),
  identitySubject: text("identity_subject").notNull(),
  runNumber: integer("run_number").notNull(),
  version: integer("version").notNull(),
  previousId: uuid("previous_id"),
  engine: text("engine").notNull(),
  inputs: jsonb("inputs"),
  summary: jsonb("summary"),
  digestKey: text("digest_key"),
  inputDigest: text("input_digest").notNull(),
  resultDigest: text("result_digest").notNull(),
  dataClass: text("data_class").notNull(),
  noticeVersion: text("notice_version").notNull(),
  consentedAt: timestamp("consented_at", { withTimezone: true }).notNull(),
  requestKeyDigest: text("request_key_digest").notNull(),
  requestDigest: text("request_digest").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  erasedAt: timestamp("erased_at", { withTimezone: true }),
}, table => [
  unique("personal_runs_version_once").on(table.workspaceId, table.runNumber, table.version),
  unique("personal_runs_request_once").on(table.workspaceId, table.requestKeyDigest),
  unique("personal_runs_version_key").on(table.id, table.workspaceId, table.runNumber),
  foreignKey({ name: "personal_runs_workspace", columns: [table.workspaceId, table.organizationId, table.identitySubject],
    foreignColumns: [personalWorkspaces.id, personalWorkspaces.organizationId, personalWorkspaces.identitySubject] }),
  foreignKey({ name: "personal_runs_previous", columns: [table.previousId, table.workspaceId, table.runNumber],
    foreignColumns: [table.id, table.workspaceId, table.runNumber] }),
]);

/** Stored private report drafts (#1256, migration 0061): one row per report version. A record of choices, not of
 * figures: the saved run version it cites, that version's result digest and the fixed parts. Never rewritten or deleted. */
export const personalReports = pgTable("personal_reports", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  workspaceId: uuid("workspace_id").notNull(),
  identitySubject: text("identity_subject").notNull(),
  reportNumber: integer("report_number").notNull(),
  version: integer("version").notNull(),
  previousId: uuid("previous_id"),
  runId: uuid("run_id").notNull(),
  runNumber: integer("run_number").notNull(),
  runVersion: integer("run_version").notNull(),
  runResultDigest: text("run_result_digest").notNull(),
  contents: jsonb("contents").notNull(),
  audience: text("audience").notNull(),
  requestKeyDigest: text("request_key_digest").notNull(),
  requestDigest: text("request_digest").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  unique("personal_reports_version_once").on(table.workspaceId, table.reportNumber, table.version),
  unique("personal_reports_request_once").on(table.workspaceId, table.requestKeyDigest),
  unique("personal_reports_version_key").on(table.id, table.workspaceId, table.reportNumber),
  unique("personal_reports_owner_key").on(table.id, table.organizationId, table.identitySubject),
  foreignKey({ name: "personal_reports_workspace", columns: [table.workspaceId, table.organizationId, table.identitySubject],
    foreignColumns: [personalWorkspaces.id, personalWorkspaces.organizationId, personalWorkspaces.identitySubject] }),
  foreignKey({ name: "personal_reports_previous", columns: [table.previousId, table.workspaceId, table.reportNumber],
    foreignColumns: [table.id, table.workspaceId, table.reportNumber] }),
  foreignKey({ name: "personal_reports_run", columns: [table.runId, table.workspaceId, table.runNumber],
    foreignColumns: [personalRuns.id, personalRuns.workspaceId, personalRuns.runNumber] }),
]);

/** The owner's own checks for one report version, recorded once. Not an independent review. */
export const personalReportChecks = pgTable("personal_report_checks", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  identitySubject: text("identity_subject").notNull(),
  reportId: uuid("report_id").notNull().unique("personal_report_checks_once"),
  checks: jsonb("checks").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}, table => [
  foreignKey({ name: "personal_report_checks_report", columns: [table.reportId, table.organizationId, table.identitySubject],
    foreignColumns: [personalReports.id, personalReports.organizationId, personalReports.identitySubject] }),
]);
