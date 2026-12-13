/** Synthetic, in-process adapters for the independent GF-M80 reference evaluation. */
import { createHash } from "node:crypto";
import { createMemoryStore, memoryRepository } from "@gefi/db";
import { buildManifest } from "@gefi/schemas/domain/manifests";
import type { Principal } from "../authorization.js";
import { disclosurePolicyFor } from "./disclosure.js";
import { GroundingPayload, type CitationPlan, type SourceBundle } from "./grounding.js";
import { groundedDraftService, type GenerateInput, type GroundedOptions } from "./service.js";
import { sourceBundle } from "./test-support.js";

const tenant = "disclosure-fixture-tenant";
const project = "review-project";
const modelId = "00000000-0000-4000-8000-000000000080";
export const otherModelId = "00000000-0000-4000-8000-000000000081";
export const sha256 = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");

export function financialCitation(factId: string) {
  return { sourceId: "financials", factId, unit: "currency_amount", currency: "USD" };
}

async function fixtureSource(id: string, payload: GroundingPayload, parameters: Record<string, unknown>, revision?: string) {
  const bundle = await sourceBundle(tenant, project, id, payload, parameters);
  if (!revision) return bundle;
  const manifest = await buildManifest({ ...bundle.manifest.body, sourceRevision: revision });
  const manifestId = manifest.manifestId;
  return {
    ...bundle, manifest, attempts: bundle.attempts.map((attempt) => ({ ...attempt, manifestId })),
    receipt: { ...bundle.receipt, manifestId }, plan: { ...bundle.plan, manifestId },
    result: { ...bundle.result, manifestId, wire: { ...bundle.result.wire, sourceRevision: revision } },
  };
}

export type ReviewFixtureOptions = {
  sourceRevision: string;
  initialClock: string;
  currentPeriod: GroundingPayload["period"];
  priorPeriod: GroundingPayload["period"];
  text: string;
  paragraphId: string;
  unchanged: string;
  financials: GroundingPayload;
  financialRevision: string;
  redlineCitations: CitationPlan["citations"];
  plan: CitationPlan;
  endExclusive: string;
  missingRiskSource?: boolean;
  planner?: "absent" | "invalid_candidate";
};

export async function reviewFixture(options: ReviewFixtureOptions) {
  const { initialClock, currentPeriod, priorPeriod } = options;
  let clock = initialClock;
  let sourceReads = 0;
  const state = createMemoryStore();
  const createdAt = new Date(initialClock);
  const actor = (suffix: string, role: string): Principal => ({
    userId: "fixture-" + suffix, organizationId: tenant, subject: "fixture|" + suffix,
    email: suffix + "@example.invalid", role,
  });
  const author = actor("author", "analyst");
  const reviewer = actor("reviewer", "reviewer");
  for (const participant of [author, reviewer]) {
    state.users.push({ id: participant.userId, email: participant.email, displayName: participant.userId,
      identitySubject: participant.subject, disabledAt: null, createdAt });
    state.memberships.push({ id: "membership-" + participant.userId, organizationId: tenant,
      userId: participant.userId, role: participant.role, createdAt });
  }
  for (const [id, projectId] of [[modelId, project], [otherModelId, "other-review-project"]]) {
    state.models.push({ id, projectId, organizationId: tenant, name: "Public synthetic disclosure",
      version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
  }
  const adapter = memoryRepository(state);
  // The application memory adapter is demo-only. This wrapper confines every test
  // transaction to one fixture tenant while retaining the real rollback semantics.
  const repository: typeof adapter = {
    ...adapter,
    transaction: (tenantId, work) => {
      if (tenantId !== tenant) throw new Error("fixture_tenant_mismatch");
      return adapter.transaction(null, work);
    },
  };
  const sources = new Map<string, SourceBundle>();
  const variant = (period: GroundingPayload["period"], facts: GroundingPayload["facts"] = [],
    paragraphs: GroundingPayload["paragraphs"] = []) =>
    GroundingPayload.parse({ period, facts, paragraphs, limitations: ["Public synthetic reference; no licensed corpus."] });
  sources.set("prior_filing", await fixtureSource("prior_filing", variant(priorPeriod, [], [
    { id: options.paragraphId, text: options.text }, { id: "liquidity", text: options.unchanged },
  ]), { evidenceRole: "prior_filing" }));

  async function setFinancials(payload: GroundingPayload, revision: string) {
    const bundle = await fixtureSource("financials", payload, { evidenceRole: "financials", reviewed: true }, revision);
    sources.set("financials", bundle);
    return bundle;
  }
  async function setRequirements(version: string, effectiveFrom: string, effectiveUntil: string, value: string) {
    const payload = variant(currentPeriod, [{ id: "required-sections", metric: "fixture_sections", value,
      unit: "requirement_count", currency: null, basis: "requirement", severity: "normal", missingReason: null, qualifiers: [] }]);
    const bundle = await fixtureSource("requirements", payload, { evidenceRole: "requirements", reviewed: true,
      jurisdiction: "CH", filingType: "annual", requirementsVersion: version, effectiveFrom, effectiveUntil });
    sources.set("requirements", bundle);
    return bundle;
  }
  const originalFinancials = await setFinancials(options.financials, options.financialRevision);
  const originalRequirements = await setRequirements("req-v1", "2026-01-01", options.endExclusive, "1");
  if (!options.missingRiskSource) {
    sources.set("risk", await fixtureSource("risk", variant(currentPeriod, [{
      id: "risk-indicator", metric: "reviewed_risk_indicator", value: "1", unit: "risk_indicator", currency: null,
      basis: "historical", severity: "normal", missingReason: null, qualifiers: [],
    }]), { evidenceRole: "risk", reviewed: true }));
  }
  const serviceConfig: GroundedOptions = {
    sourceRevision: options.sourceRevision,
    resolveAdmission: (_state, principal, projectId) => ({
      subjectId: principal.userId, tenantId: tenant, projectIds: projectId === project ? [project] : [],
      permissions: ["runs:read", "evidence:read", "drafts:read", "disclosures:CH:read",
        ...(principal.userId === author.userId ? ["drafts:write", "drafts:export", "drafts:review"] : ["drafts:review"])],
    }),
    loadSource: (_state, _admission, id) => {
      sourceReads++;
      return sources.get(id);
    },
    policies: { "disclosure-drafter": disclosurePolicyFor(() => new Date(clock)) },
    planner: options.planner === "absent" ? undefined : async () => options.planner === "invalid_candidate"
      ? { ...options.plan, assertions: ["Uncited net income and filing approval"] } : options.plan,
  };
  const input: GenerateInput = {
    capability: "disclosure-drafter", question: "Prepare the fixture paragraph for independent review.",
    proofRequired: false, parentAttemptId: null,
    context: { modelId, projectId: project, period: currentPeriod, units: ["currency_amount", "requirement_count", "risk_indicator"],
      sourceIds: [...sources.keys()], configuration: { filingType: "annual", jurisdiction: "CH", requirementsVersion: "req-v1",
        priorFilingSourceId: "prior_filing", priorPeriod, redlines: [{ paragraphId: options.paragraphId,
          beforeDigest: sha256(options.text), citations: options.redlineCitations }] },
    },
  };
  return {
    author, reviewer, input, originalFinancials, originalRequirements, riskSource: sources.get("risk"), setFinancials, setRequirements,
    setClock: (value: string) => { clock = value; },
    counters: () => ({ sourceReads, records: state.groundedRecords.length }),
    records: () => structuredClone(state.groundedRecords),
    service: groundedDraftService(repository, tenant, serviceConfig),
  };
}
