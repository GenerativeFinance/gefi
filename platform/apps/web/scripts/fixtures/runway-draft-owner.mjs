// A synthetic owner API for the /workspace/models runway panel. It keeps runs by Idempotency-Key as the real service does:
// the same key returns the stored attempt, a new key stores another one. All values come from the #726 fixtures.
import { createHash } from "node:crypto";
import { fixture, scope, sha, versionId } from "./gfm38-workspace-runway.mjs";

const at = (n) => new Date(Date.UTC(2026, 11, 7, 12, 0, n)).toISOString();
const digest = (text) => createHash("sha256").update(text).digest("hex");
const artifact = (id, fill) => ({ id, sha256: fill.repeat(64), mediaType: "application/octet-stream", bytes: 1024 });
export const modelId = fixture().request.modelId;
export const definitionId = "model-startup-runway-tracker";
export const identity = { organizationId: scope.tenantId, userId: "20000000-0000-4000-8000-000000000001", roles: ["analyst"] };

/** The #726 output with its one funding posting moved to another date and every balance worked out again. */
export function movedFunding(date) {
  const source = fixture(), output = JSON.parse(source.bytes).output, p = output.projection;
  const [funding] = source.request.input.funding;
  const flows = new Map(p.points.slice(1).map((row) => [row.date, [BigInt(row.inflowsMinor), BigInt(row.outflowsMinor)]]));
  const add = (day, amount) => { const [inn, out] = flows.get(day) ?? [0n, 0n]; flows.set(day, [inn + amount, out]); };
  add(funding.date, -BigInt(funding.amountMinor));
  add(date, BigInt(funding.amountMinor));
  let balance = BigInt(p.points[0].closingMinor);
  p.points = [p.points[0], ...[...flows].filter(([, [inn, out]]) => inn || out).sort(([a], [b]) => a < b ? -1 : 1).map(([day, [inn, out]]) => {
    const openingMinor = String(balance);
    balance += inn - out;
    return { date: day, kind: "posting", openingMinor, inflowsMinor: String(inn), outflowsMinor: String(out), closingMinor: String(balance) };
  })];
  let opening = BigInt(p.points[0].closingMinor);
  p.periods = p.periods.map((period) => {
    const rows = p.points.slice(1).filter((row) => row.date >= period.startDate && row.date < period.endExclusive);
    const total = (key) => rows.reduce((sum, row) => sum + BigInt(row[key]), 0n);
    const inflows = total("inflowsMinor"), outflows = total("outflowsMinor"), openingMinor = String(opening);
    opening += inflows - outflows;
    return { ...period, openingMinor, inflowsMinor: String(inflows), outflowsMinor: String(outflows), closingMinor: String(opening) };
  });
  const crossing = (limit) => {
    const pointIndex = p.points.findIndex((row) => BigInt(row.closingMinor) <= limit);
    return pointIndex < 0 ? { status: "not_reached", date: null, pointIndex: null } : { status: "observed", date: p.points[pointIndex].date, pointIndex };
  };
  p.zeroCashCrossing = crossing(0n);
  p.thresholdCrossing = crossing(BigInt(source.request.input.cash.thresholdMinor));
  return output;
}

const stale = fixture("staleAllowed"), noBurn = fixture("zeroBurn");
const outputFor = (input) => JSON.stringify(input) === JSON.stringify(noBurn.request.input) ? JSON.parse(noBurn.bytes).output : JSON.stringify(input) === JSON.stringify(stale.request.input) || input.sourceObservedOn === stale.request.input.sourceObservedOn
  ? JSON.parse(stale.bytes).output : movedFunding(input.funding[0].date);

