import { FieldsFollowPage } from "@/components/fields-follow-page";
import Link from 'next/link';
import Form from 'next/form';
import {readProjectScenario,projectScenarioChanges,projectScenarioPin,type ProjectScenarioQuery} from '@/lib/m8/project-scenario';
import styles from './project-scenario-reference.module.css';
const route='/evaluation/project-finance-reference';
const names:Record<string,string>={cfadsDefinition:'CFADS definition',dscrDefinition:'DSCR definition',llcrDefinition:'LLCR definition',reservePolicy:'Reserve policy',dscrMinimumPpm:'DSCR minimum · ppm',llcrMinimumPpm:'LLCR minimum · ppm',loanDiscountRatePpmPerPeriod:'Loan discount rate · ppm per modeled period'};
export async function ProjectScenarioReference({query}:{query:ProjectScenarioQuery}){
 let v:Awaited<ReturnType<typeof readProjectScenario>>|null=null;
 try{v=await readProjectScenario(query);}catch{/* Invalid references never fall back to a successful result. */}
 const retained=v?.trace.retained,comparison=v?.trace.comparison;
 return <div className={'col '+styles.reader}>
  <div className="row" style={{flexWrap:'wrap'}}><Link className="btn" href="/evaluation">Back to Evaluation</Link><span className="chip sim">Public synthetic reference</span><span className="chip wa">Project execution unavailable</span></div>
  <p>Read a recorded project schedule and the exact inputs behind it. These are invented contractual fixtures, not an authorized project run. A candidate input change does not recalculate or replace the retained result.</p>
  {!v&&<section className="call bad col" role="alert"><h2>Selection unavailable</h2><p>The scenario, receipt, manifest or change could not be read. No substitute result is shown.</p><Link className="btn" href={route}>Reset to the recorded reference</Link></section>}
  <Form action={route+'#project-result'} className="card col">
   <div className="g2"><label className="col">Reference project scenario<select name="scenario" className="btn" defaultValue="base"><option value="base">Base project · recorded synthetic case</option></select></label>
    <label className="col">Configuration to inspect<select name="change" className="btn" defaultValue={v?.query.change??'original'}>{projectScenarioChanges.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></div>
   <FieldsFollowPage values={{ change: v?.query.change ?? 'original' }} />
   {v&&<><input type="hidden" name="receipt" value={v.trace.binding.receiptId}/><input type="hidden" name="manifest" value={v.trace.binding.manifestId}/></>}
   <div className="row" style={{flexWrap:'wrap'}}><button className="btn p">Read selected configuration</button><button className="btn" type="button" disabled aria-describedby="project-execution-reason">Run unavailable in reference mode</button></div>
   <p className="sm mu" id="project-execution-reason">Public reference mode has no authorized GF-M42 execution. Reviewed declaration, activation, runtime dispatch and covenant/default terms remain required. No request or new receipt is created here.</p>
  </Form>
  {v&&retained&&<>
   <section className="card col" aria-labelledby="project-result"><h2 id="project-result" tabIndex={-1}>Retained base project · original result</h2>
    <p><strong>{v.trace.binding.producerVersion}</strong> · {v.currency}, {v.minorDigits} currency decimal places · recorded computation: {v.trace.rawComputationStatus}. This view traces timing and definitions; financial acceptance and covenant compliance are not assessed here.</p>
    <div className={styles.summary}><div><p className="sm mu">Modeled operation-phase start</p><strong data-testid="retained-operation-start">{retained.construction.modeledOperationStart?.date??'Unavailable'}</strong><p className="sm">A phase-grid boundary; contractual commercial-operation milestone revision unavailable.</p></div>
     <div><p className="sm mu">Scheduled debt maturity · loan</p><strong>{retained.debt.facilities[0]?.maturityDate??'Unavailable'}</strong><p className="sm">First scheduled draw {retained.debt.facilities[0]?.firstScheduledDraw?.date??'unavailable'}. Contractual origination and tenor unavailable.</p></div>
     <div><p className="sm mu">Covenant policy approval</p><strong>Not established</strong><p className="sm">Definitions are supplied inputs. Independent lender calendar, grace/default applicability and policy revision are unavailable.</p></div></div>
    <div className={styles.scroll} tabIndex={0} role="region" aria-label="Retained project phases"><table className="tbl"><caption>Original phase grid · dates are calendar dates; period end is exclusive</caption><thead><tr><th scope="col">Phase</th><th scope="col">Start</th><th scope="col">End</th><th scope="col">Retained observation</th></tr></thead><tbody>{v.periods.map((p,i)=><tr key={i}><th scope="row">{p.phase}</th><td>{p.startDate}</td><td>{p.endExclusive}</td><td>{p.observation==='present_in_retained_output'?'Present in original output':'Not in retained output'}</td></tr>)}</tbody></table></div>
    <p className="sm mu">Operation rows identify modeled end-of-period covenant observations. They do not supply an independently approved lender observation calendar.</p>
    <Link className="btn" href={v.receiptHref}>Reopen original receipt and configuration</Link>
   </section>
   {comparison&&<section className="card col" aria-labelledby="project-candidate"><h2 id="project-candidate">Candidate configuration · no new run</h2>
    <div className="call wa col"><strong>Retained result does not describe this candidate.</strong><p>The original receipt, operation start and covenant definitions above remain unchanged. This candidate manifest records inputs only; it establishes no execution or financial outcome.</p></div>
    <p>Candidate modeled operation-phase start: <strong data-testid="candidate-operation-start">{comparison.projection.construction.modeledOperationStart?.date??'Unavailable'}</strong>. Candidate observation boundaries: {comparison.projection.observationSchedule.dates.map(d=>d.date).join(', ')||'None supplied'}.</p>
    <p>Contractual milestone/COD amendment: <strong>unavailable in the current contract</strong>. Moving the modeled phase grid is distinct from the joint sampler’s cash-driver delay.</p>
    {comparison.projection.covenants.missing.length>0&&<div className="call bad col"><strong>Candidate covenant review unavailable</strong><p>Missing supplied fields: {comparison.projection.covenants.missing.join(', ')}. The unchanged producer rejected this input ({v.candidateRejection?.code??'No recorded producer result'}); no candidate financial receipt exists.</p></div>}
    <p className="sm">Candidate configuration digest <code>{comparison.configurationDigest}</code></p>
   </section>}
   <section className="card col" aria-labelledby="project-covenants"><h2 id="project-covenants">Version-bound covenant configuration</h2><p>Values below are the exact supplied definitions and thresholds, not observed coverage ratios. Thresholds use parts per million; a missing value remains “Not supplied”.</p>
    <div className={styles.scroll} tabIndex={0} role="region" aria-label="Recorded and candidate covenant inputs"><table className="tbl"><caption>Retained inputs{comparison?' and unexecuted candidate inputs':''}</caption><thead><tr><th scope="col">Input</th><th scope="col">Retained configuration</th>{comparison&&<th scope="col">Candidate configuration</th>}</tr></thead><tbody>{Object.entries(retained.covenants.definitions).map(([key,item])=><tr key={key}><th scope="row">{names[key]??key}</th><td>{item.value===null?'Not supplied':String(item.value)}</td>{comparison&&<td>{comparison.projection.covenants.definitions[key].value===null?'Not supplied':String(comparison.projection.covenants.definitions[key].value)}</td>}</tr>)}</tbody></table></div>
   </section>
   <details className="card col"><summary>Original receipt, configuration and source paths</summary><dl className={styles.identity}>{Object.entries(v.trace.binding).map(([key,value])=><div key={key} style={{display:'contents'}}><dt>{key}</dt><dd><code>{value}</code></dd></div>)}</dl>
    <p>Original operation-start source <code>{retained.construction.modeledOperationStart?.sourcePath??'Unavailable'}</code>. Definitions resolve under <code>/parameters/input/</code> in the retained manifest.</p>
    <p className="sm">Source records are public #898 component-test artifacts using reference repositories, not durable project authorization. Source/configuration digests preserve recorded identity; they do not establish lender approval.</p>
    <a className="btn" href={projectScenarioPin.href} download="project-scenario-reference-v1.json">Download public reference archive</a><p className="sm">Archive SHA-256 <code>{projectScenarioPin.sha256}</code>. Includes original receipt and both candidate manifests; download is not a newly generated project result.</p>
   </details>
  </>}
 </div>;
}
