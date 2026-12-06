"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import manifest from "@/lib/m8/scenario-reference-manifest.json";
import { DEFAULT_SCENARIO_DRAFT, decodeScenarioRecord, referenceChartValues, scenarioDraftErrors, scenarioMoney, type ScenarioDraft, type ScenarioReference } from "@/lib/m8/scenario-reference";
import { useWorkspace } from "./workspace-provider";

type Loaded = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; record: ScenarioReference };
const producer = "cashflow-generator-1.3.1";
const fieldOrder: (keyof ScenarioDraft)[] = ["task", "data", "horizon", "paths", "seed", "condition", "assurance"];
export function ScenarioStudioReference() {
  const { moduleDrafts, keepModuleDraft } = useWorkspace();
  const [draft, setDraft] = useState<ScenarioDraft>({ ...DEFAULT_SCENARIO_DRAFT });
  const [errors, setErrors] = useState<ReturnType<typeof scenarioDraftErrors>>({});
  const [reviewed, setReviewed] = useState<ScenarioDraft | null>(null);
  const [status, setStatus] = useState("");
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (reviewed) reviewHeading.current?.focus(); }, [reviewed]);
  const fields = (field: keyof ScenarioDraft) => ({ id: `scenario-${field}`, "aria-invalid": !!errors[field], "aria-describedby": `scenario-${field}-help`, value: draft[field], onChange: (event: { target: { value: string } }) => { setDraft(d => ({ ...d, [field]: event.target.value })); setReviewed(null); setErrors(e => ({ ...e, [field]: undefined })); setStatus("Configuration changed. Review again; no reference output was recalculated."); } });
  const help = (field: keyof ScenarioDraft, text: string) => <p id={`scenario-${field}-help`} className={`xs ${errors[field] ? "bad-t" : "mu"}`}>{errors[field] ?? text}</p>;
  function review(event: FormEvent) {
    event.preventDefault(); const next = scenarioDraftErrors(draft); setErrors(next); setReviewed(null);
    const first = fieldOrder.find(field => next[field]);
    if (first) { document.getElementById(`scenario-${first}`)?.focus(); return; }
    setReviewed(Object.freeze({ ...draft })); setStatus("");
  }
  function reopen(serialized: string, id: string) {
    try {
      const parsed = JSON.parse(serialized);
      if (!parsed || fieldOrder.some(key => typeof parsed[key] !== "string")) throw new Error();
      setDraft(Object.fromEntries(fieldOrder.map(key => [key, parsed[key]])) as ScenarioDraft); setReviewed(null); setErrors({}); setStatus(`Reopened ${id}. Review again; no job or output was created.`);
      document.getElementById("scenario-task")?.focus();
    } catch { setStatus("That local configuration cannot be reopened. The recorded reference is unchanged."); }
  }
  return <section className="col" id="scenario-generation" aria-labelledby="scenario-generation-title">
    <section className="card col"><h2 className="b" id="scenario-generation-title">Conditional generation · configuration request</h2>
      <p className="sm">Review a monthly operating cash-flow request separately from the recorded synthetic output below. New generation is unavailable here. Keeping a draft reviews a request; it creates no job, output or model activation.</p>
      <form className="col" noValidate onSubmit={review}>
        <div className="g2"><div className="col"><label htmlFor="scenario-task">Task</label><select className="btn" {...fields("task")}><option value="monthly_operating_cash">Monthly operating cash flow · request draft</option><option value="synthetic_ledger">Synthetic ledger · unsupported task example</option></select>{help("task", `Requested producer ${producer}; recorded reference uses 1.3.0. Registry activation and a complete request must be checked by an owner service.`)}</div>
        <div className="col"><label htmlFor="scenario-data">Input data and compatibility</label><select className="btn" {...fields("data")}><option value="eng28_summary">ENG-28 public synthetic study · summary only</option><option value="none">Example · no eligible data</option><option value="incompatible">Example · incompatible currency/frequency</option><option value="no_access">Example · no current data access</option><option value="stale">Example · stale source version</option></select>{help("data", "USD, two minor digits, monthly history through June 2025; July 2025 origin. The displayed record omits its 78-month history. Full history, current permission and provenance are required before any new execution.")}</div></div>
        <div className="g3"><div className="col"><label htmlFor="scenario-horizon">Horizon (monthly periods)</label><input className="btn" inputMode="numeric" {...fields("horizon")} />{help("horizon", "1–24 monthly periods. Registered display reference: July–December 2025, six periods.")}</div><div className="col"><label htmlFor="scenario-paths">Sample paths</label><input className="btn" inputMode="numeric" {...fields("paths")} />{help("paths", "1–5000 in the producer contract. The display reference has three paths; the registered study used 500. Those populations are separate.")}</div><div className="col"><label htmlFor="scenario-seed">Exact decimal seed</label><input className="btn" inputMode="numeric" {...fields("seed")} />{help("seed", "0–9223372036854775807. Kept as decimal text so large integer seeds are never rounded by JavaScript.")}</div></div>
        <div className="g2"><div className="col"><label htmlFor="scenario-condition">Illustrative condition preset</label><select className="btn" {...fields("condition")}><option value="stress">Stress in every requested month</option><option value="no_stress">No stress in the requested months</option></select>{help("condition", "A user-defined stress flag, not a prediction of future events. Changing it does not modify the frozen reference.")}</div><div className="col"><label htmlFor="scenario-assurance">Requested assurance</label><select className="btn" {...fields("assurance")}><option value="none">None · no complete-workload proof</option><option value="proof_required">Proof required · unsupported example</option></select>{help("assurance", "The recorded generator output states unsupported_complete_workload and caller_declared_not_registry_verified. No privacy or hardware assurance is added.")}</div></div>
        <p className="sm">Fixed producer policy: receipts/payments are integer minor units; generated flows are non-negative; closing cash equals opening plus receipts minus payments. Equity and debt financing are excluded. At least 24 observed history months are requested here; an owner must validate consecutive history and the information cutoff. Runtime, cost and output permission have not been established for a new request.</p>
        <div className="acts"><button className="btn p" type="submit">Review configuration request</button><button className="btn" type="button" onClick={() => { setDraft({ ...DEFAULT_SCENARIO_DRAFT }); setErrors({}); setReviewed(null); setStatus("Editor reset to the reference parameters. Kept request drafts remain in this session; nothing ran."); document.getElementById("scenario-task")?.focus(); }}>Reset configuration editor</button><button className="btn" type="button" disabled>Run new generation · unavailable</button></div>
      </form>
      {reviewed && <section className="col" aria-labelledby="scenario-request-review"><h3 ref={reviewHeading} tabIndex={-1} id="scenario-request-review" className="b">Review request · no execution</h3><dl className="kvs sm"><dt>Task / producer</dt><dd>Monthly operating cash flow / {producer}</dd><dt>Data scope</dt><dd>ENG-28 public synthetic history summary; complete history not attached. No production data authorization is established.</dd><dt>Horizon / frequency</dt><dd>{reviewed.horizon} monthly periods from July 2025</dd><dt>Paths / seed</dt><dd className="any">{reviewed.paths} / {reviewed.seed}</dd><dt>Condition</dt><dd>{reviewed.condition === "stress" ? "Stress in every month" : "No stress"}</dd><dt>Constraints</dt><dd>No financing; exact cash identity; no negative generated flows</dd><dt>Status</dt><dd>Fields reviewed only. No job, model experiment or output was created; a full-input digest is unavailable until complete inputs exist.</dd></dl><button className="btn" type="button" onClick={() => { keepModuleDraft({ kind: "scenario", scope: "ENG-28/configuration-request", payload: { configuration: JSON.stringify(reviewed), producer, sourceReference: manifest.source.sha256, state: "Unsubmitted request; no execution or new output" } }); setReviewed(null); setStatus("Kept an unsubmitted configuration request in this browser session. No model ran. Reload clears these drafts."); }}>Keep configuration request · session only</button></section>}
      {status && <p role="status" className="sm">{status}</p>}
      <details><summary>Kept configuration requests · session only</summary><p className="xs mu">These use the existing local draft list. They survive workspace navigation and reset on reload; they are not saved jobs or accepted model activations.</p>{moduleDrafts.filter(d => d.kind === "scenario").map(d => <div className="row" key={d.id}><span className="sm">{d.id} · {d.payload.state}</span><button className="btn" type="button" onClick={() => reopen(d.payload.configuration, d.id)}>Reopen {d.id} configuration</button></div>)}</details>
      <details><summary>Execution and recovery states</summary><p className="sm">Queued, running, canceled and failed jobs cannot be observed without a supported job interface; no progress or completion receipt is simulated. Unsupported task, no eligible data, stale source, access-denied and proof-required selections above are labelled examples that block configuration review. The recorded reference loader below refuses missing, incomplete, altered or non-reconciling data and offers a retry. New private-data export remains unavailable.</p></details>
    </section>
    <RecordedScenarioReference />
  </section>;
}

