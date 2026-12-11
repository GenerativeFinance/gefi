"use client";
import { useEffect, useRef, useState } from "react";
import data from "@/lib/m8/factor-contributions.json";
import { factorContributionView, type FactorCatalog } from "@/lib/m8/factor-contributions";
import styles from "./experiment-receipt.module.css";
const catalog = data as FactorCatalog;
type View = Awaited<ReturnType<typeof factorContributionView>>;
const fmt = (n: number) => n===0?"0":n.toPrecision(12);
export function FactorContributions() {
  const [selected,setSelected]=useState("reference:offsetting-factors-all-tied");
  const [control,setControl]=useState("recorded");
  const [view,setView]=useState<View|null>(null);
  const [busy,setBusy]=useState(false);
  const generation=useRef(0),status=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(view)status.current?.focus();},[view]);
  const clear=()=>{generation.current++;setView(null);setBusy(false);};
  async function inspect() {
    const token=++generation.current;setBusy(true);setView(null);
    const supplied=control==="mismatched"?structuredClone(catalog.records.find(r=>r.id===selected)!):undefined;
    if(supplied)supplied.source.sha256="a".repeat(64);
    const value=await factorContributionView(catalog,control==="missing"?"missing":selected,supplied);
    if(token===generation.current){setView(value);setBusy(false);}
  }
  return <section className="col" style={{gap:16,minWidth:0}} aria-label="Recorded factor contribution reader">
    <p>These are public synthetic numerical cases from #406 and a separate independent policy control. Scores are dimensionless weighted z-score sums, not probabilities. No ranking or walk-forward study runs in this reader.</p>
    <div className="col" style={{gap:8}}>
      <label htmlFor="factor-case">Recorded result</label>
      <select id="factor-case" value={selected} onChange={e=>{clear();setSelected(e.target.value);}}>
        {catalog.records.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}
      </select>
      <label htmlFor="factor-control">Reader recovery control · synthetic</label>
      <select id="factor-control" value={control} onChange={e=>{clear();setControl(e.target.value);}}>
        <option value="recorded">Retained record</option><option value="missing">Missing result</option><option value="mismatched">Mismatched report identity</option>
      </select>
      <button className="btn" onClick={inspect} disabled={busy}>{busy?"Inspecting…":"Inspect selected result"}</button>
    </div>
    {view&&<div className="col" style={{gap:12,minWidth:0}} aria-live="polite">
      <h2 ref={status} tabIndex={-1}>Selected factor result · {view.status}</h2>
      {view.status==="unavailable"?<p role="alert">{view.reason} Restore the retained-record control and inspect again.</p>:<>
        <p><b>{view.record.label}</b> · case <code>{view.record.caseId}</code></p>
        <details><summary>Exact selected report and result identities</summary>
          <dl className="kvs xs"><dt>Recorded report</dt><dd>{view.record.source.path} · {view.record.source.bytes} bytes</dd>
            <dt>Report SHA-256</dt><dd><code>{view.record.source.sha256}</code></dd>
            <dt>Consumer result-payload SHA-256</dt><dd><code>{view.record.outputSha256}</code> · JSON transport normalizes −0.0 to0; original source bytes remain separately pinned.</dd>
            <dt>Input configuration</dt><dd><code>{view.record.configurationSha256}</code></dd>
          </dl>
        </details>
        {view.status==="refused"?<p role="alert">Native configuration refused: {view.reason}. No ranks available.</p>:<>
          <dl className="kvs sm"><dt>Producer</dt><dd>{view.result.modelVersion} · as of {view.result.asOfDate}</dd>
            <dt>Normalization</dt><dd>{view.request.policy.standardization}; type7 winsorization {view.request.policy.winsorizeLowerQuantile}–{view.request.policy.winsorizeUpperQuantile}; {view.request.policy.sectorNeutral?"within sector":"global universe"}</dd>
            <dt>Missing factors</dt><dd>{view.request.policy.missingPolicy}; minimum {view.request.policy.minimumFactorCoverage}; maximum observation age {view.request.policy.maxObservationAgeDays} days</dd>
            <dt>Weighting/policy version</dt><dd>Separate semantic version unavailable in producer1.0.0. This result uses its exact configuration, weight and policy digests; no later settings are applied.</dd>
            <dt>Weight configuration SHA-256</dt><dd><code>{view.weightingSha256}</code></dd><dt>Normalization/coverage policy SHA-256</dt><dd><code>{view.policySha256}</code></dd>
            <dt>Declared weight approver</dt><dd>{view.request.weightsApprovedBy} · caller-declared, not verified authority</dd>
          </dl>
          <p>Ties share competition rank; names are ordered by ID only for display. A combined rank is not the sum of factor ranks: the contributions sum to the score, and scores determine ranks.</p>
          {view.rows.map(r=><section key={r.id} className="col" style={{gap:6,minWidth:0}} aria-label={`Security ${r.id}`}>
            <h3>{r.id} · rank {r.rank} · score {fmt(r.score)}</h3>
            <p className="xs">Contribution sum {fmt(r.contributionSum)} · residual {fmt(r.residual)} (absolute tolerance1e−12) · {r.coverage.available}/{r.coverage.required} factors</p>
            <div className={`tw ${styles.observations}`} tabIndex={0} role="region" aria-label={`${r.id} factor contributions`}>
              <table className="tbl sm"><caption>Retained components · {r.id}</caption><thead><tr><th>Factor</th><th>Requested weight</th><th>Effective weight</th><th>Contribution</th><th>Source or exclusion reason</th></tr></thead>
                <tbody>{r.factors.map(f=><tr key={f.id}><th scope="row">{f.id}</th><td>{f.requestedWeight}</td>
                  <td>{f.effectiveWeight?`${f.effectiveWeight.numerator}/${f.effectiveWeight.denominator}`:"Unavailable"}</td>
                  <td>{f.contribution===null?"Unavailable · omitted":fmt(f.contribution)}</td><td>{f.reason??f.sourceId??"Source unavailable"}</td></tr>)}</tbody></table>
            </div>
          </section>)}
          <h3>Excluded securities</h3>
          {view.result.excluded.length?<ul>{view.result.excluded.map(e=><li key={e.id}>{e.id}: {e.reason}; available factors {e.availableFactors?.join(", ")??"not retained"}.</li>)}</ul>:<p>None in this recorded result.</p>}
          <details><summary>Retained normalization populations and thresholds</summary>
            <p>Producer1.0.0 normalizes available observations before applying security coverage exclusions; dropping a name does not imply normalization was refitted.</p>
            {view.result.normalisation.map(n=><p className="xs" key={n.group+":"+n.factor}>{n.group} / {n.factor}: n={n.count}, clip[{fmt(n.lowerClip)}, {fmt(n.upperClip)}], mean{fmt(n.mean)}, population SD{fmt(n.standardDeviation)}, clipped{n.clippedCount}, degenerate{String(n.degenerate)}.</p>)}
          </details>
          <details><summary>Independent or original reference derivation</summary><p>{view.record.reference}</p></details>
        </>}
      </>}
    </div>}
    <p className="xs">Read-only repository evidence, not an authorized durable model run. Source qualification, current rights, activation and artifact-service verification remain unavailable here.</p>
  </section>;
}
