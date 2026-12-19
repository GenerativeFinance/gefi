/**
 * GF-M79 (#191) scenario narrative engine: the narrative never flips a sign or drops a unit relative to the cited
 * figure, and a comparison that is not authorised for the caller yields no draft.
 *
 * Complements scenario.test.ts (policy) and scenario-lifecycle.test.ts (revoked reads, historical receipts). Public
 * synthetic sources only; no provider, no upstream stress run, no language or comprehension evaluation. Every draft
 * here stays an unreviewed DRAFT.
 */
import { describe, expect, it } from "vitest";
import { createMemoryStore, memoryRepository } from "@gefi/db";
import type { Admission } from "@gefi/schemas/domain/common";
import type { Principal } from "../authorization.js";
import { scenarioPolicy } from "./scenario.js";
import { assembleGroundedDraft, groundSource, type GroundingPayload, type SourceBundle } from "./grounding.js";
import { groundedDraftService, type DraftContext, type GenerateInput } from "./service.js";
import { payload, period, sourceBundle } from "./test-support.js";

const tenant = "scenario-authority-tenant";
const project = "project-a";
const comparison = { comparisonId: "comparison-a", comparisonManifestDigest: "c".repeat(64) };
const reader: Admission = { subjectId: "user", tenantId: tenant, projectIds: [project], permissions: ["runs:read", "evidence:read"] };
type Kind = "delta_absolute" | "delta_percent" | "delta_percentage_point";
type Statement = { factId: string; kind: string; direction: string; value: string | null; unit: string; missingReason: string | null };

/** Baseline level and one scenario delta of `cash`, shaped like the scenario-comparison producer's facts. */
function payloads(kind: Kind, value: string | null, qualifiers: string[], baseValue = "10") {
  const baseline = payload(baseValue), scenario = payload();
  const percentMetric = kind === "delta_percentage_point";
  if (percentMetric) Object.assign(baseline.facts[0], { unit: "percent", currency: null });
  const unit = kind === "delta_absolute" ? "USD" : kind === "delta_percent" ? "percent" : "percentage_point";
  scenario.facts = [{ ...scenario.facts[0], id: "delta", metric: "cash", value, unit, currency: percentMetric ? null : "USD",
    basis: "scenario", missingReason: value === null ? "zero_baseline" : null, qualifiers: [kind, ...qualifiers] }];
  return { baseline, scenario };
}

async function ground(left: GroundingPayload, right: GroundingPayload, admission = reader, scenarioScope = { tenant, project }) {
  const baseline = await sourceBundle(tenant, project, "baseline", left, comparison);
  const scenario = await sourceBundle(scenarioScope.tenant, scenarioScope.project, "scenario", right, comparison);
  return [await groundSource(admission, baseline, project, period), await groundSource(admission, scenario, project, period)];
}

function context(): DraftContext {
  return { modelId: "00000000-0000-4000-8000-000000000079", projectId: project, period,
    units: ["USD", "breach", "percent", "percentage_point"], sourceIds: ["baseline", "scenario"],
    configuration: { ...comparison, baselineRunId: "run-baseline", scenarioRunId: "run-scenario", metric: "cash", register: "board" } };
}

const cite = (sources: Awaited<ReturnType<typeof ground>>) => ({ citations: sources[1].payload.facts.map(f =>
  ({ sourceId: "scenario", factId: f.id, unit: f.unit, currency: f.currency })), quotes: [] });

