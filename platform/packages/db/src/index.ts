export * from "./schema";
export * from "./repository";
export type { ReadAs, TenantReads } from "./tenant-reads";
export * from "./output-objects";
export * from "./operator-report";
export * from "./tenant-client";
export { databaseBusy } from "./connection-limits";
export { refusalLine, type Admission, type AdmissionCounts } from "./admission";
export * from "./migration-state";
export { verifyAuditChains } from "./audit-chain";
export * from "./personal-store";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = ReturnType<typeof createDb>;

export function createDb(connectionString: string) {
  const client = postgres(connectionString, { max: 10 });
  return drizzle(client, { schema });
}

export type MemoryOrg = {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  /** The cutoff of a leaving organisation (#1518). Only an operator's database role can change it. */
  frozenAt?: Date | null;
};

export type MemoryModel = {
  id: string;
  organizationId: string;
  /** Owning project; null only for legacy organization-level models. */
  projectId?: string | null;
  name: string;
  version: number;
  status: string;
  contentHash: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Exactly-once creation (#82): set only when the request carried an Idempotency-Key. */
  idempotencyKey?: string | null;
  inputHash?: string | null;
  createdBy?: string | null;
};

export type MemoryScenario = {
  id: string;
  modelId: string;
  name: string;
  description: string | null;
  createdAt: Date;
  idempotencyKey?: string | null;
  inputHash?: string | null;
  createdBy?: string | null;
};

export type MemoryCalculation = {
  id: string;
  modelId: string;
  scenarioId: string;
  version: number;
  engine: string;
  metrics: Record<string, number>;
  /** Additive presentation data on in-memory demo results. */
  runway?: unknown;
  series: unknown;
  warnings: string[];
  artifactUri: string | null;
  createdAt: Date;
};

export type MemoryRound = {
  id: string;
  modelId: string;
  modelVersionHash: string;
  status: string;
  protocolVersion: string;
  minCohortSize: number;
  privacy: Record<string, unknown>;
  createdAt: Date;
  completedAt: Date | null;
};

export type MemoryClientUpdate = {
  contributionDigest?: string | null;
  signedContextDigest?: string | null;
  id: string;
  roundId: string;
  participantId: string;
  maskedUpdateUri: string | null;
  updateCommitment: string;
  datasetSnapshotCommitment: string;
  clipped: true;
  dpApplied: boolean;
  signature: string;
  createdAt: Date;
};

export type MemoryProof = {
  id: string;
  roundId: string;
  kind: string;
  prover: string;
  proofUri: string;
  publicInputsHash: string;
  verified: boolean;
  verifiedAt: Date | null;
  createdAt: Date;
};

export type MemoryAudit = {
  id: string;
  organizationId: string | null;
  actorId: string | null;
  kind: string;
  subjectType: string;
  subjectId: string;
  payload: Record<string, unknown>;
  createdAt: Date;
  /** Set by @gefi/audit-events, the only writer (#1275). Null on events from before migration 0038. */
  sequence?: number | null;
  previousHash?: string | null;
  hash?: string | null;
};

export type MemoryStore = {
  organizations: MemoryOrg[];
  users: MemoryUser[];
  memberships: MemoryMembership[];
  browserSessions: BrowserSessionRow[];
  invitations: InvitationRow[];
  models: MemoryModel[];
  scenarios: MemoryScenario[];
  assumptions: MemoryAssumption[];
  toolChanges: MemoryToolChange[];
  artifacts: MemoryArtifact[];
  groundedRecords: GroundedRecord[];
  runManifests: RunManifestRow[];
  runAttempts: RunAttemptRow[];
  runOutputs: RunOutputRow[];
  runOutputArtifacts: RunOutputArtifactRow[];
  cashRuns: CashRunRow[];
  cashReviews: CashReviewRow[];
  cashReviewDecisions: CashReviewDecisionRow[];
  fundingRecords: FundingRecordRow[];
  reportRecords: ReportRecordRow[];
  controlRecords: ControlRecordRow[];
  datasetUploadRecords: DatasetUploadRecordRow[];
  auditExportRecords: AuditExportRecordRow[];
  fundingGaps: FundingGapRow[];
  financingComparisons: FinancingComparisonRow[];
  grantRecords: GrantRecordRow[];
  awardRecords: AwardRecordRow[];
  sponsoredRecords: SponsoredRecordRow[];
  projectQuestions: ProjectQuestionRow[];
  scenarioComparisonRecords: ScenarioComparisonRow[];
  datedViews: DatedViewRow[];
  accessElevations: AccessElevationRow[];
  cashDataChanges: CashDataChangeRow[];
  accessChangeReceipts: AccessChangeReceiptRow[];
  modelActivations: ModelActivationRow[];
  modelActivationRevocations: ModelActivationRevocationRow[];
  modelUseThresholds: ModelUseThresholdRow[];
  modelUses: ModelUseRow[];
  modelUseObservations: ModelUseObservationRow[];
  modelUseEvents: ModelUseEventRow[];
  modelUseReleases: ModelUseReleaseRow[];
  modelUseReleaseOutcomes: ModelUseReleaseOutcomeRow[];
  cashReplays: CashReplayRow[];
  valuationReplays: ValuationReplayRow[];
  evidenceReviews: EvidenceReviewRow[];
  evidenceReviewDecisions: EvidenceReviewDecisionRow[];
  domainProjects: DomainProjectRow[];
  projectNames: ProjectNameRow[];
  projectGrants: ProjectGrantRow[];
  datasetProviderGrants: DatasetProviderGrantRow[];
  cashPolicies: CashPolicyRow[];
  datasets: DatasetRow[];
  datasetPolicies: DatasetPolicyRow[];
  datasetSnapshots: DatasetSnapshotRow[];
  datasetArtifactHandling: DatasetArtifactHandlingRow[];
  datasetSnapshotSources: DatasetSnapshotSourceRow[];
  experimentPlans: ExperimentPlanRow[];
  experimentResults: ExperimentResultRow[];
  registryModelVersions: RegistryModelVersionRow[];
  durableJobs: DurableJobRow[];
  durableJobEvents: DurableJobEventRow[];
  jobAttemptBindings: JobAttemptBindingRow[];
  jobObservations: JobObservationRow[];
  transportDispatchGrants: TransportDispatchGrantRow[];
  transportDispatchOutcomes: TransportDispatchOutcomeRow[];
  transportDispatchAttempts: TransportDispatchAttemptRow[];
  protectedPrivacyScopes: ProtectedPrivacyScope[];
  modelPrivacyPolicies: ModelPrivacyPolicy[];
  privacyReleases: PrivacyRelease[];
  privacyReleaseEvents: PrivacyReleaseEvent[];
  verifierAdmissions: VerifierAdmission[];
  numericVerifications: NumericVerification[];
  verifierRevocations: VerifierRevocation[];
  billingProducts: BillingProduct[];
  billingOperations: BillingOperation[];
  billingSubscriptions: BillingSubscription[];
  billingEvents: BillingEvent[];
  billingObservations: BillingObservation[];
  billingLedger: BillingLedger[];
  governanceReviews: GovernanceReview[];
  governanceEvents: GovernanceEvent[];
  releaseAuthorizations: ReleaseAuthorization[];
  releaseExecutions: ReleaseExecution[];
  roundOperations: RoundOperation[];
  roundEffects: RoundEffect[];
  roundEvents: RoundEvent[];
  exposureEvents: ExposureEvent[];
  calculations: MemoryCalculation[];
  trainingRounds: MemoryRound[];
  clientUpdates: MemoryClientUpdate[];
  privacyBudgets: MemoryBudget[];
  modelVersions: MemoryModelVersion[];
  roundManifests: MemoryManifest[];
  budgetReservations: MemoryReservation[];
  updateCommitments: MemoryUpdateCommitment[];
  aggregationCommitments: MemoryAggregationCommitment[];
  proofArtifacts: MemoryProof[];
  auditEvents: MemoryAudit[];
  participants: MemoryParticipant[];
  roundRoster: MemoryRosterEntry[];
};

export function createMemoryStore(): MemoryStore {
  return {
    organizations: [],
    users: [],
    memberships: [],
    browserSessions: [],
    invitations: [],
    models: [],
    scenarios: [],
    assumptions: [],
    toolChanges: [],
    artifacts: [],
    groundedRecords: [],
    runManifests: [],
  runAttempts: [],
  runOutputs: [],
  runOutputArtifacts: [],
  cashRuns: [],
  cashReviews: [],
  cashReviewDecisions: [],
  fundingRecords: [],
  reportRecords: [],
  controlRecords: [],
  datasetUploadRecords: [],
  auditExportRecords: [],
  fundingGaps: [],
  financingComparisons: [],
  grantRecords: [],
  awardRecords: [],
  sponsoredRecords: [],
  projectQuestions: [],
  scenarioComparisonRecords: [],
  datedViews: [],
  accessElevations: [],
  cashDataChanges: [],
  accessChangeReceipts: [],
  modelActivations: [],
  modelActivationRevocations: [],
  modelUseThresholds: [],
  modelUses: [],
  modelUseObservations: [],
  modelUseEvents: [],
  modelUseReleases: [],
  modelUseReleaseOutcomes: [],
  cashReplays: [],
  valuationReplays: [],
  evidenceReviews: [],
  evidenceReviewDecisions: [],
  domainProjects: [],
  projectNames: [],
  projectGrants: [],
  datasetProviderGrants: [],
  cashPolicies: [],
  datasets: [],
  datasetPolicies: [],
  datasetSnapshots: [],
  datasetArtifactHandling: [],
  datasetSnapshotSources: [],
  experimentPlans: [],
  experimentResults: [],
  registryModelVersions: [],
  durableJobs: [],
  durableJobEvents: [],
  jobAttemptBindings: [],
  jobObservations: [],
  transportDispatchGrants: [],
  transportDispatchOutcomes: [],
  transportDispatchAttempts: [],
  protectedPrivacyScopes: [],
    modelPrivacyPolicies: [],
    privacyReleases: [],
    privacyReleaseEvents: [],
    verifierAdmissions: [],
    numericVerifications: [],
    verifierRevocations: [],
    billingProducts: [],
    billingOperations: [],
    billingSubscriptions: [],
    billingEvents: [],
    billingObservations: [],
    billingLedger: [],
    governanceReviews: [],
    governanceEvents: [],
    releaseAuthorizations: [],
    releaseExecutions: [],
    roundOperations: [],
    roundEffects: [],
    roundEvents: [],
    exposureEvents: [],
    calculations: [],
    trainingRounds: [],
    clientUpdates: [],
    privacyBudgets: [],
    modelVersions: [],
    roundManifests: [],
    budgetReservations: [],
    updateCommitments: [],
    aggregationCommitments: [],
    proofArtifacts: [],
    auditEvents: [],
    participants: [],
    roundRoster: [],
  };
}

export type MemoryBudget = {
  id: string; modelId: string; epsilonTotal: number; epsilonSpent: number;
  delta: number; accountantVersion: string; updatedAt: Date;
};
export type MemoryModelVersion = {
  id: string; modelId: string; version: number; contentHash: string;
  artifactUri: string | null; createdAt: Date;
};
export type MemoryManifest = {
  id: string; roundId: string; manifest: Record<string, unknown>; createdAt: Date;
};
export type MemoryReservation = {
  id: string; modelId: string; roundId: string; epsilon: number;
  status: "reserved" | "spent" | "released"; createdAt: Date;
};
export type MemoryUpdateCommitment = {
  id: string; roundId: string; participantId: string; modelVersionHash: string;
  updateCommitment: string; datasetSnapshotCommitment: string;
  protocolVersion: string; createdAt: Date;
};
export type MemoryAggregationCommitment = {
  id: string; roundId: string; modelVersionHash: string; participantSetHash: string;
  aggregateCommitment: string; cohortSize: number; minCohortSize: number; createdAt: Date;
};

export type MemoryUser = { id: string; email: string; displayName: string; identitySubject: string | null; disabledAt: Date | null; createdAt: Date };
/** PostgreSQL loads only current members, so no reader sees a removed one. */
export type MemoryMembership = { id: string; organizationId: string; userId: string; role: string; createdAt: Date; removedAt?: Date | null };

export type MemoryParticipant = { id:string; organizationId:string; displayName:string; publicKey:string; status:string; createdAt:Date };
export type MemoryRosterEntry = { id:string; roundId:string; participantId:string; publicKey:string; policyHash:string; createdAt:Date };
export type MemoryAssumption = {id:string;modelId:string;scenarioId:string;key:string;value:number|string|boolean;unit:string;source:string|null;confidence:number|null;effectiveFrom:Date};
export type MemoryToolChange = {id:string;organizationId:string;modelId:string|null;tool:string;args:Record<string,unknown>;inputHash:string;idempotencyKey:string;state:string;proposedBy:string;reviewedBy:string|null;reason:string|null;source:string|null;expectedVersion:number|null;result:Record<string,unknown>|null;createdAt:Date;updatedAt:Date};
export type GroundedRecord={id:string;organizationId:string;modelId:string;projectId:string;kind:string;body:Record<string,unknown>;sha256:string;createdBy:string;createdAt:Date};
export type MemoryArtifact = {id:string;organizationId:string;modelId:string;kind:string;modelVersion:number;content:string;sha256:string;mediaType:string;createdBy:string;createdAt:Date};

export type RoundOperation = {id:string;organizationId:string;roundId:string;idempotencyKey:string;inputHash:string;contextHash:string;stage:string;revision:number;result:Record<string,unknown>|null;failure:string|null;httpStatus:number;createdAt:Date;updatedAt:Date};
export type RoundEffect = {id:string;organizationId:string;operationId:string;roundId:string;effectKey:string;kind:string;state:string;attempts:number;leaseToken:string|null;leaseUntil:Date|null;input:Record<string,unknown>;output:Record<string,unknown>|null;createdAt:Date;updatedAt:Date};
export type RoundEvent = {id:string;organizationId:string;operationId:string;roundId:string;kind:string;stage:string;revision:number;payload:Record<string,unknown>;createdAt:Date};
export type ExposureEvent = {id:string;organizationId:string;modelId:string;roundId:string;operationId:string;effectKey:string;epsilon:number;accountantVersion:string;mode:string;state:string;artifactReferences:Record<string,unknown>;createdAt:Date};

export type GovernanceReview={id:string;organizationId:string;modelId:string;artifactId:string;scopeHash:string;scope:Record<string,unknown>;requestedBy:string;reviewerIds:string[];reason:string;createdAt:Date};
export type GovernanceEvent={id:string;organizationId:string;reviewId:string;actorId:string;kind:string;reason:string;payload:Record<string,unknown>;createdAt:Date};
export type ReleaseAuthorization={id:string;organizationId:string;reviewId:string;idempotencyKey:string;inputHash:string;action:string;environment:string;status:string;reason:string;artifactDigest:string;monitoringPolicyDigest:string;targetId:string|null;authorizedBy:string;createdAt:Date};
export type ReleaseExecution={id:string;organizationId:string;authorizationId:string;kind:'dispatched'|'completed'|'failed'|'identity_mismatch';action:string;environment:string;artifactDigest:string;reportedArtifactDigest:string|null;deploymentRef:string|null;detailCode:string;recordedBy:string;createdAt:Date};

export type BillingProduct={id:string;organizationId:string;modelId:string|null;kind:string;tier:string;priceId:string;providerProductId:string;currency:string;unitAmount:number;active:boolean;createdAt:Date};
export type BillingOperation={id:string;organizationId:string;productId:string;idempotencyKey:string;inputHash:string;snapshot:Record<string,unknown>;state:string;revision:number;leaseToken:string|null;leaseUntil:Date|null;sessionId:string|null;result:Record<string,unknown>|null;createdAt:Date;updatedAt:Date};
export type BillingSubscription={id:string;organizationId:string;operationId:string;providerId:string;state:string;sequence:number;paid:boolean;held:boolean;validUntil:Date;createdAt:Date;updatedAt:Date};
export type BillingEvent={id:string;organizationId:string;operationId:string;providerEventId:string;bodyHash:string;state:string;reason:string;receipt:Record<string,unknown>|null;attempts:number;nextAttemptAt:Date|null;createdAt:Date;updatedAt:Date};
/** One independent provider read and the entitlement decision taken from it. Append-only. */
export type BillingObservation={id:string;organizationId:string;operationId:string;eventId:string;revision:number;accountId:string;mode:string;sessionId:string;subscriptionId:string;objects:Record<string,unknown>;observation:Record<string,unknown>;observationHash:string;evidence:Record<string,unknown>;comparedTo:string|null;comparison:string;decision:string;reason:string;effective:boolean;entitlement:Record<string,unknown>;observedAt:Date;createdAt:Date};
export type BillingLedger={id:string;organizationId:string;operationId:string;subscriptionId:string;kind:string;providerReference:string;invoiceReference:string|null;amount:number;currency:string;units:number;createdAt:Date};

export type VerifierAdmission={id:string;organizationId:string;roundId:string;modelId:string;subject:string;applicationHash:string;request:Record<string,unknown>;expiresAt:Date;createdAt:Date};
export type NumericVerification={id:string;organizationId:string;admissionId:string;status:string;result:Record<string,unknown>;observation:Record<string,unknown>|null;createdAt:Date};
export type VerifierRevocation={id:string;organizationId:string;admissionId:string;reason:string;createdAt:Date};

export type RunManifestRow = { id: string; organizationId: string; projectId: string; manifest: unknown; createdAt: Date };
export type RunAttemptRow = { id: string; organizationId: string; projectId: string; manifestId: string; runId: string; parentAttemptId: string | null; createdAt: Date; attempt: unknown };
export type RunOutputRow = { id: string; organizationId: string; projectId: string; manifestId: string; runId: string; attemptId: string; createdAt: Date; receipt: unknown };
export type RunOutputArtifactRow = { id: string; organizationId: string; projectId: string; artifactId: string; content: string; createdAt: Date };

export type DomainProjectRow = { id: string; organizationId: string; createdAt: Date; archivedAt: Date | null };
export type ProjectNameRow = { id: string; organizationId: string; projectId: string; revision: number; name: string;
  actorId: string; createdAt: Date };
type ProjectAuthorityRow = { id: string; organizationId: string; projectId: string; createdAt: Date; revokedAt: Date | null };
export type ProjectGrantRow = ProjectAuthorityRow & { userId: string; permissions: string[]; expiresAt: Date | null };
export type DatasetProviderGrantRow = ProjectAuthorityRow & { userId: string; providerId: string; expiresAt: Date | null };
export type CashPolicyRow = ProjectAuthorityRow & {
  modelId: string; scenarioId: string; modelVersion: number; currency: string; minorDigits: number; snapshotIds: string[];
};

type DatasetScopeRow = { id: string; organizationId: string; projectId: string; createdAt: Date };
export type DatasetRow = DatasetScopeRow & { dataset: unknown };
export type DatasetPolicyRow = DatasetScopeRow & {
  datasetId: string; version: number; policyDigest: string; policy: unknown;
};
export type DatasetSnapshotRow = DatasetScopeRow & {
  datasetId: string; policyDigest: string; parentSnapshotId: string | null; snapshotDigest: string; body: unknown;
};

/** One appended record that a lapsed dataset policy's existing-artifact action applies to a cash run's receipt (#85). */
export type DatasetArtifactHandlingRow = {
  id: string; organizationId: string; projectId: string; cashRunId: string; receiptId: string | null;
  datasetId: string; snapshotId: string; policyVersion: number; policyDigest: string;
  existingArtifactAction: "quarantine" | "delete" | "require_review";
  reason: "revoked" | "expired" | "retention_ended" | "not_yet_valid";
  recordedBy: string; createdAt: Date;
};

/** #1252: the source-terms register entry and retrieval a snapshot was admitted under. One per snapshot, append-only. */
export type DatasetSnapshotSourceRow = DatasetScopeRow & {
  datasetId: string; sourceId: string; termsVersion: string; retrievedAt: Date; retrievedBy: string; locator: string;
  retrievedSha256: string; recordedBy: string;
};

export type CashReplayRow = {
  id: string; organizationId: string; projectId: string; originalRunId: string; attemptId: string;
  outputReceiptId: string | null; idempotencyKey: string; binding: unknown; result: unknown;
  createdBy: string; createdAt: Date; completedAt: Date | null;
};

/** #1265: one replay of a stored valuation run. The runner columns are set together, once something was executed. */
export type EvidenceReviewRow = {
  id: string; organizationId: string; projectId: string; subjectKind: string; subjectId: string; resultId: string; scope: string;
  subjectDigest: string; runCreatedBy: string; requestedBy: string; reviewerIds: string[]; reason: string; protocol: string | null;
  idempotencyKey: string; inputHash: string; createdAt: Date;
};
export type EvidenceReviewDecisionRow = {
  id: string; organizationId: string; projectId: string; reviewId: string; actorId: string; actorRole: string; actorPermissions: string[];
  decision: string; reason: string; createdAt: Date;
};
export type ValuationReplayRow = {
  id: string; organizationId: string; projectId: string; originalRunId: string; originalAttemptId: string; manifestId: string;
  attemptId: string; outputReceiptId: string | null; idempotencyKey: string; requestDigest: string; binding: unknown; result: unknown;
  runnerSourceRevision: string | null; runnerSourceDigest: string | null; runnerEngineSha256: string | null; runnerEnvironmentDigest: string | null;
  createdBy: string; createdAt: Date; completedAt: Date | null;
};

export type CashRunRow = {
  id: string;
  organizationId: string;
  projectId: string;
  modelId: string;
  scenarioId: string;
  registryVersionId: string;
  manifestId: string;
  attemptId: string;
  resultId: string;
  receiptId: string | null;
  idempotencyKey: string;
  inputHash: string;
  createdBy: string;
  createdAt: Date;
};

/** What one change of a person's access ended (#1517). */
export type AccessChangeReceiptRow = {
  id: string; organizationId: string; userId: string; kind: "role" | "removal" | "grant_revocation"; actorId: string; plan: unknown; planSha256: string;
  sessionsEnded: number; idempotencyKey: string; inputHash: string; createdAt: Date;
};

/** Asking for, deciding on and ending the use of accepted files by a cash model (#1536). */
export type CashDataChangeRow = {
  id: string; organizationId: string; projectId: string; changeId: string; kind: "requested" | "approved" | "declined" | "ended"; actorId: string;
  record: unknown; idempotencyKey: string; inputHash: string; createdAt: Date;
};

/** One event of a request for temporary access (#1517). */
export type AccessElevationRow = {
  id: string; organizationId: string; elevationId: string; kind: "requested" | "approved" | "declined" | "ended";
  projectId: string; actorId: string; record: Record<string, unknown>; createdAt: Date;
};

/** What was known here at one cutoff (#1538). The record is null only after retention deleted it. */
export type DatedViewRow = {
  id: string; organizationId: string; projectId: string; datasetId: string; purpose: string; cutoff: Date; viewSha256: string; recordSha256: string;
  record: unknown; actorId: string; idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One funding gap that the API calculated from two stored cash results (#1568). The content is null only after retention deleted it. */
export type FundingGapRow = {
  id: string; organizationId: string; projectId: string; calculationSha256: string; datedRunId: string; planRunId: string;
  request: unknown; result: unknown; actorId: string; idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** Ways to close one stored funding gap, compared by the API (#1568). The content is null only after retention deleted it. */
export type FinancingComparisonRow = {
  id: string; organizationId: string; projectId: string; gapId: string; comparisonSha256: string;
  request: unknown; result: unknown; actorId: string; idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One version of a project's facts, of a call, of a shortlist entry or of a saved search (#1569). */
export type GrantRecordRow = {
  id: string; organizationId: string; projectId: string; kind: "profile" | "call" | "entry" | "search"; subjectId: string; sequence: number;
  record: unknown; recordDigest: string; actorId: string; idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One version of an award's terms, of a receipt, a cost, a charge or a report, or one review or copy of a report (#1573). */
export type AwardRecordRow = Omit<GrantRecordRow, "kind"> & { kind: "terms" | "receipt" | "expense" | "charge" | "report" | "review" | "copy" };
/** One step of a question about a cash result or a funding application (#1558). The content is null only after retention deleted it. */
export type ProjectQuestionRow = {
  id: string; organizationId: string; projectId: string; subjectType: "cash_result" | "funding_application"; subjectId: string; sequence: number;
  record: unknown; previousDigest: string | null; recordDigest: string; actorId: string; idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One step of a saved scenario comparison (#2310). The key and hash belong to a definition only. The content is null only after retention deleted it. */
export type ScenarioComparisonRow = {
  id: string; organizationId: string; projectId: string; comparisonId: string; sequence: number; kind: "definition" | "started" | "settled" | "stopped";
  record: unknown; previousDigest: string | null; recordDigest: string; actorId: string; idempotencyKey: string | null; inputHash: string | null; createdAt: Date;
};
/** One version of an offer's terms or of a documented amount, or one step of the work (#1570). */
export type SponsoredRecordRow = Omit<GrantRecordRow, "kind"> & { kind: "offer" | "work" | "amount" };
/** One application's funding history (#1569-#1573). `record` is null only after retention deleted the content. */
export type FundingRecordRow = {
  id: string; organizationId: string; projectId: string; applicationId: string; sequence: number;
  kind: "package" | "notice" | "review" | "export" | "withdrawal" | "submission" | "obligations" | "obligation";
  actorId: string; record: unknown; recordDigest: string; previousDigest: string | null; packageDigest: string | null;
  decision: "approve" | "reject" | null; idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One report's history (#1551-#1553), or the error holds on one run (#1556). `record` is null only after retention deleted the content. */
export type ReportRecordRow = {
  id: string; organizationId: string; projectId: string; reportId: string; sequence: number;
  kind: "issue" | "review" | "withdrawal" | "copy" | "copy_review" | "revocation" | "opening" | "acknowledgment" | "question" | "hold" | "release" | "schedule" | "occurrence";
  actorId: string; record: unknown; recordDigest: string; previousDigest: string | null;
  /** What the record is about: the revision, the copy, or for a hold the run's output. */
  subjectDigest: string | null; copyId: string | null; outcome: string | null; idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One project's obligations and controls history (#1555). `record` is null only after retention deleted the content. */
export type ControlRecordRow = {
  id: string; organizationId: string; projectId: string; sequence: number;
  kind: "obligation" | "control" | "evidence" | "evidence_withdrawal" | "test" | "exception" | "case_step" | "grant" | "request";
  /** The obligation, control or reader. For a control, `outcome` is its owner. */
  subjectId: string; outcome: string | null; actorId: string; record: unknown; recordDigest: string; previousDigest: string | null;
  idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One organization's audit export decisions and frozen exports (#1557). Exported rows are never stored. */
export type AuditExportRecordRow = {
  id: string; organizationId: string; sequence: number; kind: "granted" | "revoked" | "protected" | "released" | "exported"; subjectId: string;
  actorId: string; record: unknown; recordDigest: string; previousDigest: string | null; idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One upload's history (#1536), from its grant to its review, withdrawal or expiry. The file bytes are not here: see `UploadObjects`. */
export type DatasetUploadRecordRow = {
  id: string; organizationId: string; projectId: string; uploadId: string; sequence: number;
  kind: "grant" | "part" | "completed" | "checked" | "reviewed" | "withdrawn" | "expired";
  outcome: string | null; actorId: string; record: unknown; recordDigest: string; previousDigest: string | null;
  idempotencyKey: string; inputHash: string; createdAt: Date;
};
/** One immutable request to review the exact output bytes of one cash run. */
export type CashReviewRow = {
  id: string;
  organizationId: string;
  projectId: string;
  runId: string;
  manifestId: string;
  attemptId: string;
  resultId: string;
  receiptId: string;
  artifactSha256: string;
  bindingDigest: string;
  requestedBy: string;
  reviewerIds: string[];
  reason: string;
  idempotencyKey: string;
  inputHash: string;
  createdAt: Date;
};

export type CashReviewDecisionRow = {
  id: string;
  organizationId: string;
  projectId: string;
  reviewId: string;
  actorId: string;
  decision: "approve" | "reject";
  reason: string;
  createdAt: Date;
};

/** One browser sign-in (#1273). Only the revocation and the notice acknowledgement are ever set, each once. */
/** One invitation by email. Only the digest of its token is stored (#1276). */
export type InvitationRow = {
  id: string; organizationId: string; email: string; role: string; tokenDigest: string; invitedBy: string; createdAt: Date; expiresAt: Date;
  acceptedAt: Date | null; acceptedBy: string | null; revokedAt: Date | null; revokedBy: string | null;
};
export type BrowserSessionRow = {
  id: string; organizationId: string; userId: string; identitySubject: string; signInDigest: string;
  createdAt: Date; expiresAt: Date;
  revokedAt: Date | null; revokedReason: string | null; revokedBy: string | null;
  noticeVersion: string | null; noticeAcknowledgedAt: Date | null;
};

/** One approved, project-scoped capability activation bound to one catalogue experiment result. */
export type ModelActivationRow = {
  id: string;
  organizationId: string;
  projectId: string;
  definitionId: string;
  versionId: string;
  capability: string;
  experimentId: string;
  resultId: string;
  record: unknown;
  recordDigest: string;
  approvedBy: string;
  reason: string;
  idempotencyKey: string;
  inputHash: string;
  createdAt: Date;
};

export type ModelActivationRevocationRow = {
  id: string;
  organizationId: string;
  projectId: string;
  activationId: string;
  revokedBy: string;
  reason: string;
  createdAt: Date;
};

/** The model-use register (#1543, migration 0050). Every row is append-only. */
export type ModelUseThresholdRow = {
  id: string; organizationId: string; projectId: string; modelClass: string; setVersion: number; record: unknown;
  recordDigest: string; registeredBy: string; createdAt: Date;
};
export type ModelUseRow = {
  id: string; organizationId: string; projectId: string; versionId: string; activationId: string; capability: string;
  thresholdSetId: string; modelClass: string; claim: string; materiality: string; decisionOwner: string; developer: string;
  validator: string; record: unknown; recordDigest: string; registeredBy: string; idempotencyKey: string; inputHash: string; createdAt: Date;
};
export type ModelUseObservationRow = {
  id: string; organizationId: string; projectId: string; useId: string; thresholdSetId: string; windowFrom: Date; windowTo: Date;
  outcome: string; record: unknown; recordDigest: string; recordedBy: string; idempotencyKey: string; inputHash: string; createdAt: Date;
};
export type ModelUseEventRow = {
  id: string; organizationId: string; projectId: string; useId: string; sequence: number; kind: string; caseId: string | null;
  actorId: string | null; observationId: string | null; body: unknown; createdAt: Date;
};
export type ModelUseReleaseRow = {
  id: string; organizationId: string; projectId: string; useId: string; receiptId: string; claimText: string; scheduledFor: Date;
  scheduledBy: string; idempotencyKey: string; inputHash: string; createdAt: Date;
};
export type ModelUseReleaseOutcomeRow = {
  id: string; organizationId: string; projectId: string; releaseId: string; outcome: string; caseId: string | null;
  actorId: string | null; createdAt: Date;
};

export type ExperimentPlanRow = { id: string; organizationId: string; projectId: string; manifestId: string; plan: unknown; createdAt: Date };
export type ExperimentResultRow = { id: string; organizationId: string; projectId: string; manifestId: string; planId: string; runId: string | null; attemptId: string | null; result: unknown; createdAt: Date };

export type RegistryModelVersionRow = { id: string; organizationId: string; projectId: string; definitionId: string; versionTag: string; body: unknown; createdAt: Date };

export type DurableJobRow = { id: string; organizationId: string; projectId: string; manifestId: string; idempotencyKey: string; revision: number; currentAttemptId: string | null; workerSubject: string | null; completedReceiptId: string | null; body: unknown; createdAt: Date };
export type DurableJobEventRow = { id: string; organizationId: string; jobId: string; revision: number; attemptId: string | null; event: unknown; createdAt: Date };
export type JobAttemptBindingRow = { id: string; organizationId: string; projectId: string; jobId: string; attempt: number; workerSubject: string; fence: number; revision: number; createdAt: Date };
export type JobObservationRow = {
  id: string; organizationId: string; projectId: string; jobId: string; attemptId: string; workerSubject: string; fence: number;
  sourceRevision: string; nativeBinarySha256: string; driverSha256: string; observationSequence: number; event: string;
  record: unknown; recordDigest: string; recordedBy: string; createdAt: Date;
};

export type TransportDispatchGrantRow = {
  id: string; organizationId: string; scopeId: string; releaseId: string; grantKey: string; inputHash: string; binding: unknown;
  bindingHash: string; artifactDigest: string; recipientFingerprint: string; workerSubject: string; maxAttempts: number;
  issuedBy: string; expiresAt: Date; createdAt: Date;
};
export type TransportDispatchAttemptRow = {
  id: string; organizationId: string; grantId: string; releaseId: string; attemptNumber: number; nonceHash: string;
  transportEpoch: string; openedBy: string; leaseUntil: Date; createdAt: Date;
};
export type TransportDispatchOutcomeRow = {
  id: string; organizationId: string; grantId: string; attemptId: string; outcome: string; detailCode: string; recordedBy: string; createdAt: Date;
};

export type ProtectedPrivacyScope={id:string;organizationId:string;unitIdentityHash:string;delta:number;maxEpsilon:number;accountantVersion:string;revision:number;createdAt:Date};
export type ModelPrivacyPolicy={id:string;organizationId:string;scopeId:string;modelId:string;version:number;policy:Record<string,unknown>;policyHash:string;createdAt:Date};
export type PrivacyRelease={id:string;organizationId:string;scopeId:string;modelId:string;roundId:string;operationKey:string;inputHash:string;contextHash:string;policyId:string;artifactDigest:string;state:string;reservedBound:number;createdAt:Date;updatedAt:Date};
export type PrivacyReleaseEvent={id:string;organizationId:string;scopeId:string;releaseId:string;kind:string;actorId:string;createdAt:Date};
