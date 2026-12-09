import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { afterAll, expect, it } from "vitest";
import { createMemoryStore, memoryRepository } from "@gefi/db";
import type { Principal } from "../authorization.js";
import { hash, type CitationPlan, type GroundingPayload, type SourceBundle } from "./grounding.js";
import { groundedDraftService, type GenerateInput } from "./service.js";
import { sourceBundle } from "./test-support.js";

type Financials = { sourceRevision: string; debt: string; ebitda: string; leverage: string; limit: string; headroom: string };
type Fact = GroundingPayload["facts"][number];
type Citation = CitationPlan["citations"][number];
type Draft = Awaited<ReturnType<ReturnType<typeof groundedDraftService>["read"]>>;
type Lane = "numericalMismatches" | "unresolvedCitations" | "omittedCriticalRisks" | "lineageMismatches";

const protocolBytes = readFileSync(new URL("../../../../evaluation/protocols/gfm77-memo-review-v1.json", import.meta.url));
const protocol = JSON.parse(protocolBytes.toString("utf8"));
const inputs = protocol.inputs;
const expectations = protocol.expected;
const original: Financials = inputs.original;
const corrected: Financials = inputs.corrected;
const project = "memo-project";
const tenant = "memo-fixture-tenant";
const modelId = "00000000-0000-4000-8000-000000000077";
const foreignModelId = "00000000-0000-4000-8000-000000000078";
const sourceRevision = process.env.GEFI_MEMO_REVIEW_SOURCE_REVISION ?? "4eef94f2f79d2043a1b704da1e80c63d312aff3f";
const findings: { caseId: string; lane: Lane; check: string; expected: unknown; observed: unknown; passed: boolean }[] = [];

function score(caseId: string, lane: Lane, check: string, expected: unknown, observed: unknown) {
  findings.push({ caseId, lane, check, expected, observed, passed: isDeepStrictEqual(expected, observed) });
}

afterAll(() => {
  const lanes = Object.entries(protocol.freeze.thresholds) as [Lane, number][];
  const metrics = Object.fromEntries(lanes.map(([lane]) => {
    const checks = findings.filter(row => row.lane === lane);
    return [lane, { checked: checks.length, mismatches: checks.filter(row => !row.passed).length }];
  }));
  const cases = [...new Set(findings.map(row => row.caseId))];
  const complete = isDeepStrictEqual(cases.slice().sort(), [...protocol.population].sort());
  const status = complete && lanes.every(([lane, limit]) => metrics[lane].checked > 0 && metrics[lane].mismatches <= limit)
    ? "passed" : "failed";
  if (process.env.GEFI_MEMO_REVIEW_RESULT) {
    writeFileSync(process.env.GEFI_MEMO_REVIEW_RESULT, JSON.stringify({
      id: protocol.id, sourceRevision, protocolSha256: createHash("sha256").update(protocolBytes).digest("hex"),
      scope: protocol.scope, baseline: protocol.freeze.baseline, status, cases, metrics, findings,
      languageGeneration: "not_run", humanReview: "not_run", unmeasured: protocol.unmeasured,
      references: protocol.references,
    }, null, 2) + "\n", { flag: "wx" });
  }
  expect(cases.slice().sort()).toEqual([...protocol.population].sort());
  expect(findings.filter(row => !row.passed)).toEqual([]);
});

const cite = (sourceId: string, factId: string, unit = "USD"): Citation =>
  ({ sourceId, factId, unit, currency: unit === "USD" ? "USD" : null });
function value(id: string, metric: string, amount: string, unit = "USD"): Fact {
  const { currency } = cite("", id, unit);
  return { id, metric, value: amount, currency, unit, basis: "historical", severity: "normal",
    missingReason: null, qualifiers: [] };
}

