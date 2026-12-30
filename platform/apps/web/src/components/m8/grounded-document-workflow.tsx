'use client';

import Link from 'next/link';
import { useProjectLabels } from './use-project-names';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {z} from 'zod';
import {canonical} from '@gefi/schemas/domain/common';
import {workspaceAccess,type WorkspaceAccess} from '@/lib/m8/workspace-access';
import {attemptsResponse,documentCall,documentCapabilities,DocumentError,DocumentSelection,documentRecovery,exportBindingRecovery,exportNotice,sourceScopeDeclarations,factLabel,factValue,generationRequest,generationResponse,verifyDocument,verifyExport,type DocumentAttempt,type VerifiedDocument} from '@/lib/m8/grounded-document';
import styles from './grounded-document.module.css';
import {MemoRevisionComparison} from './memo-revision-comparison';
import {DraftCorrection} from './draft-correction';
import {checkCorrection,correctionUncertain,draftPlan,type DraftChoice} from '@/lib/m8/draft-correction';

type Scope={projectId:string;draftId:string};
const text=(value:unknown)=>typeof value==='string'?value:null;
const words=(value:string)=>value.replaceAll('_',' ');
const records=(value:unknown):Record<string,unknown>[]=>Array.isArray(value)?value.filter(v=>v&&typeof v==='object'&&!Array.isArray(v)) as Record<string,unknown>[]:[];
const strings=(value:unknown):string[]=>Array.isArray(value)?value.filter(v=>typeof v==='string'):[];

function SourceFacts({document:verified}:{document:VerifiedDocument}){
  const d=verified.data;
  return <div className="tw" tabIndex={0} role="region" aria-label="Cited financial facts; scroll horizontally if needed"><table className="tbl">
    <caption>Financial figures and findings · copied from the included source versions</caption>
    <thead><tr><th scope="col">Figure or finding</th><th scope="col">Value</th><th scope="col">Basis and scope</th><th scope="col">Source citation</th></tr></thead>
    <tbody>{d.draft.facts.map((f,index)=><tr key={`${f.citation.sourceId}-${f.id}-${index}`}>
      <th scope="row">{factLabel(f)}{f.severity==='critical'&&<div className="xs" style={{color:'var(--wa)'}}>Critical finding</div>}</th>
      <td className={styles.value}>{factValue(f)}</td><td>{words(f.basis)}<div className="xs mu">{f.qualifiers.map(words).join(' · ')}</div>
        <div className="xs mu">{f.qualifiers.includes('comparative_prior_period')?'Prior-period comparative; see disclosure period':`${f.period.start} to ${f.period.end}`}</div></td>
      <td className="xs any"><a href={`#source-${f.citation.sourceId}`}>{f.id}</a><div className="mu">{f.runId}</div></td>
    </tr>)}</tbody>
  </table></div>;
}

function ReportTotals({document:verified}:{document:VerifiedDocument}){
  const s=verified.data.sources.find(s=>s.manifest.body.parameters.evidenceRole==='performance');if(!s)return null;
  const metrics=[['paid_in','Paid in'],['distributed','Distributed · realised'],['residual_value','Residual mark · unrealised']];
  return <div className="tw" tabIndex={0} role="region" aria-label="Source performance totals"><table className="tbl"><caption>Source performance totals · gross before fees, net after supplied fees and carry</caption><thead><tr><th scope="col">Measure</th><th scope="col">Gross</th><th scope="col">Net</th></tr></thead><tbody>{metrics.map(([metric,label])=><tr key={metric}><th scope="row">{label}</th>{['gross','net'].map(basis=>{const f=s.payload.facts.find(f=>f.metric===metric&&f.qualifiers.includes(basis));return <td key={basis} className={styles.value}>{f?<a href={`#source-${s.sourceId}`} title={f.id}>{factValue(f)}</a>:'Not supplied for this scope'}</td>;})}</tr>)}</tbody></table></div>;
}

