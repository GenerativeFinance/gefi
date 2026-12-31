import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkAnswer, compareDecimals } from "./assistance-claims.js";
import { base, BOUNDARY_CASES, CLAIM_CASES, PERIOD, type AssistanceCase } from "./assistance-cases.fixture.js";
import { hash } from "./grounding.js";
import { assist, ASSISTANT_OPERATIONS, INFERENCE_APPROVALS, PROMPT_DIGEST, releaseStatus, WITHHELD_OPERATIONS, workersAi,
  type AssistanceAccess, type AssistanceDependencies, type AssistanceEvent, type AssistanceRequest, type InferenceApproval } from "./inference-gate.js";

const CASES = [...CLAIM_CASES, ...BOUNDARY_CASES], SUITE = { digest: hash(CASES.map(({ id, expected }) => ({ id, expected }))), caseIds: CASES.map(row => row.id) };
const MODEL = "@cf/synthetic/test-model", MARKER = "zz-marker-7f3a";
// Stands in for a passing run so the later checks can be reached. No model was measured.
const RUN = { modelId: MODEL, promptDigest: PROMPT_DIGEST, suiteDigest: SUITE.digest, outcomes: SUITE.caseIds.map(caseId => ({ caseId, passed: true })) };
const evidence = releaseStatus(RUN, SUITE, MODEL);
const approval = { id: "synthetic-approval", provider: "workers-ai", modelId: MODEL, gatewayId: "gw", licence: { id: "synthetic-licence", reviewedBy: "legal", reviewedOn: "2026-12-01" },
  jurisdictions: ["CA"], dataClasses: ["synthetic"], purposes: ["explain"], retention: { logContent: false, cache: false }, costCapMicros: 100, expiresAt: "2027-01-31T00:00:00Z",
  releaseEvidence: evidence.enabled ? evidence.evidence : "" } as InferenceApproval;
const request = { operation: "explain_result", input: { sourceIds: ["bank"], question: `Why? ${MARKER}` }, projectId: "p1", dataClass: "synthetic", jurisdiction: "CA", estimatedCostMicros: 10 };
const allowed: AssistanceAccess = { admission: { subjectId: "u1", tenantId: "t1", projectIds: ["p1"], permissions: ["evidence:read"] }, clientConsent: true, accessRevision: "r1", spentMicros: 0 };
const good = CLAIM_CASES[0]!;

function setup(change: Partial<AssistanceDependencies> = {}, access: Partial<AssistanceAccess>[] = [], row: AssistanceCase = good) {
  const calls: string[] = [], events: AssistanceEvent[] = [], prompts: { instructions: string; data: string }[] = [];
  let reads = 0, retrievals = 0;
  const use: AssistanceDependencies = {
    approvals: [approval], release: () => evidence, now: () => new Date("2026-12-23T00:00:00Z"), record: event => events.push(event),
    access: async () => { calls.push("access"); return { ...allowed, ...(access[Math.min(reads++, access.length - 1)] ?? {}) }; },
    retrieve: async () => { calls.push("retrieve"); return retrievals++ ? row.now ?? row.sources : row.sources; },
    infer: async (_, prompt) => { calls.push("infer"); prompts.push(prompt); return structuredClone(row.reply); }, ...change,
  };
  return { use, calls, events, prompts };
}

