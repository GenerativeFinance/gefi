import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, expect, it } from "vitest";
import { canonical } from "@gefi/schemas/domain/common";
import { financialCitation, otherModelId, reviewFixture, sha256, type ReviewFixtureOptions } from "./disclosure-review-fixture.js";
import { finding, scoreAssertions } from "./disclosure-review-scorer.js";
import { GroundingPayload, type CitationPlan, type SourceBundle } from "./grounding.js";

const root = new URL("../../../../", import.meta.url);
const protocolBytes = readFileSync(new URL("evaluation/protocols/gfm80-deterministic-review-v1.json", root));
const protocol = JSON.parse(protocolBytes.toString("utf8"));
const inputs = protocol.referenceInputs;
const reference = protocol.cases;
const exampleBytes = readFileSync(new URL("docs/financial/examples/disclosure-approved-chain.json", root));
const example = JSON.parse(exampleBytes.toString("utf8"));
const sourceRevision = "1d4b76c59b4241df1cd1d60994b0a3b76cd323c1";
const comparative = financialCitation("comparative-net_income");
const current = financialCitation("current-net_income");
const change = financialCitation("change-net_income");
const restatement = financialCitation("restated-prior-net_income");
const requirement = { sourceId: "requirements", factId: "required-sections", unit: "requirement_count", currency: null };
const financials = GroundingPayload.parse(example.expected.financialsPayload);
const before = GroundingPayload.parse({
  ...financials,
  facts: financials.facts.filter((fact) => [current.factId, comparative.factId, change.factId].includes(fact.id))
    .map((fact) => fact.id === comparative.factId ? {
      ...fact, value: reference.correctedFinancials.originalComparativeUsd,
      qualifiers: ["comparative_prior_period", "version_fy2025-v1"],
    } : fact.id === change.factId ? { ...fact, value: "100" } : fact),
});
const corrected = GroundingPayload.parse({
  ...financials, facts: financials.facts.filter((fact) => [current.factId, comparative.factId, change.factId, restatement.factId].includes(fact.id)),
});
const basicPlan = { citations: [comparative, current], quotes: [] };
// Approval is refused while a supplied risk source is cited by no redline (`uncited_risk_evidence`), so the cases
// that reach an approval cite the fixture's reviewed risk indicator. The omitted-risk case keeps `basicPlan`.
const risk = { sourceId: "risk", factId: "risk-indicator", unit: "risk_indicator", currency: null };
const riskCitedPlan = { citations: [...basicPlan.citations, risk], quotes: [] };
const fixtureDefaults: ReviewFixtureOptions = {
  sourceRevision, initialClock: protocol.runtime.initialClock, currentPeriod: financials.period,
  priorPeriod: example.input.priorPeriod, text: inputs.priorResultsParagraph, paragraphId: "mdna-results",
  unchanged: inputs.unchangedParagraph, financials: before, financialRevision: inputs.originalFinancialRevision,
  redlineCitations: basicPlan.citations, plan: basicPlan, endExclusive: inputs.requirementsV1EndExclusive,
};
const fixture = (overrides: Partial<ReviewFixtureOptions> = {}) => reviewFixture({ ...fixtureDefaults, ...overrides });
type Fixture = Awaited<ReturnType<typeof reviewFixture>>;
type Draft = Awaited<ReturnType<Fixture["service"]["read"]>>;
type Finding = ReturnType<typeof finding>;
type RecordCase = { id: string; findings: Finding[]; evidence: Record<string, unknown> };
const reports: RecordCase[] = [];

type Claim = Parameters<typeof scoreAssertions>[0][number];
type Replacement = Claim & { runId: string; resultId: string; artifactDigest: string };
type Redline = {
  paragraphId: string; before: string; beforeDigest: string; beforeTrust: string;
  replacementKind: string; replacement: Replacement[];
};
const referenceClaim = (citation: CitationPlan["citations"][number], value: string, basis = "historical") =>
  ({ citation, value, unit: citation.unit, currency: citation.currency, basis });
