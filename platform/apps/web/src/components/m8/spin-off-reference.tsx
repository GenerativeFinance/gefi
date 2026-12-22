import { formatMinor } from "@/lib/m8/report-format";
import study from "../../../../../services/quant-engine/tests/reference_studies/spin-off-2026-12-04-observed.json";
import delay from "../../../../../services/quant-engine/tests/spin-off-delay-diagnostic.json";

const repo = "https://github.com/GenerativeFinance/gefi";
const labels: Record<string, string> = {
  "reference-separation": "Worked separation · revenue allocation",
  "usage-largest-remainder": "Usage allocation · same standalone assumptions",
  "shortened-transition": "Shorter transition services",
  "spin-funding-deficit": "SpinCo funding shortfall",
  "pool-overallocation": "Rejected · shared pool overallocated",
  "missing-reported-cost": "Rejected · historical cost does not reconcile",
};

export function SpinOffReference() {
  return (
    <section className="card col" aria-labelledby="spin-off-heading" style={{ minWidth: 0 }}>
      <h3 id="spin-off-heading">GF-M25 Spin-Off Model · recorded reference evidence</h3>
      <p className="sm">Public synthetic operating cash cases from spin-off-1.0.0. Project execution requires an authorized activation. Realized standalone costs and forecast accuracy are unmeasured.</p>
      <p className="sm">Historical allocations use the stated drivers. Forecast costs use explicit standalone assumptions. Stranded cost is already included in Parent cost, and the transition fee received by Parent is paid by SpinCo.</p>
      {study.cases.map(({ id, input, observed, reference }) => (
        <details key={id}>
          <summary className="sm b">{labels[id] ?? id}</summary>
          {"errorCode" in observed ? (
            <p className="sm">Forecast unavailable. The producer rejected <code>{observed.field}</code> with <code>{observed.errorCode}</code>.</p>
          ) : (
            <>
              {observed.computationStatus === "blocked_funding" && <p className="sm">Funding shortfall. Retained diagnostics are shown below.</p>}
              <p className="sm">Transition services from {input.transitionStartDate} to {input.transitionEndExclusive} (exclusive).</p>
              <div className="tw" tabIndex={0} role="region" aria-label="Historical shared cost allocations">
                <table className="tbl sm">
                  <caption>Historical shared cost allocations</caption>
                  <thead><tr><th scope="col">Pool</th><th scope="col">Basis</th><th scope="col">Pool cost</th><th scope="col">Parent</th><th scope="col">SpinCo</th></tr></thead>
                  <tbody>{observed.historicalAllocations!.map((row) => {
                    const money = (value: string) => formatMinor(value, input.minorDigits, input.currency);
                    const pool = input.pools.find((pool) => pool.id === row.id);
                    return <tr key={row.id}><th scope="row">{row.id}</th><td>{row.basis} ({pool?.parentDriver} / {pool?.spinDriver})</td><td>{pool ? money(pool.costMinor) : "Unavailable"}</td><td>{money(row.parentAllocatedMinor)}</td><td>{money(row.spinAllocatedMinor)}</td></tr>;
                  })}</tbody>
                </table>
              </div>
              {observed.periods!.map((row, index) => {
                const period = input.periods[index];
                const money = (value: string) => formatMinor(value, input.minorDigits, input.currency);
                const eliminated = period.poolOutcomes.reduce((total, pool) => total + BigInt(pool.eliminatedMinor), 0n).toString();
                return <div key={row.endExclusive} className="tw" tabIndex={0} role="region" aria-label={`Operating cash bridge to ${row.endExclusive}`}>
                  <table className="tbl sm">
                    <caption>Operating cash bridge · period ending {row.endExclusive} (exclusive)</caption>
                    <thead><tr><th scope="col">Measure</th><th scope="col">Amount</th></tr></thead>
                    <tbody>{[
                      ["Original perimeter", row.unseparatedOperatingCashMinor],
                      ["Eliminated shared cost", eliminated],
                      ["Less new SpinCo cost", period.spinNewCostMinor],
                      ["Less Parent one-time cost", period.parentOneTimeCostMinor],
                      ["Less SpinCo one-time cost", period.spinOneTimeCostMinor],
                      ["Net separation adjustment", row.documentedSeparationAdjustmentMinor],
                      ["Parent operating cash", row.parentOperatingCashMinor],
                      ["SpinCo operating cash", row.spinOperatingCashMinor],
                      ["Reconciliation residual", row.combinedResidualMinor],
                      ["Stranded within Parent cost", row.parentStrandedCostMinor],
                      ["Transition fee from SpinCo to Parent", row.transitionFeeMinor],
                      ["Parent closing cash", row.parentClosingCashMinor],
                      ["SpinCo closing cash", row.spinClosingCashMinor],
                      ["Parent funding gap", row.parentFundingGapMinor],
                      ["SpinCo funding gap", row.spinFundingGapMinor],
                    ].map(([name, amount]) => <tr key={name}><th scope="row">{name}</th><td>{money(amount)}</td></tr>)}</tbody>
                  </table>
                </div>;
              })}
            </>
          )}
          <p className="xs">{reference}</p>
        </details>
      ))}
      <details>
        <summary className="sm b">Delayed separation · standalone costs unresolved</summary>
        <p className="sm">Synthetic development check. Moving the transition start to {delay.transitionStartDate} while removing the unresolved standalone pool outcome leaves the forecast unavailable. The producer requires that outcome first (<code>{delay.errorCode}</code>). No cash values were produced.</p>
      </details>
      <p className="xs"><a href={`${repo}/blob/main/platform/services/quant-engine/tests/reference_studies/spin-off-2026-12-04-observed.json`}>Frozen reference cases and checks</a> · <a href={`${repo}/blob/main/platform/docs/financial/separation-models.md`}>Version and limitations</a></p>
    </section>
  );
}
