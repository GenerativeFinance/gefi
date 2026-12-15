import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "@gefi/schemas/domain/evidence";
import { ManifestRepository, buildManifest, type OutputReceipt } from "@gefi/schemas/domain/manifests";
import { IRRBB_ARTIFACT_ROLE, readIrrbbResult, type IrrbbReadPorts } from "./irrbb-readback.js";

// Uses the shared manifest/evidence validators with in-memory stores and the
// frozen GF-M82 reference observations. The authorized PostgreSQL run, restart
// and denial path is packages/db/tests/irrbb-runs.test.ts.
const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const declarationBytes = readFileSync(new URL("declarations/irrbb-1.0.0.json", quant));
const declaration = JSON.parse(declarationBytes.toString("utf8"));
const study = JSON.parse(readFileSync(new URL("tests/reference_studies/irrbb-2026-12-04-observed.json", quant), "utf8"));
type Case = { id: string; input: Record<string, any>; observed: Record<string, any> };
const computed: Case[] = study.cases.filter((c: Case) => c.observed.computationStatus === "computed");
const reference = computed.find(c => c.id === "reference-parallel-shocks")!;
const scope = { tenantId: "synthetic-irrbb-tenant", projectId: "synthetic-irrbb-project" };
const context: Admission = { subjectId: "synthetic-irrbb-reader", tenantId: scope.tenantId, projectIds: [scope.projectId],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

// Optional overrides for the queue checks below: a different declaration digest, a failed attempt or another input.
type Over = { configurationSha256?: string; status?: "passed" | "failed"; input?: Record<string, any>;
  sourceRevision?: string; wallSeconds?: number; createdAt?: string };
async function admitted(row: Case, output: unknown = row.observed, engineSha256: string = declaration.producer.sha256, over: Over = {}) {
  row = over.input ? { ...row, input: over.input } : row;
  const configuration = { id: "irrbb-1_0_0-declaration", sha256: over.configurationSha256 ?? await bytesDigest(declarationBytes), bytes: declarationBytes.length, mediaType: "application/json" };
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: declaration.modelDefinitionId,
    modelVersionId: "irrbb-1_0_0", sourceRevision: over.sourceRevision ?? "0".repeat(40), sourceDigest: await digest("irrbb-source", { producer: engineSha256 }),
    environmentDigest: await digest("environment", { python: "synthetic" }),
    engine: { id: "gefi_quant-irrbb", sha256: engineSha256, bytes: 1, mediaType: "text/x-python" },
    datasets: [], transforms: [], numericalSemanticsId: "irrbb-1_0_0", parameters: { input: row.input, configuration },
    policies: [configuration.sha256], ceilings: { cpuSeconds: 10, memoryBytes: 268435456, wallSeconds: over.wallSeconds ?? 15, artifactBytes: 4194304,
      gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none" });
  const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs);
  await runs.admit(context, clone(manifest));
  const attempt = { id: `attempt-${row.id}`, runId: `run-${row.id}`, manifestId: manifest.manifestId, parentAttemptId: null,
    createdAt: over.createdAt ?? "2026-12-09T00:00:00.000Z" };
  runs.attempt(context, clone(attempt));
  const bytes = new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
    modelVersionId: "irrbb-1_0_0", output }));
  const receipt: OutputReceipt = { id: `receipt-${row.id}`, scope, runId: attempt.runId, attemptId: attempt.id,
    manifestId: manifest.manifestId, modelVersionId: "irrbb-1_0_0",
    artifact: { id: `artifact-${row.id}`, sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" },
    createdAt: "2026-12-09T00:00:01.000Z" };
  await runs.recordOutput(context, clone(receipt), bytes);
  const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, id: `irrbb-readback-${row.id}`, version: "v1", scope,
    manifestId: manifest.manifestId, criteria: [{ id: "producer-output", metricId: "producer-output", unit: "outputs",
      operator: "eq", threshold: 1, description: "A retained producer output, not GF-M82 acceptance." }],
    requiredArtifactRoles: [IRRBB_ARTIFACT_ROLE], requiredSuite: false };
  const criteriaDigest = await evidence.registerPlan(context, clone(plan));
  const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: `result-${row.id}`, experimentId: plan.id,
    experimentVersion: plan.version, scope,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: over.status ?? "passed", sourceRevision: manifest.body.sourceRevision },
    attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: manifest.body.environmentDigest,
    dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
    metrics: [{ id: "producer-output", value: over.status === "failed" ? 0 : 1, unit: "outputs", denominator: 1, interval: null }],
    artifacts: [{ role: IRRBB_ARTIFACT_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0,
    startedAt: attempt.createdAt, completedAt: receipt.createdAt,
    states: { computation: over.status ?? "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Synthetic consumer-test attempt; not GF-M82 acceptance or ALM policy approval."] };
  await evidence.ingest(context, clone(result));
  let access = context;
  const ports: IrrbbReadPorts = {
    getResult: async (s, id) => { authorize(access, s, "evidence:read"); return evidence.get(access, id); },
    getRun: async (s, runId) => {
      authorize(access, s, "runs:read");
      if (runId !== attempt.runId) throw new Error("not_found");
      return { manifest: runs.get(access, manifest.manifestId), attempts: runs.lineage(access, manifest.manifestId) };
    },
    retrieveArtifact: async (s, id, role) => {
      authorize(access, s, "evidence:read");
      const reference = evidence.get(access, id).artifacts.find(a => a.role === role);
      if (!reference) throw new Error("not_found");
      return { receipt: runs.receipt(access, reference.receiptId), bytes };
    },
  };
  return { ports, receipt, selection: { scope, resultId: result.id, modelVersionId: "irrbb-1_0_0" as const },
    setAccess: (value: Admission) => { access = value; } };
}

