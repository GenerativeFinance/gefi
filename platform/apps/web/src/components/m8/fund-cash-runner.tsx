"use client";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { canonical } from "@gefi/schemas/domain/common";
import { type ProjectModelVersion } from "@/lib/m8/project-model-registry";
import { checkFundRun, checkFundBytes, fundMoney, fundMultiple, fundColumns, type FundRun, type FundOutput } from "@/lib/m8/fund-cash";
import example from "@/lib/m8/fund-cash-example.json";

const button = "rounded-md border border-slate-500 px-3 py-2 text-sm disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const inputClass = "block w-full min-w-0 rounded border border-slate-500 bg-slate-950 p-2 text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const modelsSchema = z.object({ items: z.array(z.object({ id: z.uuid(), projectId: z.string().nullable(), name: z.string(), version: z.number().int().positive() })) });

function FundPacing({ output }: { output: FundOutput }) {
  const keys = ["paidCallsMinor", "investmentsMinor", "portfolioDistributionsMinor", "lpDistributionsMinor"] as const;
  const labels = ["Paid LP calls", "Portfolio purchases", "Portfolio receipts", "LP distributions"];
  const colors = ["#67e8f9", "#c4b5fd", "#fcd34d", "#86efac"];
  const sums = keys.map(() => 0n);
  const series = output.cashFlowTable.map(row => keys.map((key, i) => sums[i] += BigInt(row[key])));
  const maximum = sums.reduce((a, b) => a > b ? a : b, 1n);
  const dates = output.cashFlowTable.map(row => Date.parse(row.postingDate + "T00:00:00Z"));
  const first = dates[0], span = dates[dates.length - 1] - first || 1;
  return <figure className="space-y-2 rounded border border-slate-700 p-3">
    <figcaption className="font-semibold">Cumulative fund pacing · {output.currency}</figcaption>
    <svg viewBox="0 0 720 210" className="h-auto w-full" role="img" aria-labelledby="fund-pacing-title fund-pacing-description">
      <title id="fund-pacing-title">Cumulative calls, investments and distributions</title>
      <desc id="fund-pacing-description">Dated baseline forecast. Each line begins at the first posting date; exact period amounts and cash requirements are in the table below. The plot is not a probability forecast.</desc>
      <path d="M16 10V180H704" fill="none" stroke="#64748b" />
      {keys.map((key, i) => <polyline key={key} points={series.map((values, j) => `${16 + (dates[j] - first) / span * 688},${180 - Number(values[i] * 1000000n / maximum) / 1000000 * 164}`).join(" ")} fill="none" stroke={colors[i]} strokeWidth="2" strokeDasharray={i % 2 ? "6 3" : undefined} />)}
      <text x="16" y="202" fill="#cbd5e1" fontSize="12">{output.cashFlowTable[0].postingDate}</text>
      <text x="704" y="202" textAnchor="end" fill="#cbd5e1" fontSize="12">{output.cashFlowTable.at(-1)?.postingDate}</text>
    </svg>
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">{labels.map((label, i) => <li key={label} style={{ color: colors[i] }}>{label}: {fundMoney(sums[i].toString(), output.currency, output.minorDigits)} cumulative</li>)}</ul>
  </figure>;
}