describe("GF-M79 narrative figures are the cited figures, sign and unit included", () => {
  const signed: [string, string][] = [["-2", "decrease"], ["2", "increase"], ["0", "unchanged"], ["-0.0", "unchanged"],
    ["-0.125", "decrease"], ["0.0001", "increase"], ["-1234567890.123456789", "decrease"]];
  const kinds: Kind[] = ["delta_absolute", "delta_percent", "delta_percentage_point"];
  it.each(kinds.flatMap(kind => signed.map(([value, direction]) => ({ kind, value, direction }))))(
    "$kind $value is stated as $direction with the exact source text, unit and currency",
    async ({ kind, value, direction }) => {
      const { baseline, scenario } = payloads(kind, value, ["direction_" + direction]);
      const sources = await ground(baseline, scenario), source = sources[1].payload.facts[0], plan = cite(sources);
      const statements = scenarioPolicy.validate(context(), sources, plan).statements as Statement[];
      expect(statements).toEqual([{ sourceId: "scenario", factId: "delta", kind, direction, value: source.value,
        unit: source.unit, missingReason: null, assurance: "conditional_scenario_output" }]);
      const cited = assembleGroundedDraft(sources, plan).facts.find(f => f.id === "delta")!;
      expect([cited.value, cited.unit, cited.currency]).toEqual([value, source.unit, source.currency]);
    });

  it("refuses a delta carrying both an increase and a decrease direction", async () => {
    for (const extra of [["direction_decrease", "direction_increase"], ["direction_decrease", "direction_unchanged"]]) {
      const { baseline, scenario } = payloads("delta_absolute", "-2", extra), sources = await ground(baseline, scenario);
      expect(() => scenarioPolicy.validate(context(), sources, cite(sources))).toThrow("delta_direction_ambiguous");
    }
  });

  it("states an unavailable change as unavailable, never with a sign", async () => {
    const { baseline, scenario } = payloads("delta_percent", null, ["relative_change"], "0");
    const sources = await ground(baseline, scenario);
    expect((scenarioPolicy.validate(context(), sources, cite(sources)).statements as Statement[])[0])
      .toMatchObject({ direction: "unavailable", value: null, missingReason: "zero_baseline" });
    sources[1].payload.facts[0].value = "-0.5";
    sources[1].payload.facts[0].missingReason = null;
    expect(() => scenarioPolicy.validate(context(), sources, cite(sources))).toThrow("zero_baseline_percent_unavailable");
  });

  it("refuses a change whose currency was dropped or swapped relative to the baseline figure", async () => {
    for (const currency of [null, "EUR"]) {
      const { baseline, scenario } = payloads("delta_absolute", "-2", ["direction_decrease"]);
      scenario.facts[0].currency = currency;
      const sources = await ground(baseline, scenario);
      expect(() => scenarioPolicy.validate(context(), sources, cite(sources))).toThrow("delta_unit_mismatch");
    }
  });

  it("refuses a citation that drops the currency or relabels percentage points as percent", async () => {
    const usd = payloads("delta_absolute", "-2", ["direction_decrease"]), a = await ground(usd.baseline, usd.scenario);
    expect(() => assembleGroundedDraft(a, { citations: [{ sourceId: "scenario", factId: "delta", unit: "USD", currency: null }], quotes: [] }))
      .toThrow("citation_unit_mismatch");
    const pp = payloads("delta_percentage_point", "-1.7", ["direction_decrease"]), b = await ground(pp.baseline, pp.scenario);
    expect(() => assembleGroundedDraft(b, { citations: [{ sourceId: "scenario", factId: "delta", unit: "percent", currency: null }], quotes: [] }))
      .toThrow("citation_unit_mismatch");
  });
});

describe("GF-M79 comparison sources must be authorised for the caller", () => {
  const delta = () => payloads("delta_absolute", "-2", ["direction_decrease"]);
  it.each([
    ["without runs:read", { ...reader, permissions: ["evidence:read"] }],
    ["without evidence:read", { ...reader, permissions: ["runs:read"] }],
    ["outside the project", { ...reader, projectIds: ["project-b"] }],
    ["in another tenant", { ...reader, tenantId: "other-tenant" }],
  ])("an admission %s cannot ground either side of the comparison", async (_label, admission) => {
    const { baseline, scenario } = delta();
    await expect(ground(baseline, scenario, admission)).rejects.toThrow("not_found");
  });

  it("a scenario run from another project or tenant is refused even when the caller can read it", async () => {
    const { baseline, scenario } = delta();
    await expect(ground(baseline, scenario, { ...reader, projectIds: [project, "project-b"] }, { tenant, project: "project-b" }))
      .rejects.toThrow("source_project_mismatch");
    await expect(ground(baseline, scenario, reader, { tenant: "other-tenant", project })).rejects.toThrow("not_found");
  });

  it("a third source or a self-comparison is not one pinned comparison", async () => {
    const { baseline, scenario } = delta(), sources = await ground(baseline, scenario), c = context();
    expect(() => scenarioPolicy.validate(c, [...sources, sources[1]], cite(sources))).toThrow("one_pinned_scenario_comparison_required");
    expect(() => scenarioPolicy.validate({ ...c, configuration: { ...c.configuration, scenarioRunId: "run-baseline" } }, sources, cite(sources)))
      .toThrow("one_pinned_scenario_comparison_required");
  });
});

