import { canonical } from "@gefi/schemas/domain/common";
import { z } from "zod";

const num = z.number().finite();
const ratio = z.object({ numerator: z.string().regex(/^-?\d+$/), denominator: z.string().regex(/^[1-9]\d*$/) });
const factor = z.object({ id: z.string(), weight: z.string(), direction: z.enum(["higher_better", "lower_better"]) });
const input = z.object({
  asOfDate: z.string(), weightsApprovedBy: z.string(), factors: z.array(factor),
  policy: z.object({ winsorizeLowerQuantile: z.string(), winsorizeUpperQuantile: z.string(), standardization: z.string(),
    sectorNeutral: z.boolean(), minimumFactorCoverage: num, missingPolicy: z.string(), maxObservationAgeDays: num }),
  observations: z.array(z.object({ securityId: z.string(), factor: z.string(), value: z.string(),
    publishedDate: z.string(), periodEnd: z.string(), sourceId: z.string() })),
}).passthrough();
const row = z.object({ id: z.string(), sector: z.string(), score: num, rank: num,
  contributions: z.record(z.string(), num), effectiveWeights: z.record(z.string(), ratio),
  coverage: z.object({ available: num, required: num }), sources: z.record(z.string(), z.string()) });
const output = z.object({ model: z.literal("GF-M67"), modelVersion: z.literal("multifactor-ranking-1.0.0"),
  configurationSha256: z.string(), asOfDate: z.string(), scoreUnit: z.literal("dimensionless_weighted_zscore_sum"),
  rankUnit: z.literal("ordinal_1_is_highest_score_competition_ties"), probabilityInterpretation: z.literal("none"),
  experimentStatus: z.literal("not_run"), ranking: z.array(row), rankedOrder: z.array(z.string()),
  tieGroups: z.array(z.array(z.string())), excluded: z.array(z.object({ id: z.string(), reason: z.string(),
    availableFactors: z.array(z.string()).optional() })), input,
  normalisation: z.array(z.object({ group: z.string(), factor: z.string(), count: num, lowerClip: num, upperClip: num,
    mean: num, standardDeviation: num, degenerate: z.boolean(), clippedCount: num })),
}).passthrough();
export type FactorRecord = { id: string; label: string; source: { path: string; sha256: string; bytes: number };
  caseId: string; reference: string; input: unknown; observed: unknown; configurationSha256: string; outputSha256: string };
export type FactorCatalog = { records: FactorRecord[] };

export async function factorPayloadSha(value: unknown) {
  // Native binary64 outputs can contain -0.0. JSON transport maps this to0;
  // preserve source-file bytes separately and normalize only this readback digest.
  const zero = (x: unknown): unknown => typeof x === "number" && Object.is(x,-0) ? 0 :
    Array.isArray(x) ? x.map(zero) : x && typeof x === "object" ?
      Object.fromEntries(Object.entries(x).map(([k,v]) => [k,zero(v)])) : x;
  const bytes = new TextEncoder().encode(canonical(zero(value)));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), x => x.toString(16).padStart(2, "0")).join("");
}

/** Validate one selected archived result, never apply the currently selected policy to an old result. */
export async function factorContributionView(catalog: FactorCatalog, selectedId: string, supplied?: FactorRecord) {
  const expected = catalog.records.find(r => r.id === selectedId);
  try {
    if (!expected) throw new Error("The selected factor result is missing. Choose an available recorded case.");
    const record = supplied ?? expected;
    if (record.id !== expected.id || record.caseId !== expected.caseId ||
        canonical(record.source) !== canonical(expected.source) ||
        record.configurationSha256 !== expected.configurationSha256 || record.outputSha256 !== expected.outputSha256 ||
        await factorPayloadSha(record.input) !== expected.configurationSha256 ||
        await factorPayloadSha(record.observed) !== expected.outputSha256)
      throw new Error("The selected report, case, configuration or result payload does not match the retained identity.");
    const request = input.parse(record.input);
    if (typeof record.observed === "object" && record.observed && "errorCode" in record.observed)
      return { status: "refused" as const, record, reason: String(record.observed.errorCode) };
    const result = output.parse(record.observed);
    if (result.configurationSha256 !== expected.configurationSha256 || canonical(result.input) !== canonical(record.input) ||
        result.asOfDate !== request.asOfDate) throw new Error("The retained model result refers to a different input or cutoff.");
    const factors = request.factors.map(f => f.id);
    const ranked = [...result.ranking].sort((a,b) => b.score-a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (canonical(ranked.map(r => r.id)) !== canonical(result.rankedOrder) ||
        canonical(result.ranking.map(r => r.id)) !== canonical(result.rankedOrder))
      throw new Error("Rank order is inconsistent with the retained scores.");
    const rows = ranked.map((r,index) => {
      const sum = Object.values(r.contributions).reduce((a,b) => a+b, 0);
      if (Math.abs(sum-r.score) > 1e-12 || Object.keys(r.contributions).some(f => !factors.includes(f)) ||
          canonical(Object.keys(r.contributions).sort()) !== canonical(Object.keys(r.effectiveWeights).sort()) ||
          r.rank !== (index && r.score === ranked[index-1].score ? ranked[index-1].rank : index+1))
        throw new Error("Factor contributions or competition ranks do not reconcile.");
      return { ...r, contributionSum: sum, residual: sum-r.score, factors: request.factors.map(f => {
        const present = Object.hasOwn(r.contributions, f.id);
        const w = r.effectiveWeights[f.id];
        return { id: f.id, requestedWeight: f.weight, effectiveWeight: w ?? null,
          contribution: present ? r.contributions[f.id] : null, sourceId: r.sources[f.id] ?? null,
          reason: present ? null : missingFactorReason(request, r.id, f.id) };
      }) };
    });
    const groups = [...new Set(ranked.map(r => r.rank))].map(k => ranked.filter(r => r.rank===k).map(r => r.id)).filter(g => g.length>1);
    if (canonical(groups) !== canonical(result.tieGroups)) throw new Error("Retained tied-rank groups do not match the scores.");
    return { status: "bound" as const, record, request, result, rows,
      policyVersion: null, configurationSha256: result.configurationSha256,
      weightingSha256: await factorPayloadSha(request.factors), policySha256: await factorPayloadSha(request.policy) };
  } catch (e) {
    return { status: "unavailable" as const, reason: e instanceof z.ZodError ? "The retained factor result is missing required model-specific fields." :
      e instanceof Error ? e.message : "Factor result unavailable." };
  }
}

function missingFactorReason(request: z.infer<typeof input>, id: string, f: string) {
  const records = request.observations.filter(o => o.securityId === id && o.factor === f);
  if (!records.length) return "No observation supplied for this factor; omitted, not a zero contribution. Remaining available weights are renormalized.";
  const published = records.filter(o => o.publishedDate <= request.asOfDate);
  if (!published.length) return "Not published by the selected as-of cutoff; excluded from this result.";
  if (published.every(o => (Date.parse(request.asOfDate)-Date.parse(o.publishedDate))/86400000 > request.policy.maxObservationAgeDays))
    return "All supplied observations are older than the selected maximum observation age.";
  return "No contribution retained for this factor; reason unavailable in the source. Do not infer a zero.";
}
