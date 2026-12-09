'use client';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {z} from 'zod';
import {workspaceAccess,type WorkspaceAccess} from '@/lib/m8/workspace-access';
import {documentCall,verifyDocument,DocumentError,DocumentSelection,documentRecovery,attemptsResponse,sourceScopeDeclarations,factLabel,factValue,type VerifiedDocument,type DocumentAttempt} from '@/lib/m8/grounded-document';
import {narrativeBinding} from '@/lib/m8/scenario-narrative-lifecycle';
import {StatePanel} from '@/components/m8/state-panel';
export function ScenarioNarrativeReader({initialProject='',initialDraft=''}:{initialProject?:string;initialDraft?:string}){
 const [project,setProject]=useState(initialProject),[draft,setDraft]=useState(initialDraft),[access,setAccess]=useState<WorkspaceAccess|null>(null),[loaded,setLoaded]=useState<VerifiedDocument|null>(null),[history,setHistory]=useState<DocumentAttempt[]>([]),[busy,setBusy]=useState(true),[issue,setIssue]=useState<ReturnType<typeof documentRecovery>|null>(null),[notice,setNotice]=useState('');
 const selections=useRef(new DocumentSelection()),scope=useRef({project:initialProject,draft:initialDraft});
 const load=useCallback(async(next=scope.current)=>{
  scope.current=next;const op=selections.current.begin();setLoaded(null);setHistory([]);setIssue(null);setNotice('');setBusy(true);
  try{
   const response=await fetch('/api/workspace/access',{cache:'no-store',signal:op.signal});if(!response.ok)throw new DocumentError(response.status,'workspace_access_unavailable');
   const actor=workspaceAccess.parse(await response.json());if(!op.current())return;setAccess(actor);setProject(next.project);setDraft(next.draft);
   if(!next.project){setNotice('Choose a project and enter a retained narrative identity.');return;}
   if(!actor.projectIds.includes(next.project))throw new DocumentError(403,'project_permission_required');
   if(next.draft&&!z.uuid().safeParse(next.draft).success)throw new DocumentError(400,'invalid_document_identity');
   const responses=await Promise.allSettled([documentCall('attempts?projectId='+encodeURIComponent(next.project),op.signal),next.draft?documentCall('drafts/'+next.draft,op.signal):Promise.resolve(null)]);
   if(!op.current())return;
   if(responses[0].status==='fulfilled')setHistory(attemptsResponse.parse(responses[0].value).filter(a=>a.capability==='scenario-narrative-engine'));else setNotice('Attempt history unavailable; no current scenario is inferred.');
   if(responses[1].status==='rejected')throw responses[1].reason;
   if(responses[1].value){const d=await verifyDocument(responses[1].value,{id:next.draft,projectId:next.project,organizationId:actor.organizationId});narrativeBinding(d);if(op.current())setLoaded(d);}
  }catch(error){if(op.current()){setLoaded(null);setHistory([]);setIssue(documentRecovery(error));if(error instanceof DocumentError&&[401,403].includes(error.status))setAccess(null);}}
  finally{if(op.current())setBusy(false);}
 },[]);
 useEffect(()=>{
  const selection=selections.current;void load();
  const restore=()=>{const url=new URL(window.location.href);void load({project:url.searchParams.get('project')??'',draft:url.searchParams.get('draft')??''});};
  const clear=()=>{selection.clear();setLoaded(null);setHistory([]);setAccess(null);};
  const visibility=()=>{if(document.visibilityState==='visible')restore();else clear();};
  window.addEventListener('popstate',restore);window.addEventListener('pagehide',clear);document.addEventListener('visibilitychange',visibility);
  return()=>{selection.clear();window.removeEventListener('popstate',restore);window.removeEventListener('pagehide',clear);document.removeEventListener('visibilitychange',visibility);};
 },[load]);
 const clear=()=>{selections.current.clear();setLoaded(null);setHistory([]);setIssue(null);setBusy(false);};
 const open=(event:FormEvent)=>{event.preventDefault();const next={project,draft};const url=new URL(window.location.href);url.searchParams.set('project',project);url.searchParams.set('draft',draft);window.history.pushState(window.history.state,'',url);void load(next);};
 const binding=loaded?narrativeBinding(loaded):null;
 return <section className="col" aria-label="Scenario narrative lifecycle">
  <form className="card col" onSubmit={open} noValidate><label className="col">Authorized project<select className="btn" value={project} onChange={e=>{clear();setProject(e.target.value);}}><option value="">Select project</option>{access?.projectIds.map(id=><option key={id}>{id}</option>)}</select></label>
   <label className="col">Saved narrative UUID<input className="btn" value={draft} onChange={e=>{clear();setDraft(e.target.value);}} spellCheck={false} autoComplete="off"/></label><div className="row"><button className="btn p" disabled={busy}>Open retained narrative</button><button className="btn" type="button" disabled={busy} onClick={()=>void load(scope.current)}>Recheck saved narrative</button></div>
  </form>
  <div role="status" aria-live="polite">{busy?'Checking current source access…':notice}</div>
  {issue&&<StatePanel title={issue.title} tone="warning">{issue.detail}</StatePanel>}
  <section className="card col" aria-labelledby="current-scenario-gate"><h2 id="current-scenario-gate">Regenerate from current authorized scenario</h2><p>Unavailable · the owner API does not yet resolve the current authorized scenario version and its admitted source receipts for this consumer. A retained request or the newest history row cannot establish that authority.</p><button className="btn" disabled aria-describedby="regenerate-help">Regenerate narrative</button><p id="regenerate-help" className="sm mu">No generation request is sent. The owner must resolve and reauthorize the current project, model, comparison version and source receipts. A replacement would require a new review; earlier approval applies only to its retained revision.</p></section>
  {loaded&&binding&&<article className="card col" aria-labelledby="retained-heading" style={{overflowWrap:'anywhere'}}>
   <h2 id="retained-heading">Retained scenario narrative</h2><p><span className="chip">Historical source binding · currentness unknown</span> <span className="chip">{loaded.data.status==='approved'?'Review recorded for this revision':loaded.data.status==='rejected'?'Rejected revision':'Unreviewed revision'}</span></p>
   <p>A change to another scenario does not migrate this retained narrative. Reading it rechecks source access; it does not migrate its figures or review to a later version. Language generation and comprehension evaluation remain not run.</p>
   <dl className="kvs"><dt>Narrative revision</dt><dd>{loaded.data.id}</dd><dt>Saved record SHA-256</dt><dd><code>{loaded.data.digest}</code></dd><dt>Comparison</dt><dd>{binding.comparisonId}</dd><dt>Comparison version SHA-256</dt><dd><code>{binding.comparisonManifestDigest}</code></dd><dt>Baseline / scenario projection runs</dt><dd>{binding.baselineRunId} / {binding.scenarioRunId}</dd><dt>Supplied upstream run records</dt><dd>{String(binding.upstreamBaselineRunId??'Unavailable')} / {String(binding.upstreamScenarioRunId??'Unavailable')}</dd><dt>Period / register</dt><dd>{loaded.data.context.period.start} to {loaded.data.context.period.end} · {binding.register}</dd></dl>
   <section><h3>Source-declared scope</h3><ul>{sourceScopeDeclarations(loaded.data).map((s,i)=><li key={i}>{s.value}</li>)}</ul></section>
   <div className="tw" tabIndex={0} role="region" aria-label="Retained narrative quantities"><table className="tbl" style={{minWidth:650}}><caption>Exact cited quantities for the retained comparison</caption><thead><tr><th scope="col">Quantity</th><th scope="col">Value / units</th><th scope="col">Source receipt / run</th></tr></thead><tbody>{loaded.data.draft.facts.map(f=><tr key={f.citation.sourceId+f.id}><th scope="row">{factLabel(f)}</th><td>{factValue(f)}</td><td>{f.receiptId}<br/>{f.runId}</td></tr>)}</tbody></table></div>
   <p>Scenario changes are conditional model outputs. No real-economy causal effect is established. Missing decompositions stay unavailable.</p>
   <details><summary>Retained source versions and limitations</summary>{loaded.data.sources.map(s=><section key={s.sourceId}><h3>{s.sourceId}</h3><p>Model version {s.manifest.body.modelVersionId} · receipt {s.receipt.id} · artifact <code>{s.receipt.artifact.sha256}</code></p><ul>{s.payload.limitations.map(t=><li key={t}>{t}</li>)}</ul></section>)}</details>
  </article>}
  {history.length>0&&<section className="card col" aria-labelledby="narrative-attempts"><h2 id="narrative-attempts">Retained narrative attempts</h2><p>Attempts are audit records, not a current-version selector. A blocked provider attempt creates no replacement narrative and does not change the old review.</p><ul style={{overflowWrap:'anywhere'}}>{history.map(a=><li key={a.id}><b>{a.wire.reason==='model_provider_unavailable'?'Provider unavailable · no narrative generated':a.wire.reason==='invalid_grounded_proposal'?'Source proposal refused · no narrative generated':'Citation component only · language unavailable'}</b><div>{a.wire.status} · {a.wire.reason}</div><div>Attempt {a.id} · parent {a.parentAttemptId??'none'}</div></li>)}</ul></section>}
 </section>;
}