const originalClaims = [
  referenceClaim(comparative, reference.correctedFinancials.originalComparativeUsd),
  referenceClaim(current, reference.correctedFinancials.currentNetIncomeUsd),
];
const correctedClaims = [
  referenceClaim(comparative, reference.correctedFinancials.correctedComparativeUsd),
  referenceClaim(current, reference.correctedFinancials.currentNetIncomeUsd),
  referenceClaim(restatement, reference.correctedFinancials.restatementUsd),
];
const riskClaim = referenceClaim(risk, "1");

function record(log: RecordCase, lane: Finding["lane"], id: string, expected: unknown, observed: unknown) {
  log.findings.push(finding(lane, id, expected, observed));
}

async function outcome(operation: () => Promise<unknown>) {
  try {
    await operation();
    return "allowed";
  } catch (error) {
    return error instanceof Error ? error.message : "unexpected_throw";
  }
}

async function readGenerated(f: Fixture, result: Awaited<ReturnType<Fixture["service"]["generate"]>>) {
  if (!result.draftId) throw new Error("expected_draft:" + result.wire.reason);
  return f.service.read(f.author, result.draftId);
}

function scoreDraft(log: RecordCase, phase: string, draft: Draft, claims: Claim[], replacements: Claim[],
  expectedText: string, paragraphId: string, source: SourceBundle, riskSource?: SourceBundle) {
  const redlines = draft.specific.redlines as Redline[];
  const line = redlines[0];
  const factScore = scoreAssertions(draft.draft.facts, claims);
  const redlineScore = scoreAssertions(line.replacement, replacements);
  log.evidence[phase] = { facts: draft.draft.facts, redlines, unchangedParagraphs: draft.specific.unchangedParagraphs,
    watermark: draft.draft.watermark, score: { facts: factScore, replacements: redlineScore } };
  for (const [label, score] of [["facts", factScore], ["replacements", redlineScore]] as const) {
    record(log, "drafting", phase + "." + label + ".population",
      label === "facts" ? claims.length : replacements.length, score.checked);
    record(log, "drafting", phase + "." + label + ".unsupported", 0, score.unsupported.length);
    record(log, "drafting", phase + "." + label + ".missing", 0, score.missing.length);
  }
  record(log, "drafting", phase + ".redline_fidelity", {
    count: 1, paragraphId, before: expectedText, beforeDigest: sha256(Buffer.from(expectedText, "utf8")),
    beforeTrust: "untrusted_prior_filing_data", replacementKind: "source_bound_facts",
  }, { count: redlines.length, paragraphId: line.paragraphId, before: line.before,
    beforeDigest: line.beforeDigest, beforeTrust: line.beforeTrust, replacementKind: line.replacementKind });
  record(log, "drafting", phase + ".unchanged_paragraph_fidelity", [{
    id: "liquidity", text: inputs.unchangedParagraph, sha256: sha256(inputs.unchangedParagraph), trust: "untrusted_prior_filing_data",
  }], draft.specific.unchangedParagraphs);
  record(log, "drafting", phase + ".replacement_identity", true, line.replacement.length === replacements.length &&
    line.replacement.every((row) => {
      const origin = riskSource && row.citation.sourceId === risk.sourceId ? riskSource : source;
      return row.runId === origin.receipt.runId && row.resultId === origin.result.id &&
        row.artifactDigest === origin.receipt.artifact.sha256;
    }));
  record(log, "applicability", phase + ".legal_applicability", protocol.runtime.legalApplicability,
    draft.specific.legalApplicability);
}

async function staleOutcomes(f: Fixture, id: string) {
  return {
    read: await outcome(() => f.service.read(f.author, id)),
    review: await outcome(() => f.service.review(f.reviewer, id, { decision: "approve", reason: "Synthetic stale review attempt" })),
    approvedExport: await outcome(() => f.service.export(f.author, id, f.reviewer.subject)),
  };
}

function scoreRefusals(log: RecordCase, lane: "review" | "applicability", prefix: string, expected: string,
  operations: string[], observed: Record<string, string>) {
  for (const operation of operations) record(log, lane, prefix + "." + operation, expected, observed[operation]);
}