export function runwayOwner() {
  const state = { runs: [], byKey: new Map(), posts: [], deniedReceipt: null, cutNext: false };
  function store(key, body) {
    const n = state.runs.length + 1;
    const run = { runId: digest("run " + key), attemptId: `attempt-${n}`, manifestId: digest("manifest " + key), createdAt: at(n), receipt: null, input: body.input };
    const cancelled = state.cutNext;
    if (!cancelled) {
      run.bytes = Buffer.from(JSON.stringify({ runId: run.runId, attemptId: run.attemptId, manifestId: run.manifestId, modelVersionId: versionId, output: outputFor(body.input) }));
      run.receipt = { id: `receipt-${n}`, scope, runId: run.runId, attemptId: run.attemptId, manifestId: run.manifestId, modelVersionId: versionId,
        createdAt: run.createdAt, artifact: { id: `artifact-${n}`, bytes: run.bytes.length, sha256: sha(run.bytes), mediaType: "application/json" } };
    }
    run.attempt = { id: run.attemptId, runId: run.runId, manifestId: run.manifestId, parentAttemptId: null, createdAt: run.createdAt };
    run.wire = { runId: run.runId, ...(cancelled ? { status: "failed", reason: "valuation_request_cancelled" } : { status: "passed", reason: "valuation_output_recorded" }) };
    state.runs.push(run);
    state.byKey.set(key, { run, body: JSON.stringify(body) });
    return run;
  }
  const answer = (run, replayed) => ({ attempt: run.attempt, receipt: run.receipt, replayed, runId: run.runId,
    result: { wire: run.wire, attemptId: run.attemptId, manifestId: run.manifestId } });

  function post(key, body) {
    state.posts.push(key);
    const held = state.byKey.get(key);
    if (held) return held.body === JSON.stringify(body) ? [200, answer(held.run, true)] : [409, { error: "idempotency_conflict" }];
    if (body.modelVersion !== 1) return [409, { error: "valuation_model_revision_changed" }];
    const run = store(key, body);
    if (!state.cutNext) return [201, answer(run, false)];
    state.cutNext = false;
    return [503, { error: "control_api_unavailable" }]; // stored, but the caller never hears about it
  }

  const activation = { activationId: "act-1", capability: "deterministic", status: "active", reason: null, recordDigest: "e".repeat(64), createdAt: at(0) };
  const configuration = artifact("runway-config", "b");
  const version = {
    version: { schemaVersion: "gefi.domain.v1", id: versionId, definitionId, version: "1.0.0", engine: artifact("runway-engine", "a"), configuration,
      environment: artifact("runway-env", "c"), capabilities: ["deterministic"], acceptedEvidenceIds: ["evidence-1"] },
    source: null, evidenceStatus: "unavailable", activations: [activation], exactCash: { status: "blocked", reason: "cash_context_unavailable" },
    execution: { status: "available", activationId: activation.activationId, activationDigest: activation.recordDigest, configuration, runtimeEnvironmentDigest: "c".repeat(64) },
  };
  const project = `/v1/projects/${scope.projectId}/`;
  /** Returns [status, body, headers?] for one GET path. A Buffer body is sent as stored. */
  function get(url) {
    const { pathname } = new URL(url, "http://owner");
    if (pathname === "/v1/auth/me") return [200, identity];
    if (pathname === "/v1/projects") return [200, { organizationId: identity.organizationId, projectIds: [scope.projectId] }];
    if (pathname === "/v1/models") return [200, { items: [{ id: modelId, organizationId: scope.tenantId, projectId: scope.projectId, name: "Synthetic runway model", version: 1 }] }];
    if (!pathname.startsWith(project)) return [404, { error: "not_found" }];
    const [resource, id, view] = pathname.slice(project.length).split("/");
    if (resource === "model-registry" && !id) return [200, { activations: [], versions: [{ id: versionId, definitionId, version: "1.0.0" }],
      definitions: [{ id: definitionId, slug: definitionId, experimentId: "GF-M38", name: "Startup runway tracker", availability: "implemented", projectAvailability: "implemented", activeCapabilities: ["deterministic"] }] }];
    if (resource === "model-registry" && id === versionId && !view) return [200, version];
    if (resource === "model-registry" && id === versionId && view === "runs") {
      const revision = { modelVersion: 1, snapshotDigest: "d".repeat(64) };
      return [200, { modelId, modelVersionId: versionId, next: null, runs: [...state.runs].reverse().map((run) => ({ runId: run.runId, manifestId: run.manifestId,
        attemptId: run.attemptId, createdAt: run.createdAt, status: run.wire.status, scenarioId: null, revision: { status: "current", used: revision, current: revision } })) }];
    }
    const run = state.runs.find((row) => [row.runId, row.attemptId, row.receipt?.id].includes(id));
    if (!run) return [404, { error: "not_found" }];
    if (resource === "runs") return [200, { runId: run.runId, manifestId: run.manifestId, modelDefinitionId: definitionId, modelVersionId: versionId,
      sourceRevision: "a".repeat(40), sourceDigest: "5".repeat(64), environmentDigest: "6".repeat(64), requestedAssurance: "none", attempts: [run.attempt],
      pin: { status: "pinned", modelId, modelVersion: 1, scenarioId: null }, input: run.input, inputs: [{ name: "input", origin: "caller_supplied" }] }];
    if (resource === "attempts") return [200, { attempt: run.attempt, receipts: run.receipt ? [run.receipt] : [], evidence: null }];
    if (resource !== "receipts") return [404, { error: "not_found" }];
    if (state.deniedReceipt === id) return [403, { error: "artifact_use_denied" }];
    if (view === "artifact") return [200, run.bytes, { "content-type": "application/json", "x-content-sha256": run.receipt.artifact.sha256 }];
    if (view === "warnings") {
      const { warnings } = JSON.parse(run.bytes).output;
      return [200, { receiptId: id, runId: run.runId, attemptId: run.attemptId, manifestId: run.manifestId, modelVersionId: versionId,
        artifactSha256: run.receipt.artifact.sha256, warningsStatus: warnings.length ? "reported" : "none_reported", warnings }];
    }
    return [200, run.receipt];
  }
  return { state, get, post };
}