function DisclosureRedlines({document:verified}:{document:VerifiedDocument}){
  const d=verified.data,changes=records(d.specific.redlines),unchanged=records(d.specific.unchangedParagraphs);
  if(!changes.length)return null;
  return <section className="col" aria-labelledby="disclosure-changes"><h3 id="disclosure-changes">Changes from the prior filing</h3>
    <p className="sm mu">Prior filing: {text((d.context.configuration.priorPeriod as Record<string,unknown>)?.start)} to {text((d.context.configuration.priorPeriod as Record<string,unknown>)?.end)}. Replacements are source-bound facts; legal wording and applicability still require professional review.</p>
    {changes.map((change,index)=><div key={index} className={styles.redline}><h4>{text(change.paragraphId)}</h4><p className="sm mu">Before · untrusted prior-filing text</p><blockquote>{text(change.before)}</blockquote>
      <p className="sm">Replacement evidence</p><ul>{records(change.replacement).map((replacement,i)=>{
        const c=replacement.citation as Record<string,unknown>|undefined;
        const fact=d.draft.facts.find(f=>f.citation.sourceId===c?.sourceId&&f.id===c?.factId);
        return <li key={i}>{fact?<><b>{factLabel(fact)}: {factValue(fact)}</b> · <a href={`#source-${fact.citation.sourceId}`}>{fact.id}</a></>:<span>Replacement citation unavailable; recheck this packet.</span>}</li>;
      })}</ul><details><summary>Paragraph identity</summary><p className="xs mono any">SHA-256 {text(change.beforeDigest)}</p></details></div>)}
    {unchanged.length>0&&<details><summary>{unchanged.length} unchanged prior-filing paragraphs</summary>{unchanged.map((p,i)=><div key={i} className={styles.redline}><h4>{text(p.id)}</h4><p>{text(p.text)}</p><p className="xs mono any">SHA-256 {text(p.sha256)} · untrusted source text</p></div>)}</details>}
  </section>;
}

