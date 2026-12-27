'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import evidence from '@/lib/m8/portfolio-transition.json';
import {portfolioTransition,transitionNumber,transitionMoney,exactTransition} from '@/lib/m8/portfolio-transition';
import styles from './portfolio-allocation-transition.module.css';
const labels:Record<string,string>={turnover:'Retained · 50/50 to 60/40',zero_turnover:'Retained · no weight change',two_asset:'Retained · starting allocation missing','synthetic-zero-weight-exit':'Synthetic control · full exit from asset a'};
const sourceBase='https://github.com/GenerativeFinance/gefi/blob/6625746095e8f4ce96f0085d9c2d002ed41f4d4f/platform/';
export function PortfolioAllocationTransition(){
 const [selected,setSelected]=useState('turnover');
 useEffect(()=>{const sync=()=>setSelected(new URL(window.location.href).searchParams.get('allocation')??'turnover');sync();window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync);},[]);
 function choose(id:string){const url=new URL(window.location.href);url.searchParams.set('allocation',id);window.history.pushState(null,'',url);setSelected(id);}
 const row=evidence.cases.find(x=>x.id===selected);let reading:ReturnType<typeof portfolioTransition>|null=null;
 try{if(row)reading=portfolioTransition(row);}catch{/* Withhold the entire comparison on incompatible retained values. */}
 function download(){if(!reading)return;const blob=new Blob([JSON.stringify({scope:evidence.scope,selectedCase:reading.record.id,source:reading.record.source,input:reading.record.input,output:reading.record.output,transition:reading},null,2)+'\n'],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`gfm02-transition-${reading.record.id}-${reading.record.output.configurationSha256.slice(0,12)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 const amount=reading?.turnoverMinor;
 return <section className={'card col '+styles.reader} id="pf-model-transition" aria-labelledby="allocation-heading" data-testid="allocation-reader">
  <div><p className="eyebrow">GF-M02 · retained numerical proposals</p><h3 className="b" id="allocation-heading" tabIndex={-1}>Current weights → proposed targets</h3></div>
  <p className="sm">Public synthetic references, separate from the PF-01 paper account above. These are continuous weights, not orders or executable lots. Project execution is unavailable; no portfolio run is connected.</p>
  <label className="col sm">Retained allocation case<select className="btn" value={row?selected:''} onChange={e=>choose(e.target.value)} aria-describedby="allocation-scope">
   {!row&&<option value="">Unknown retained case</option>}{evidence.cases.map(x=><option key={x.id} value={x.id}>{labels[x.id]??x.id}</option>)}
  </select></label>
  <p id="allocation-scope" className="xs mu">Original references are recorded numerical checks. The new exit control is separately labelled. The registered study used no charged transaction costs; it is not a cost-adjusted investment result.</p>
  {!reading?<div role="alert" className="st err"><p>No compatible retained allocation is available for this selection. No current weights, targets or turnover are inferred.</p><button className="btn" onClick={()=>choose('turnover')}>Return to retained 50/50 case</button></div>:<>
   <p role="status" className="sm" data-testid="allocation-selection"><b>{labels[reading.record.id]}</b> · portfolio-optimiser-1.0.0 · {reading.record.sourceKind==='frozen_reference'?'Frozen numerical reference':'New synthetic numerical control'}</p>
   <dl className={'kvs sm '+styles.identity}><dt>As of / simple-return period</dt><dd>{reading.record.input.market.asOfDate} · {reading.record.output.period.start} to {reading.record.output.period.endExclusive} (end exclusive)</dd>
   <dt>Supplied capital</dt><dd>{transitionMoney({numerator:reading.record.input.capitalMinor,denominator:'1'},reading.record.output.minorDigits)} {reading.record.output.currency} ({reading.record.input.capitalMinor} minor units, scale {reading.record.output.minorDigits}). Not a connected balance.</dd></dl>
   <div className={styles.scroll} role="region" aria-label="Current and target weights" tabIndex={0}><table className="tbl"><caption>Selected universe only · dimensionless weights; changes in percentage points (pp), rounded half-even for display.</caption><thead><tr><th scope="col">Asset</th><th scope="col" className="r">Current</th><th scope="col" className="r">Target</th><th scope="col" className="r">Change</th><th scope="col">Proposal</th></tr></thead><tbody>
    {reading.rows.map(x=><tr key={x.assetId}><th scope="row">{x.assetId}</th><td className="num r">{x.current?transitionNumber(x.current,100n)+'%':'Unavailable'}</td><td className="num r">{transitionNumber(x.target,100n)}%</td><td className="num r">{x.change?(BigInt(x.change.numerator)>0n?'+':'')+transitionNumber(x.change,100n)+' pp':'Unavailable'}</td><td>{x.action}</td></tr>)}
   </tbody></table></div><p className={'xs mu '+styles.scrollHint}>Scroll the table horizontally for changes and proposal labels.</p>
   <div className={styles.measures}><div><h4>Estimated one-way turnover</h4><p data-testid="allocation-turnover">{reading.oneWayTurnover?transitionNumber(reading.oneWayTurnover,100n)+'%':'Unavailable · starting allocation missing'}</p><p className="xs mu">Half the sum of absolute target-minus-current changes. {reading.grossWeightChange?'Gross weight change '+transitionNumber(reading.grossWeightChange,100n)+'%.':'Missing current weights are not treated as zero.'}</p></div>
   <div><h4>Turnover notional estimate</h4><p data-testid="allocation-notional">{amount?transitionMoney(amount,reading.record.output.minorDigits)+' '+reading.record.output.currency:'Unavailable'}</p><p className="xs mu">{amount?`${exactTransition(amount)} ${reading.record.output.currency} minor units at the fixed supplied capital. `:''}Not buy-plus-sell traded notional, fills or fees.</p></div>
   <div><h4>Transaction costs</h4><p className="chip wa">Unavailable · unsupported estimate</p><p className="xs mu">{reading.costs.reason} Zero turnover does not establish zero total costs.</p></div></div>
   <details><summary>Exact fractions and selected source</summary><ul className="sm">{reading.rows.map(x=><li key={x.assetId}>{x.assetId}: current {x.current?exactTransition(x.current):'unavailable'}, target {exactTransition(x.target)}, change {x.change?exactTransition(x.change):'unavailable'}.</li>)}</ul><p className="xs mu">Source: <code>{reading.record.source.path}</code> · case <code>{reading.record.id}</code> · registered study #679.</p>
   <dl className={'kvs sm '+styles.identity}><dt>Configuration SHA-256</dt><dd><code>{reading.record.output.configurationSha256}</code></dd><dt>Source SHA-256</dt><dd><code>{reading.record.source.sha256}</code></dd></dl><p className="xs mu">These file digests identify public reference bytes, not an authorized production receipt.</p>
   {reading.record.sourceKind==='frozen_reference'&&<a href={sourceBase+reading.record.source.path} target="_blank" rel="noreferrer">Inspect original frozen source</a>}</details>
   <div className="row"><button className="btn" type="button" onClick={download}>Download selected transition JSON</button><Link href="/evaluation">Review recorded model evidence</Link></div>
  </>}
 </section>;
}