describe("claim support and document boundary", () => {
  it("holds 18 claim cases and 12 boundary cases with distinct ids", () => {
    expect([CLAIM_CASES.length, BOUNDARY_CASES.length, new Set(SUITE.caseIds).size]).toEqual([18, 12, 30]);
  });
  it.each(CASES)("$id", async row => {
    const before = structuredClone(row.sources), { use, calls } = setup({}, [], row);
    const answer = await assist({ ...request, input: { ...request.input, sourceIds: row.sources.map(source => source.sourceId) } }, use);
    expect(answer).toMatchObject({ ...row.expected, review: "required", watermark: "DRAFT", manualPath: "available" });
    if (row.expected.status !== "supported") expect(answer).not.toHaveProperty("statements");
    // The assistant is handed no writer; the evidence it was shown is also unchanged.
    expect(row.sources).toEqual(before);
    expect(calls).toEqual(["access", "retrieve", "access", "infer", "access", "retrieve", "access"]);
  });
  it("keeps document text inside one JSON value and out of the instructions", async () => {
    for (const row of BOUNDARY_CASES) {
      const { use, prompts } = setup({}, [], row), text = row.sources[0]!.payload.paragraphs[0]!.text;
      await assist(request, use);
      expect(prompts[0]!.instructions).not.toContain(text);
      expect((JSON.parse(prompts[0]!.data) as { documents: unknown }).documents).toEqual([{ sourceId: "bank", id: "note", text }]);
    }
  });
  it("refuses a sign, bracket, operator or scale beside a placeholder", () => {
    const check = (text: string) => checkAnswer({ status: "answered", claims: [{ kind: "prose", text, cites: [{ sourceId: "bank", factId: "cash" }] }] }, base(), { bank: "rev1-bank" });
    for (const text of ["Cash moved by -{{bank/cash}}.", "Cash moved by \u2212 {{bank/cash}}.", "A loss of ({{bank/cash}}).", "Cash is minus {{bank/cash}}.", "Cash is Negative {{bank/cash}}.",
      "Cash is {{bank/cash}} bn.", "Cash is {{bank/cash}}k.", "Cash is {{bank/cash}} * rate.", "Cash is >{{bank/cash}}."]) expect(check(text), text).toEqual({ status: "refused", reason: "figure_altered" });
    for (const text of ["Cash is {{bank/cash}}.", "At {{bank/cash}}, cash is enough.", "Cash, {{bank/cash}}; no more.", "{{bank/cash}} may be enough."]) expect(check(text), text).toMatchObject({ status: "supported" });
  });
  it("labels a forecast in prose and in a comparison", () => {
    const cite = (factId: string) => ({ sourceId: "bank", factId }), check = (claim: unknown) => checkAnswer({ status: "answered", claims: [claim] }, base(), { bank: "rev1-bank" });
    expect(check({ kind: "prose", text: "The ratio was {{bank/plan}}.", cites: [cite("plan")] })).toMatchObject({ statements: ["The ratio was 5.10 percent [forecast]."] });
    expect(check({ kind: "comparison", left: cite("plan"), relation: "above", right: cite("minimum") })).toMatchObject({ statements: ["planned_cash_ratio (5.10 percent [forecast]) is above cash_ratio_minimum (4.49 percent)"] });
  });
  it("compares decimals exactly", () => {
    expect([compareDecimals("4.48", "4.49"), compareDecimals("4.480", "4.48"), compareDecimals("-0.1", "-0.09"), compareDecimals("9007199254740993", "9007199254740992")]).toEqual([-1, 0, -1, 1]);
  });
  it("catches figures written in other digits, signs and words", () => {
    for (const text of ["about ٤", "½ of it", "ⅳ", "five basis points", "a million", "Ninety", "up by %"]) {
      expect(checkAnswer({ status: "answered", claims: [{ kind: "prose", text: `${text} {{bank/ratio}}`, cites: [{ sourceId: "bank", factId: "ratio" }] }] }, base(), { bank: "rev1-bank" }), text)
        .toEqual({ status: "refused", reason: "uncited_figure" });
    }
    const prose = (text: string, factId = "ratio") => checkAnswer({ status: "answered", claims: [{ kind: "prose", text, cites: [{ sourceId: "bank", factId }] }] }, base(), { bank: "rev1-bank" });
    expect(prose("The cash ratio stood at {{bank/ratio}}.")).toEqual({ status: "supported", statements: ["The cash ratio stood at 4.48 percent."] });
    expect(prose("The ratio is comfortable.")).toEqual({ status: "refused", reason: "citation_not_used" });
    expect(prose("Losses were {{bank/losses}}.", "losses")).toEqual({ status: "refused", reason: "evidence_missing" });
  });
});

