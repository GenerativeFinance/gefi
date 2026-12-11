"use client";
import {useEffect,useRef,useState} from "react";
import data from "@/lib/m8/momentum-adjustments.json";
import {momentumAdjustmentView,type MomentumCatalog} from "@/lib/m8/momentum-adjustments";
const catalog=data as MomentumCatalog;
type View=Awaited<ReturnType<typeof momentumAdjustmentView>>;
const exact=(q:{numerator:string;denominator:string}|null)=>q?q.numerator+"/"+q.denominator:"Unavailable";
export function MomentumAdjustments(){
  const [selected,setSelected]=useState("attempt-2:p3"),[security,setSecurity]=useState("SPLIT"),[control,setControl]=useState("recorded");
  const [view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false);
  const generation=useRef(0),status=useRef<HTMLHeadingElement>(null);
  const record=catalog.records.find(r=>r.id===selected)!;
  useEffect(()=>{if(view)status.current?.focus();},[view]);
  const clear=()=>{generation.current++;setView(null);setBusy(false);};
  async function inspect(){
    const token=++generation.current;setBusy(true);setView(null);
    const supplied=structuredClone(record);
    if(control==="missing-adjustments")supplied.adjustments=null;
    if(control==="changed-adjustment"){
      if(supplied.adjustments?.length)supplied.adjustments[0].exDate="2099-01-01";
      else supplied.configurationSha256="a".repeat(64);
    }
    const v=await momentumAdjustmentView(catalog,control==="missing-result"?"missing":selected,supplied);
    if(token===generation.current){setView(v);setBusy(false);}
  }
  const row=view&&view.status!=="unavailable"?view.rows.find(r=>r.id===security):null;
  return <section className="col" aria-label="Momentum adjustment result reader" style={{gap:14,minWidth:0}}>
    <p>Retained authored-synthetic records only. Readback identity is separate from the original study outcome. No publication-availability check, signal replay or rank recomputation runs here.</p>
    <div className="col" style={{gap:8}}>
      <label htmlFor="momentum-result">Recorded momentum result</label>
      <select id="momentum-result" value={selected} onChange={e=>{clear();setSelected(e.target.value);const r=catalog.records.find(r=>r.id===e.target.value)!;if(!r.rows.some(x=>x.id===security))setSecurity(r.kind==="study"?"SPLIT":"C");}}>
        {catalog.records.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}
      </select>
      <label htmlFor="momentum-security">Security in this recorded universe</label>
      <select id="momentum-security" value={security} onChange={e=>{clear();setSecurity(e.target.value);}}>{record.rows.map(r=><option key={r.id} value={r.id}>{r.id}</option>)}</select>
      <label htmlFor="momentum-control">Reader recovery control · synthetic</label>
      <select id="momentum-control" value={control} onChange={e=>{clear();setControl(e.target.value);}}>
        <option value="recorded">Retained metadata</option><option value="missing-adjustments">Missing adjustment metadata</option>
        <option value="changed-adjustment">Changed effective date / mismatched identity</option><option value="missing-result">Missing selected result</option>
      </select>
      <button className="btn" onClick={inspect} disabled={busy}>{busy?"Inspecting…":"Inspect momentum result"}</button>
    </div>
    {view&&<div className="col" aria-live="polite" style={{gap:12,minWidth:0}}>
      <h2 ref={status} tabIndex={-1}>Readback identity · {view.status}</h2>
      {view.status==="unavailable"?<p role="alert">{view.reason} Restore retained metadata and inspect again.</p>:<>
        <p><b>{view.record.label}</b> · selected security <b>{security}</b> · original mechanics outcome <b>{view.record.outcome}</b>.</p>
        {view.record.outcome==="failed"&&<p role="status">Retained failed date-only attempt. A reconciled price trace does not repair its publication/source errors or promote its outcome.</p>}
        {view.reason&&<p role="status">{view.reason}</p>}
        <dl className="kvs sm"><dt>Model / as of</dt><dd>{view.record.modelVersion} · {view.record.asOfDate}</dd>
          <dt>Recorded cutoff</dt><dd>{view.record.cutoff}</dd><dt>Price boundaries</dt><dd>{view.record.window.start} through {view.record.window.endInclusive}, inclusive; skip{view.record.window.skipDays} days.</dd>
          <dt>Adjustment method</dt><dd>Split-only convention of the retained producer. Prices strictly before an effective split are divided by its ratio. No dividend or total-return adjustment is established.</dd>
          <dt>Adjustment version</dt><dd>Separate vendor/semantic adjustment version unavailable. Use the exact retained input-snapshot digest below; no current version is substituted.</dd>
          <dt>Adjustment input snapshot SHA-256</dt><dd><code>{view.record.adjustmentSnapshotSha256}</code></dd>
          <dt>Publication adapter</dt><dd>{view.record.adapterVersion??"Unavailable for the date-only/reference arm"} · retained identity only; not an adjustment version or source authentication.</dd>
          <dt>Price currency / units</dt><dd>Currency unavailable in the native contract. Raw/adjusted prices use the same unspecified source price unit; momentum is an exact simple-return ratio.</dd>
        </dl>
        {row&&<section className="col" aria-label={"Selected security "+row.id} style={{gap:10,minWidth:0}}>
          <h3>{row.id} · retained price position {row.pricePosition??"Unavailable"} · combined position {row.combinedPosition??"Unavailable"}</h3>
          <p>Positions are the archived display order, not newly calculated ranks. Recorded price momentum: <b>{exact(row.recordedReturn)}</b> simple return. Qualification: <b>{row.adjustmentQualification}</b>.</p>
          {row.excludedReasons.length>0&&<p>Recorded exclusions: {row.excludedReasons.join(", ")}. An excluded return/position is unavailable, not zero.</p>}
          <dl className="kvs sm"><dt>Raw start close</dt><dd>{row.rawStart?row.rawStart.close+" on "+row.rawStart.date:"Unavailable · no retained boundary"}</dd>
            <dt>Raw end close</dt><dd>{row.rawEnd?row.rawEnd.close+" on "+row.rawEnd.date:"Unavailable · no retained boundary"}</dd>
            <dt>Boundary source record IDs</dt><dd>Start: {row.rawStart?.sourceRecordIds.join(", ")||"Unavailable"}; end: {row.rawEnd?.sourceRecordIds.join(", ")||"Unavailable"}. IDs are from the retained input/audit, not a fresh availability decision.</dd>
            <dt>Applied start / end factors</dt><dd>{row.trace?row.trace.startFactor+" / "+row.trace.endFactor:"Unavailable · adjustment or boundary metadata missing"}</dd>
            <dt>Reconciled split-only prices</dt><dd>{row.trace?row.trace.adjustedStart+" → "+row.trace.adjustedEnd:"Unavailable · no qualified adjusted-price trace"}</dd>
            <dt>Exact reconciliation</dt><dd>{row.trace?row.trace.return+" = adjusted end / adjusted start − 1; matches the retained return":"Unavailable · archived numeric return above remains unqualified"}</dd>
            <dt>Delisting effective date</dt><dd>{row.delistDate??"Unavailable · no date retained for this name"}</dd>
          </dl>
          <h4>Retained split notices · effective dates</h4>
          {view.record.adjustments===null?<p>Unavailable · adjustment records were not supplied to the reader.</p>:
            view.record.adjustments.filter(a=>a.securityId===row.id).length?
              <ul className="col">{view.record.adjustments.filter(a=>a.securityId===row.id).map(a=><li key={a.sourceId}>
                {a.sourceId} · ex-date {a.exDate} · ratio {a.splitRatio} · {a.exDate<=view.record.asOfDate?"effective by the recorded as-of date":"not yet effective at this as-of date"}.
                {a.sourceRecord?<span> Published {a.sourceRecord.publishedAt}; available {a.sourceRecord.availableAt}; original audit included: {String(a.sourceRecord.auditIncluded)}.</span>:<span> Publication/source record metadata unavailable.</span>}
              </li>)}</ul>:<p>No split records supplied for this name. This does not establish complete adjustment coverage.</p>}
          <p className="xs">{row.completeness}</p>
          {row.delistingNotice&&<p>Retained delisting notice {row.delistingNotice.recordId}: published {row.delistingNotice.publishedAt}, available {row.delistingNotice.availableAt}, effective {row.delistingNotice.effectiveDate}. Selection follows the archived audit; it is not rechecked here.</p>}
          {row.terminal&&<aside className="card col" aria-label="Later archived terminal outcome"><h4>Later archived terminal outcome · not a signal input</h4>
            <p>Supplied adjusted entry {row.terminal.entryAdjustedPrice} on {row.terminal.entryDate}; exit {row.terminal.exitAdjustedPrice} on {row.terminal.exitDate}; available {row.terminal.availableAt}; exact label return {row.terminal.return}.</p>
            <p>This authored label was recorded after the selected cutoff. It does not authenticate settlement, an executable short, recovery proceeds or portfolio performance.</p>
          </aside>}
        </section>}
        <details><summary>Exact selected report, ranking and input identities</summary><dl className="kvs xs">
          <dt>Report</dt><dd>{view.record.source.path} · {view.record.source.bytes} bytes · SHA-256 <code>{view.record.source.sha256}</code></dd>
          <dt>Origin / model configuration</dt><dd>{view.record.originId} · <code>{view.record.configurationSha256}</code></dd>
          <dt>Consumer screen-payload SHA-256</dt><dd><code>{view.record.screenSha256}</code></dd>
          <dt>Projection SHA-256</dt><dd><code>{view.record.projectionSha256}</code></dd>
          <dt>Original source revision</dt><dd><code>{view.record.sourceRevision}</code></dd>
          <dt>Price ranking</dt><dd>{view.record.rankings.priceOnly.join(", ")}</dd><dt>Combined ranking</dt><dd>{view.record.rankings.combined.join(", ")}</dd>
        </dl></details>
      </>}
    </div>}
    <p className="xs">#796 attempt1 remains failed; attempt2 passed mechanics on the same synthetic fixtures, not independent confirmation. #406 evidence is separate. Full empirical GF-M68 remains not_run; shared admission not_admitted. Current data rights, authorized execution and artifact-service verification are unavailable here.</p>
  </section>;
}
