import commonSource from "./domain/common.ts?raw";
import modelsSource from "./domain/models.ts?raw";
import capabilitySource from "../../../apps/web/src/lib/m8/run-evidence-states.ts?raw";
import inventorySource from "../../../apps/web/src/lib/site/inventory.ts?raw";
import activationSource from "../../../apps/api/src/model-activations.ts?raw";
import coverageSource from "../../../ci/experiment-coverage.mts?raw";
import registerSource from "../../../docs/financial/model-evidence-register.json?raw";
import { describe, expect, it } from "vitest";
import gates from "../../../ci/gates.json";
import {
  CI_EVIDENCE_STATES,
  EVIDENCE_OUTCOMES,
  MODEL_DISPLAY_LABELS,
  MODEL_LABEL_DECISION,
  MODEL_LABEL_OUTCOME,
  ModelRegisterEntry,
  STATUS_MAPPINGS,
  STATUS_VOCABULARIES,
  gateStatusLabel,
  modelDisplayLabel,
  registerEntryFromRow,
  statusMapping,
  type StatusVocabulary,
} from "./evidence-status";

// #1289: every source vocabulary is read from its own file, so a new value there fails here until mapped.
const SOURCES: Record<string, string> = {
  "packages/schemas/src/domain/common.ts": commonSource,
  "packages/schemas/src/domain/models.ts": modelsSource,
  "apps/web/src/lib/m8/run-evidence-states.ts": capabilitySource,
  "apps/web/src/lib/site/inventory.ts": inventorySource,
  "apps/api/src/model-activations.ts": activationSource,
  "ci/experiment-coverage.mts": coverageSource,
};
const read = (path: string) => SOURCES[path];
const quoted = (text: string) => [...text.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
const one = (text: string, re: RegExp, what: string) => {
  const m = text.match(re);
  if (!m) throw new Error(`could not find ${what}; update the source reader in evidence-status.test.ts`);
  return m[1];
};

function sourceValues(): Record<StatusVocabulary, string[]> {
  const common = read("packages/schemas/src/domain/common.ts");
  const outcomes = quoted(one(common, /export const Status = z\.enum\(\[([^\]]*)\]\)/, "Status in common.ts"));

  const states = read("apps/web/src/lib/m8/run-evidence-states.ts");
  const capability = quoted(one(states, /export const CAPABILITY_STATES = \[([^\]]*)\]/, "CAPABILITY_STATES"));

  const inventory = read("apps/web/src/lib/site/inventory.ts");
  const availability = quoted(one(inventory, /export type Availability = ([^;]*);/, "Availability"));
  const labelKeys = [...one(inventory, /export const AVAILABILITY_LABEL[^{]*\{([^}]*)\}/, "AVAILABILITY_LABEL").matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1]);
  expect(labelKeys.sort()).toEqual([...availability].sort());

  const models = read("packages/schemas/src/domain/models.ts");
  const catalogue = quoted(one(models, /availability: z\.enum\(\[([^\]]*)\]\)/, "ModelDefinition availability"));

  const activations = read("apps/api/src/model-activations.ts");
  // One alternation per literal, no optional separator between two \s*: linear time (CodeQL js/redos on #1341).
  const activation = quoted(one(activations, /let status: ("[a-z_]+"(?:\s*\|\s*"[a-z_]+")*)\s*=/, "activation status union"));

  // evidenceState is a template literal over the outcome set plus two literals (experiment-coverage.mts).
  const coverage = read("ci/experiment-coverage.mts");
  const expression = one(coverage, /const evidenceState = ([\s\S]*?);\n/, "evidenceState");
  expect(expression).toContain("`experiment_${latest.result.status}`");
  const ci = [...outcomes.map((o) => `experiment_${o}`), ...quoted(expression)];

  const gate = [...new Set(Object.values(gates as Record<string, { status: string }>).map((g) => g.status))];

  return {
    outcome: outcomes,
    capability_state: capability,
    public_availability: availability,
    catalogue_availability: catalogue,
    activation_status: activation,
    ci_evidence_state: ci,
    gate_status: gate,
  };
}

