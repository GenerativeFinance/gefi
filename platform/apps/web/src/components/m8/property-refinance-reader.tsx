'use client';
import {useEffect,useRef,useState} from 'react';
import evidence from '@/lib/m8/property-refinance.json';
import {propertyRefinance} from '@/lib/m8/property-refinance';
import {formatMinor} from '@/lib/m8/report-format';
import styles from './property-refinance-reader.module.css';
const labels:Record<string,string>={'retained-refinance':'Retained annual refinance','missing-refinance-rate':'Synthetic · refinance rate unavailable','after-horizon-refinance':'Synthetic · refinance after horizon'};
type View=Awaited<ReturnType<typeof propertyRefinance>>;
export function PropertyRefinanceReader(){
 const [id,setId]=useState('retained-refinance'),[ready,setReady]=useState<View|null>(null),[state,setState]=useState('Loading retained record');const sequence=useRef(0);
 useEffect(()=>{const sync=()=>{setReady(null);setId(new URL(location.href).searchParams.get('refinance')??'retained-refinance');};sync();addEventListener('popstate',sync);return()=>removeEventListener('popstate',sync);},[]);
 useEffect(()=>{let active=true;const token=++sequence.current;setReady(null);const selected=evidence.cases.find(c=>c.id===id);
  if(!selected){setState('Unknown retained scenario. No earlier result is shown.');return;}
  setState('Checking selected record identity');propertyRefinance(selected,{id: selected.id,payloadSha256:selected.binding.payloadSha256}).then(view=>{if(active&&token===sequence.current){setReady(view);setState('');}}).catch(()=>{if(active&&token===sequence.current)setState('Retained record failed its identity/context checks. No financial result is shown.');});return()=>{active=false;};
 },[id]);
 function choose(value:string){setReady(null);setState('Checking selected record identity');const url=new URL(location.href);url.searchParams.set('refinance',value);history.pushState(null,'',url);setId(value);}
 function download(){if(!ready)return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify({scope:evidence.scope,archive:evidence.archive,selectedCase:ready.record.id,context:ready.context,record:ready.record},null,2)+'\n'],{type:'application/json'}));a.href=url;a.download=`property-refinance-${ready.record.id}-${ready.context.payloadSha256.slice(0,12)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 const money=(value:string)=>ready?formatMinor(value,ready.context.minorDigits,ready.context.currency):'Unavailable';
 const rates=ready?.context.newTerms.ratePath;
 return <section className={'card col '+styles.reader} aria-labelledby="refi-heading" data-testid="refinance-reader">
  <h2 id="refi-heading">Refinance, property operations and exit</h2>
  <p className="sm"><b>Public synthetic numerical records.</b> No authorized project run, lender approval or live refinancing is connected. The zero-rate replacement loan is an explicit fixture assumption, not an available quote.</p>
  <label className="col sm">Retained refinance scenario<select className="btn" value={evidence.cases.some(c=>c.id===id)?id:''} onChange={e=>choose(e.target.value)}>
   {!evidence.cases.some(c=>c.id===id)&&<option value="">Unknown scenario</option>}{evidence.cases.map(c=><option key={c.id} value={c.id}>{labels[c.id]}</option>)}
  </select></label>
  {!ready?<div role="status"><p>{state}</p>{state.startsWith('Unknown')&&<button className="btn" onClick={()=>choose('retained-refinance')}>Return to retained refinance</button>}</div>:<>
   <p role="status" data-testid="refinance-status"><b>{labels[ready.record.id]}</b> · {ready.status.replaceAll('_',' ')}. {ready.reason}</p>
   <dl className={'kvs sm '+styles.context}><dt>Model / selected case</dt><dd>{ready.context.modelVersion} · <code>{ready.record.id}</code></dd>
   <dt>Analysis horizon / exit</dt><dd>{ready.context.horizonStart} to {ready.context.horizonEnd}; final exit at the last boundary.</dd>
   <dt>New debt effective date</dt><dd data-testid="refinance-effective">{ready.context.effectiveDate}{ready.status==='outside_horizon'?' · outside modeled horizon; not drawn':''}</dd>
   <dt>Old debt settlement date</dt><dd>{ready.context.oldSettlementDate}{ready.status==='outside_horizon'?' · proposal only, not a modeled repayment':''}</dd>
   <dt>Replacement commitment</dt><dd>{money(ready.context.newTerms.commitmentMinor)} ({ready.context.newTerms.commitmentMinor} minor units); maturity {ready.context.newTerms.maturityDate}</dd>
   <dt>Financing terms</dt><dd>{rates?rates.map(r=>`${r.referenceRatePpm} PPM reference effective ${r.effectiveDate}`).join('; '):'Unavailable · ratePath missing'}. Floor {ready.context.newTerms.referenceFloorPpm} PPM; spread {ready.context.newTerms.spreadPpm} PPM; undrawn fee {ready.context.newTerms.undrawnFeePpm} PPM; {ready.context.newTerms.dayCount}. 1,000,000 PPM = 100% per year.</dd>
   <dt>Payoff / default policy</dt><dd>Prepay {ready.context.newTerms.prepayAllowed?'permitted':'not permitted'}; fee policy {ready.context.newTerms.prepaymentFeePolicy}; capitalization {ready.context.newTerms.interestCapitalization}; arrears {ready.context.newTerms.arrearsPolicy}. No eligibility or lender consent is inferred.</dd>
   <dt>Context SHA-256</dt><dd><code>{ready.context.contextDigest}</code></dd><dt>Retained payload SHA-256</dt><dd><code>{ready.context.payloadSha256}</code></dd></dl>
   {ready.period&&ready.oldDebt&&ready.newDebt&&ready.exit?<>
    <div className={styles.columns}>
     <section className="col" aria-labelledby="property-noi"><h3 id="property-noi">Property operations</h3><dl className="kvs sm"><dt>Period</dt><dd>{ready.period.startDate} to {ready.period.endExclusive}</dd><dt>NOI · per 365-day year</dt><dd data-testid="refinance-noi">{money(ready.period.noiMinor)}</dd><dt>Definition</dt><dd>Effective rent + other income − property operating expenses. Excludes debt, capex and income tax.</dd></dl></section>
     <section className="col" aria-labelledby="financing-cash"><h3 id="financing-cash">Financing cash · separate from NOI</h3><dl className="kvs sm"><dt>Old principal entering window</dt><dd>{money(ready.oldDebt.openingPrincipalMinor)}</dd><dt>New debt drawn in window</dt><dd data-testid="refinance-draw">{money(ready.newDebt.drawMinor)}</dd><dt>Old principal paid</dt><dd>{money(ready.oldDebt.mandatoryPrincipalPaidMinor)}</dd><dt>Old interest / fees paid</dt><dd>{money(ready.oldDebt.interestPaidMinor)} / {money(ready.oldDebt.feesPaidMinor)}</dd><dt>Total debt cash paid</dt><dd>{money(ready.period.debt.cashPaidMinor)}</dd><dt>Distribution to investor</dt><dd>{money(ready.period.investorDistributionMinor)} · not an operating-yield measure</dd><dt>Operating cash-on-cash</dt><dd data-testid="refinance-cash-on-cash">{ready.period.cashOnCash.numerator}/{ready.period.cashOnCash.denominator} exact ratio; excludes draws and exit</dd><dt>Mandatory funding shortfall</dt><dd data-testid="refinance-gap">{money(ready.period.fundingShortfallMinor)}</dd></dl></section>
    </div>
    <section className="col" aria-labelledby="retained-exit"><h3 id="retained-exit">Exit at retained assumptions</h3><dl className="kvs sm"><dt>Next-year NOI assumption</dt><dd>{money(ready.context.exitAssumptions.nextYearNoiMinor)} per year</dd><dt>Exit cap / selling costs</dt><dd>{ready.context.exitAssumptions.capRatePpm} PPM; costs {ready.context.exitAssumptions.sellingCostPpm} PPM + {money(ready.context.exitAssumptions.fixedCostMinor)}</dd><dt>Gross sale / net sale</dt><dd>{money(ready.exit.grossSaleMinor)} / {money(ready.exit.netSaleMinor)}</dd><dt>Debt and arrears payoff requirement</dt><dd>{ready.record.outcome.state==='computed'?money(ready.record.outcome.output.outstandingDebtAndArrearsBeforeExitMinor):'Unavailable'}</dd><dt>Equity after payoff requirement</dt><dd data-testid="refinance-equity">{money(ready.exit.equityExitAfterPayoffRequirementMinor)}</dd><dt>Investor return availability</dt><dd>{ready.record.outcome.state==='computed'?ready.record.outcome.output.investorIrr.status:'unavailable'}. A missed mandatory payment is not cured by assumed future refinancing.</dd></dl></section>
   </>:<div className="st warn" role="note">Scenario outputs, debt cash and investor returns are unavailable. Missing financing terms are not treated as zero and no prior successful result is reused.</div>}
   <details><summary>Retained inputs, terms and source</summary><p className="xs mu">{ready.record.source.path} · SHA-256 <code>{ready.record.source.sha256}</code>. Full old/new terms, operating inputs and both property/investor cash paths remain in the selected download.</p><pre className={styles.raw}>{JSON.stringify(ready.record.input,null,2)}</pre></details>
  </>}
  <button className="btn" disabled={!ready} onClick={download}>Download selected refinance record</button>
 </section>;
}
