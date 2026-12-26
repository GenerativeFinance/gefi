"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { axisLabels, axisTicks, labelledPoints } from "@/lib/m8/chart-axis";
import manifest from "@/lib/m8/scenario-reference-manifest.json";
import { DEFAULT_SCENARIO_DRAFT, decodeScenarioRecord, decodeStudyComparison, referenceChartValues, referenceDistribution, scenarioDraftErrors, scenarioMoney, type ScenarioDraft, type ScenarioReference, type StudyScenarioComparison } from "@/lib/m8/scenario-reference";
import { decodeScenarioSession, emptyScenarioSession, encodeScenarioSession, keepScenarioVariant, sameScenarioDraft, SCENARIO_DRAFT_STORAGE_KEY, SCENARIO_PRODUCER, type ScenarioSession } from "@/lib/m8/scenario-draft-session";
import { ChartKey, useChartWidth, ValueLines } from "./chart-parts";
import { ScenarioControlledComparison } from "./scenario-controlled-comparison";

type Loaded = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; record: ScenarioReference; comparison: StudyScenarioComparison };
const fieldOrder: (keyof ScenarioDraft)[] = ["task", "data", "horizon", "paths", "seed", "condition", "assurance"];
const conditionLabel = (condition: string) => condition === "stress" ? "Stress in every month" : "No stress";
const focusEditor = () => document.getElementById("scenario-task")?.focus();

type StorageState = "loading" | "ready" | "stale" | "invalid" | "unavailable";