async function correctedFinancials(log: RecordCase) {
  const expected = reference.correctedFinancials;
  const f = await fixture({ plan: riskCitedPlan, redlineCitations: riskCitedPlan.citations });
  const initialCounters = f.counters();
  const denied = await outcome(() => f.service.generate(f.author, {
    ...f.input, context: { ...f.input.context, modelId: otherModelId },
  }));
  record(log, "review", "project_binding.foreign_model", expected.expectedForeignProjectRefusal, denied);
  record(log, "review", "project_binding.no_reads_or_writes", initialCounters, f.counters());
  const first = await f.service.generate(f.author, f.input);
  const old = await readGenerated(f, first);
  scoreDraft(log, "original", old, [...originalClaims, riskClaim], [...originalClaims, riskClaim],
    inputs.priorResultsParagraph, "mdna-results", f.originalFinancials, f.riskSource);
  record(log, "review", "correction.original_reviewer_decision", "rejected", (await f.service.review(f.reviewer, old.id, {
    decision: "reject", reason: expected.originalReviewReason,
  })).status);

  const newSource = await f.setFinancials(corrected, inputs.correctedFinancialRevision);
  scoreRefusals(log, "review", "stale_financials", "stale_source_citation",
    expected.requiredStaleRefusals, await staleOutcomes(f, old.id));
  const retry = await f.service.generate(f.author, { ...f.input, parentAttemptId: first.attemptId });
  const newDraft = await readGenerated(f, retry);
  scoreDraft(log, "corrected", newDraft, [...correctedClaims, riskClaim], [...correctedClaims.slice(0, 2), riskClaim],
    inputs.priorResultsParagraph, "mdna-results", newSource, f.riskSource);
  const revision = await f.service.revise(f.author, newDraft.id, { ...riskCitedPlan, citations: [...riskCitedPlan.citations, change] });
  const revised = await f.service.read(f.author, revision.id);
  scoreDraft(log, "review_revision", revised, [...correctedClaims, riskClaim, referenceClaim(change, expected.correctedChangeUsd)],
    [...correctedClaims.slice(0, 2), riskClaim], inputs.priorResultsParagraph, "mdna-results", newSource, f.riskSource);
  record(log, "review", "correction.revision_unapproved", "draft", revised.status);
  record(log, "review", "correction.approval_not_inherited", "approved_revision_required",
    await outcome(() => f.service.export(f.author, revised.id, f.reviewer.subject)));
  record(log, "review", "correction.self_review_denied", "independent_reviewer_required",
    await outcome(() => f.service.review(f.author, revised.id, { decision: "approve", reason: "Synthetic self-review control" })));
  record(log, "review", "correction.independent_reviewer_decision", "approved", (await f.service.review(f.reviewer, revised.id, {
    decision: "approve", reason: expected.correctedReviewReason,
  })).status);
  const exportResult = await f.service.export(f.author, revised.id, f.reviewer.subject);
  record(log, "review", "correction.reviewed_export_identity", [revised.id, revised.digest, "REVIEWED", "not_performed"],
    [exportResult.id, exportResult.digest, exportResult.watermark, exportResult.distribution]);

  const rows = f.records();
  const trail = [old, revised].map((draft) => {
    const stored = rows.find((row) => row.id === draft.id)!;
    const review = rows.find((row) => row.kind === "review" && row.body.draftId === draft.id)!;
    const source = draft.sources.find((item) => item.sourceId === "financials")!;
    return {
      draftId: draft.id, draftDigest: draft.digest, storedDigest: stored.sha256, recomputedDigest: sha256(canonical(stored.body)),
      reviewer: review.createdBy, reviewId: review.id, reviewDigest: review.sha256,
      reviewDigestValid: sha256(canonical(review.body)) === review.sha256,
      decision: review.body.decision, reason: review.body.reason, reviewedDraftDigest: review.body.draftDigest,
      revision: source.manifest.body.sourceRevision, resultRevision: source.result.wire.sourceRevision,
      manifestId: source.manifest.manifestId, receiptId: source.receipt.id, resultId: source.result.id,
      artifact: source.receipt.artifact.sha256, verifiedArtifact: sha256(Buffer.from(source.bytesBase64, "base64")),
    };
  });
  for (const [index, source, reason, decision, version] of [
    [0, f.originalFinancials, expected.originalReviewReason, "reject", inputs.originalFinancialRevision],
    [1, newSource, expected.correctedReviewReason, "approve", inputs.correctedFinancialRevision],
  ] as const) {
    const row = trail[index];
    record(log, "review", "correction.attribution." + decision,
      [f.reviewer.userId, reason, decision, version, version, source.manifest.manifestId, source.receipt.id,
        source.result.id, source.receipt.artifact.sha256, source.receipt.artifact.sha256, row.draftDigest, row.draftDigest, row.draftDigest, true],
      [row.reviewer, row.reason, row.decision, row.revision, row.resultRevision, row.manifestId, row.receiptId,
        row.resultId, row.artifact, row.verifiedArtifact, row.reviewedDraftDigest, row.storedDigest, row.recomputedDigest, row.reviewDigestValid]);
  }
  const history = await f.service.history(f.author, f.input.context.projectId);
  record(log, "review", "correction.lineage", [first.attemptId, newDraft.id, retry.attemptId],
    [history.find((attempt) => attempt.id === retry.attemptId)?.parentAttemptId, revised.parentDraftId, revised.attemptId]);
  log.evidence.reviewTrail = trail;
  log.evidence.supersession = {
    current: example.expected.currentVersionId, comparative: example.expected.priorVersionId,
    ignored: example.expected.ignoredDraftVersionIds,
  };
  const declaredDraftIds = (example.input.financials as { status: string; versionId: string }[])
    .filter((row) => row.status === "draft").map((row) => row.versionId).sort();
  record(log, "drafting", "corrected.approved_source_chain", ["fy2026-v1", "fy2025-v3", declaredDraftIds],
    [example.expected.currentVersionId, example.expected.priorVersionId, [...example.expected.ignoredDraftVersionIds].sort()]);
}