it("reads every computed reference case with EVE, NII and gap reconciled and kept separate", async () => {
  expect(computed.length).toBeGreaterThanOrEqual(4);
  for (const row of computed) {
    const f = await admitted(row);
    const read = await readIrrbbResult(f.ports, f.selection);
    expect(read).toMatchObject({ receiptId: f.receipt.id, artifactSha256: f.receipt.artifact.sha256, currency: row.input.currency,
      baseCurvePpm: row.input.baseCurvePpm, eve: { treatment: "run_off" }, nii: { treatment: row.input.balanceSheetTreatment,
        horizonPeriods: row.input.niiHorizonPeriods }, repricingGap: row.observed.repricingGap,
      unevaluated: { supervisoryOutlierTest: "not_evaluated", behaviouralAssumptions: "supplied_not_estimated" } });
    expect(read.eve.byShock.map(s => s.shockId)).toEqual(["base", ...row.input.shocks.map((s: { id: string }) => s.id)]);
    expect(read.eve.byShock[0]!.deltaEveMinor).toBe("0");
    expect(read.nii.byShock[0]!.deltaNiiMinor).toBe("0");
    // Sections never carry each other's measures.
    for (const shock of read.eve.byShock) expect(Object.keys(shock).sort()).toEqual(["deltaEveMinor", "eveMinor", "shockId", "shockedCurvePpm"]);
    for (const shock of read.nii.byShock) expect(Object.keys(shock).sort()).toEqual(["deltaNiiMinor", "niiMinor", "shockId"]);
    expect(canonical(read.output)).toBe(canonical(row.observed));
  }
  const up = (await readIrrbbResult((await admitted(reference)).ports, (await admitted(reference)).selection)).eve.byShock[1]!;
  expect(up).toMatchObject({ shockId: "up200", shockedCurvePpm: reference.input.baseCurvePpm.map((r: number) => r + 20000) });
  const floored = computed.find(c => c.id === "floored-down-shock")!;
  const down = (await readIrrbbResult((await admitted(floored)).ports, (await admitted(floored)).selection)).eve.byShock;
  expect(down.slice(1).every(s => s.shockedCurvePpm.every(rate => rate >= floored.input.floorPpm))).toBe(true);
});