export function ScenarioStudioReference() {
  const [storage, setStorage] = useState<StorageState>("loading");
  const [session, setSession] = useState(emptyScenarioSession);
  const [draft, setDraft] = useState<ScenarioDraft>({ ...DEFAULT_SCENARIO_DRAFT });
  const [errors, setErrors] = useState<ReturnType<typeof scenarioDraftErrors>>({});
  const [reviewed, setReviewed] = useState<ScenarioDraft | null>(null);
  const [status, setStatus] = useState("");
  const active = session.variants.find(item => item.id === session.selected);
  const checkpoint = active?.configuration ?? DEFAULT_SCENARIO_DRAFT;
  const hasEdits = !sameScenarioDraft(draft, checkpoint);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const variantsSummary = useRef<HTMLElementTagNameMap["summary"]>(null);
  useEffect(() => {
    try {
      const result = decodeScenarioSession(window.sessionStorage.getItem(SCENARIO_DRAFT_STORAGE_KEY));
      if (result.kind === "ready") {
        setSession(result.session);
        setDraft(result.session.variants.find(item => item.id === result.session.selected)?.configuration ?? { ...DEFAULT_SCENARIO_DRAFT });
      }
      setStorage(result.kind);
    } catch {
      setStorage("unavailable");
    }
  }, []);
  useEffect(() => { if (reviewed) reviewHeading.current?.focus(); }, [reviewed]);
  useEffect(() => {
    if (!hasEdits) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasEdits]);
  const fields = (field: keyof ScenarioDraft) => ({ id: `scenario-${field}`, "aria-invalid": !!errors[field], "aria-describedby": `scenario-${field}-help`, value: draft[field], disabled: storage === "loading", onChange: (event: { target: { value: string } }) => { setDraft(d => ({ ...d, [field]: event.target.value })); setReviewed(null); setErrors(e => ({ ...e, [field]: undefined })); setStatus("Configuration changed. Review again; no reference output was recalculated."); } });
  const help = (field: keyof ScenarioDraft, text: string) => <p id={`scenario-${field}-help`} className={`xs ${errors[field] ? "bad-t" : "mu"}`}>{errors[field] ?? text}</p>;
  function review(event: FormEvent) {
    event.preventDefault(); const next = scenarioDraftErrors(draft); setErrors(next); setReviewed(null);
    const first = fieldOrder.find(field => next[field]);
    if (first) {
      setStatus("Configuration review failed. Correct the highlighted fields before saving.");
      document.getElementById(`scenario-${first}`)?.focus();
      return;
    }
    setReviewed(Object.freeze({ ...draft })); setStatus("");
  }
  function resetEditor(configuration: ScenarioDraft, message: string) {
    setDraft({ ...configuration });
    setErrors({});
    setReviewed(null);
    setStatus(message);
    focusEditor();
  }
  function commitSession(next: ScenarioSession) {
    try {
      window.sessionStorage.setItem(SCENARIO_DRAFT_STORAGE_KEY, encodeScenarioSession(next));
      setSession(next);
      setStorage("ready");
      return true;
    } catch {
      setStatus("This browser could not keep the configuration. The editor and previously kept variants are unchanged.");
      return false;
    }
  }
  function restore(configuration: ScenarioDraft, id: string) {
    if (commitSession({ ...session, selected: id })) resetEditor(configuration, `Restored ${id} in this tab.`);
  }
  function save(configuration: ScenarioDraft) {
    const next = keepScenarioVariant(session, configuration);
    if (!next) {
      setStatus("No variant was saved. To keep a new reviewed request when the list is full, remove a variant first.");
      return;
    }
    if (commitSession(next)) resetEditor(configuration, `Kept ${next.selected} in this tab. The request was not submitted.`);
  }
  function remove(id: string) {
    const selected = session.selected === id ? null : session.selected;
    if (!commitSession({ ...session, selected, variants: session.variants.filter(item => item.id !== id) })) return;
    if (session.selected === id && !hasEdits) setDraft({ ...DEFAULT_SCENARIO_DRAFT });
    setStatus(`Removed ${id} from this tab.`);
    variantsSummary.current?.focus();
  }
  function clearUnavailable() {
    if (!commitSession(emptyScenarioSession())) return;
    setStatus("Cleared the unavailable saved variants. The current editor is unchanged.");
    focusEditor();
  }
  return <section className="col" id="scenario-generation" aria-labelledby="scenario-generation-title">
    <section className="card col"><h3 className="b" id="scenario-generation-title" tabIndex={-1}>Conditional generation · configuration request</h3>
      <p className="sm">Review a monthly operating cash-flow request separately from the recorded synthetic output below. New generation is unavailable here. Keeping a draft reviews a request; it creates no job, output or model activation.</p>
      <form className="col" noValidate onSubmit={review}>
        <p className="sm" aria-live="polite" aria-label="Configuration state">{hasEdits
          ? `Unsaved edits · ${active ? `based on ${active.id}` : "based on the reference settings"}`
          : active ? `Saved variant ${active.id} · this tab` : "Reference settings · no saved variant selected"}</p>
        <div className="g2"><div className="col"><label htmlFor="scenario-task">Task</label><select className="btn" {...fields("task")}><option value="monthly_operating_cash">Monthly operating cash flow · request draft</option><option value="synthetic_ledger">Synthetic ledger · unsupported task example</option></select>{help("task", `Requested producer ${SCENARIO_PRODUCER}; recorded reference uses 1.3.0. Registry activation and a complete request must be checked by an owner service.`)}</div>
        <div className="col"><label htmlFor="scenario-data">Input data and compatibility</label><select className="btn" {...fields("data")}><option value="eng28_summary">ENG-28 public synthetic study · summary only</option><option value="none">Example · no eligible data</option><option value="incompatible">Example · incompatible currency/frequency</option><option value="no_access">Example · no current data access</option><option value="stale">Example · stale source version</option></select>{help("data", "USD, two minor digits, monthly history through June 2025; July 2025 origin. The displayed record omits its 78-month history. Full history, current permission and provenance are required before any new execution.")}</div></div>
        <div className="g3"><div className="col"><label htmlFor="scenario-horizon">Horizon (monthly periods)</label><input className="btn" inputMode="numeric" {...fields("horizon")} />{help("horizon", "1–24 monthly periods. Registered display reference: July–December 2025, six periods.")}</div><div className="col"><label htmlFor="scenario-paths">Sample paths</label><input className="btn" inputMode="numeric" {...fields("paths")} />{help("paths", "1–5000 in the producer contract. The display reference has three paths; the registered study used 500. Those populations are separate.")}</div><div className="col"><label htmlFor="scenario-seed">Exact decimal seed</label><input className="btn" inputMode="numeric" {...fields("seed")} />{help("seed", "0–9223372036854775807. Kept as decimal text so large integer seeds are never rounded by JavaScript.")}</div></div>
        <div className="g2"><div className="col"><label htmlFor="scenario-condition">Illustrative condition preset</label><select className="btn" {...fields("condition")}><option value="stress">Stress in every requested month</option><option value="no_stress">No stress in the requested months</option></select>{help("condition", "A user-defined stress flag, not a prediction of future events. Changing it does not modify the frozen reference.")}</div><div className="col"><label htmlFor="scenario-assurance">Requested assurance</label><select className="btn" {...fields("assurance")}><option value="none">None · no complete-workload proof</option><option value="proof_required">Proof required · unsupported example</option></select>{help("assurance", "The recorded generator output states unsupported_complete_workload and caller_declared_not_registry_verified. No privacy or hardware assurance is added.")}</div></div>
        <p className="sm">Fixed producer policy: receipts/payments are integer minor units; generated flows are non-negative; closing cash equals opening plus receipts minus payments. Equity and debt financing are excluded. At least 24 observed history months are requested here; an owner must validate consecutive history and the information cutoff. Runtime, cost and output permission have not been established for a new request.</p>
        <div className="acts">
          <button className="btn p" type="submit" disabled={storage === "loading"}>Review configuration request</button>
          <button className="btn" type="button" disabled={!hasEdits} onClick={() => resetEditor(checkpoint,
            active ? `Canceled unsaved edits. Restored ${active.id}.` : "Canceled unsaved edits. Restored the reference settings.")}>Cancel unsaved edits</button>
          <button className="btn" type="button" onClick={() => {
            if (session.selected && !commitSession({ ...session, selected: null })) return;
            resetEditor(DEFAULT_SCENARIO_DRAFT, "Editor reset to the reference parameters. Kept variants remain in this tab.");
          }}>Reset configuration editor</button>
          <button className="btn" type="button" disabled>Run new generation · unavailable</button>
        </div>
      </form>
      {reviewed && <section className="col" aria-labelledby="scenario-request-review"><h4 ref={reviewHeading} tabIndex={-1} id="scenario-request-review" className="b">Review request · no execution</h4><dl className="kvs sm"><dt>Task / producer</dt><dd>Monthly operating cash flow / {SCENARIO_PRODUCER}</dd><dt>Data scope</dt><dd>ENG-28 public synthetic history summary · USD, two minor digits. Complete history not attached. No production data authorization is established.</dd><dt>Horizon / frequency</dt><dd>{reviewed.horizon} monthly periods from July 2025</dd><dt>Paths / seed</dt><dd className="any">{reviewed.paths} / {reviewed.seed}</dd><dt>Condition</dt><dd>{conditionLabel(reviewed.condition)}</dd><dt>Constraints</dt><dd>No financing; exact cash identity; no negative generated flows</dd><dt>Status</dt><dd>Fields reviewed only. No job, model experiment or output was created; a full-input digest is unavailable until complete inputs exist.</dd></dl><button className="btn" type="button" disabled={storage !== "ready"} onClick={() => save(reviewed)}>Keep configuration request · this tab</button></section>}
      {status && <p role="status" className="sm">{status}</p>}
      {(storage === "stale" || storage === "invalid") && <div className="call wa col" role="status">
        <p>{storage === "stale" ? "Kept variants belong to an earlier producer or source. They were withheld." : "Kept variants could not be read. They were withheld."}</p>
        <button className="btn s" type="button" onClick={clearUnavailable}>Clear unavailable variants</button>
      </div>}
      {storage === "unavailable" && <p role="status" className="sm">Browser tab storage is unavailable. You can inspect a configuration here, but this tab cannot keep it.</p>}
      <details>
        <summary ref={variantsSummary}>Saved configuration variants · this tab ({session.variants.length})</summary>
        <p className="xs mu">Kept variants and the selected variant survive reload in this tab. Unkept edits stay in the editor until you leave. Only configurations for the public synthetic reference are kept here.</p>
        {session.variants.length > 0 && <p className="xs mu">Source for these variants: ENG-28 public synthetic history summary · USD, two minor digits.</p>}
        <ul className="col">{session.variants.map(({ id, configuration }) => <li className="col" key={id}>
          <p className="sm any"><b>{id}</b>{active?.id === id && " · Selected"} · {configuration.horizon} monthly periods · {configuration.paths} paths · seed {configuration.seed} · {conditionLabel(configuration.condition)}</p>
          <div className="acts"><button className="btn" type="button" onClick={() => restore(configuration, id)}>Restore {id}</button>
            <button className="btn" type="button" onClick={() => remove(id)}>Remove {id}</button></div>
        </li>)}</ul>
      </details>
      <details><summary>Execution and recovery states</summary><p className="sm">Queued, running, canceled and failed jobs cannot be observed without a supported job interface; no progress or completion receipt is simulated. Unsupported task, no eligible data, stale source, access-denied and proof-required selections above are labelled examples that block configuration review. The recorded reference loader below refuses missing, incomplete, altered or non-reconciling data and offers a retry. New private-data export remains unavailable.</p></details>
    </section>
    <RecordedScenarioReference />
    <ScenarioControlledComparison />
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
        const comparison = decodeStudyComparison(body.comparison);
        if (comparison.origin !== record.output.origin || comparison.horizonMonths !== record.output.horizonMonths.length ||
            comparison.actualMinor !== String(record.realised.cumulativeNetMinor)) throw new Error("Study comparison belongs to another synthetic unit.");
        if (!controller.signal.aborted) setLoaded({ kind: "ready", record, comparison });
      } catch (error) {
        if (!controller.signal.aborted) setLoaded({ kind: "failed", message: error instanceof Error ? error.message : "Reference unavailable." });
      }
    })();
    return () => controller.abort();
  }, [attempt]);
  return <section className="card col" id="recorded-scenario" aria-labelledby="recorded-scenario-title"><h3 id="recorded-scenario-title" tabIndex={-1} className="b">Recorded synthetic reference · independent of the request draft</h3>
    <p className="sm">ENG-28 holdout example e089@2025-07, generator 1.3.0, three retained paths. This screen reads a recorded output; it does not generate new paths or evaluate a changed draft. The method is a recorded seasonal AR bootstrap fit on synthetic history, with the limitations shown below.</p>
    {loaded.kind === "loading" && <p role="status">Loading recorded reference…</p>}
    {loaded.kind === "failed" && <div className="st err col" role="alert"><p>{loaded.message}</p><p className="sm">The retained distribution and export require the complete verified path set and reporting window. The configuration editor keeps your entries.</p><button className="btn" type="button" onClick={() => setAttempt(a => a + 1)}>Retry recorded reference</button><button className="btn wrap" type="button" onClick={() => window.location.reload()}>Reload page · clears local drafts</button></div>}
    {loaded.kind === "ready" && <><RecordedStudyComparison comparison={loaded.comparison} /><ReferenceOutput record={loaded.record} pathIndex={pathIndex} setPathIndex={setPathIndex} /><details><summary>Source identities, limits and scope</summary><dl className="kvs sm"><dt>Source file</dt><dd><a href={`https://github.com/GenerativeFinance/gefi/blob/${manifest.source.revision}/${manifest.source.path}`}>{manifest.source.path}</a></dd><dt>Original source SHA-256</dt><dd className="any"><code>{manifest.source.sha256}</code></dd><dt>Downloaded reference SHA-256</dt><dd className="any"><code>{manifest.assetSha256}</code></dd><dt>Recorded configuration SHA-256</dt><dd className="any"><code>{loaded.record.output.configurationSha256}</code></dd><dt>Seed / history</dt><dd className="any">{loaded.record.input.seed}; {loaded.record.input.historyMonths} months, {loaded.record.input.historyFirst}–{loaded.record.input.historyLast}. Full history omitted from this display artifact.</dd><dt>Output experiment / computation</dt><dd>{loaded.record.output.experimentStatus} / {loaded.record.output.computationStatus}. This output does not assert the registered study result.</dd><dt>Source identity / assurance</dt><dd className="any">{loaded.record.output.sourceIdentityStatus} / {loaded.record.output.assurance}. Byte integrity is checked against this build, not a registry signature or complete-workload proof.</dd></dl><ul className="sm">{loaded.record.output.limitations.map(text => <li key={text}>{text}</li>)}</ul><p className="sm">The separate registered study used 500 paths and has retained acceptance evidence. <Link href="/evaluation/evidence#eng28-heading">Inspect the study and all retained attempts</Link>. This three-path display is not its coverage/calibration population. The seed was converted to exact decimal text before parsing its source JSON number.</p></details><div className="acts"><a className="btn" href="/scenario-reference.json" download="gefi-eng28-recorded-reference.json">Download recorded public reference</a><a className="btn" href="#recorded-scenario-table">Read exact path table</a></div><p className="xs mu">Download contains the public synthetic input summary, three generated paths, synthetic-process comparison and provenance; no new draft result or private history. It retains the repository publication terms and issues no additional data-license grant. Actual private/new-generation export is unavailable.</p></>}
  </section>;
}