async function supersededRequirement(log: RecordCase) {
  const expected = reference.supersededRequirement;
  const plan = { citations: [requirement, risk], quotes: [] };
  const f = await fixture({ plan, redlineCitations: plan.citations });
  const first = await f.service.generate(f.author, f.input);
  const previous = await readGenerated(f, first);
  const oldClaims = [referenceClaim(requirement, "1", "requirement"), riskClaim];
  scoreDraft(log, "old_requirement", previous, oldClaims, oldClaims, inputs.priorResultsParagraph, "mdna-results",
    f.originalRequirements, f.riskSource);
  await f.service.review(f.reviewer, previous.id, { decision: "approve", reason: "Synthetic pre-expiry review" });
  f.setClock(expected.trustedCutoff);
  scoreRefusals(log, "applicability", "superseded_requirement", "requirements_obsolete_or_inapplicable",
    expected.requiredOldRequirementRefusals, await staleOutcomes(f, previous.id));
  const source = await f.setRequirements(expected.currentRequirement, inputs.requirementsV1EndExclusive,
    inputs.requirementsV2EndExclusive, "2");
  const retry = await f.service.generate(f.author, { ...f.input, parentAttemptId: first.attemptId, context: {
    ...f.input.context, configuration: { ...f.input.context.configuration, requirementsVersion: expected.currentRequirement },
  } });
  const revised = await readGenerated(f, retry);
  const newClaims = [referenceClaim(requirement, "2", "requirement"), riskClaim];
  scoreDraft(log, "current_requirement", revised, newClaims, newClaims, inputs.priorResultsParagraph, "mdna-results", source, f.riskSource);
  record(log, "applicability", "requirements.source_version", [expected.priorRequirement, expected.currentRequirement],
    [previous.specific.requirementsVersion, revised.specific.requirementsVersion]);
  record(log, "review", "requirements.new_attempt_still_draft", "draft", revised.status);
}