it("refuses outputs whose curve, measures or gap do not reconcile with the manifest input", async () => {
  const tampered = async (mutate: (output: any) => void, code: string) => {
    const output = clone(reference.observed);
    mutate(output);
    const f = await admitted(reference, output);
    await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow(`irrbb_${code}`);
  };
  await tampered(o => { o.results[1].shockedCurvePpm[0] += 1; }, "curve_binding");
  await tampered(o => { o.results.reverse(); }, "curve_binding");
  await tampered(o => { o.results[1].eveMinor = String(BigInt(o.results[1].eveMinor) + 1n); }, "eve_reconciliation");
  await tampered(o => { o.results[1].deltaEveMinor = o.results[1].eveMinor; }, "eve_reconciliation");
  await tampered(o => { o.results[1].instruments[0].horizonInterest.numerator = "1"; }, "nii_reconciliation");
  await tampered(o => { o.results[2].deltaNiiMinor = String(BigInt(o.results[2].deltaNiiMinor) + 1n); }, "nii_reconciliation");
  await tampered(o => { o.behaviouralSensitivity[1].deltaEveBehaviouralMinor = "0"; }, "sensitivity_reconciliation");
  await tampered(o => { o.repricingGap[1].cumulativeGapMinor = "0"; }, "gap_reconciliation");
  await tampered(o => { o.repricingGap.pop(); }, "gap_reconciliation");
  await tampered(o => { o.balanceSheetTreatment.nii = "constant_balance_sheet"; }, "configuration_mismatch");
  await tampered(o => { o.configurationSha256 = "0".repeat(64); }, "configuration_mismatch");
  await tampered(o => { o.modelVersion = "irrbb-1.1.0"; }, "output_schema");
  // Another case's output under this manifest is another input's result.
  const other = computed.find(c => c.id === "constant-balance-sheet-nii")!;
  const crossed = await admitted(reference, other.observed);
  await expect(readIrrbbResult(crossed.ports, crossed.selection)).rejects.toThrow("irrbb_configuration_mismatch");
});

it("refuses another engine, another version and a reader without current evidence rights", async () => {
  const engine = await admitted(reference, reference.observed, "f".repeat(64));
  await expect(readIrrbbResult(engine.ports, engine.selection)).rejects.toThrow("irrbb_model_identity");
  const f = await admitted(reference);
  await expect(readIrrbbResult(f.ports, { ...f.selection, modelVersionId: "irrbb-gap-ledger-1_0_0" as never })).rejects.toThrow();
  f.setAccess({ ...context, permissions: ["runs:read"] });
  await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow("not_found");
});

// Queue checks for #194 (Session 02): gap periods and units, input and declaration digests, wrong version, missing
// curve and the absence of review sign-off. Synthetic fixtures only.
const untouched: IrrbbReadPorts = {
  getResult: () => { throw new Error("store read"); }, getRun: () => { throw new Error("store read"); },
  retrieveArtifact: () => { throw new Error("store read"); } };

it("queue 02-063 binds repricing gap periods and units to the curve fixture", async () => {
  for (const row of computed) {
    const f = await admitted(row);
    const read = await readIrrbbResult(f.ports, f.selection);
    expect(read.repricingGap.map(g => g.upToPeriod)).toEqual([...row.input.gapBucketsPeriods, null]);
    expect({ currency: read.currency, minorDigits: read.minorDigits }).toEqual({ currency: row.input.currency, minorDigits: row.input.minorDigits });
    for (const g of read.repricingGap) for (const k of ["assetsMinor", "liabilitiesMinor", "gapMinor", "cumulativeGapMinor"] as const)
      expect(g[k]).toMatch(/^(?:0|-?[1-9][0-9]*)$/);
  }
  const tampered = async (mutate: (o: any) => void, code: string) => {
    const o = clone(reference.observed); mutate(o);
    const f = await admitted(reference, o);
    await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow(`irrbb_${code}`);
  };
  await tampered(o => { o.repricingGap[0].upToPeriod += 1; }, "gap_reconciliation");
  await tampered(o => { o.minorDigits = o.minorDigits + 1; }, "configuration_mismatch");
  await tampered(o => { o.currency = "EUR"; }, "configuration_mismatch");
});