function ReferenceOutput({ record, pathIndex, setPathIndex }: { record: ScenarioReference; pathIndex: number; setPathIndex: (n: number) => void }) {
  const output = record.output, trajectory = output.paths[pathIndex];
  const chart = referenceChartValues(record);
  const distribution = referenceDistribution(record);
  const periods = output.horizonMonths.length;
  const stressed = output.condition.filter(Boolean).length;
  return <>
    <dl className="kvs sm"><dt>Currency / horizon</dt><dd>USD, two decimal minor units · {distribution.scope}</dd><dt>Opening cash</dt><dd>{scenarioMoney(record.input.openingCashMinor)}</dd><dt>Condition</dt><dd>Stress in {stressed} of {periods} recorded monthly periods</dd><dt>Recorded static runway</dt><dd>{output.staticRunway.status} under the last-observed-month burn definition; it is not the generated cash trajectory.</dd><dt>Generated crossing count</dt><dd>{output.projectedZeroCash.pathsCrossing} of {output.projectedZeroCash.paths} retained paths at or below zero. This is not a real-world risk estimate.</dd></dl>
    <section className="col" aria-labelledby="retained-distribution-description">
      <h4 id="retained-distribution-description" className="b sm">Closing-cash distribution in the retained window</h4>
      <p className="sm" id="retained-distribution-summary">{distribution.ending} Results cover the recorded window only.</p>
      <p className="xs mu">The request editor has its own horizon and sample count. Changing its settings leaves this recorded window as shown.</p>
      <a className="sm" href="#recorded-scenario-table">Go to exact recorded path values</a>
    </section>
    {chart ? <figure className="col" style={{ margin: 0 }}>
      <PathChart paths={chart.map(path => path.map(minor => minor / 100))} months={output.horizonMonths} scope={distribution.scope} />
      <figcaption className="sm mu">The chart shows every retained trajectory. Use the path selector and exact USD table below to inspect a trajectory, including any lines that overlap.</figcaption>
    </figure> : <p className="sm">Chart coordinates are unavailable at this amount scale; the exact integer table is retained.</p>}
    <div className="g3">{(["0.05", "0.5", "0.95"] as const).map(q => <div className="kpi" key={q}><div className="kl">Recorded cumulative net p{Number(q) * 100} · {periods} monthly {periods === 1 ? "period" : "periods"}</div><div className="sm b">{scenarioMoney(output.cumulativeNetMinorQuantiles[q])}</div></div>)}</div>
    <p className="sm">The percentiles rank each path’s total receipts minus payments over this window. {distribution.pathCount <= 19
      ? "With this sample size, p5 and p95 are the smallest and largest retained totals. "
      : "p50 gives the middle rank, and p5 and p95 describe the lower and upper ranks. "}
      These values describe the retained synthetic sample. Closing cash also includes opening cash.</p>
    <p className="sm">Synthetic-process realised comparison: cumulative operating net {scenarioMoney(String(record.realised.cumulativeNetMinor))}; zero-cash crossing {record.realised.zeroCashCrossing ? "yes" : "no"}. This is a held-out synthetic truth, not real customer history or an observed future financial outcome.</p>
    <label className="col sm">Recorded path to inspect<select className="btn" value={pathIndex} onChange={e => setPathIndex(Number(e.target.value))}>{output.paths.map((_, i) => <option key={i} value={i}>Path {i + 1} · retained synthetic output</option>)}</select></label>
    {trajectory ? <div id="recorded-scenario-table" className="tw" role="region" aria-label="Exact recorded scenario path" tabIndex={0}><table className="tbl sm"><caption>Path {pathIndex + 1} of {distribution.pathCount} · {distribution.scope} · exact USD values. Closing cash = previous closing cash + receipts − payments.</caption><thead><tr><th scope="col" style={{ position: "sticky", left: 0, background: "var(--s1)", zIndex: 1 }}>Month</th><th scope="col" className="r">Receipts USD</th><th scope="col" className="r">Payments USD</th><th scope="col" className="r">Net USD</th><th scope="col" className="r">Closing USD</th></tr></thead><tbody>{output.horizonMonths.map((m, i) => <tr key={m}><th scope="row" style={{ position: "sticky", left: 0, background: "var(--s1)" }}>{m}</th><td className="num r">{scenarioMoney(trajectory.receiptsMinor[i])}</td><td className="num r">{scenarioMoney(trajectory.paymentsMinor[i])}</td><td className="num r">{scenarioMoney(BigInt(trajectory.receiptsMinor[i]) - BigInt(trajectory.paymentsMinor[i]))}</td><td className="num r">{scenarioMoney(trajectory.closingCashMinor[i])}</td></tr>)}</tbody></table></div> : <p role="alert">Selected reference path unavailable. Choose a retained path.</p>}
  </>;
}

