// Extracts exact admitted synthetic #820 records; never imports or runs the scanner/replay/scorer.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const platform = fileURLToPath(new URL("../../../", import.meta.url));
export const FX_SOURCES = {
  protocol: { path: "platform/evaluation/protocols/gfm62-fx-paper-replay-v1.json", sha256: "dd4b01035a68b1a48fb35ce182d5a72e3adf9314a63572ce42d2671568984c64" },
  report: { path: "platform/evaluation/results/gfm62-fx-paper-replay-v1.json", sha256: "b4a6d7e6fbbcb90802f5c171397a811c52f17cace949839c7b93c1f65ca63d4b" },
};
const hash = (v) => createHash("sha256").update(v).digest("hex");
const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object"
  ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);
const exact = (v) => v.exact;
const fields = (v, keys) => Object.fromEntries(keys.map((k) => [k, exact(v[k])]));
const ledger = (v) => ({
  legs: v.legs.map((l) => ({ from: l.from, to: l.to, quoteId: l.quoteId, feeCurrency: l.feeCurrency,
    ...fields(l, ["debit", "grossOutput", "feeInOutputCurrency", "netCredit"]) })),
  walletByCurrency: Object.fromEntries(Object.entries(v.walletByCurrency).map(([currency, wallet]) =>
    [currency, fields(wallet, ["allocatedOpening", "debited", "grossReceived", "feesPaid", "closingBalance"])])),
  returnedStartCurrency: exact(v.returnedStartCurrency),
  residualInventory: Object.fromEntries(Object.entries(v.residualInventory).map(([currency, v]) => [currency, exact(v)])),
  cashDifferenceExcludingResidual: exact(v.cashDifferenceExcludingResidual),
});

export function buildFxCashBridge(read = (path) => readFileSync(resolve(platform, "..", path))) {
  const parsed = Object.fromEntries(Object.entries(FX_SOURCES).map(([key, source]) => {
    const bytes = read(source.path);
    if (hash(bytes) !== source.sha256) throw new Error(`fx_archive_source_mismatch:${key}`);
    return [key, JSON.parse(bytes.toString("utf8"))];
  }));
  const { protocol: p, report: r } = parsed;
  if (r.protocolSha256 !== FX_SOURCES.protocol.sha256 || p.studyId !== r.studyId || p.attemptId !== r.attemptId
    || p.producer.version !== "fx-triangular-cycle-1.0.0" || r.registrationCommit !== "518dd945379890f936de678902eb60cf6bad36b1"
    || p.baseInput.startAmount !== "1000" || p.baseInput.startCurrency !== "USD") throw new Error("fx_archive_identity_mismatch");
  const records = Object.entries(r.cases).flatMap(([caseId, c]) => {
    const common = { caseId, producerVersion: p.producer.version, origin: "retained_archive_synthetic", startCurrency: "USD",
      requested: { numerator: "1000", denominator: "1" }, grossBeforeFeesEnd: null };
    if (!c.cycles) return [{ ...common, id: `${caseId}:unavailable`, sourcePointer: `/cases/${caseId}`,
      path: null, allocated: null, unallocated: null, quoteState: c.quoteFeasibility.status, diagnosticOnly: true,
      nativeNetBps: null, ledger: null, unavailableReason: `${c.publicError.code}; ${c.inverseError.code}: ${c.inverseError.field}` }];
    return c.cycles.flatMap((cycle, i) => {
      const base = { ...common, path: cycle.observed.path, allocated: exact(cycle.observed.executedStartNotional),
        unallocated: exact(cycle.quoteFeasibility.requestedButUnallocatedStartCurrency), quoteState: cycle.quoteFeasibility.status,
        diagnosticOnly: cycle.quoteFeasibility.diagnosticOnly, nativeNetBps: exact(cycle.observed.netBps), unavailableReason: null };
      const full = { ...base, id: `${caseId}:${i}:full`, sourcePointer: `/cases/${caseId}/cycles/${i}/fullLedger`, ledger: ledger(cycle.fullLedger) };
      return [full, ...cycle.partialLedgers.map((v, j) => ({ ...base, id: `${caseId}:${i}:partial:${j}`,
        sourcePointer: `/cases/${caseId}/cycles/${i}/partialLedgers/${j}`, ledger: ledger(v) }))];
    });
  });
  const payload = { schema: "gefi.web.fx-cash-bridge.v1", sourceRevision: "ca2ff6851c4a34675ed9725d593ea6338080dbf5",
    studyId: r.studyId, attemptId: r.attemptId, registrationCommit: r.registrationCommit, sources: FX_SOURCES,
    declarationSha256: r.declarationSha256, producer: p.producer, dataClass: r.dataClass, empiricalStatus: r.empiricalStatus,
    status: r.status, measured: r.measured, unmeasured: r.unmeasured, records };
  return { payload, payloadSha256: hash(canonical(payload)) };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const path = resolve(platform, "apps/web/src/lib/m8/fx-cash-bridge-evidence.json");
  writeFileSync(path, JSON.stringify(buildFxCashBridge(), null, 1) + "\n");
  console.log(`wrote ${path}`);
}