it("queue 02-064 binds curve/shock input digest and declaration digest in the readback", async () => {
  const f = await admitted(reference);
  const read = await readIrrbbResult(f.ports, f.selection);
  const inputDigest = createHash("sha256").update(canonical(reference.input)).digest("hex");
  expect((read.output as any).configurationSha256).toBe(inputDigest);
  expect(read.declarationSha256).toBe(await bytesDigest(declarationBytes));
  expect(read.engineSha256).toBe(declaration.producer.sha256);
  expect(read.eve.byShock.map(s => s.shockId)).toEqual(["base", ...reference.input.shocks.map((s: any) => s.id)]);
  // No top-level curve/shock digest field is returned (only inside output).
  expect(Object.keys(read)).not.toContain("inputSha256");
  const wrongDeclaration = await admitted(reference, reference.observed, declaration.producer.sha256, { configurationSha256: "a".repeat(64) });
  await expect(readIrrbbResult(wrongDeclaration.ports, wrongDeclaration.selection)).rejects.toThrow("irrbb_declaration_identity");
  const otherShocks = { ...reference.input, shocks: reference.input.shocks.slice(0, 1) };
  const shockMismatch = await admitted(reference, reference.observed, declaration.producer.sha256, { input: otherShocks });
  await expect(readIrrbbResult(shockMismatch.ports, shockMismatch.selection)).rejects.toThrow("irrbb_configuration_mismatch");
});

it("queue 02-065 refuses a wrong version before reading any store", async () => {
  for (const modelVersionId of ["irrbb-gap-ledger-1_0_0", "irrbb-1_1_0", "deposit-behavior-1_0_0"]) {
    const error = await readIrrbbResult(untouched, { scope, resultId: "r", modelVersionId } as never).then(() => null, e => e as Error);
    expect(error).not.toBeNull();
    // The selection schema refuses it; no port was called, so nothing was read or recorded.
    expect(error!.message).not.toContain("store read");
  }
});

it("queue 02-067 refuses a failed or curve-less result instead of reading zero", async () => {
  const failed = await admitted(reference, reference.observed, declaration.producer.sha256, { status: "failed" });
  await expect(readIrrbbResult(failed.ports, failed.selection)).rejects.toThrow("irrbb_computed_result_required");
  const noCurve = await admitted(reference, reference.observed, declaration.producer.sha256, { input: { ...reference.input, baseCurvePpm: [] } });
  // Refused today by the input schema, without an irrbb_* code. An explicit code would be a reader change for its owner.
  await expect(readIrrbbResult(noCurve.ports, noCurve.selection)).rejects.toThrow();
});

it("queue 02-068 numerical conformance carries no review sign-off", async () => {
  const f = await admitted(reference);
  const read = await readIrrbbResult(f.ports, f.selection);
  expect(read.scope).toBe("synthetic_numerical_readback_not_alm_policy_approval");
  expect(read.unevaluated).toEqual({ supervisoryOutlierTest: "not_evaluated", behaviouralAssumptions: "supplied_not_estimated" });
  for (const key of ["review", "reviewState", "approval", "signOff", "approved"]) expect(read).not.toHaveProperty(key);
});

// #194: measure labels, signed shocks, and what the result still does not carry (no periodsPerYear, no curve date).
it("binds EVE/NII horizon labels to the manifest input and signed shocks to the retained curves (#194)", async () => {
  const tampered = async (mutate: (output: any) => void, code: string) => {
    const output = clone(reference.observed); mutate(output);
    const f = await admitted(reference, output);
    await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow(`irrbb_${code}`);
  };
  const h = reference.input.niiHorizonPeriods as number;
  await tampered(o => { o.measures.nii = `interest_over_${h + 1}_periods_${reference.input.balanceSheetTreatment}`; }, "configuration_mismatch");
  await tampered(o => { o.measures.eve = `interest_over_${h}_periods_run_off`; }, "output_schema");
  await tampered(o => { o.balanceSheetTreatment.eve = "constant_balance_sheet"; }, "output_schema");
  // Flipping the sign of a declared shock in the manifest input no longer matches the retained curves.
  const flipped = { ...reference.input, shocks: reference.input.shocks.map((s: any) =>
    ({ ...s, bps: Array.isArray(s.bps) ? s.bps.map((b: number) => 0 - b || 0) : 0 - s.bps || 0 })) };
  const f = await admitted({ ...reference, input: flipped }, reference.observed);
  await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow(/irrbb_(configuration_mismatch|curve_binding)/);
  const ok = await admitted(reference);
  const read = await readIrrbbResult(ok.ports, ok.selection);
  expect(read.nii.measure).toBe(`interest_over_${h}_periods_${reference.input.balanceSheetTreatment}`);
  expect(read.eve.measure).toBe("discounted_run_off_cash_flows_assets_minus_liabilities");
  // Observation: neither the reader result nor the producer output carries periodsPerYear or a curve date.
  expect(read).not.toHaveProperty("periodsPerYear");
  expect(read.output as object).not.toHaveProperty("periodsPerYear");
  for (const key of ["valuationDate", "curveDate", "effectiveDate", "asOf"]) expect(read.output as object).not.toHaveProperty(key);
});