function RecordedStudyComparison({ comparison }: { comparison: StudyScenarioComparison }) {
  const rows = [comparison.model, comparison.baseline];
  return <section className="col" aria-labelledby="study-distribution-title"><h4 id="study-distribution-title" className="b">Recorded model and baseline distributions · 500 paths each</h4>
    <p className="sm">Same synthetic unit {comparison.unit}, USD cumulative operating net, July–December 2025; generator {comparison.modelVersion}. These are registered study observations, separate from the three display paths below and from a new request. Both methods use the same history, opening cash and horizon; the seasonal-naive baseline ignores stress by design. Changing method and method-derived seed is not a causal test of one assumption.</p>
    <p className="sm">The bar spans the recorded p5 to p95 ranks of cumulative operating net. The dot marks p50. The table gives the exact values in USD. The study reports those ranks and leaves the outcomes beyond them unshown.</p>
    <RangeChart rows={rows} />
    <div className="tw" role="region" aria-label="Recorded model and baseline quantiles" tabIndex={0}><table className="tbl sm"><caption>{comparison.unit} · 500 paths per method · p5, p50 and p95 cumulative operating net in USD</caption><thead><tr><th scope="col">Method</th><th scope="col" className="r">p5 USD</th><th scope="col" className="r">p50 USD</th><th scope="col" className="r">p95 USD</th></tr></thead><tbody>{rows.map(row=><tr key={row.method}><th scope="row" style={{ position: "sticky", left: 0, background: "var(--s1)", maxWidth: 180, whiteSpace: "normal" }}>{row.method}</th><td className="num r">{scenarioMoney(row.q05Minor)}</td><td className="num r">{scenarioMoney(row.q50Minor)}</td><td className="num r">{scenarioMoney(row.q95Minor)}</td></tr>)}</tbody></table></div>
    <p className="sm">Median difference, model minus baseline: {scenarioMoney(BigInt(comparison.model.q50Minor)-BigInt(comparison.baseline.q50Minor))}. Subtracted in integer minor units before display. Synthetic realised net: {scenarioMoney(comparison.actualMinor)}. A single held-out unit does not establish population coverage or real-world forecast accuracy.</p>
    <details><summary>Registered comparison provenance</summary><dl className="kvs sm"><dt>Registered seed</dt><dd>{comparison.registeredSeed}; unit seeds are method-derived by the study runner. This comparison record does not embed each derived seed.</dd><dt>Final result / SHA-256</dt><dd className="any"><a href={`https://github.com/GenerativeFinance/gefi/blob/${manifest.source.revision}/${comparison.sourceFinal.path}`}>{comparison.sourceFinal.path}</a><br/><code>{comparison.sourceFinal.sha256}</code></dd><dt>Protocol / SHA-256</dt><dd className="any"><a href={`https://github.com/GenerativeFinance/gefi/blob/${manifest.source.revision}/${comparison.sourceProtocol.path}`}>{comparison.sourceProtocol.path}</a><br/><code>{comparison.sourceProtocol.sha256}</code></dd></dl></details>
  </section>;
}