function DocumentBody({document:verified}:{document:VerifiedDocument}){
  const d=verified.data,critical=d.draft.facts.filter(f=>f.severity==='critical'),missing=records(d.specific.missingInformation),parameters=d.sources[0].manifest.body.parameters,sourceScope=sourceScopeDeclarations(d);
  return <article className="col" aria-labelledby="document-heading">
    <header className="col"><div className="row" style={{flexWrap:'wrap'}}><span className={`chip ${d.status==='approved'?'ok':d.status==='rejected'?'bad':'wa'}`}>{d.status==='approved'?'Review recorded':d.status==='rejected'?'Rejected revision':'Unreviewed revision'}</span><span className="chip">Citation component · language unavailable</span></div>
      <h2 id="document-heading" tabIndex={-1}>{documentCapabilities[d.capability]}</h2><p>{d.context.period.start} to {d.context.period.end} · {[...new Set(d.sources.map(s=>text(s.manifest.body.parameters.producerVersion)??s.manifest.body.modelVersionId))].join(' · ')}</p>
      {sourceScope.length>0&&<section className="call wa col" aria-labelledby="source-scope"><h3 id="source-scope">Source-declared scope</h3><ul>{sourceScope.map((item,i)=><li key={i}>{item.value} <a href={`#source-${item.sourceId}`}>{words(item.role)} source</a></li>)}</ul></section>}
      {d.capability==='board-lp-report-generator'&&<ReportTotals document={verified}/>}
      <p className="sm mu">Saved source version. The service does not report whether this is the latest report. Review status applies to this exact revision; it does not establish financial approval, legal sufficiency or a full-workload proof.</p>
      <details><summary>Document identity and source-version bindings</summary><dl className="kvs"><dt>Model versions</dt><dd>{[...new Set(d.sources.map(s=>text(s.manifest.body.parameters.producerVersion)??s.manifest.body.modelVersionId))].join(' · ')}</dd>
        <dt>Document reference</dt><dd className="mono any">{d.id}</dd><dt>Saved record SHA-256</dt><dd className="mono xs any">{d.digest}</dd>
        {text(d.specific.investorScope)&&<><dt>Investor scope</dt><dd>{text(d.specific.investorScope)}</dd></>}
        {text(d.specific.markSnapshotId)&&<><dt>Mark snapshot</dt><dd>{text(d.specific.markSnapshotId)}</dd></>}
        {text(parameters.currentVersionId)&&<><dt>Current source version</dt><dd>{text(parameters.currentVersionId)}</dd><dt>Approved comparative source</dt><dd>{text(parameters.priorVersionId)??'not reported'}</dd></>}
        {text(parameters.upstreamBaselineRunId)&&<><dt>Supplied baseline run record</dt><dd>{text(parameters.upstreamBaselineRunId)}</dd><dt>Supplied scenario run record</dt><dd>{text(parameters.upstreamScenarioRunId)}</dd></>}
        {d.parentDraftId&&<><dt>Earlier draft</dt><dd><Link href={`/reports/documents?project=${encodeURIComponent(d.context.projectId)}&draft=${d.parentDraftId}`}>{d.parentDraftId}</Link></dd></>}
      </dl></details>
    </header>
    {critical.length>0&&<section className="call wa col" aria-labelledby="critical-findings"><h3 id="critical-findings">Critical findings retained in this packet</h3><ul>{critical.map((f,i)=><li key={i}><b>{factLabel(f)}</b>: {factValue(f)} · <a href={`#source-${f.citation.sourceId}`}>{words(text(d.sources.find(s=>s.sourceId===f.citation.sourceId)?.manifest.body.parameters.evidenceRole)??'source')} · {f.id}</a><div className="xs mu">{words(f.basis)} · {f.qualifiers.map(words).join(' · ')}</div></li>)}</ul></section>}
    {(missing.length>0||strings(d.specific.approvalBlockedReasons).length>0)&&<section className="call wa col" aria-labelledby="missing-sections"><h3 id="missing-sections">Outstanding evidence</h3><ul>{strings(d.specific.approvalBlockedReasons).map(reason=><li key={reason}>{words(reason)}</li>)}</ul><p className="sm">This exact revision cannot be approved while these gaps remain.</p></section>}
    <SourceFacts document={verified}/>
    {d.capability==='scenario-narrative-engine'&&<section className="call col"><h3>Conditional scenario results</h3><p>Run differences describe this model under the supplied assumptions. Real-economy causality is unsupported. Register: {text(d.specific.register)??'not reported'}.</p><p className="sm">Upstream run records and fact-projection receipt runs are listed separately below. No reviewer comprehension rating is available.</p></section>}
    <DisclosureRedlines document={verified}/>
    {d.draft.conflicts.length>0&&<section className="call wa col" aria-labelledby="source-differences"><h3 id="source-differences">Source differences need interpretation</h3><p className="sm">The service marked {d.draft.conflicts.length} pairs as contradictory. Its current detector can also flag legitimate baseline/scenario differences. The original observations are retained below; this reader does not resolve them.</p><details><summary>Inspect service conflict observations</summary><ul>{d.draft.conflicts.map((c,i)=><li key={i}>{words(c.metric)}: {c.left.factId} versus {c.right.factId} · {words(c.reason)}</li>)}</ul></details></section>}
    {d.draft.quotes.length>0&&<section className="col"><h3>Quoted source commentary</h3>{d.draft.quotes.map((q,i)=><blockquote key={i}>{q.text}<footer className="xs mu">Untrusted source text · <a href={`#source-${q.sourceId}`}>{q.paragraphId}</a></footer></blockquote>)}</section>}
    <section className="col" aria-labelledby="document-sources"><h3 id="document-sources">Sources and approved versions</h3><p className="sm mu">Included bytes and citations match this saved record. Current server authorization is checked when opened and again for review/export. Byte consistency is not native proof verification or proof of language.</p>
      {d.sources.map(s=><details key={s.sourceId} id={`source-${s.sourceId}`} tabIndex={-1} className={styles.source}><summary>{words(text(s.manifest.body.parameters.evidenceRole)??'source')} · {text(s.manifest.body.parameters.producerVersion)??s.manifest.body.modelVersionId}</summary>
        <dl className="kvs xs"><dt>Source receipt</dt><dd className="mono any">{s.receipt.id}</dd><dt>Fact-projection run</dt><dd className="mono any">{s.receipt.runId}</dd><dt>Period</dt><dd>{s.payload.period.start} to {s.payload.period.end}</dd><dt>Artifact SHA-256</dt><dd className="mono any">{s.receipt.artifact.sha256}</dd><dt>Implementation revision</dt><dd className="mono any">{s.manifest.body.sourceRevision}</dd>
          {['currentVersionId','priorVersionId','upstreamBaselineRunId','upstreamScenarioRunId','runRecordScope','markSnapshotId'].map(key=>text(s.manifest.body.parameters[key])&&<div key={key} className={styles.definition}><dt>{words(key.replaceAll(/([A-Z])/g,' $1').toLowerCase())}</dt><dd className="any">{text(s.manifest.body.parameters[key])}</dd></div>)}
        </dl>
        {records(s.manifest.body.parameters.versionChain).length>0&&<><p className="sm mu">Source-declared version status · separate from this document’s review and filing approval.</p><ul>{records(s.manifest.body.parameters.versionChain).map((v,i)=><li key={i}>{text(v.versionId)} · {text(v.status)}{text(v.supersedes)&&` · supersedes ${text(v.supersedes)}`}</li>)}</ul></>}
        <ul className="sm">{s.payload.limitations.map((value,i)=><li key={i}>{value}</li>)}</ul>
        {s.payload.facts.length>0&&<div className="tw" tabIndex={0} role="region" aria-label={`Included facts for ${s.sourceId}`}><table className="tbl"><caption>Included source facts · may include values not selected in the document</caption><thead><tr><th scope="col">Fact identity</th><th scope="col">Value</th><th scope="col">Scope</th></tr></thead><tbody>{s.payload.facts.map(f=><tr key={f.id}><th scope="row">{f.id}</th><td className={styles.value}>{factValue(f)}</td><td>{f.qualifiers.map(words).join(' · ')}</td></tr>)}</tbody></table></div>}
      </details>)}
    </section>
    <section className="col"><h3>Limits and unavailable assurances</h3><ul>{d.draft.limitations.map(l=><li key={l}>{l}</li>)}</ul><p className="sm">Language generation and language evaluation: not run. Full-workload proof: unsupported. Distribution: not performed.</p></section>
  </article>;
}