it("refuses the frozen unsupported (proof-required) case rather than reading it as a computed result (#194)", async () => {
  const unsupported = study.cases.find((c: Case) => c.id === "proof-required-blocked")!;
  expect(unsupported.observed).toMatchObject({ computationStatus: "blocked", code: "UNSUPPORTED_CAPABILITY" });
  // Even under a passed attempt and an exact receipt, blocked bytes are not a GF-M82 measure. The reader's input
  // schema admits only requestedAssurance "none", so the proof-required manifest is refused before any output is read.
  const f = await admitted(unsupported, unsupported.observed);
  await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow("requestedAssurance");
  // The same blocked bytes under a computable manifest are refused as output, not read as empty measures.
  const relabelled = await admitted(reference, unsupported.observed);
  await expect(readIrrbbResult(relabelled.ports, relabelled.selection)).rejects.toThrow("irrbb_output_schema");
});

it("keeps scenario identity and per-scenario EVE/NII stable when only request metadata changes (#194)", async () => {
  const base = await admitted(reference);
  const first = await readIrrbbResult(base.ports, base.selection);
  const other = await admitted(reference, reference.observed, declaration.producer.sha256,
    { sourceRevision: "1".repeat(40), wallSeconds: 20, createdAt: "2026-12-08T23:00:00.000Z" });
  const second = await readIrrbbResult(other.ports, other.selection);
  // Different manifest and receipt, same scenarios.
  expect(other.receipt.manifestId).not.toBe(base.receipt.manifestId);
  expect((second.output as any).configurationSha256).toBe((first.output as any).configurationSha256);
  expect(second.eve).toEqual(first.eve);
  expect(second.nii).toEqual(first.nii);
  expect(second.eve.byShock.map(s => s.shockId)).toEqual(["base", ...reference.input.shocks.map((s: any) => s.id)]);
  // Renaming a scenario is an input change, not metadata: the retained curves no longer bind.
  const renamed = { ...reference.input, shocks: reference.input.shocks.map((s: any, i: number) => i === 0 ? { ...s, id: `${s.id}-renamed` } : s) };
  const relabelled = await admitted(reference, reference.observed, declaration.producer.sha256, { input: renamed });
  await expect(readIrrbbResult(relabelled.ports, relabelled.selection)).rejects.toThrow(/irrbb_(configuration_mismatch|curve_binding)/);
});

it("binds the floater's next-reset horizon in the retained repricing gap to the manifest book (#194)", async () => {
  // The retained 2026-12-04 snapshot holds the 3-period corporate FRN in full in the period-1 bucket: it reprices at
  // its next reset, not at maturity. Every computed reference case reads back with its bucket allocation re-derived.
  const frn = reference.input.instruments.find((i: { kind: string }) => i.kind === "floating");
  expect(frn).toMatchObject({ id: "corporate-frn", maturityPeriods: 3, notionalMinor: "500000" });
  expect(reference.observed.repricingGap[0]).toMatchObject({ upToPeriod: 1, assetsMinor: "500000" });
  for (const row of computed) {
    const f = await admitted(row);
    expect((await readIrrbbResult(f.ports, f.selection)).repricingGap).toEqual(row.observed.repricingGap);
  }
  const moved = async (mutate: (gap: any[]) => void) => {
    const output = clone(reference.observed);
    mutate(output.repricingGap);
    let cumulative = 0n;
    for (const g of output.repricingGap) {
      const gap = BigInt(g.assetsMinor) - BigInt(g.liabilitiesMinor);
      cumulative += gap; g.gapMinor = gap.toString(); g.cumulativeGapMinor = cumulative.toString();
    }
    const f = await admitted(reference, output);
    await expect(readIrrbbResult(f.ports, f.selection)).rejects.toThrow("irrbb_gap_reconciliation");
  };
  // Floater notional moved from its next reset to its maturity bucket, with gap and cumulative gap kept consistent.
  await moved(g => { g[0].assetsMinor = "0"; g[2].assetsMinor = "1500000"; });
  // NMD run-off shares swapped between periods 1 and 2 (totals unchanged).
  await moved(g => { g[0].liabilitiesMinor = "240000"; g[1].liabilitiesMinor = "400000"; });
});