/** Closing cash of every retained path, in USD, month by month. */
function PathChart({ paths, months, scope }: { paths: number[][]; months: readonly string[]; scope: string }) {
  const [region, W] = useChartWidth(236);
  const L = 56, R = W - 32, T = 14, B = 206;
  const ticks = axisTicks(paths.flat());
  const x = (month: number) => L + month / Math.max(1, months.length - 1) * (R - L);
  const y = (usd: number) => B - (usd - ticks[0]) / (ticks.at(-1)! - ticks[0] || 1) * (B - T);
  const line = (i: number) => ({ stroke: ["var(--prit)", "var(--wa)", "var(--sim)"][i % 3], strokeWidth: 2.5, strokeDasharray: [undefined, "8 4", "2 4"][i % 3] });
  return <>
    <p className="sm b">Closing cash, USD · {scope}</p>
    <div ref={region} className="tw" role="region" aria-label="Recorded synthetic paths chart" tabIndex={0} style={{ maxWidth: 860 }}>
      <svg viewBox={`0 0 ${W} 238`} width={W} height={238} style={{ display: "block" }} role="img" aria-label={`Recorded synthetic closing cash in USD. ${scope}.`} aria-describedby="retained-distribution-summary">
        <ValueLines ticks={ticks} y={y} left={L} right={R} />
        {labelledPoints(months.length, R - L, 64).map(i => <text key={months[i]} x={x(i)} y="228" textAnchor="middle" fontSize="12" fill="currentColor">{months[i]}</text>)}
        {paths.map((path, i) => <polyline key={i} fill="none" {...line(i)} points={path.map((usd, month) => `${x(month)},${y(usd)}`).join(" ")} />)}
      </svg>
    </div>
    <ChartKey items={paths.map((_, i) => ({ id: `${i}`, mark: <line x1="0" x2="24" y1="6" y2="6" {...line(i)} />, text: `Path ${i + 1}` }))} />
  </>;
}

