// Read-only #723/#812 projection. Never imports a producer, planner, replay or scorer.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const platform = fileURLToPath(new URL("../../../", import.meta.url));
export const CALENDAR_SOURCES = {
  example: { revision: "a49e2c7d5d1305a8c900c72bc69529c6b1b0f83b", path: "platform/services/quant-engine/declarations/futures-calendar-marks-1.0.0-example.json", sha256: "03cefbe596aa6e99ae1fde56a3f638446e4ed727e373ef2e710939848a3a68a4" },
  protocol: { revision: "e67fb5c8416beca4daf0bab400dab2aa7f30372c", path: "platform/evaluation/protocols/gfm63-fixed-calendar-replay-v1.json", sha256: "70381ccf1cf6948cec0833d72e812bf9b4270a1332c90639114f4b1d0eac570c" },
  fixture: { revision: "e67fb5c8416beca4daf0bab400dab2aa7f30372c", path: "platform/evaluation/fixtures/gfm63-calendar-replay-v1.json", sha256: "0beba1500d5056a9d0d56a7774a352a0e0395608ceaa4693cef91c7d6b122c93" },
  report: { revision: "e67fb5c8416beca4daf0bab400dab2aa7f30372c", path: "platform/evaluation/results/gfm63-fixed-calendar-replay/final-attempt-1.json", sha256: "647d4e20ca63c283994386be18ceb0f0a4ac747717f8dd5fa61799c031efdf1c" },
};
const hash = (v) => createHash("sha256").update(v).digest("hex");
const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object"
  ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);
const contract = (v, sourcePointer) => ({
  contractId: v.contractId, multiplier: v.multiplier, expiryDate: v.expiryDate, exitBeforeDate: v.exitBeforeDate,
  deliveryStart: v.deliveryStart, deliveryEnd: v.deliveryEnd, sourcePointer,
  // Neither an expiry nor a delivery interval establishes these missing contract-master fields.
  settlementType: null, lastEligibleExitSession: null, deliveryRestriction: null,
});
const ledgerView = (v) => ({ modelVersion: v.modelVersion, configurationSha256: v.configurationSha256,
  currency: v.currency, underlyingUnit: v.underlyingUnit, minorDigits: v.minorDigits, dayCount: v.dayCount,
  costs: Object.fromEntries(Object.entries(v.costs).map(([key, value]) => [key, value.exactMajor])),
  entryDate: v.entryDate, exitDate: v.exitDate, entryCurve: v.entryCurve, exitCurve: v.exitCurve,
  summary: v.summary, legs: Object.values(v.legs).map((l) => ({ contractId: l.contractId, quantity: l.quantity,
    underlyingUnits: l.underlyingUnits, grossPnlMajor: l.grossPnlMajor })) });

export function buildCalendarContracts(read = (path) => readFileSync(resolve(platform, "..", path))) {
  const input = Object.fromEntries(Object.entries(CALENDAR_SOURCES).map(([key, source]) => {
    const bytes = read(source.path);
    if (hash(bytes) !== source.sha256) throw new Error(`calendar_source_mismatch:${key}`);
    return [key, JSON.parse(bytes.toString("utf8"))];
  }));
  const { example: x, fixture: f, protocol: p, report: r } = input;
  if (r.protocolSha256 !== CALENDAR_SOURCES.protocol.sha256 || r.registration.commit !== "c7bbb238b558c3f6395b82cfa93fbe20cdc46e75"
    || r.experimentId !== "GF-M63-SYN-ROLL" || x.output.modelVersion !== "futures-calendar-marks-1.0.0") throw new Error("calendar_source_identity_mismatch");
  const controls = JSON.parse(read("platform/evaluation/fixtures/gfm63-contract-reader-controls-v1.json"));
  const records = [{ id: "signed-marks-example", sourceKind: "example", sourcePointer: "/input", currency: x.input.currency,
    underlyingUnit: x.input.underlyingUnit, entryDate: x.input.entryDate, exitDate: x.input.exitDate, plannedRollDate: null,
    contracts: [contract(x.input.near, "/input/near"), contract(x.input.far, "/input/far")], retainedStatus: "computed_provisional",
    reason: null, completedNetMajor: x.output.summary.exactNetMajor, completedGrossMajor: x.output.summary.exactGrossMajor,
    completedCostsMajor: x.output.summary.exactCostsMajor, openContracts: null, knownCostsThroughBlockMajor: null,
    financialEvidence: { minorDigits: x.input.minorDigits, costs: Object.fromEntries(Object.entries(x.output.costs).map(([key, value]) => [key, value.exactMajor])), marks: [], attribution: null },
    ledgerViews: [ledgerView(x.output)] }, ...f.episodes.map((e, i) => {
      const o = r.evaluation.observations.find((v) => v.id === e.id);
      if (!o) throw new Error(`calendar_result_missing:${e.id}`);
      return { id: e.id, sourceKind: "fixture", sourcePointer: `/episodes/${i}`, currency: e.currency, underlyingUnit: e.underlyingUnit,
        entryDate: e.marks[0].date, exitDate: e.marks.at(-1).date, plannedRollDate: o.entryDecision?.plan?.rollDate ?? null,
        contracts: Object.entries(e.contracts).map(([key, v]) => contract(v, `/episodes/${i}/contracts/${key}`)),
        retainedStatus: o.status, reason: o.reason ?? null, completedNetMajor: o.strategy?.summary?.netMajor ?? null,
        completedGrossMajor: o.strategy?.summary?.grossMajor ?? null, completedCostsMajor: o.strategy?.summary?.totalCostsMajor ?? null,
        openContracts: o.openContracts ?? null, knownCostsThroughBlockMajor: o.knownCostsThroughBlockMajor ?? null,
        financialEvidence: { minorDigits: e.minorDigits, costs: o.strategy?.costs ?? null, marks: e.marks,
          attribution: o.strategy ? { grossMajor: o.strategy.attribution.grossMarkToMidPnl.exact, costsMajor: o.strategy.attribution.totalCost.exact,
            netMajor: o.strategy.attribution.netPnl.exact, costScope: "crossing_and_fees_only" } : null },
        ledgerViews: (o.strategy?.ledgers ?? (o.partialMarkLedger ? [o.partialMarkLedger] : [])).map(ledgerView) };
    })];
  const payload = { schema: "gefi.web.calendar-contracts.v2", sources: CALENDAR_SOURCES,
    producerVersion: "futures-calendar-marks-1.0.0", attributionVersion: "calendar-spread-attribution-1.0.0",
    study: { experimentId: r.experimentId, status: r.status, registration: r.registration.commit,
      empiricalStatus: "not_run", admission: r.evaluation.admission, descriptive: r.evaluation.descriptive, rule: p.rule },
    records, controls };
  return { payload, payloadSha256: hash(canonical(payload)) };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const path = resolve(platform, "apps/web/src/lib/m8/calendar-contracts-evidence.json");
  writeFileSync(path, JSON.stringify(buildCalendarContracts(), null, 1) + "\n"); console.log(`wrote ${path}`);
}