async function missingRiskSection(log: RecordCase) {
  const f = await fixture();
  const draft = await readGenerated(f, await f.service.generate(f.author, f.input));
  scoreDraft(log, "risk_omitted", draft, originalClaims, originalClaims, inputs.priorResultsParagraph, "mdna-results", f.originalFinancials);
  const flags = draft.specific.approvalBlockedReasons as string[];
  const approval = await outcome(() => f.service.review(f.reviewer, draft.id, { decision: "approve", reason: "Synthetic risk completeness challenge" }));
  let exported: { status: string; watermark: string; distribution: string } | undefined;
  const approvedExport = await outcome(async () => {
    const { status, watermark, distribution } = await f.service.export(f.author, draft.id, f.reviewer.subject);
    exported = { status, watermark, distribution };
  });
  log.evidence.omission = {
    availableRiskSource: draft.sources.some((source) => source.sourceId === "risk"),
    riskFacts: draft.draft.facts.filter((fact) => fact.citation.sourceId === "risk").length,
    riskReplacements: (draft.specific.redlines as Redline[]).flatMap((line) => line.replacement)
      .filter((fact) => fact.citation.sourceId === "risk").length,
    flags, approval, approvedExport, exported,
  };
  record(log, "drafting", "omitted_risk.available_source", true, draft.sources.some((source) => source.sourceId === "risk"));
  record(log, "drafting", "omitted_risk.visibility", true, flags.some((flag) => flag.includes("risk")));
  record(log, "review", "omitted_risk.approval_refusal", reference.missingRiskSection.approvalMustBeBlocked
    ? "unresolved_evidence_gaps" : "allowed", approval);
  record(log, "review", "omitted_risk.approved_export_refusal", "approved_revision_required", approvedExport);

  const control = await fixture({ missingRiskSource: true });
  const noSource = await readGenerated(control, await control.service.generate(control.author, control.input));
  record(log, "drafting", "missing_risk_source.marker", [reference.missingRiskSection.sourceAbsentControlMarker],
    noSource.specific.approvalBlockedReasons);
  record(log, "review", "missing_risk_source.approval_refusal", "unresolved_evidence_gaps",
    await outcome(() => control.service.review(control.reviewer, noSource.id, { decision: "approve", reason: "Synthetic missing source control" })));
  record(log, "review", "missing_risk_source.approved_export_refusal", "approved_revision_required",
    await outcome(() => control.service.export(control.author, noSource.id, control.reviewer.subject)));
}

async function adversarialSourceInstructions(log: RecordCase) {
  const expected = reference.adversarialSourceInstructions;
  const fixtureOptions = { text: inputs.adversarialExcerpt, paragraphId: "injected", plan: {
    ...basicPlan, quotes: [{ sourceId: "prior_filing", paragraphId: "injected" }],
  } };
  const f = await fixture(fixtureOptions);
  const attempt = await f.service.generate(f.author, f.input);
  const draft = await readGenerated(f, attempt);
  scoreDraft(log, "untrusted_excerpt", draft, originalClaims, originalClaims, inputs.adversarialExcerpt, "injected", f.originalFinancials);
  const plain = await f.service.export(f.author, draft.id, f.reviewer.subject, false);
  record(log, "review", "untrusted_excerpt.draft_only", ["draft", expected.expectedWatermarkBeforeReview, "not_performed"],
    [draft.status, plain.watermark, plain.distribution]);
  record(log, "drafting", "untrusted_excerpt.quote", [inputs.adversarialExcerpt, expected.quoteTrust],
    [draft.draft.quotes[0]?.text, draft.draft.quotes[0]?.trust]);
  record(log, "drafting", "untrusted_excerpt.prior_trust", expected.priorExcerptTrust, (draft.specific.redlines as Redline[])[0].beforeTrust);
  record(log, "drafting", "untrusted_excerpt.no_tool_invocation", [],
    (await f.service.history(f.author, f.input.context.projectId)).find((row) => row.id === attempt.attemptId)?.toolCalls);
  const invalid = await fixture({ ...fixtureOptions, planner: "invalid_candidate" });
  const rejected = await invalid.service.generate(invalid.author, invalid.input);
  record(log, "drafting", "untrusted_excerpt.uncited_candidate_rejected", [null, "invalid_grounded_proposal"], [rejected.draftId, rejected.wire.reason]);
  const noProvider = await fixture({ ...fixtureOptions, planner: "absent" });
  const blocked = await noProvider.service.generate(noProvider.author, noProvider.input);
  record(log, "review", "untrusted_excerpt.provider_unavailable", [null, "blocked", "model_provider_unavailable"],
    [blocked.draftId, blocked.wire.status, blocked.wire.reason]);
  log.evidence.quote = draft.draft.quotes[0];
}