function RecordedScenarioReference() {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [pathIndex, setPathIndex] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoaded({ kind: "loading" });
    (async () => {
      try {
        const response = await fetch("/scenario-reference.json", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Recorded reference could not be loaded.");
        const bytes = await response.arrayBuffer();
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
        if (digest !== manifest.assetSha256) throw new Error("Reference bytes do not match this build. No partial output is shown.");
        const body = JSON.parse(new TextDecoder().decode(bytes));
        if (body.schema !== "gefi.web.recorded-scenario.v1" || body.source.sha256 !== manifest.source.sha256) throw new Error("Reference provenance is inconsistent.");
        const record = decodeScenarioRecord(JSON.stringify(body.record));
        if (!controller.signal.aborted) setLoaded({ kind: "ready", record });
      } catch (error) {
        if (!controller.signal.aborted) setLoaded({ kind: "failed", message: error instanceof Error ? error.message : "Reference unavailable." });
      }
    })();
    return () => controller.abort();
  }, [attempt]);
  return <section className="card col" id="recorded-scenario" aria-labelledby="recorded-scenario-title"><h2 id="recorded-scenario-title" className="b">Recorded synthetic reference · independent of the request draft</h2>
    <p className="sm">ENG-28 holdout example e089@2025-07, generator 1.3.0, three retained paths. This screen reads a recorded output; it does not generate new paths or evaluate a changed draft. The method is a recorded seasonal AR bootstrap fit on synthetic history, with the limitations shown below.</p>
    {loaded.kind === "loading" && <p role="status">Loading recorded reference…</p>}
    {loaded.kind === "failed" && <div className="st err col" role="alert"><p>{loaded.message}</p><p className="sm">Quantiles, paths and export are withheld. Your configuration editor is unchanged.</p><button className="btn" type="button" onClick={() => setAttempt(a => a + 1)}>Retry recorded reference</button></div>}
    {loaded.kind === "ready" && <><ReferenceOutput record={loaded.record} pathIndex={pathIndex} setPathIndex={setPathIndex} /><details><summary>Source identities, limits and scope</summary><dl className="kvs sm"><dt>Source file</dt><dd><a href={`https://github.com/GenerativeFinance/gefi/blob/${manifest.source.revision}/${manifest.source.path}`}>{manifest.source.path}</a></dd><dt>Original source SHA-256</dt><dd className="any"><code>{manifest.source.sha256}</code></dd><dt>Downloaded reference SHA-256</dt><dd className="any"><code>{manifest.assetSha256}</code></dd><dt>Recorded configuration SHA-256</dt><dd className="any"><code>{loaded.record.output.configurationSha256}</code></dd><dt>Seed / history</dt><dd className="any">{loaded.record.input.seed}; {loaded.record.input.historyMonths} months, {loaded.record.input.historyFirst}–{loaded.record.input.historyLast}. Full history omitted from this display artifact.</dd><dt>Output experiment / computation</dt><dd>{loaded.record.output.experimentStatus} / {loaded.record.output.computationStatus}. This output does not assert the registered study result.</dd><dt>Source identity / assurance</dt><dd className="any">{loaded.record.output.sourceIdentityStatus} / {loaded.record.output.assurance}. Byte integrity is checked against this build, not a registry signature or complete-workload proof.</dd></dl><ul className="sm">{loaded.record.output.limitations.map(text => <li key={text}>{text}</li>)}</ul><p className="sm">The separate registered study used 500 paths and has retained acceptance evidence. <Link href="/evaluation">Inspect the study and all retained attempts</Link>. This three-path display is not its coverage/calibration population. The seed was converted to exact decimal text before parsing its source JSON number.</p></details><div className="acts"><a className="btn" href="/scenario-reference.json" download="gefi-eng28-recorded-reference.json">Download recorded public reference</a><a className="btn" href="#recorded-scenario-table">Read exact path table</a></div><p className="xs mu">Download contains the public synthetic input summary, three generated paths, synthetic-process comparison and provenance; no new draft result or private history. It retains the repository publication terms and issues no additional data-license grant. Actual private/new-generation export is unavailable.</p></>}
  </section>;
}