export function FundCashRunner({ projectId, detail, recheck }: { projectId: string; detail: ProjectModelVersion; recheck: () => void }) {
  const [models, setModels] = useState<z.infer<typeof modelsSchema>["items"]>([]);
  const [selected, setSelected] = useState("");
  const [text, setText] = useState(JSON.stringify(example, null, 2));
  const [result, setResult] = useState<{ run: FundRun; output: FundOutput; submitted: string } | null>(null);
  const [busy, setBusy] = useState(false), [downloading, setDownloading] = useState(false), [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true), [loadAttempt, setLoadAttempt] = useState(0);
  const [lpOpen, setLpOpen] = useState(false), [timingOpen, setTimingOpen] = useState(false);
  const sequence = useRef(0), downloadSequence = useRef(0);
  const pending = useRef<{ body: string; key: string } | null>(null);
  const currentRequest = useRef<AbortController | null>(null), currentDownload = useRef<AbortController | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const available = detail.execution?.status === "available";
  const model = models.find(m => m.id === selected);
  const authorize = (response: Response) => {
    if ([401, 403, 404].includes(response.status)) { setResult(null); setModels([]); recheck(); }
  };
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setMessage("");
    fetch("/api/control/v1/models", { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Saved fund plans could not be read. Check access again.");
      const data = modelsSchema.parse(await response.json());
      if (!controller.signal.aborted) { const rows = data.items.filter(m => m.projectId === projectId); setModels(rows); setSelected(rows[0]?.id ?? ""); }
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [projectId, loadAttempt]);
  // A new result takes the focus once its heading is on the page. The next frame can come before that.
  useEffect(() => { if (result) heading.current?.focus(); }, [result]);
  useEffect(() => () => { sequence.current++; downloadSequence.current++; currentRequest.current?.abort(); currentDownload.current?.abort(); }, []);
  const invalidate = () => { sequence.current++; downloadSequence.current++; currentRequest.current?.abort(); currentDownload.current?.abort(); setBusy(false); setDownloading(false); setResult(null); pending.current = null; };
  async function run() {
    if (!available || !model || busy) return;
    const current = ++sequence.current, controller = new AbortController(); currentRequest.current = controller;
    setBusy(true); setMessage("");
    try {
      const assumptions = JSON.parse(text);
      if (!assumptions || typeof assumptions !== "object" || Array.isArray(assumptions)) throw new Error("Enter a fund assumption object.");
      const body = canonical({ modelId: model.id, modelVersion: model.version, input: assumptions, proofRequired: false });
      const request = pending.current?.body === body ? pending.current : { body, key: crypto.randomUUID() };
      pending.current = request;
      const response = await fetch(`/api/control/v1/projects/${encodeURIComponent(projectId)}/model-registry/fund-cash-model-1_0_0/runs`, {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": request.key }, body, signal: controller.signal });
      if (current !== sequence.current) return;
      authorize(response);
      if (!response.ok) throw new Error(response.status === 409 ? "This activation or saved revision changed. Recheck execution and access before another run."
        : "The request was not confirmed. Retry the same assumptions with the same request identity; it may already have completed.");
      const record = await checkFundRun(await response.json(), projectId, assumptions, model.id, model.version);
      if (current !== sequence.current) return;
      if (record.result.wire.status !== "passed" || !record.receipt || !record.artifact) throw new Error(`Attempt ${record.attempt.id}: ${record.result.wire.status} — ${record.result.wire.reason ?? "no accepted artifact"}.`);
      const artifact = await fetch(`/api/control${record.artifact.uri}`, { cache: "no-store", signal: controller.signal });
      if (current !== sequence.current) return;
      authorize(artifact);
      if (!artifact.ok) throw new Error("The run was recorded, but its bytes are unavailable. Retry the same request to recover its receipt.");
      const output = await checkFundBytes(new Uint8Array(await artifact.arrayBuffer()), record);
      if (current !== sequence.current) return;
      pending.current = null; // A later deliberate run is new; only unconfirmed requests reuse a key.
      setResult({ run: record, output, submitted: text }); setMessage("Forecast recorded; artifact identity verified. This is a calculation, not approval of the fund plan.");
    } catch (error) {
      if (current === sequence.current) { setMessage(error instanceof Error ? error.message : "The request could not be confirmed."); requestAnimationFrame(() => statusRef.current?.focus()); }
    } finally { if (current === sequence.current) setBusy(false); }
  }
  async function download() {
    if (!result?.run.artifact || downloading) return;
    const saved = result, current = ++downloadSequence.current, controller = new AbortController(); currentDownload.current = controller;
    setDownloading(true); setMessage("");
    try {
      const response = await fetch(`/api/control${saved.run.artifact!.uri}`, { cache: "no-store", signal: controller.signal });
      if (current !== downloadSequence.current) return;
      authorize(response);
      if (!response.ok) throw new Error("Download unavailable under current access. No file was saved; check access and retry.");
      const bytes = new Uint8Array(await response.arrayBuffer()); await checkFundBytes(bytes, saved.run);
      if (current !== downloadSequence.current) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = `GF-M39-${saved.run.runId}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000); setMessage(`Saved the artifact for run ${saved.run.runId}.`);
    } catch (error) { if (current === downloadSequence.current) { setMessage(error instanceof Error ? error.message : "Download failed."); requestAnimationFrame(() => statusRef.current?.focus()); } }
    finally { if (current === downloadSequence.current) setDownloading(false); }
  }
  const output = result?.output;
  const money = (value: string) => output ? fundMoney(value, output.currency, output.minorDigits) : value;
  return <section aria-labelledby="fund-run-heading" className="space-y-4" data-testid="fund-cash-runner">
    <h3 id="fund-run-heading" className="text-xl font-semibold">Fund cash-flow forecast</h3>
    <p className="text-sm">Real owner-API calculation over your supplied assumptions. Runs and artifact bytes are retained by the configured service; access is checked again when requesting or downloading a result. The starting example is synthetic, not your fund&apos;s data.</p>
    <label htmlFor="fund-plan" className="block font-semibold">Workspace model revision</label>
    <select id="fund-plan" className={inputClass} value={selected} disabled={loading || busy || downloading} onChange={e => { invalidate(); setSelected(e.target.value); }}>
      {!models.length && <option value="">{loading ? "Loading authorized models…" : "No saved model in this project"}</option>}
      {models.map(m => <option key={m.id} value={m.id}>{m.name} · revision {m.version}</option>)}
    </select>
    {!models.length && !loading && <button className={button} onClick={() => setLoadAttempt(n => n + 1)}>Retry saved plans</button>}
    <p id="fund-assumptions-help" className="text-sm">The selected model revision supplies workspace context. Assumptions below are submitted and retained with this run; this editor neither loads them from nor saves changes to that model revision. Enter monetary amounts as strings in one currency&apos;s minor units. Fees are explicit or original-commitment ACT/365F. Posting dates net each period&apos;s cash on that date; liquidity is checked only at period close. Other assets, accrued liabilities and accrued carry are additional terminal balances, not amounts already included in closing cash. No LPA waterfall or borrowing terms are inferred.</p>
    <label htmlFor="fund-assumptions" className="block font-semibold">Fund assumptions (JSON)</label>
    <textarea id="fund-assumptions" aria-describedby="fund-assumptions-help" rows={14} spellCheck={false} className={`${inputClass} font-mono text-xs`} value={text} disabled={busy || downloading} onChange={e => setText(e.target.value)} />
    <div className="flex flex-wrap gap-2">
      <button className={button} disabled={busy || downloading} onClick={() => setText(JSON.stringify(example, null, 2))}>Restore synthetic starting example</button>
      <button className={button} disabled={busy || downloading} onClick={() => { try { const c = JSON.parse(text); c.mode = "seeded_timing"; c.timing = { seed: "9007199254740993", scenarioCount: 4, investmentDelays: [{ delayPeriods: 0, weight: "1" }], distributionDelays: [{ delayPeriods: 1, weight: "1" }], quantiles: ["0.5", "1"] }; setText(JSON.stringify(c, null, 2)); } catch { setMessage("Correct the assumption JSON before adding scenarios."); statusRef.current?.focus(); } }}>Assume one-period late exits</button>
      <button className={button} disabled={!available || !model || busy || downloading} onClick={run}>{busy ? "Calculating and verifying…" : "Run fund forecast"}</button>
    </div>
    {!available && <p>Execution is unavailable. A current activation and matching runtime are required.</p>}
    <p ref={statusRef} tabIndex={-1} role="status" className="break-words focus:outline focus:outline-2 focus:outline-cyan-300">{message}</p>
    {output && result && <section className="space-y-4" aria-labelledby="fund-result-heading">
      <h4 id="fund-result-heading" ref={heading} tabIndex={-1} className="text-lg font-semibold focus:outline focus:outline-2 focus:outline-cyan-300">{output.liquidity.planStatus === "funded_plan" ? "No period-close funding gap under these assumptions" : "Funding shortfall in the forecast"}</h4>
      {result.submitted !== text && <p role="status">Historical result: assumptions changed. Recalculate to obtain a result for the current inputs. Downloads still identify the displayed historical run.</p>}
      <p>Maximum funding gap {money(output.liquidity.maxFundingGapMinor)} · ending cash {money(output.liquidity.endingCashMinor)} · net residual value {money(output.navBridge.netAssetValueMinor)}.</p>
      {output.liquidity.firstFundingGapDate && <p>First period-end funding gap {output.liquidity.firstFundingGapDate} (exclusive period end).</p>}
      <div className="grid gap-4 sm:grid-cols-2">{(["gross", "net"] as const).map(basis => { const p = output.returns[basis]; return <section key={basis} className="space-y-1 rounded border border-slate-700 p-3">
        <h5 className="font-semibold">{basis === "gross" ? "Gross portfolio · before fund costs" : "LP net · after supplied costs"}</h5>
        <p>IRR: {p.irr.annualRate === null ? `${p.irr.status}: ${p.irr.reason?.replaceAll("_", " ")}` : `${(p.irr.annualRate * 100).toFixed(6)}% annual, ACT/365F`}</p>
        <p>MOIC / TVPI: {fundMultiple(p.tvpi)} · DPI: {fundMultiple(p.dpi)} · RVPI: {fundMultiple(p.rvpi)}</p>
        <p className="text-sm">Paid in {money(p.paidInMinor)} · distributed {money(p.distributedMinor)}.</p>
      </section>; })}</div>
      <FundPacing output={output} />
      <div role="region" aria-label="Fund cash-flow table; scroll horizontally for all columns" tabIndex={0} className="max-w-full overflow-x-auto focus:outline focus:outline-2 focus:outline-cyan-300">
        <table className="w-full text-left text-sm"><caption className="text-left">Period-close fund cash flows · {output.currency} · {output.minorDigits} minor digits</caption>
          <thead><tr>{["Posting date", "Period end (exclusive)", "Portfolio net before fund costs", "LP net", "Paid calls", "Investments", "Fees", "Expenses", "Portfolio receipts", "LP distributions", "Closing cash", "Recycled investment", "Recycling reserve", "Required cash", "Funding gap", "Unfunded original"].map(s => <th className="whitespace-nowrap p-2" key={s}>{s}</th>)}</tr></thead>
          <tbody>{output.cashFlowTable.map(r => <tr key={r.periodIndex}><th className="whitespace-nowrap p-2" scope="row">{r.postingDate}</th><td className="whitespace-nowrap p-2">{r.endExclusive}</td>{fundColumns.map(k => <td className="whitespace-nowrap p-2" key={k}>{money(r[k])}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <details className="space-y-2">
        <summary className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">NAV bridge</summary>
        <p>Valuation date {output.navBridge.date}</p>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div><dt>Portfolio NAV</dt><dd>{money(output.navBridge.portfolioNavMinor)}</dd></div>
          <div><dt>Closing fund cash</dt><dd>{money(output.navBridge.closingFundCashMinor)}</dd></div>
          <div><dt>Other assets</dt><dd>{money(output.navBridge.otherAssetsMinor)}</dd></div>
          <div><dt>Less accrued liabilities</dt><dd>{money(output.navBridge.accruedLiabilitiesMinor)}</dd></div>
          <div><dt>Less accrued carry</dt><dd>{money(output.navBridge.accruedCarryMinor)}</dd></div>
          <div><dt>Net residual value</dt><dd>{money(output.navBridge.netAssetValueMinor)}</dd></div>
        </dl>
      </details>
      <details onToggle={e => setLpOpen(e.currentTarget.open)} className="space-y-2">
        <summary className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">Inspect LP calls, distributions and commitments</summary>
        <p className="text-sm">Original unfunded commitment includes unpaid ordinary calls. Unpaid calls below also include unpaid recalls, which are separate from the original commitment. These are forecasts; no LP notice is issued.</p>
        {lpOpen && <div role="region" aria-label="LP allocation table; scroll for all investors and columns" tabIndex={0} className="max-h-96 max-w-full overflow-auto focus:outline focus:outline-2 focus:outline-cyan-300">
          <table className="w-full text-left text-sm"><caption className="text-left">Per-LP allocation · {output.currency}</caption>
            <thead><tr>{["Period start", "LP", "Ordinary call", "Recall", "Paid", "Distributed", "Unfunded original", "Uncalled original", "Unpaid ordinary and recall", "Recallable uncalled"].map(s => <th className="whitespace-nowrap p-2" key={s}>{s}</th>)}</tr></thead>
            <tbody>{output.lpPlan.periods.flatMap(p => p.lps.map(lp => <tr key={`${p.startDate}:${lp.lpId}`}><th scope="row" className="whitespace-nowrap p-2">{p.startDate}</th><td className="p-2">{lp.lpId}</td>{(["ordinaryCallMinor", "recallCallMinor", "actualContributionMinor", "distributionMinor", "unfundedOriginalCommitmentMinor", "uncalledOriginalCommitmentMinor", "unpaidCallsMinor", "recallableUncalledMinor"] as const).map(k => <td className="whitespace-nowrap p-2" key={k}>{money(lp[k])}</td>)}</tr>))}</tbody>
          </table>
        </div>}
      </details>
      <section className="space-y-2"><h5 className="font-semibold">Liquidity scenarios and uncertainty</h5>
        <p>Timing frequencies reflect caller-assumed delays, not calibrated probabilities. Forecast error is unavailable without permitted realized fund observations. Shifted exits have no bound terminal marks, so scenario IRRs are unavailable.</p>
        {!output.scenarios.length ? <p>No generated scenarios requested.</p> : <ul>{output.scenarios.map(s => <li key={s.scenarioIndex}>Scenario {s.scenarioIndex + 1}: {s.liquidity ? `maximum gap ${money(s.liquidity.maxFundingGapMinor)}, ending cash ${money(s.liquidity.endingCashMinor)}` : `infeasible — ${s.errorCode?.replaceAll("_", " ")}`}. {s.liquidity?.firstFundingGapDate && <>First period-end funding gap {s.liquidity.firstFundingGapDate} (exclusive period end). </>}Scenario returns unavailable.</li>)}</ul>}
        {output.timing && <>
          <p>{output.timing.scenarioCount} timing draws · {output.timing.feasibleScenarioCount} feasible · {output.timing.infeasibleScenarioCount} infeasible. Seed <code>{output.timing.generator.seed}</code>.</p>
          <p>{output.timing.liquidityDispersion.status === "computed" ? `Maximum-gap range among feasible paths: ${money(output.timing.liquidityDispersion.maxFundingGapMinor.min)} to ${money(output.timing.liquidityDispersion.maxFundingGapMinor.max)}.` : "Liquidity dispersion unavailable: no feasible paths."}</p>
          <details onToggle={e => setTimingOpen(e.currentTarget.open)} className="space-y-2"><summary className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">Inspect sampled call-date distributions</summary>
            <p className="text-sm">Frequency uses all timing draws as its denominator, including infeasible paths. Feasible count is reported separately; beyond-term calls remain counted.</p>
            {timingOpen && <div role="region" aria-label="Call-date frequency table" tabIndex={0} className="max-h-96 max-w-full overflow-auto focus:outline focus:outline-2 focus:outline-cyan-300"><table className="w-full text-left text-sm"><caption className="text-left">Assumed call timing, not estimated probabilities</caption><thead><tr>{["Planned call", "Sampled date", "Count", "Feasible count", "Frequency of all draws"].map(s => <th className="whitespace-nowrap p-2" key={s}>{s}</th>)}</tr></thead><tbody>{output.timing.callDateDistributions.flatMap((d, i) => d.outcomes.map(o => <tr key={`${i}:${o.callDate}`}><th scope="row" className="whitespace-nowrap p-2">{d.plannedCallDate}</th><td className="whitespace-nowrap p-2">{o.callDate === "beyond_term" ? "Beyond fund term" : o.callDate}</td><td className="p-2">{o.count}</td><td className="p-2">{o.feasibleCount}</td><td className="p-2">{o.frequency.numerator}/{o.frequency.denominator}</td></tr>))}</tbody></table></div>}
          </details>
        </>}
      </section>
      <p className="text-sm">No privacy protection, independent approval or predictive validation is established by this calculation.</p>
      <button className={button} disabled={busy || downloading} onClick={download}>{downloading ? "Rechecking access and bytes…" : "Download this result JSON"}</button>
      <details className="min-w-0 text-sm"><summary className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">Inspect run identity, assumptions and limitations</summary>
        <dl className="space-y-1 break-all"><dt>Model version</dt><dd>{output.modelVersion}</dd><dt>Run</dt><dd>{result.run.runId}</dd><dt>Attempt</dt><dd>{result.run.attempt.id}</dd><dt>Manifest</dt><dd>{result.run.manifest.manifestId}</dd><dt>Source revision</dt><dd>{result.run.manifest.body.sourceRevision}</dd><dt>Environment digest</dt><dd>{result.run.manifest.body.environmentDigest}</dd><dt>Receipt</dt><dd>{result.run.receipt?.id}</dd><dt>Artifact SHA-256</dt><dd>{result.run.receipt?.artifact.sha256}</dd><dt>Dataset bindings</dt><dd>None: inline assumptions only. No dataset permissions are inferred.</dd></dl>
        <ul className="list-disc space-y-1 pl-5">{output.limitations.map(s => <li key={s}>{s}</li>)}</ul>
        <pre className="max-h-96 max-w-full overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(result.run.manifest.body.parameters.input, null, 2)}</pre>
      </details>
    </section>}
  </section>;
}