describe("GF-M79 service: an unauthorised comparison yields no draft or record", () => {
  async function setup() {
    const state = createMemoryStore(), createdAt = new Date("2026-12-01T00:00:00Z"), users: Record<string, Principal> = {};
    for (const name of ["author", "recipient"]) {
      const user: Principal = { userId: "scenario-" + name, organizationId: tenant, subject: "scenario|" + name,
        email: name + "@example.invalid", role: name === "author" ? "analyst" : "viewer" };
      users[name] = user;
      state.users.push({ id: user.userId, email: user.email, displayName: user.userId, identitySubject: user.subject, disabledAt: null, createdAt });
      state.memberships.push({ id: "membership-" + user.userId, organizationId: tenant, userId: user.userId, role: user.role, createdAt });
    }
    const c = context();
    state.models.push({ id: c.modelId, projectId: project, organizationId: tenant, name: "Public synthetic scenario narrative",
      version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
    const adapter = memoryRepository(state);
    const repository: typeof adapter = { ...adapter, transaction: (_tenantId, work) => adapter.transaction(null, work) };
    const { baseline, scenario } = payloads("delta_absolute", "-2", ["direction_decrease"]);
    const bundles = new Map<string, SourceBundle>([
      ["baseline", await sourceBundle(tenant, project, "baseline", baseline, comparison)],
      ["scenario", await sourceBundle(tenant, project, "scenario", scenario, comparison)]]);
    const read = ["drafts:read", "runs:read", "evidence:read"];
    const permissions = new Map([[users.author.userId, [...read, "drafts:write", "drafts:export"]], [users.recipient.userId, [...read]]]);
    const withheld = new Set<string>();
    const service = groundedDraftService(repository, tenant, {
      sourceRevision: "d".repeat(40),
      resolveAdmission: (_s, actor) => ({ subjectId: actor.userId, tenantId: tenant, projectIds: [project], permissions: [...(permissions.get(actor.userId) ?? [])] }),
      loadSource: (_s, a, id) => withheld.has(a.subjectId + ":" + id) ? undefined : bundles.get(id),
      planner: async ({ sources }) => ({ citations: sources.flatMap(s => s.payload.facts.map(f => ({ sourceId: s.sourceId, factId: f.id, unit: f.unit, currency: f.currency }))), quotes: [] }),
    });
    const input: GenerateInput = { capability: "scenario-narrative-engine", context: c, question: "Explain only this identified comparison.", proofRequired: false, parentAttemptId: null };
    return { state, users, bundles, permissions, withheld, service, input };
  }

  it("control: the authorised comparison drafts the cited -2 USD decrease, unreviewed", async () => {
    const f = await setup(), generated = await f.service.generate(f.users.author, f.input);
    expect(generated.draftId).toEqual(expect.any(String));
    const exported = await f.service.export(f.users.author, generated.draftId!, f.users.recipient.subject, false);
    expect(exported).toMatchObject({ status: "draft", watermark: "DRAFT", distribution: "not_performed" });
    expect((exported.specific.statements as Statement[])[0]).toMatchObject({ direction: "decrease", value: "-2", unit: "USD" });
    expect(exported.draft.facts.find(x => x.id === "delta")).toMatchObject({ value: "-2", unit: "USD", currency: "USD" });
  });

  it.each([
    ["the author loses runs:read", (f: Awaited<ReturnType<typeof setup>>) => f.permissions.set(f.users.author.userId, ["drafts:read", "drafts:write", "evidence:read"]), "not_found"],
    ["the scenario source is withheld from the author", (f: Awaited<ReturnType<typeof setup>>) => f.withheld.add(f.users.author.userId + ":scenario"), "source_not_authorized"],
    ["the scenario run belongs to another project", async (f: Awaited<ReturnType<typeof setup>>) => {
      const moved = await sourceBundle(tenant, "project-b", "scenario", JSON.parse(Buffer.from(f.bundles.get("scenario")!.bytes).toString()), comparison);
      f.bundles.set("scenario", moved);
    }, "not_found"],
  ])("generation is refused when %s, and nothing is recorded", async (_label, change, message) => {
    const f = await setup();
    await change(f);
    await expect(f.service.generate(f.users.author, f.input)).rejects.toThrow(message);
    expect(f.state.groundedRecords).toEqual([]);
  });

  it("export is refused to a recipient who cannot read the comparison sources", async () => {
    const f = await setup(), { draftId } = await f.service.generate(f.users.author, f.input), before = f.state.groundedRecords.length;
    f.withheld.add(f.users.recipient.userId + ":scenario");
    await expect(f.service.export(f.users.author, draftId!, f.users.recipient.subject, false)).rejects.toThrow("source_not_authorized");
    f.withheld.clear();
    f.permissions.set(f.users.recipient.userId, ["drafts:read", "runs:read"]);
    await expect(f.service.export(f.users.author, draftId!, f.users.recipient.subject, false)).rejects.toThrow("not_found");
    expect(f.state.groundedRecords).toHaveLength(before);
  });
});