export function GroundedDocumentWorkflow({initialProject='',initialDraft=''}:{initialProject?:string;initialDraft?:string}){
  const [access,setAccess]=useState<WorkspaceAccess|null>(null),[scope,setScope]=useState<Scope>({projectId:initialProject,draftId:initialDraft});
  const labels=useProjectLabels(access?.projectIds);
  const [draftInput,setDraftInput]=useState(initialDraft),[loaded,setLoaded]=useState<VerifiedDocument|null>(null),[attempts,setAttempts]=useState<DocumentAttempt[]>([]);
  const [busy,setBusy]=useState<string|null>('Checking access'),[issue,setIssue]=useState<ReturnType<typeof documentRecovery>|null>(null),[notice,setNotice]=useState('');
  const [reason,setReason]=useState(''),[recipient,setRecipient]=useState(''),[approvedOnly,setApprovedOnly]=useState(true),[requestText,setRequestText]=useState(''),[fieldError,setFieldError]=useState('');
  // Kept by document, so that a choice outlives a second look at the sources, a lost answer and a change of browser tab.
  const [correction,setCorrection]=useState<{draftId:string;chosen:DraftChoice}|null>(null),[unconfirmed,setUnconfirmed]=useState<string|null>(null),[correctionProblem,setCorrectionProblem]=useState('');
  const requests=useRef(new DocumentSelection()),mutation=useRef(false),requested=useRef<Scope>({projectId:initialProject,draftId:initialDraft}),focusedDocument=useRef('');
  const reasonField=useRef<HTMLTextAreaElement>(null),recipientField=useRef<HTMLInputElement>(null),requestField=useRef<HTMLTextAreaElement>(null),draftField=useRef<HTMLInputElement>(null),feedback=useRef<HTMLParagraphElement>(null);
  const [downloads,setDownloads]=useState(0);
  // The pressed button is replaced while the document is checked again, so focus goes to the result of the download.
  useEffect(()=>{if(downloads)feedback.current?.focus();},[downloads]);
  const updateUrl=(next:Scope)=>{const url=new URL(window.location.href);url.searchParams.delete('project');url.searchParams.delete('draft');if(next.projectId)url.searchParams.set('project',next.projectId);if(next.draftId)url.searchParams.set('draft',next.draftId);window.history.pushState(window.history.state,'',url);};
  const refresh=useCallback(async(next:Scope=requested.current)=>{
    requested.current=next;const operation=requests.current.begin();setBusy('Checking current access and sources');setLoaded(null);setAttempts([]);setIssue(null);setNotice('');setFieldError('');
    try{
      const response=await fetch('/api/workspace/access',{cache:'no-store',signal:operation.signal});
      if(!response.ok)throw new DocumentError(response.status,'workspace_access_unavailable');
      const current=workspaceAccess.parse(await response.json());if(!operation.current())return;
      setAccess(current);
      if(next.projectId&&!current.projectIds.includes(next.projectId))throw new DocumentError(403,'project_permission_required');
      if(next.draftId&&!z.uuid().safeParse(next.draftId).success)throw new DocumentError(400,'invalid_document_identity');
      setScope(next);setDraftInput(next.draftId);
      if(!next.projectId){setNotice(current.projectIds.length?'Choose a project under “I have a document reference”.':'This session has no authorized projects.');return;}
      const results=await Promise.allSettled([documentCall('attempts?projectId='+encodeURIComponent(next.projectId),operation.signal),next.draftId?documentCall('drafts/'+encodeURIComponent(next.draftId),operation.signal):Promise.resolve(null)]);
      if(!operation.current())return;
      if(results[0].status==='fulfilled')setAttempts(attemptsResponse.parse(results[0].value));
      else setNotice('Attempt history is unavailable. A document can still be opened by its reference.');
      if(results[1].status==='rejected')throw results[1].reason;
      if(results[1].value!==null){const verified=await verifyDocument(results[1].value,{id:next.draftId,projectId:next.projectId,organizationId:current.organizationId});if(operation.current())setLoaded(verified);}
    }catch(error){if(operation.current()){setLoaded(null);setIssue(documentRecovery(error));if(error instanceof DocumentError&&[401,403].includes(error.status)){setAccess(null);setAttempts([]);setRequestText('');setCorrection(null);setReason('');}}}
    finally{if(operation.current())setBusy(null);}
  },[]);
  useEffect(()=>{
    const selection=requests.current;
    void refresh();
    const clear=()=>{selection.clear();setLoaded(null);setAttempts([]);setAccess(null);setBusy('Checking access');};
    const restore=()=>{const url=new URL(window.location.href);void refresh({projectId:url.searchParams.get('project')??'',draftId:url.searchParams.get('draft')??''});};
    const restoreSelection=()=>{const url=new URL(window.location.href),next={projectId:url.searchParams.get('project')??'',draftId:url.searchParams.get('draft')??''};if(next.projectId!==requested.current.projectId||next.draftId!==requested.current.draftId)void refresh(next);};
    const visibility=()=>{if(document.visibilityState==='visible')restore();else clear();};
    document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',clear);window.addEventListener('pageshow',restore);window.addEventListener('popstate',restoreSelection);
    return()=>{selection.clear();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',clear);window.removeEventListener('pageshow',restore);window.removeEventListener('popstate',restoreSelection);};
  },[refresh]);
  useEffect(()=>{if(loaded&&focusedDocument.current!==loaded.data.id){const heading=document.getElementById('document-heading');heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'start'});focusedDocument.current=loaded.data.id;}},[loaded]);
  const open=(event:FormEvent)=>{event.preventDefault();if(!z.uuid().safeParse(draftInput).success){setFieldError('Enter the complete document reference: 36 characters, with its hyphens.');draftField.current?.focus();return;}const next={projectId:scope.projectId,draftId:draftInput};updateUrl(next);void refresh(next);};

  async function act(kind:'review'|'export',decision?:'approve'|'reject'){
    if(!loaded||!access||mutation.current)return;
    if(kind==='review'&&!reason.trim()){setFieldError('Explain the review decision before recording it.');reasonField.current?.focus();return;}
    if(kind==='export'&&!/^github\|[1-9][0-9]*$/.test(recipient)){setFieldError('Enter the recipient’s complete enrolled subject, for example github|12345.');recipientField.current?.focus();return;}
    mutation.current=true;const captured=loaded,actor=access,recipientSubject=recipient,requireApproval=approvedOnly,operation=requests.current.begin();setBusy(kind==='review'?'Recording independent review':'Checking export authorization');setLoaded(null);setIssue(null);setNotice('');setFieldError('');
    try{
      const fresh=await verifyDocument(await documentCall('drafts/'+captured.data.id,operation.signal),{id:captured.data.id,projectId:captured.data.context.projectId,organizationId:actor.organizationId});
      if(!operation.current())return;if(fresh.data.digest!==captured.data.digest)throw new DocumentError(409,'stale_source_citation');
      if(kind==='review'){
        const event=z.object({id:z.uuid(),status:z.enum(['draft','approved','rejected'])}).safeParse(await documentCall('drafts/'+fresh.data.id+'/reviews',operation.signal,{decision,reason:reason.trim()}));if(!operation.current())return;
        if(!event.success||event.data.id!==fresh.data.id)throw new DocumentError(502,'document_review_identity_mismatch');
        const reviewed=await verifyDocument(await documentCall('drafts/'+fresh.data.id,operation.signal),{id:fresh.data.id,projectId:fresh.data.context.projectId,organizationId:actor.organizationId});
        if(!operation.current())return;setLoaded(reviewed);setNotice('The service recorded the review event for this exact revision. No financial or legal approval is inferred.');setReason('');
      }else{
        const file=await verifyExport(await documentCall('drafts/'+fresh.data.id+'/exports',operation.signal,{recipientSubject,approvedOnly:requireApproval}),fresh,requireApproval,{tenantId:actor.organizationId,recipientSubject});if(!operation.current())return;
        const url=URL.createObjectURL(new Blob([file.text],{type:'application/json'})),anchor=document.createElement('a');anchor.href=url;anchor.download=file.filename;anchor.click();URL.revokeObjectURL(url);
        setLoaded(fresh);setNotice(exportNotice(fresh.data,file));setDownloads(n=>n+1);
      }
    }catch(error){if(operation.current()){setLoaded(null);setIssue(error instanceof DocumentError&&error.code==='document_export_mismatch'?exportBindingRecovery:documentRecovery(error));if(error instanceof DocumentError&&[401,403].includes(error.status)){setAccess(null);setAttempts([]);setRequestText('');setCorrection(null);setReason('');setRecipient('');}}}
    finally{mutation.current=false;if(operation.current())setBusy(null);}
  }

  async function correct(chosen:DraftChoice){
    if(!loaded||!access||mutation.current)return;
    const planned=draftPlan(loaded.data,chosen);if('problem' in planned){setCorrectionProblem(planned.problem);return;}
    mutation.current=true;const captured=loaded,actor=access,projectId=captured.data.context.projectId,operation=requests.current.begin();let sent=false,savedAs='';
    setCorrection({draftId:captured.data.id,chosen});setCorrectionProblem('');setBusy('Saving a new revision');setLoaded(null);setIssue(null);setNotice('');setFieldError('');
    try{
      const fresh=await verifyDocument(await documentCall('drafts/'+captured.data.id,operation.signal),{id:captured.data.id,projectId,organizationId:actor.organizationId});
      if(!operation.current())return;if(fresh.data.digest!==captured.data.digest)throw new DocumentError(409,'stale_source_citation');
      sent=true;const saved=z.object({id:z.uuid(),digest:z.string(),status:z.literal('draft')}).safeParse(await documentCall('drafts/'+captured.data.id+'/revisions',operation.signal,planned.plan));
      if(!operation.current())return;if(!saved.success)throw new DocumentError(502,'document_correction_mismatch');
      // The revision is stored from here on: "Check access and sources again" opens it, even if it cannot be read now.
      const next={projectId,draftId:saved.data.id};savedAs=next.draftId;sent=false;requested.current=next;setScope(next);setDraftInput(next.draftId);updateUrl(next);setCorrection(null);setUnconfirmed(null);
      const verified=await verifyDocument(await documentCall('drafts/'+next.draftId,operation.signal),{id:next.draftId,projectId,organizationId:actor.organizationId});if(!operation.current())return;
      checkCorrection(saved.data,verified.data,captured.data,chosen);
      setLoaded(verified);setReason('');setNotice('Saved as a new revision, shown below. It has no review yet. Somebody else has to review it.');
    }catch(error){
      if(sent&&(!operation.current()||correctionUncertain(error)))setUnconfirmed(captured.data.id);
      if(operation.current()){setLoaded(null);setIssue(documentRecovery(error));if(savedAs)setNotice(`The new revision ${savedAs} was saved, but it could not be opened.`);if(error instanceof DocumentError&&[401,403].includes(error.status)){setAccess(null);setAttempts([]);setRequestText('');setCorrection(null);setReason('');setRecipient('');}}}
    finally{mutation.current=false;if(operation.current())setBusy(null);}
  }

  async function generate(event:FormEvent){
    event.preventDefault();if(!access||mutation.current)return;
    let input:z.infer<typeof generationRequest>;
    try{input=generationRequest.parse(JSON.parse(requestText));if(input.context.projectId!==scope.projectId)throw new Error();}catch{setFieldError('Use a valid source-bound request for the selected project. No attempt was sent.');requestField.current?.focus();return;}
    mutation.current=true;const actor=access,operation=requests.current.begin();setBusy('Requesting a source-bound draft');setLoaded(null);setIssue(null);setNotice('');setFieldError('');
    try{
      const result=generationResponse.parse(await documentCall('attempts',operation.signal,input));if(!operation.current())return;
      if(result.draftId){const next={projectId:scope.projectId,draftId:result.draftId};const verified=await verifyDocument(await documentCall('drafts/'+result.draftId,operation.signal),{id:result.draftId,projectId:next.projectId,organizationId:actor.organizationId});if(!operation.current())return;if(verified.data.digest!==result.draftDigest||verified.data.attemptId!==result.attemptId||verified.data.capability!==input.capability||canonical(verified.data.context)!==canonical(input.context))throw new DocumentError(502,'generated_document_context_mismatch');requested.current=next;setScope(next);setDraftInput(next.draftId);setLoaded(verified);updateUrl(next);}
      setNotice(result.draftId?'Citation component retained a source-bound draft. Language generation and language evaluation remain unavailable.':`No document was generated. The retained attempt is ${result.wire.status}: ${words(result.wire.reason)}.`);
      try{const history=attemptsResponse.parse(await documentCall('attempts?projectId='+encodeURIComponent(scope.projectId),operation.signal));if(operation.current())setAttempts(history);}
      catch(error){if(error instanceof DocumentError&&[401,403].includes(error.status))throw error;if(operation.current())setNotice(previous=>previous+' Attempt history could not be refreshed.');}
    }catch(error){if(operation.current()){setLoaded(null);setIssue(documentRecovery(error));if(error instanceof DocumentError&&[401,403].includes(error.status)){setAccess(null);setAttempts([]);setRequestText('');setCorrection(null);setReason('');setRecipient('');}}}
    finally{mutation.current=false;if(operation.current())setBusy(null);}
  }

  return <div className={`col ${styles.workflow}`}>
    {!loaded&&!scope.draftId&&<section className="card col" aria-labelledby="open-document"><h2 id="open-document">Open a saved document</h2>
      <p>Your organization’s model workflow saves each document and returns a reference for it. You need that reference to open a document here. This service lists attempts without links to their documents, and it has no list of the latest reports.</p>
      <p>No reference? <Link href="/reports#report-builder">Build a report of a demo run</Link> on the Reports page.</p></section>}
    <details className="card col" open={!loaded&&!!(scope.projectId||scope.draftId)}><summary>{loaded?'Change saved document selection':'I have a document reference'}</summary>
      <form onSubmit={open} noValidate className={styles.openForm}><label className="col">Project<select className="btn" value={scope.projectId} disabled={!access||!!busy} onChange={event=>{const next={projectId:event.target.value,draftId:''};setScope(next);setDraftInput('');setReason('');setRequestText('');updateUrl(next);void refresh(next);}}><option value="">Choose a project</option>{access?.projectIds.map(id=><option key={id} value={id}>{labels.label(id)}</option>)}</select></label>
        <label className="col">Document reference<input className="btn" ref={draftField} value={draftInput} onChange={event=>setDraftInput(event.target.value)} disabled={!access||!scope.projectId||!!busy} autoComplete="off" spellCheck={false} aria-describedby="document-form-feedback"/></label>
        <button className="btn p" disabled={!access||!scope.projectId||!!busy}>Open document</button>
      </form>
    </details><p id="document-form-feedback" ref={feedback} tabIndex={-1} className="sm any" role="status">{fieldError||busy||notice}</p>
    <div><button className="btn" type="button" onClick={()=>{if(!busy)void refresh();}} aria-disabled={!!busy}>Check access and sources again</button></div>
    {issue&&<section className="call wa col" role="alert"><h2>{issue.title}</h2><p>{issue.detail}</p><p><Link href="/workspace/access">Workspace access</Link></p></section>}
    {loaded&&<><DocumentBody document={loaded}/>{loaded.data.capability==='ic-credit-memo-generator'&&access&&<MemoRevisionComparison key={loaded.data.id} document={loaded} tenantId={access.organizationId} refresh={()=>void refresh()}/>}<DraftCorrection document={loaded.data} chosen={correction?.draftId===loaded.data.id?correction.chosen:null} unconfirmed={unconfirmed===loaded.data.id} busy={!!busy} problem={correctionProblem}
      choose={next=>{setCorrectionProblem('');setCorrection(next&&{draftId:loaded.data.id,chosen:next});}} save={chosen=>void correct(chosen)}/><section className="card col" aria-labelledby="document-review"><h2 id="document-review">Review this exact revision</h2><p className="sm mu">Only an authorized reviewer independent of the author can record a decision. After an interrupted request, reload before retrying: a server event may already exist. This reader does not assign a financial or legal approval.</p>
      <label className="col">Decision reason<textarea className="btn" ref={reasonField} value={reason} maxLength={2048} onChange={event=>setReason(event.target.value)} aria-describedby="document-form-feedback"/></label>
      <div className="row" style={{flexWrap:'wrap'}}><button className="btn p" type="button" disabled={!!busy||strings(loaded.data.specific.approvalBlockedReasons).length>0} onClick={()=>void act('review','approve')}>Record approval</button><button className="btn d" type="button" disabled={!!busy} onClick={()=>void act('review','reject')}>Record rejection</button></div>
    </section><section className="card col" aria-labelledby="document-export"><h2 id="document-export">Download an authorized package</h2><p className="sm mu">The service rechecks the exact revision, source access, review and enrolled recipient. The JSON package includes figures, citations and limitations. It is downloaded here; no message is sent.</p>
      <ul className="sm" id="document-export-limits"><li>The package holds every figure in this revision. This service has no version for one recipient that leaves figures out.</li><li>The recipient must already have read access to this project.</li><li>Ending a person’s access stops later downloads. It cannot recall a file that was already downloaded, and the service does not record this download.</li></ul>
      <label className="col">Enrolled recipient subject<input className="btn" ref={recipientField} value={recipient} onChange={event=>setRecipient(event.target.value)} autoComplete="off" spellCheck={false} aria-describedby="document-export-limits document-form-feedback"/></label>
      <label className="row"><input type="checkbox" checked={approvedOnly} onChange={event=>setApprovedOnly(event.target.checked)}/> Require an approved revision</label>
      {!approvedOnly&&<p className="sm" style={{color:'var(--wa)'}}>A permitted unapproved package is labeled DRAFT. Downloading it does not approve it.</p>}
      <button className="btn p" type="button" disabled={!!busy} onClick={()=>void act('export')}>Check authorization and download JSON</button>
    </section></>}
    {access&&scope.projectId&&<details className="card col"><summary>Source-bound attempts and advanced request</summary><p className="sm mu">Numeric experiment results, citation components and language evaluation are separate. A missing provider records a blocked attempt. Do not treat a retained citation draft as evaluated language.</p>
      {attempts.length?<ul>{attempts.map(a=><li key={a.id} className={styles.attempt}><b>{documentCapabilities[a.capability]}</b> · {a.wire.status}: {words(a.wire.reason)}<div className="xs mono any">{a.id}</div><button className="btn s" type="button" disabled={!!busy} onClick={()=>{setRequestText(JSON.stringify({...a.input,parentAttemptId:a.id},null,2));setNotice('Source request copied with retry lineage. Check admitted source identities and versions before sending.');}}>Use this source request</button></li>)}</ul>:<p>No compatible attempts were returned. The model workflow must first admit a source-bound request; this reader does not substitute demo results.</p>}
      <form onSubmit={generate} noValidate className="col"><label className="col">Advanced source-bound request<textarea className={`btn ${styles.request}`} ref={requestField} value={requestText} onChange={event=>setRequestText(event.target.value)} spellCheck={false} aria-describedby="source-request-help document-form-feedback"/></label><p id="source-request-help" className="sm mu">For model operators: use the existing request contract with admitted source receipt IDs, reporting period, model record and task configuration. Corrected sources need new receipt/version bindings. The service authorizes every input; an edited request grants no access.</p><button className="btn" disabled={!!busy||!requestText}>Request source-bound draft</button></form>
    </details>}
  </div>;
}