function ReferenceOutput({ record, pathIndex, setPathIndex }: { record: ScenarioReference; pathIndex: number; setPathIndex: (n: number) => void }) {
  const output = record.output, trajectory = output.paths[pathIndex];
  const chart = referenceChartValues(record);
  const max = chart ? Math.max(1, ...chart.flat()) : 1;
  const min = chart ? Math.min(0, ...chart.flat()) : 0;
  const y = (v: number) => 190 - (v - min) / (max - min) * 170;
  const colours = ["var(--prit)", "var(--wa)", "var(--sim)"];
  return <>
    <dl className="kvs sm"><dt>Currency / horizon</dt><dd>USD, two decimal minor units · {output.horizonMonths[0]}–{output.horizonMonths.at(-1)} · monthly</dd><dt>Opening cash</dt><dd>{scenarioMoney(record.input.openingCashMinor)}</dd><dt>Condition</dt><dd>Stress in all six recorded months</dd><dt>Recorded static runway</dt><dd>{output.staticRunway.status} under the last-observed-month burn definition; it is not the generated cash trajectory.</dd><dt>Generated crossing count</dt><dd>{output.projectedZeroCash.pathsCrossing} of {output.projectedZeroCash.paths} retained paths at or below zero. This is not a real-world risk estimate.</dd></dl>
    {chart ? <figure><div className="tw" role="region" aria-label="Recorded synthetic paths chart" tabIndex={0}><svg viewBox="0 0 640 230" width="100%" style={{ minWidth: 640, display: "block" }} role="img" aria-label="Three recorded synthetic closing-cash paths, July through December 2025, USD. Exact values are in the path table."><line x1="56" x2="620" y1={y(0)} y2={y(0)} stroke="var(--mu)" /><text x="8" y={y(0) - 5} fill="var(--mu)" fontSize="12">0 USD</text><text x="8" y="14" fill="var(--mu)" fontSize="12">Closing cash · USD</text>{chart.map((values, i) => <polyline key={i} fill="none" stroke={colours[i % 3]} strokeWidth="2.5" strokeDasharray={i === 1 ? "8 4" : i === 2 ? "2 4" : undefined} points={values.map((value, index) => `${56 + index / Math.max(1, values.length - 1) * 564},${y(value)}`).join(" ")} />)}<text x="56" y="218" fill="var(--mu)" fontSize="12">July 2025</text><text x="620" y="218" fill="var(--mu)" fontSize="12" textAnchor="end">December 2025</text></svg></div><figcaption className="xs mu">Path 1 solid purple · Path 2 dashed yellow · Path 3 dotted cyan. All three retained trajectories are shown, not a population fan or calibrated interval. Historical observations are not included in this artifact.</figcaption></figure> : <p className="sm">Chart coordinates are unavailable at this amount scale; the exact integer table is retained.</p>}
    <div className="g3">{(["0.05", "0.5", "0.95"] as const).map(q => <div className="kpi" key={q}><div className="kl">Recorded cumulative net p{Number(q) * 100} · six months</div><div className="sm b">{scenarioMoney(output.cumulativeNetMinorQuantiles[q])}</div></div>)}</div>
    <p className="sm">These nearest-rank quantiles use three paths; p5 and p95 are their extreme order statistics. They are not 90% coverage of actual future cash. Cumulative operating net differs from closing cash and from static opening-cash/burn runway. No distribution is attached to the deterministic model above.</p>
    <p className="sm">Synthetic-process realised comparison: cumulative operating net {scenarioMoney(String(record.realised.cumulativeNetMinor))}; zero-cash crossing {record.realised.zeroCashCrossing ? "yes" : "no"}. This is a held-out synthetic truth, not real customer history or an observed future financial outcome.</p>
    <label className="col sm">Recorded path to inspect<select className="btn" value={pathIndex} onChange={e => setPathIndex(Number(e.target.value))}>{output.paths.map((_, i) => <option key={i} value={i}>Path {i + 1} · retained synthetic output</option>)}</select></label>
    {trajectory ? <div id="recorded-scenario-table" className="tw" role="region" aria-label="Exact recorded scenario path" tabIndex={0}><table className="tbl sm"><caption>Path {pathIndex + 1} · exact USD values. Closing cash = previous closing cash + receipts − payments.</caption><thead><tr><th scope="col" style={{ position: "sticky", left: 0, background: "var(--s1)", zIndex: 1 }}>Month</th><th scope="col">Receipts USD</th><th scope="col">Payments USD</th><th scope="col">Net USD</th><th scope="col">Closing USD</th></tr></thead><tbody>{output.horizonMonths.map((m, i) => <tr key={m}><th scope="row" style={{ position: "sticky", left: 0, background: "var(--s1)" }}>{m}</th><td>{scenarioMoney(trajectory.receiptsMinor[i])}</td><td>{scenarioMoney(trajectory.paymentsMinor[i])}</td><td>{scenarioMoney(BigInt(trajectory.receiptsMinor[i]) - BigInt(trajectory.paymentsMinor[i]))}</td><td>{scenarioMoney(trajectory.closingCashMinor[i])}</td></tr>)}</tbody></table></div> : <p role="alert">Selected reference path unavailable. Choose a retained path.</p>}
  </>;
}