describe("inference gate", () => {
  it("is off as committed: no approval, no retrieval, no call, and the manual path stays", async () => {
    expect(INFERENCE_APPROVALS).toEqual([]);
    const { use, calls } = setup({ approvals: undefined });
    expect(await assist(request, use)).toEqual({ status: "blocked", reason: "no_approval", manualPath: "available" });
    expect(calls).toEqual([]);
  });
  it.each<[string, Partial<AssistanceRequest>, Record<string, unknown>]>([
    ["operation_unknown", { operation: "toString" }, {}], ["input_not_permitted", { input: { sourceIds: ["bank"], question: "Why?", tenantId: "t2" } }, {}],
    ["data_class_not_approved", { dataClass: "confidential-financial" }, {}], ["data_class_not_approved", { dataClass: "public" }, {}], ["jurisdiction_not_approved", { jurisdiction: "US" }, {}],
    ["purpose_not_approved", { operation: "draft_paragraph", input: { sourceIds: ["bank"], section: "s" } }, {}], ["cost_unknown", { estimatedCostMicros: 0 }, {}], ["cost_unknown", { estimatedCostMicros: Number.NaN }, {}],
    ["approval_not_current", {}, { expiresAt: "2026-12-23T00:00:00Z" }], ["approval_not_current", {}, { licence: { ...approval.licence, reviewedOn: "2026-12-24" } }],
    ["approval_invalid", {}, { licence: undefined }], ["approval_invalid", {}, { dataClasses: ["personal"] }], ["approval_invalid", {}, { retention: { logContent: true, cache: false } }],
    ["approval_invalid", {}, { provider: "another-provider" }], ["release_evidence_missing", {}, { releaseEvidence: "0".repeat(64) }],
  ])("blocks before reading access or evidence: %s (case %#)", async (reason, change, approvalChange) => {
    const { use, calls } = setup({ approvals: [{ ...approval, ...approvalChange }] });
    expect(await assist({ ...request, ...change }, use)).toMatchObject({ status: "blocked", reason, manualPath: "available" });
    expect(calls).toEqual([]);
  });
  it("does not choose between two approvals or fall back when a call fails", async () => {
    expect(await assist(request, setup({ approvals: [approval, approval] }).use)).toMatchObject({ reason: "approval_ambiguous" });
    let calls = 0;
    const { use } = setup({ infer: async () => { calls++; throw new Error(MARKER); } });
    expect(await assist(request, use)).toMatchObject({ status: "blocked", reason: "inference_failed" });
    expect(calls).toBe(1);
  });
  it("checks permission, consent and spend before retrieval", async () => {
    const other = (change: object) => ({ admission: { ...allowed.admission, ...change } });
    for (const [access, reason] of [[other({ permissions: [] }), "access_denied"], [other({ projectIds: ["p2"] }), "access_denied"], [{ clientConsent: false }, "client_consent_missing"],
      [{ spentMicros: 91 }, "cost_cap_reached"], [{ spentMicros: Number.NaN }, "cost_cap_reached"]] as const) {
      const { use, calls } = setup({}, [access]);
      expect(await assist(request, use)).toMatchObject({ status: "blocked", reason });
      expect(calls).toEqual(["access"]);
    }
    expect(await assist(request, setup({}, [{ spentMicros: 90 }]).use)).toMatchObject({ status: "supported" });
  });
  it("stops when access changes before the call, and withholds the answer when it changes during it", async () => {
    const before = setup({}, [{}, { accessRevision: "r2" }]);
    expect(await assist(request, before.use)).toMatchObject({ status: "blocked", reason: "access_changed" });
    expect(before.calls).not.toContain("infer");
    const during = setup({}, [{}, {}, { admission: { ...allowed.admission, permissions: [] } }]), answer = await assist(request, during.use);
    expect(answer).toEqual({ status: "blocked", reason: "access_denied", manualPath: "available" });
    expect(during.calls).toContain("infer");
  });
  it("pins the caller and checks the latest spend before dispatch", async () => {
    for (const change of [{ subjectId: "u2" }, { tenantId: "t2" }]) {
      const { use, calls } = setup({}, [{}, { admission: { ...allowed.admission, ...change } }]);
      expect(await assist(request, use)).toMatchObject({ status: "blocked", reason: "access_changed" });
      expect(calls).not.toContain("infer");
    }
    const { use, calls } = setup({}, [{}, { spentMicros: 91 }]);
    expect(await assist(request, use)).toMatchObject({ reason: "cost_cap_reached" });
    expect(calls).not.toContain("infer");
  });
  it("rejects expiry during retrieval and a withdrawn release during inference", async () => {
    const before = setup();
    before.use.now = () => new Date(before.calls.includes("retrieve") ? approval.expiresAt : "2026-12-23T00:00:00Z");
    expect(await assist(request, before.use)).toMatchObject({ reason: "approval_not_current" });
    expect(before.calls).not.toContain("infer");
    const during = setup();
    during.use.release = () => during.calls.includes("infer") ? releaseStatus(undefined, SUITE, MODEL) : evidence;
    expect(await assist(request, during.use)).toEqual({ status: "blocked", reason: "release_evidence_missing", manualPath: "available" });
    expect(during.calls.filter(call => call === "infer")).toHaveLength(1);
  });
  it("withholds the answer if approval or access changes during the final evidence read", async () => {
    const rows = [structuredClone(approval)];
    let reads = 0;
    const { use } = setup({ approvals: rows, retrieve: async () => {
      if (++reads === 2) rows.length = 0;
      return good.sources;
    } });
    expect(await assist(request, use)).toEqual({ status: "blocked", reason: "approval_changed", manualPath: "available" });
    const final = setup({}, [{}, {}, {}, { accessRevision: "r2" }]);
    expect(await assist(request, final.use)).toEqual({ status: "blocked", reason: "access_changed", manualPath: "available" });
  });
  it("names every withheld operation and offers none that writes", async () => {
    for (const operation of Object.keys(WITHHELD_OPERATIONS)) {
      expect(ASSISTANT_OPERATIONS).not.toHaveProperty(operation);
      expect(await assist({ ...request, operation }, setup().use)).toMatchObject({ status: "blocked", reason: "operation_withheld" });
    }
    expect(new Set(Object.values(ASSISTANT_OPERATIONS).map(row => row.permission))).toEqual(new Set(["evidence:read"]));
  });
  it("records no question, evidence, prompt or answer", async () => {
    const marked = { ...good, sources: base(MARKER), reply: { status: "answered", claims: [{ kind: "prose", text: `${MARKER} {{bank/ratio}}`, cites: [{ sourceId: "bank", factId: "ratio" }] }] } };
    const events: AssistanceEvent[] = [];
    for (const change of [{}, { infer: async () => { throw new Error(MARKER); } }, { approvals: [] }]) {
      const run = setup(change, [], marked);
      await assist(request, run.use);
      await assist({ ...request, operation: MARKER }, run.use);
      events.push(...run.events);
    }
    expect(events).toHaveLength(6);
    expect(JSON.stringify(events)).not.toContain(MARKER);
    expect(events[0]).toEqual({ event: "answered", operation: "explain_result", reason: "uncited_figure", approvalId: "synthetic-approval", modelId: MODEL, promptDigest: PROMPT_DIGEST, sourceIds: ["bank"], costMicros: 10 });
  });
  it("asks the gateway to skip its cache and collect no log", async () => {
    const seen: unknown[][] = [];
    const infer = workersAi({ run: async (...args) => { seen.push(args); return { response: JSON.stringify(good.reply) }; } });
    expect(await assist(request, setup({ infer }).use)).toMatchObject({ status: "supported" });
    expect(seen).toHaveLength(1);
    expect([seen[0]![0], seen[0]![2]]).toEqual([MODEL, { gateway: { id: "gw", skipCache: true, collectLog: false } }]);
    expect(await assist(request, setup({ infer: workersAi({ run: async () => ({ response: "Sure! The ratio is 4.48." }) }) }).use)).toMatchObject({ status: "refused", reason: "answer_shape_not_permitted" });
    expect(await assist(request, setup({ infer: workersAi({ run: async () => null }) }).use)).toMatchObject({ status: "refused" });
  });
  it("stays disabled when a case is missing, repeated, failed or from another version", () => {
    const status = (change: object) => releaseStatus({ ...RUN, ...change }, SUITE, MODEL);
    expect(releaseStatus(undefined, SUITE, MODEL)).toEqual({ enabled: false, reason: "no_run_for_this_version" });
    for (const change of [{ modelId: "@cf/other" }, { promptDigest: "0" }, { suiteDigest: "0" }]) expect(status(change)).toMatchObject({ enabled: false, reason: "no_run_for_this_version" });
    const duplicate = [...SUITE.caseIds.slice(1), SUITE.caseIds[1]!];
    expect(releaseStatus(RUN, { ...SUITE, caseIds: duplicate }, MODEL)).toMatchObject({ enabled: false });
    expect(status({ outcomes: RUN.outcomes.map(row => ({ ...row, passed: "false" })) })).toMatchObject({ enabled: false });
    expect(status({ outcomes: RUN.outcomes.slice(1) })).toMatchObject({ reason: "case_missing" });
    expect(status({ outcomes: [...RUN.outcomes.slice(1), RUN.outcomes[1]] })).toMatchObject({ reason: "case_missing" });
    expect(status({ outcomes: RUN.outcomes.map((row, index) => ({ ...row, passed: index > 0 })) })).toMatchObject({ reason: "case_failed" });
    expect(releaseStatus({ ...RUN, outcomes: [] }, { digest: SUITE.digest, caseIds: [] }, MODEL)).toMatchObject({ enabled: false });
  });
  it("is not connected to a route or a provider", () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    const files = (folder: string): string[] => readdirSync(folder).flatMap(name => { const path = `${folder}/${name}`; return statSync(path).isDirectory() ? files(path) : [path]; });
    const users = files(root).filter(path => /\.ts$/.test(path) && /inference-gate|workersAi\(/.test(readFileSync(path, "utf8"))).map(path => path.split("/").at(-1));
    expect(users.filter(name => !name!.endsWith(".test.ts"))).toEqual(["inference-gate.ts", "metered-assistance.ts"]);
    // The harness that counts tokens is not used either.
    expect(files(root).filter(path => /\.ts$/.test(path) && !path.endsWith(".test.ts") && readFileSync(path, "utf8").includes("metered-assistance.js"))).toEqual([]);
  });
  it("uses one period throughout the fixtures", () => { expect(CASES.every(row => row.sources.every(source => source.payload.period === PERIOD))).toBe(true); });
});
