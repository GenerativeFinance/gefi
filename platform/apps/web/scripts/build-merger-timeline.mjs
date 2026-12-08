// Copies the exact #823 archive into a bounded browser extract. No producer/scorer imports or execution.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
export const SOURCES = {
  protocol: { path: "platform/evaluation/protocols/gfm61-merger-availability-v1.json", sha256: "6da379fc2d0cc9b8e7ea4ef8502e52df1d3288c4cfdf33cac7b168dbacae6879" },
  report: { path: "platform/evaluation/results/gfm61-merger-availability-v1.json", sha256: "14fea334358a814d331eca0d3532bf04b85003d0ab9633ce5549dfd2202e23fc" },
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object"
  ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);

export function buildMergerTimeline(read = (path) => readFileSync(resolve(root, "..", path))) {
  const parsed = Object.fromEntries(Object.entries(SOURCES).map(([key, source]) => {
    const bytes = read(source.path);
    if (hash(bytes) !== source.sha256) throw new Error(`merger_source_mismatch:${key}`);
    return [key, JSON.parse(bytes.toString("utf8"))];
  }));
  const { protocol: p, report: r } = parsed;
  if (r.protocolSha256 !== SOURCES.protocol.sha256 || p.studyId !== r.studyId || p.attemptId !== r.attemptId
    || r.registrationCommit !== "f90354f8d26ea4f48c69d14dc84a2ed0e7dec3e9" || p.producer.version !== "merger-arbitrage-spread-1.0.0")
    throw new Error("merger_archive_identity_mismatch");
  const decode = (kind, values) => Object.fromEntries(p.rowFormats[kind].map((name, i) => [name, values[i]]));
  const payload = {
    schema: "gefi.web.merger-timeline.v1", studyId: p.studyId, attemptId: p.attemptId,
    registrationCommit: r.registrationCommit, sourceRevision: "b80cdbbf3195b02f6cd059d795f1562417a49735",
    producer: p.producer, sources: SOURCES, dataClass: r.dataClass, empiricalStatus: r.empiricalStatus,
    labelCutoff: r.labelCutoff, status: r.status, measured: r.measured, unmeasured: r.unmeasured,
    scenarioAssumptions: p.scenarioAssumptions, counts: p.criteria,
    // Keep the scoring records intact, including exact fractions, history membership and denominators.
    brier: r.brier,
    deals: p.deals.map((d, index) => {
      const observed = r.deals[d.id];
      const signal = observed.signal;
      return {
        id: d.id, caseNumber: index + 1, cutoff: d.cutoff,
        terms: d.terms.map((row, i) => ({ ...decode("terms", row), sourcePointer: `/deals/${index}/terms/${i}` })),
        schedule: d.schedule.map((row, i) => ({ ...decode("schedule", row), sourcePointer: `/deals/${index}/schedule/${i}` })),
        market: { ...decode("market", d.market), sourcePointer: `/deals/${index}/market` },
        terminal: { ...decode("terminal", d.terminal), sourcePointer: `/deals/${index}/terminal` },
        retained: signal ? {
          modelVersion: signal.modelVersion, cutoff: signal.informationCutoff, activeTermsId: signal.activeTermsId,
          signalSha256: observed.signalSha256, configurationSha256: signal.configurationSha256,
          sourceIdentityStatus: signal.sourceIdentityStatus, signalStatus: signal.signalStatus,
          consideration: signal.spread.considerationPerShare.exact, spread: signal.spread.spreadPerShare.exact,
          closeNet: observed.economics.closeNetPerShare.exact, failureNet: observed.economics.failureNetPerShare.exact,
          sourcePointer: `/deals/${d.id}/signal`, quoteDate: signal.input.market.quoteDate,
        } : null,
        signalUnavailable: observed.signalUnavailable, unscoredReason: observed.unscoredReason,
      };
    }),
  };
  return { payload, payloadSha256: hash(canonical(payload)) };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const target = resolve(root, "apps/web/src/lib/m8/merger-timeline-evidence.json");
  writeFileSync(target, JSON.stringify(buildMergerTimeline(), null, 2) + "\n");
  console.log(`wrote ${target}`);
}