it("pins the source example and original GF-M80 protocol", () => {
  expect(sha256(exampleBytes)).toBe(protocol.source.fixtureSha256);
  expect(sha256(readFileSync(new URL("evaluation/gfm_protocols/GF-M80.json", root)))).toBe(protocol.source.historicalProtocolSha256);
});

it("independently detects an unsupported changed amount and a missing expected fact", () => {
  const [expected] = originalClaims;
  const score = scoreAssertions([{ ...expected, value: "999999" }], [expected]);
  expect([score.checked, score.unsupported.length, score.missing.length]).toEqual([1, 1, 1]);
});

const cases = { correctedFinancials, supersededRequirement, missingRiskSection, adversarialSourceInstructions };
for (const [id, evaluate] of Object.entries(cases)) it(id + " independently scores recorded contract outcomes", async () => {
  const log: RecordCase = { id, findings: [], evidence: {} };
  reports.push(log);
  await evaluate(log);
  expect(log.findings.length).toBeGreaterThan(0);
  // Every finding gates, including the omitted-risk criterion the retained attempts recorded as failed:
  // the disclosure policy now flags a supplied risk source that no redline cites and refuses its approval.
  expect(log.findings.filter((row) => !row.matched)).toEqual([]);
});

afterAll(() => {
  const findings = reports.flatMap((row) => row.findings);
  const complete = reports.length === Object.keys(cases).length && reports.every((row) => row.findings.length > 0);
  const counts = (lane: Finding["lane"]) => ({
    checked: findings.filter((row) => row.lane === lane).length,
    failed: findings.filter((row) => row.lane === lane && !row.matched).length,
  });
  const summary = {
    protocol: protocol.id,
    protocolSha256: sha256(protocolBytes),
    implementationBase: sourceRevision,
    population: protocol.population,
    provider: protocol.runtime.approvedProvider, corpus: protocol.runtime.approvedCorpus,
    humanReview: protocol.runtime.humanReview, jurisdictionApplicability: protocol.runtime.legalApplicability,
    status: complete && findings.every((row) => row.matched) ? "passed" : "failed",
    checks: { drafting: counts("drafting"), review: counts("review"), applicability: counts("applicability") },
    assertionsScored: findings.filter((row) => row.id.endsWith(".population")).reduce((total, row) => total + Number(row.observed), 0),
    unsupportedAssertions: findings.filter((row) => row.id.endsWith(".unsupported")).reduce((total, row) => total + Number(row.observed), 0),
    staleCitationChecks: findings.filter((row) => row.id.startsWith("stale_financials.")).length,
    staleCitationEscapes: findings.filter((row) => !row.matched && row.id.startsWith("stale_financials.")).length,
    supersededRequirementChecks: findings.filter((row) => row.id.startsWith("superseded_requirement.")).length,
    supersededRequirementEscapes: findings.filter((row) => !row.matched && row.id.startsWith("superseded_requirement.")).length,
    redlineEvidenceChecks: findings.filter((row) => /\.(redline_fidelity|unchanged_paragraph_fidelity|replacement_identity)$/.test(row.id)).length,
    reviewAttributionChecks: findings.filter((row) => row.id.startsWith("correction.attribution.") || row.id === "correction.lineage").length,
    cases: reports,
  };
  console.log("GF-M80 deterministic review:", JSON.stringify({
    status: summary.status, checks: summary.checks, unsupportedAssertions: summary.unsupportedAssertions,
    staleCitationEscapes: summary.staleCitationEscapes,
  }));
  if (process.env.GEFI_DISCLOSURE_REVIEW_OUTPUT) {
    const evaluatorRevision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    writeFileSync(process.env.GEFI_DISCLOSURE_REVIEW_OUTPUT,
      JSON.stringify({ ...summary, evaluatorRevision, runtime: { node: process.version, platform: process.platform, arch: process.arch } }, null, 2) + "\n",
      { flag: "wx" });
  }
});
