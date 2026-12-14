"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { EXAMPLE_BINDING, EXAMPLE_CONFIG, EXAMPLE_MEMBERS, EXAMPLE_STATES, exampleConfigErrors, exampleFrame, transitionExample, type ExampleConfig, type ExampleState, type ExampleTransition } from "@/lib/m8/federation-example";
import styles from "./federation-example.module.css";

export function FederationExample() {
  const [config, setConfig] = useState<ExampleConfig>({ ...EXAMPLE_CONFIG });
  const [reviewed, setReviewed] = useState<ExampleConfig | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [state, setState] = useState<ExampleState>("dropout");
  const [records, setRecords] = useState<ExampleTransition[]>([]);
  const [result, setResult] = useState<ExampleTransition | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const setup = useRef<HTMLFormElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (result || viewing !== null || returning.current) (resultHeading.current ?? reviewButton.current)?.focus();
    returning.current = false;
  }, [result, viewing]);
  const frame = exampleFrame(state);
  const selectedRecord = viewing === null ? null : records[viewing];
  const displayed = selectedRecord?.source ?? result?.result ?? frame;
  const lockedConfig = selectedRecord?.config ?? result?.config ?? reviewed;
  const canContinue = reviewed !== null && ["dropout", "stalled"].includes(state) && frame.ready !== null && frame.ready >= reviewed.quorum;
  const canRetry = ["dropout", "quorum", "stalled", "partial", "aggregation_failed", "canceled"].includes(state);
  const canRefresh = ["stale", "disconnected"].includes(state);
  function edit(next: ExampleConfig) { setConfig(next); setReviewed(null); setResult(null); setViewing(null); setErrors([]); }
  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problems = exampleConfigErrors(config);
    setErrors(problems); setReviewed(problems.length ? null : { ...config }); setResult(null); setViewing(null);
    if (problems.length) (setup.current?.elements.namedItem(config.aggregation !== "fedavg" ? "aggregation" : "proof") as HTMLElement | null)?.focus();
  }
  function transition(kind: ExampleTransition["kind"]) {
    if (!reviewed || records.length >= 50) return;
    const source = kind === "retry" && result?.kind === "restore" ? result.result : frame;
    const next = transitionExample(source, reviewed, kind, records.length + 1);
    if (!next) return;
    setRecords([...records, next]); setResult(next); setViewing(null);
  }
  return <section className={`card col ${styles.example}`} aria-labelledby="fed-example-heading">
    <div className="ch"><h2 id="fed-example-heading" className="b">Explore a simulated federation run</h2><span className="chip sim">Interactive teaching example</span></div>
    <p className={styles.copy}>Review a metadata-complete setup, then inspect a dropout and recovery. This separate story uses <b>SIM</b> identities. It does not approve the blocked DS versions above, contact institutions or send a start request. Human collaborators are not federation participants.</p>
    <form ref={setup} className="col" onSubmit={review}>
      <fieldset className="col"><legend className="sm b">Setup example · {EXAMPLE_BINDING.runId} / {EXAMPLE_BINDING.modelVersion} / {EXAMPLE_BINDING.configuration}</legend>
        <dl className={`${styles.facts} sm`}><dt>Purpose · owner</dt><dd>Credit-research classifier training · Kenji Mori (fictional operator)</dd>
          <dt>Data · policy</dt><dd>Four illustrative USD schemas with loan_status_12m, training permission and fresh connectivity assumed. {EXAMPLE_BINDING.policyVersion}, dated 2026-11-20. No signed agreement.</dd>
          <dt>Configuration</dt><dd>10 planned rounds. Local step count, resource consumption and monetary cost are unknown. Participant supplies local computation; coordinator aggregation cost has no payer contract.</dd>
          <dt>Privacy</dt><dd>Raw ledgers stay participant-local by design intent. No differential privacy, secure aggregation, hardware isolation or workload proof is enforced by this example.</dd></dl>
        <div className={styles.controls}>
          <label className={`sm ${styles.field}`}>Example quorum<select className="btn" name="quorum" value={config.quorum} onChange={event => edit({ ...config, quorum: Number(event.target.value) as 3 | 4 })}><option value="3">3 of 4 participants</option><option value="4">4 of 4 participants</option></select></label>
          <label className={`sm ${styles.field}`}>Example aggregation<select className="btn" name="aggregation" aria-invalid={errors.length > 0 && config.aggregation !== "fedavg"} aria-describedby={errors.length ? "fed-setup-errors" : undefined} value={config.aggregation} onChange={event => edit({ ...config, aggregation: event.target.value as ExampleConfig["aggregation"] })}><option value="fedavg">FedAvg illustration</option><option value="secure">Secure aggregation · unsupported</option></select></label>
          <label className="row sm"><input name="proof" type="checkbox" checked={config.proof} aria-invalid={errors.length > 0 && config.proof} aria-describedby={errors.length ? "fed-setup-errors" : undefined} onChange={event => edit({ ...config, proof: event.target.checked })}/>Require classifier-training proof</label>
          <button className="btn" ref={reviewButton} type="submit">Review simulated setup</button>
        </div>
        {errors.length > 0 && <ul id="fed-setup-errors" role="alert">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
      </fieldset>
    </form>
    {!reviewed && !selectedRecord && <p className="sm mu" role="status">Review this setup to open its examples. No live federation adapter is connected to this page.</p>}
    {reviewed && <>
      <p className="sm" role="status">All 4 of 4 hypothetical metadata records pass; quorum {reviewed.quorum} met. <b>Live execution still unavailable.</b> The canonical API has round endpoints, but this example is not bound to its owned model hash, approved roster, policy hash or attempt. Verification not integrated.</p>
      <label className={`sm ${styles.field}`}>Run-state example<select className="btn" value={state} onChange={event => { setState(event.target.value as ExampleState); setResult(null); setViewing(null); }}>
        {EXAMPLE_STATES.map(key => <option key={key} value={key}>{exampleFrame(key).title}</option>)}
      </select></label>
      <p className="xs mu">The selector opens fixed stories. Recovery actions preview local changes within a story.</p>
    </>}
    {(reviewed || selectedRecord) && (
      <section className="col" aria-labelledby="fed-example-result">
        <h3 id="fed-example-result" tabIndex={-1} ref={resultHeading} className="b">{displayed.title}</h3>
        <dl className={`${styles.facts} sm`}><dt>Run identity</dt><dd className="mono">{displayed.binding.runId}</dd>
          <dt>Attempt identity</dt><dd className="mono">{displayed.id}</dd>
          {result?.kind === "retry" && !selectedRecord && <><dt>Source attempt</dt><dd className="mono">{result.source.id}</dd></>}
          <dt>Input model version</dt><dd>{displayed.binding.modelVersion}</dd>
          <dt>Setup binding</dt><dd>{displayed.binding.configuration} · {displayed.binding.policyVersion} · quorum {lockedConfig?.quorum} · 10 rounds</dd><dt>Progress</dt><dd>{displayed.rounds} / 10 last-known story rounds aggregated. This is not a percentage of training, verification or evaluation.</dd><dt>Current readiness</dt><dd>{displayed.ready === null ? "Unknown; continuation withheld" : `${displayed.ready} of 4 available in the story`}</dd><dt>Time · resource use · losses</dt><dd>Unknown · no participant measurements</dd><dt>Resulting model version</dt><dd>Not created; example completion cannot publish a registry artifact</dd></dl>
        <div className="tw" role="region" tabIndex={0} aria-label="Simulation stages and participant contributions"><table className={`tbl sm ${styles.table} ${styles.stages}`}>
          <caption>Stage status for {displayed.id}. Participant records stay local.</caption><thead><tr><th scope="col">Stage</th><th scope="col">Separate status</th></tr></thead><tbody>{displayed.lanes.map(lane => <tr key={lane.name}><th scope="row">{lane.name}</th><td>{lane.status}</td></tr>)}</tbody></table></div>
        <details><summary className="sm b">Contributions and policy coverage for this story</summary><ul className="sm">{EXAMPLE_MEMBERS.map(member => <li key={member.version}>{member.name} · <span className="mono">{member.version}</span> · illustrative dataset version, no data link or grant</li>)}</ul><p className="sm">Each participant would send one model update and an example count for the selected round; queued/offline counts are unknown. The coordinator would receive those updates, not raw ledgers, identifiers or per-row labels. Policy design is not an enforced privacy assurance.</p></details>
        <p role="status" className={styles.copy}>{displayed.consequence}</p><p className={`sm mu ${styles.copy}`}>Next: {displayed.recovery}</p>
        {selectedRecord ? <div className="col">
          <p className="sm">Retained source snapshot before {selectedRecord.kind}. This session-only record is read-only.</p>
          <button className="btn" type="button" onClick={() => { returning.current = true; setViewing(null); }}>Return to current example</button>
        </div> : result ? <div className="col">
          <p className={`sm ${styles.record}`}>{result.kind === "retry"
            ? `New attempt ${result.result.id} derives from ${result.source.id}, checkpoint round ${result.checkpoint}. The source snapshot is retained.`
            : `${result.result.id} keeps the same attempt identity. Its previous snapshot is retained; the displayed change is simulated.`}</p>
          {result.kind === "restore" && <button className="btn" type="button" disabled={records.length >= 50}
            onClick={() => transition("retry")}>Preview retry after restore</button>}
          <button type="button" className="btn" onClick={() => { returning.current = true; setResult(null); }}>Return to source story</button>
        </div> : <div className={styles.controls}>
          {state === "dropout" && <button type="button" className="btn" disabled={records.length >= 50}
            onClick={() => transition("restore")}>Preview Meridian restore</button>}
          <button type="button" className="btn" disabled={!canContinue || records.length >= 50} onClick={() => transition("continue")}>Preview same-attempt continuation</button>
          <button type="button" className="btn" disabled={!canRetry || records.length >= 50} onClick={() => transition("retry")}>Preview new-attempt retry</button>
          <button type="button" className="btn" disabled={!canRefresh || records.length >= 50} onClick={() => transition("refresh")}>Preview status refresh</button>
        </div>}
        {!result && !selectedRecord && <p className="xs mu">Continuation requires a paused story and quorum. Retry is limited to recoverable stories and always creates a distinct SIM attempt. Verification failures have no bypass. Status refresh is illustrative. No controls submit to a service.</p>}
        {records.length >= 50 && <p role="status" className="sm">Session example limit reached (50). Existing snapshots remain readable. Reload starts a new local session.</p>}
      </section>
    )}
    {records.length > 0 && <details><summary className="sm b">Retained source snapshots · {records.length}</summary><p className="xs mu">Stored only in this mounted page. Navigation or reload clears this example history; it is not durable audit evidence.</p><ul className="col sm">{records.map((record, index) => <li key={index} className={styles.record}><button className="btn s" type="button" onClick={() => setViewing(index)}>Inspect source snapshot {index + 1}: {record.source.id}</button><span> → {record.kind} → {record.result.id} · original {record.source.rounds}/10 rounds · quorum {record.config.quorum}</span></li>)}</ul></details>}
    <nav className="row" aria-label="Simulation related records"><Link className="btn s" href="/models?source=demo&q=MDL-0012">Inspect the model registry</Link><Link className="btn s" href="/evaluation">Open separately scoped evaluations</Link><Link className="btn s" href="/evidence">Inspect evidence scope</Link></nav>
    <p className="xs mu">These destinations do not contain a model, evaluation or evidence record for a SIM attempt. A fixed public proof example cannot validate this story.</p>
  </section>;
}