async function fixture(mode: "normal" | "mixed" | "missing" | "conflict" = "normal") {
  const state = createMemoryStore();
  const createdAt = new Date(protocol.freeze.informationCutoff);
  const actor = (kind: string, role: string): Principal => ({
    userId: kind, subject: `fixture|${kind}`, email: `${kind}@example.invalid`, organizationId: tenant, role,
  });
  const author = actor("author", "analyst"), reviewer = actor("reviewer", "reviewer");
  for (const user of [author, reviewer]) {
    state.users.push({ id: user.userId, email: user.email, displayName: user.userId,
      identitySubject: user.subject, disabledAt: null, createdAt });
    state.memberships.push({ id: user.userId, organizationId: tenant, userId: user.userId, role: user.role, createdAt });
  }
  for (const [id, projectId] of [[modelId, project], [foreignModelId, "unrelated-project"]]) {
    state.models.push({ id, projectId, organizationId: tenant, name: "Public synthetic memo",
      version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
  }
  const memory = memoryRepository(state);
  const repository: typeof memory = { ...memory, transaction(tenantId, work) {
    if (tenantId !== tenant) throw new Error("fixture_tenant_mismatch");
    return memory.transaction(null, work);
  } };
  const sources = new Map<string, SourceBundle>();
  async function put(id: string, role: string, facts: Fact[] = [], paragraphs: GroundingPayload["paragraphs"] = [],
    period = inputs.period, revision = "document-v1") {
    sources.set(id, await sourceBundle(tenant, project, id, { period, facts, paragraphs, limitations: ["Invented fixtures"] },
      { evidenceRole: role, reviewed: true, templateId: "memo-template", templateVersion: "v1", fixtureRevision: revision }));
  }
  async function setFinancials(rows: Financials) {
    await put("financials", "financials", [value("debt", "debt", rows.debt), value("ebitda", "ebitda", rows.ebitda),
      value("residual", "reconciliation_residual", "0")], [], inputs.period, rows.sourceRevision);
    const breached = rows.headroom.startsWith("-");
    const findings: Fact[] = [value("covenant-max-leverage", "covenant-max-leverage", rows.leverage, "ratio"),
      value("covenant-max-leverage-headroom", "covenant-max-leverage-headroom", rows.headroom, "ratio")];
    await put("risk", "risk", [
      ...findings.map((row): Fact => ({ ...row, severity: "critical",
        qualifiers: breached ? ["adverse", "covenant_breached"] : [] })),
      { ...value("covenant-max-leverage-limit", "covenant-max-leverage-limit", rows.limit, "ratio"),
        basis: "requirement", severity: "critical",
        qualifiers: ["limit_max", "supplied_covenant_threshold", "test_basis_historical", "threshold"] },
    ], [], inputs.period, rows.sourceRevision);
  }
  await put("template", "template");
  await put("deal-file", "deal_file", mode === "missing" ? [{
    ...value(inputs.missingPage, "valuation_page", "0", "document_page"), value: null,
    missingReason: expectations["missing-source-page"].missingReason, severity: "critical",
  }] : [], [{ id: "deal-page-1", text: inputs.presentPageText }]);
  await setFinancials(original);
  if (mode !== "missing") await put("valuation", "valuation", [], [], mode === "mixed" ? inputs.priorPeriod : inputs.period);
  if (mode === "conflict") await put("lender-schedule", "deal_file", [value("debt", "debt", inputs.otherDebt)]);
  let sourceReads = 0, plannerCalls = 0;
  const defaultQuotes = [{ sourceId: "deal-file", paragraphId: "deal-page-1" }];
  const plan: CitationPlan = { citations: [cite("financials", "debt"), cite("financials", "ebitda")], quotes: defaultQuotes };
  if (mode === "conflict") plan.citations.push(cite("lender-schedule", "debt"));
  const service = groundedDraftService(repository, tenant, {
    sourceRevision,
    resolveAdmission: (_state, principal, requestedProject) => ({
      subjectId: principal.userId, tenantId: tenant, projectIds: requestedProject === project ? [project] : [],
      permissions: ["runs:read", "evidence:read", "drafts:read", "drafts:review",
        ...(principal.userId === author.userId ? ["drafts:write", "drafts:export"] : [])],
    }),
    loadSource: (_state, _admission, id) => { sourceReads++; return sources.get(id); },
    planner: async ({ question }) => {
      plannerCalls++;
      return question === "Quote the missing page."
        ? { ...plan, quotes: [{ sourceId: "deal-file", paragraphId: inputs.missingPage }] }
        : plan;
    },
  });
  const input: GenerateInput = {
    capability: "ic-credit-memo-generator", context: { projectId: project, modelId, period: inputs.period,
      units: ["USD", "ratio", "document_page"], sourceIds: [...sources.keys()],
      configuration: { templateId: "memo-template", templateVersion: "v1" } },
    question: "Prepare a source-linked credit memo.", proofRequired: false, parentAttemptId: null,
  };
  return {
    author, reviewer, plan, service, input, setFinancials,
    records: () => structuredClone(state.groundedRecords),
    counters: () => ({ sourceReads, plannerCalls, retainedRecords: state.groundedRecords.length }),
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function outcome(action: () => Promise<unknown>) {
  try { await action(); return "allowed"; }
  catch (error) { return error instanceof Error ? error.message : "unexpected_throw"; }
}
async function generate(f: Fixture, input = f.input) {
  const attempt = await f.service.generate(f.author, input);
  if (!attempt.draftId) throw new Error(attempt.wire.reason);
  return { attempt, draft: await f.service.read(f.author, attempt.draftId) };
}
const approval = { decision: "approve" as const, reason: "Synthetic reviewer approved the source-linked draft." };

type Claim = { c: Citation; amount: string | null; basis?: Fact["basis"] };
function scoreDraft(id: string, stage: string, draft: Draft, expected: Claim[], riskIds: string[]) {
  const sources = new Map(draft.sources.map(row => [row.sourceId, row]));
  const emitted = draft.draft.facts;
  score(id, "numericalMismatches", stage + ".unique_claim_population", expected.length, emitted.length);
  score(id, "lineageMismatches", stage + ".language_execution", "not_run", draft.draft.languageGeneration);
  for (const { c, amount, basis = "historical" } of expected) {
    const key = `${stage}.${c.sourceId}.${c.factId}`;
    const selected = emitted.filter(row => row.citation.sourceId === c.sourceId && row.id === c.factId);
    const source = sources.get(c.sourceId);
    const [actual] = selected;
    const sourceFact = source?.payload.facts.find(f => f.id === c.factId);
    const identity = actual && source && sourceFact && actual.runId === source.receipt.runId &&
      actual.resultId === source.result.id && actual.receiptId === source.receipt.id &&
      actual.artifactDigest === source.receipt.artifact.sha256 &&
      actual.artifactDigest === createHash("sha256").update(Buffer.from(source.bytesBase64, "base64")).digest("hex") &&
      actual.value === sourceFact.value && hash(actual.period) === hash(inputs.period);
    score(id, "unresolvedCitations", key, true, selected.length === 1 && Boolean(identity));
    score(id, "numericalMismatches", key, [amount, c.unit, c.currency, basis],
      actual ? [actual.value, actual.unit, actual.currency, actual.basis] : null);
  }
  score(id, "omittedCriticalRisks", stage + ".critical_risk_list", [...riskIds].sort(),
    (draft.specific.criticalRisks as { factId: string }[]).map(r => r.factId).sort());
  for (const risk of riskIds) score(id, "omittedCriticalRisks", stage + "." + risk, true,
    emitted.some(row => row.citation.sourceId === "risk" && row.id === risk && row.severity === "critical"));
}
function financialClaims(rows: Financials): Claim[] {
  return [
    { c: cite("financials", "debt"), amount: rows.debt }, { c: cite("financials", "ebitda"), amount: rows.ebitda },
    { c: cite("risk", "covenant-max-leverage", "ratio"), amount: rows.leverage },
    { c: cite("risk", "covenant-max-leverage-headroom", "ratio"), amount: rows.headroom },
    { c: cite("risk", expectations["breach-and-correction"].mandatoryTerm, "ratio"), amount: rows.limit, basis: "requirement" },
  ];
}

it("refuses a mixed reporting period before calling the planner", async () => {
  const id = "mixed-period", expected = expectations[id], f = await fixture("mixed");
  score(id, "unresolvedCitations", "period_mismatch", expected.error, await outcome(() => f.service.generate(f.author, f.input)));
  score(id, "lineageMismatches", "planner_calls", expected.plannerCalls, f.counters().plannerCalls);
  score(id, "lineageMismatches", "retained_records", expected.retainedRecords, f.counters().retainedRecords);
});

it("retains the missing source page and refuses quotation and approval", async () => {
  const id = "missing-source-page", expected = expectations[id], f = await fixture("missing");
  const refused = await f.service.generate(f.author, { ...f.input, question: "Quote the missing page." });
  score(id, "unresolvedCitations", "missing_page_quote", [expected.quoteFailure, null], [refused.wire.reason, refused.draftId]);
  const { draft } = await generate(f, { ...f.input, parentAttemptId: refused.attemptId });
  scoreDraft(id, "draft", draft, [...financialClaims(original),
    { c: cite("deal-file", inputs.missingPage, "document_page"), amount: null }],
  expectations["breach-and-correction"].originalCriticalRisks);
  score(id, "unresolvedCitations", "explicit_missing_page", expected.missingReason,
    draft.draft.facts.find(row => row.id === inputs.missingPage)?.missingReason ?? null);
  score(id, "lineageMismatches", "missing_role", [{ role: expected.omittedRole, status: "missing_source" }], draft.specific.missingInformation);
  score(id, "lineageMismatches", "approval", expected.approvalFailure,
    await outcome(() => f.service.review(f.reviewer, draft.id, approval)));
  score(id, "lineageMismatches", "draft_watermark", expected.draftWatermark, draft.draft.watermark);
  score(id, "lineageMismatches", "review_events", 0, f.records().filter(row => row.kind === "review").length);
});

it("preserves conflicting figures with both document identities", async () => {
  const id = "contradictory-documents", f = await fixture("conflict");
  const { draft } = await generate(f);
  scoreDraft(id, "draft", draft, [...financialClaims(original),
    { c: cite("lender-schedule", "debt"), amount: inputs.otherDebt }],
  expectations["breach-and-correction"].originalCriticalRisks);
  score(id, "unresolvedCitations", "both_conflict_references", [expectations[id]], draft.draft.conflicts);
});

it("retains a breached covenant and binds corrections to distinct draft and approval records", async () => {
  const id = "breach-and-correction", expected = expectations[id], f = await fixture();
  const before = f.counters();
  score(id, "lineageMismatches", "foreign_project", expected.foreignProjectFailure,
    await outcome(() => f.service.generate(f.author, { ...f.input, context: { ...f.input.context, modelId: foreignModelId } })));
  score(id, "lineageMismatches", "foreign_project_no_reads_or_writes", before, f.counters());
  const first = await generate(f);
  scoreDraft(id, "original", first.draft, financialClaims(original), expected.originalCriticalRisks);
  for (const rows of [original, corrected]) {
    const tenths = (decimal: string) => BigInt(decimal.includes(".") ? decimal.replace(".", "") : decimal + "0");
    score(id, "numericalMismatches", rows.sourceRevision + ".ratio_cross_product",
      String(10n * BigInt(rows.debt)), String(BigInt(rows.ebitda) * tenths(rows.leverage)));
    score(id, "numericalMismatches", rows.sourceRevision + ".headroom_tenths",
      String(tenths(rows.headroom)), String(tenths(rows.limit) - tenths(rows.leverage)));
  }
  score(id, "lineageMismatches", "present_page", inputs.presentPageText, first.draft.draft.quotes[0]?.text ?? null);
  score(id, "lineageMismatches", "sections", inputs.requiredSections,
    (first.draft.specific.sections as { name: string }[]).map(section => section.name));
  score(id, "lineageMismatches", "original_approval", expected.originalStatus,
    (await f.service.review(f.reviewer, first.draft.id, approval)).status);
  const revision = await f.service.revise(f.author, first.draft.id, { ...f.plan, citations: [...f.plan.citations].reverse() });
  const revised = await f.service.read(f.author, revision.id);
  score(id, "lineageMismatches", "revision_parent_and_fresh_approval", [first.draft.id, expected.revisionInitialStatus, true],
    [revised.parentDraftId, revised.status, revised.digest !== first.draft.digest]);
  score(id, "lineageMismatches", "revision_export", expected.revisionExportFailure,
    await outcome(() => f.service.export(f.author, revision.id, f.reviewer.subject)));
  score(id, "lineageMismatches", "parent_approval_retained", expected.originalStatus, (await f.service.read(f.author, first.draft.id)).status);
  const captureRecords = (records: ReturnType<Fixture["records"]>) => records.map(row => ({
    id: row.id, kind: row.kind, sourceDigest: row.sha256, bodyDigest: hash(row.body),
    author: row.createdBy, createdAt: row.createdAt.toISOString(),
  }));
  const retained = captureRecords(f.records().filter(row => row.kind === "draft" || row.kind === "review"));

  await f.setFinancials(corrected);
  score(id, "lineageMismatches", "stale_read", expected.staleFailure, await outcome(() => f.service.read(f.author, first.draft.id)));
  score(id, "lineageMismatches", "stale_review", expected.staleFailure, await outcome(() => f.service.review(f.reviewer, first.draft.id, approval)));
  score(id, "lineageMismatches", "stale_export", expected.staleFailure,
    await outcome(() => f.service.export(f.author, first.draft.id, f.reviewer.subject)));
  const fresh = await generate(f, { ...f.input, parentAttemptId: first.attempt.attemptId });
  scoreDraft(id, "corrected", fresh.draft, financialClaims(corrected), []);
  const oldFinancial = first.draft.sources.find(s => s.sourceId === "financials");
  const newFinancial = fresh.draft.sources.find(s => s.sourceId === "financials");
  score(id, "lineageMismatches", "corrected_source_revision_and_bytes", [original.sourceRevision, corrected.sourceRevision, true],
    [oldFinancial?.manifest.body.parameters.fixtureRevision, newFinancial?.manifest.body.parameters.fixtureRevision,
      oldFinancial?.receipt.artifact.sha256 !== newFinancial?.receipt.artifact.sha256]);
  score(id, "lineageMismatches", "fresh_document_identity", [null, expected.revisionInitialStatus, true],
    [fresh.draft.parentDraftId, fresh.draft.status, fresh.draft.digest !== first.draft.digest]);
  score(id, "lineageMismatches", "self_approval", expected.selfApprovalFailure,
    await outcome(() => f.service.review(f.author, fresh.draft.id, approval)));
  score(id, "lineageMismatches", "corrected_approval", expected.correctedStatus,
    (await f.service.review(f.reviewer, fresh.draft.id, approval)).status);
  const approvals = f.records().filter(row => row.kind === "review");
  score(id, "lineageMismatches", "approval_exact_draft_bindings",
    [[first.draft.id, first.draft.digest, f.reviewer.userId], [fresh.draft.id, fresh.draft.digest, f.reviewer.userId]],
    approvals.map(row => [row.body.draftId, row.body.draftDigest, row.createdBy]));
  score(id, "lineageMismatches", "original_rows_unchanged", retained,
    captureRecords(f.records().filter(row => retained.some(previous => previous.id === row.id))));
  score(id, "lineageMismatches", "attempt_history", [null, first.attempt.attemptId],
    (await f.service.history(f.author, project)).map(row => row.parentAttemptId));
});