describe("evidence-status mapping", () => {
  const sources = sourceValues();

  it("maps every value of every source vocabulary to exactly one row, and nothing else", () => {
    for (const vocabulary of STATUS_VOCABULARIES) {
      const mapped = STATUS_MAPPINGS.filter((m) => m.vocabulary === vocabulary).map((m) => m.value);
      expect(new Set(mapped).size, `${vocabulary}: duplicate row`).toBe(mapped.length);
      expect([...mapped].sort(), `${vocabulary}: mapped values differ from the source`).toEqual([...new Set(sources[vocabulary])].sort());
    }
    expect(sources.outcome.length).toBeGreaterThan(0);
  });

  it("keeps the outcome set at the five values and adds no machine status", () => {
    expect([...EVIDENCE_OUTCOMES]).toEqual(["not_run", "blocked", "failed", "passed", "inconclusive"]);
    for (const m of STATUS_MAPPINGS) expect(EVIDENCE_OUTCOMES).toContain(m.outcome);
    expect([...CI_EVIDENCE_STATES].sort()).toEqual([...sources.ci_evidence_state].sort());
  });

  it("never maps planned, spec, sample, unknown, not_integrated or not_run to passed", () => {
    const neverPassed = new Set(["planned", "spec", "sample", "unknown", "not_integrated", "not_run", "experiment_not_run", "reference_studies_only", "no_admitted_evidence", "implemented"]);
    for (const m of STATUS_MAPPINGS) if (neverPassed.has(m.value)) expect(m.outcome, `${m.vocabulary}.${m.value}`).not.toBe("passed");
  });

  // A value that says an attempt failed, was blocked or was revoked, or that no path exists, must never read
  // as passed. Only these four values may map to passed; each has its own origin-naming label.
  it("maps an outcome to itself, experiment_<outcome> to that outcome, and only four values to passed", () => {
    for (const o of EVIDENCE_OUTCOMES) {
      expect(statusMapping("outcome", o).outcome, `outcome.${o}`).toBe(o);
      expect(statusMapping("ci_evidence_state", `experiment_${o}`).outcome, `ci_evidence_state.experiment_${o}`).toBe(o);
    }
    const passed = STATUS_MAPPINGS.filter((m) => m.outcome === "passed").map((m) => `${m.vocabulary}.${m.value}`).sort();
    expect(passed).toEqual(["activation_status.active", "capability_state.supported", "ci_evidence_state.experiment_passed", "outcome.passed"]);
  });

  it("gives no value a production, available, GA or Beta label", () => {
    const forbidden = /\b(production|available|availability|GA|beta|live|verified|certified)\b/i;
    for (const m of STATUS_MAPPINGS) expect(m.label, `${m.vocabulary}.${m.value}`).not.toMatch(forbidden);
    for (const label of MODEL_DISPLAY_LABELS) expect(label).not.toMatch(forbidden);
  });

  it("names the evidence origin in every passed label", () => {
    const origin = /(Synthetic experiment|recorded evidence check|this run's recorded artifact|Activation check)/;
    for (const m of STATUS_MAPPINGS.filter((r) => r.outcome === "passed")) expect(m.label, `${m.vocabulary}.${m.value}`).toMatch(origin);
    for (const label of MODEL_DISPLAY_LABELS.filter((l) => MODEL_LABEL_OUTCOME[l] === "passed")) expect(label).toMatch(origin);
  });

  it("keeps lifecycle, availability, activation, gate, capability and evidence on separate axes", () => {
    const axes = Object.fromEntries(STATUS_VOCABULARIES.map((v) => [v, new Set(STATUS_MAPPINGS.filter((m) => m.vocabulary === v).map((m) => m.axis))]));
    expect([...axes.catalogue_availability]).toEqual(["lifecycle"]);
    expect([...axes.public_availability]).toEqual(["availability"]);
    expect([...axes.activation_status]).toEqual(["activation"]);
    expect([...axes.gate_status]).toEqual(["gate"]);
    expect([...axes.capability_state]).toEqual(["capability"]);
    expect([...axes.ci_evidence_state]).toEqual(["evidence"]);
    expect(statusMapping("public_availability", "spec").label).toBe(statusMapping("catalogue_availability", "planned").label);
    expect(statusMapping("public_availability", "spec").axis).not.toBe(statusMapping("catalogue_availability", "planned").axis);
  });

  it("shows an implemented gate's scope and every gates.json entry has a label", () => {
    for (const [id, gate] of Object.entries(gates as Record<string, { status: string; scope?: string }>)) {
      const label = gateStatusLabel(gate);
      if (gate.status === "implemented") expect(label, id).toBe(`Check implemented · ${gate.scope}`);
      else expect(label, id).toBe("Release gate blocked");
    }
    expect(() => gateStatusLabel({ status: "implemented" })).toThrow(/scope/);
    expect(() => statusMapping("gate_status", "passed")).toThrow(/unmapped/);
  });
});

describe("modelDisplayLabel", () => {
  const entry = (evidenceState: ModelRegisterEntry["evidenceState"], catalogueAvailability: "planned" | "implemented" = "planned"): ModelRegisterEntry => ({
    catalogueAvailability,
    evidenceState,
    latestExperimentOutcome: evidenceState.startsWith("experiment_") ? (evidenceState.slice(11) as ModelRegisterEntry["latestExperimentOutcome"]) : null,
  });

  it.each([
    [null, null, "Evidence not loaded"],
    [entry("no_admitted_evidence"), null, "Research specification"],
    [entry("no_admitted_evidence", "implemented"), "active", "No admitted evidence"],
    [entry("reference_studies_only"), null, "Reference studies only"],
    [entry("experiment_not_run"), null, "Experiment not run"],
    [entry("experiment_blocked"), null, "Experiment blocked"],
    [entry("experiment_inconclusive"), null, "Experiment inconclusive"],
    [entry("experiment_failed", "implemented"), "active", "Experiment failed"],
    [entry("experiment_passed"), "active", "Synthetic experiment passed"],
    [entry("experiment_passed", "implemented"), "active", "Runnable in this project"],
  ] as const)("%j with activation %s → %s", (e, activation, label) => {
    expect(modelDisplayLabel(e, activation)).toBe(label);
  });

  it("covers every label in the closed list", () => {
    const seen = new Set<string>();
    for (const state of CI_EVIDENCE_STATES) for (const a of ["planned", "implemented"] as const) for (const act of [null, "active", "revoked", "blocked"] as const) {
      seen.add(modelDisplayLabel(entry(state, a), act));
    }
    seen.add(modelDisplayLabel(null));
    expect([...seen].sort()).toEqual([...MODEL_DISPLAY_LABELS].sort());
  });

  it("needs an active activation, an implemented entry and a passed experiment for runnable wording", () => {
    for (const act of [null, "revoked", "blocked"] as const) expect(modelDisplayLabel(entry("experiment_passed", "implemented"), act)).toBe("Synthetic experiment passed");
    expect(modelDisplayLabel(entry("experiment_passed", "planned"), "active")).toBe("Synthetic experiment passed");
    for (const state of CI_EVIDENCE_STATES.filter((s) => s !== "experiment_passed")) {
      expect(modelDisplayLabel(entry(state, "implemented"), "active")).not.toBe("Runnable in this project");
    }
  });

  it("is pure and rejects an entry whose outcome disagrees with its evidence state", () => {
    const e = entry("experiment_failed");
    const before = JSON.stringify(e);
    expect(modelDisplayLabel(e)).toBe(modelDisplayLabel(e));
    expect(JSON.stringify(e)).toBe(before);
    expect(() => modelDisplayLabel({ ...e, latestExperimentOutcome: "passed" })).toThrow(/disagrees/);
    expect(() => modelDisplayLabel({ ...entry("reference_studies_only"), latestExperimentOutcome: "passed" })).toThrow(/disagrees/);
  });

  it("carries the owner's #1255 part 1 answer, and any other state would need its own record", () => {
    expect(MODEL_LABEL_DECISION.issue).toBe(1255);
    expect(MODEL_LABEL_DECISION.part).toBe(1);
    expect(MODEL_LABEL_DECISION.state).toBe("answered");
    if (MODEL_LABEL_DECISION.state === "answered") expect(MODEL_LABEL_DECISION.reference).toMatch(/^https:\/\/github\.com\/GenerativeFinance\/gefi\/issues\/1255#issuecomment-\d+$/);
    else if (MODEL_LABEL_DECISION.state === "default applied, not decided") {
      // The register's rule (decisions.md): a default may be recorded on its date, not only after it, and cites #1250.
      expect(new Date().toISOString().slice(0, 10) >= MODEL_LABEL_DECISION.due).toBe(true);
      expect(MODEL_LABEL_DECISION.reference).toMatch(/^https:\/\/github\.com\/GenerativeFinance\/gefi\/issues\/1250#issuecomment-\d+$/);
    } else expect(MODEL_LABEL_DECISION.reference).toBeNull();
  });
});

describe("model evidence register rows (#1277)", () => {
  type Row = { experimentId: string; availability: { catalogue: string }; evidenceState: string; experiment: { status: string } | null };
  const register = JSON.parse(registerSource) as { view: string; totals: Record<string, number>; models: Row[] };
  const labels = register.models.map((row) => modelDisplayLabel(registerEntryFromRow(row)));
  const count = (label: string) => labels.filter((l) => l === label).length;

  it("gives every committed row one label, and the label counts equal the register's own totals", () => {
    expect(register.view).toBe("model-evidence-register-v1");
    expect(labels).toHaveLength(register.totals.models);
    expect(count("Synthetic experiment passed")).toBe(register.totals.experimentPassed);
    expect(count("Experiment failed")).toBe(register.totals.experimentFailed);
    expect(count("Experiment inconclusive")).toBe(register.totals.experimentInconclusive);
    expect(count("Experiment blocked")).toBe(register.totals.experimentBlocked);
    expect(count("Experiment not run")).toBe(register.totals.experimentNotRun);
    expect(count("Reference studies only")).toBe(register.totals.referenceStudiesOnly);
    expect(count("Research specification") + count("No admitted evidence")).toBe(register.totals.noAdmittedEvidence);
  });

  it("never reads a register row as runnable without a project activation", () => {
    expect(count("Runnable in this project")).toBe(0);
  });

  it("refuses a row with a disagreeing outcome, an unmapped value or a missing field", () => {
    const row = register.models.find((m) => m.evidenceState === "experiment_failed");
    if (!row) throw new Error("the register has no failed experiment to test with");
    expect(modelDisplayLabel(registerEntryFromRow(row))).toBe("Experiment failed");
    expect(() => registerEntryFromRow({ ...row, experiment: { status: "passed" } })).toThrow(/disagrees/);
    expect(() => registerEntryFromRow({ ...row, experiment: null })).toThrow(/disagrees/);
    expect(() => registerEntryFromRow({ ...row, evidenceState: "experiment_retired" })).toThrow();
    expect(() => registerEntryFromRow({ ...row, availability: { catalogue: "production" } })).toThrow();
    const { experiment: _omitted, ...withoutExperiment } = row;
    expect(() => registerEntryFromRow(withoutExperiment)).toThrow();
  });
});