/** The recorded p5 to p95 span of each method, with p50 as a dot, on one USD axis. */
function RangeChart({ rows }: { rows: StudyScenarioComparison["model" | "baseline"][] }) {
  const [region, W] = useChartWidth(236);
  const usd = (minor: string) => Number(minor) / 100;
  const ticks = axisTicks(rows.flatMap(row => [usd(row.q05Minor), usd(row.q95Minor)]));
  const x = (value: number) => 32 + (value - ticks[0]) / (ticks.at(-1)! - ticks[0] || 1) * (W - 64);
  const labels = axisLabels(ticks), zero = ticks.indexOf(0);
  const every = x(ticks[1]) - x(ticks[0]) < 44 ? 2 : 1; // A narrow chart names every second line, counted from zero.
  return <>
    <p className="sm b">Cumulative operating net, USD · July–December 2025 · 500 recorded paths per method. This is not closing cash.</p>
    <div ref={region} className="tw" role="region" aria-label="Recorded study quantile chart" tabIndex={0} style={{ maxWidth: 860 }}>
      <svg viewBox={`0 0 ${W} 160`} width={W} height={160} style={{ display: "block" }} role="img" aria-label="Recorded 500-path model and baseline cumulative net p5 to p95, with p50 markers. Exact USD values are in the table.">
        {ticks.map((value, i) => <g key={value} fontSize="12" fill="currentColor">
          <line x1={x(value)} x2={x(value)} y1="8" y2="132" stroke="currentColor" strokeOpacity={value ? 0.2 : 0.6} />
          {(i - zero) % every === 0 && <text x={x(value)} y="150" textAnchor="middle">{labels[i]}</text>}
        </g>)}
        {rows.map((row, i) => { const colour = ["var(--prit)", "var(--wa)"][i]; return <g key={row.method}>
          <text x="32" y={26 + i * 60} fill="currentColor" fontSize="12" stroke="var(--s1)" strokeWidth="4" paintOrder="stroke">{i === 0 ? "Seasonal AR model" : "Seasonal naive baseline"}</text>
          <line x1={x(usd(row.q05Minor))} x2={x(usd(row.q95Minor))} y1={44 + i * 60} y2={44 + i * 60} stroke={colour} strokeWidth="4" />
          <circle cx={x(usd(row.q50Minor))} cy={44 + i * 60} r="6" fill={colour} />
        </g>; })}
      </svg>
    </div>
  </>;
}