// #194 rounding contract: irrbb-1.0.0 rounds assets, liabilities, gap and cumulative gap once each, half to even, from
// their own exact values, so posted rows need not add up to posted totals. Outputs below were recorded from the pinned
// producer by services/quant-engine/tests/build_irrbb_gap_rounding_grid.py (synthetic; chosen to hit ties).
const grid = JSON.parse(readFileSync(new URL("tests/irrbb-gap-rounding-observed.json", quant), "utf8")) as
  { producer: { sha256: string }; cases: (Case & { group: string })[] };
const GAP_FIELDS = ["assetsMinor", "liabilitiesMinor", "gapMinor", "cumulativeGapMinor"] as const;

it("accepts the two-period tie books whose posted rows do not add up to the posted cumulative gap (#194)", async () => {
  expect(grid.producer.sha256).toBe(declaration.producer.sha256);
  const rows = (a: number) => grid.cases.find(c => c.id === `grid-t2-a${a}-l0`)!.observed.repricingGap
    .map((g: any) => [g.gapMinor, g.cumulativeGapMinor]);
  expect(rows(10002)).toEqual([["5001", "5001"], ["5001", "10002"], ["0", "10002"]]);
  expect(rows(10001)).toEqual([["5000", "5000"], ["5000", "10001"], ["0", "10001"]]);
  expect(rows(10003)).toEqual([["5002", "5002"], ["5002", "10003"], ["0", "10003"]]);
  for (const a of [10001, 10002, 10003]) {
    const f = await admitted(grid.cases.find(c => c.id === `grid-t2-a${a}-l0`)!);
    expect((await readIrrbbResult(f.ports, f.selection)).repricingGap).toEqual(
      grid.cases.find(c => c.id === `grid-t2-a${a}-l0`)!.observed.repricingGap);
  }
});

it("accepts every recorded rounding book and refuses every single-unit change to any gap field (#194)", async () => {
  const groups = Object.fromEntries(["grid", "floating", "nmd", "misaligned"].map(g => [g, grid.cases.filter(c => c.group === g).length]));
  expect(groups).toEqual({ grid: 384, floating: 2, nmd: 2, misaligned: 2 });
  // Under the old row-sum rule most of these books were refused; count them so the grid stays a meaningful control.
  let rowSumMismatch = 0, mutations = 0;
  for (const row of grid.cases) {
    const gap = row.observed.repricingGap as Record<string, string>[];
    let running = 0n;
    if (gap.some(g => { running += BigInt(g.assetsMinor!) - BigInt(g.liabilitiesMinor!);
      return g.gapMinor !== String(BigInt(g.assetsMinor!) - BigInt(g.liabilitiesMinor!)) || g.cumulativeGapMinor !== String(running); })) rowSumMismatch += 1;
    const f = await admitted(row);
    expect((await readIrrbbResult(f.ports, f.selection)).repricingGap, row.id).toEqual(gap);
    for (let b = 0; b < gap.length; b += 1) for (const field of GAP_FIELDS) for (const delta of [1n, -1n]) {
      const output = clone(row.observed);
      output.repricingGap[b][field] = String(BigInt(output.repricingGap[b][field]) + delta);
      const m = await admitted(row, output);
      await expect(readIrrbbResult(m.ports, m.selection), `${row.id} ${b} ${field} ${delta}`).rejects.toThrow("irrbb_gap_reconciliation");
      mutations += 1;
    }
  }
  expect(rowSumMismatch).toBeGreaterThan(0);
  expect(mutations).toBe(grid.cases.reduce((n, c) => n + c.observed.repricingGap.length * GAP_FIELDS.length * 2, 0));
}, 600_000);
