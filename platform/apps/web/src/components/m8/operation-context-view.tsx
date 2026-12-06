import Link from 'next/link';
import { readOperationContext, type ContextQuery, type Destination } from '@/lib/m8/operation-context';
import { DEPLOYMENT_STATES, RELEASE } from '@/lib/m8/deployment-preview';
import { jobHistoryExample } from '@/lib/m8/job-history-preview';
import { jobSummary } from '@/lib/m8/job-readable';
import { StatePanel } from './state-panel';

export async function OperationContextView({ query, destination }: { query: ContextQuery; destination: Destination }) {
  const context = await readOperationContext(query);
  if (!context) return <StatePanel title="Operation context unavailable" tone="warning" action={{ href: '/deployments', label: 'Choose a deployment example' }}>The navigation identities are missing, conflicting or unknown. No other model, cash result, review or evidence record was opened in their place.</StatePanel>;
  const job = context.kind === 'job' ? await jobHistoryExample(context.example) : null;
  if (context.kind === 'job' && (!job || job.spec.id !== context.jobId || job.spec.runId !== context.runId || job.outputReceiptId)) return <StatePanel title="Job result binding unavailable" tone="warning">The selected fixture no longer matches these navigation identities. Reopen the job; no different result was substituted.</StatePanel>;
  const deployment = context.kind === 'deployment';
  const snapshot = deployment ? DEPLOYMENT_STATES[context.state] : null;
  const summary = !deployment ? jobSummary(job!) : null;
  return <section className="card col" aria-label="Selected operation context" style={{ overflowWrap: 'anywhere' }}>
    <p className="chip">Simulated context · no live service action</p>
    <h2>{deployment ? 'DEP-009 · MDL-0012 v0.5' : job!.spec.runId}</h2>
    <p>{destination === 'reviews' ? 'Review the missing result bindings and the scoped next step.' : 'Inspect what evidence is recorded and what is still unavailable.'} This destination keeps the selected example; it does not open a default cash result.</p>
    <dl className="kvs">
      <dt>Affected result</dt><dd>{deployment ? 'PRJ-011 / DEP-009 / MDL-0012 v0.5. No financial run, artifact ID, full artifact digest or output receipt is linked.' : `${job!.spec.runId} / ${job!.spec.id}. This is a synthetic compute run; no financial-run or output-receipt binding is recorded.`}</dd>
      <dt>Can it be used?</dt><dd>{deployment ? 'Financial use is unestablished; this paper illustration is not an approved financial result.' : summary!.result}</dd>
      <dt>Current example</dt><dd>{deployment ? snapshot!.label : job!.stage.replaceAll('_', ' ')}</dd>
      <dt>Who acts next?</dt><dd>{deployment ? snapshot!.next : `${summary!.actor}: ${summary!.nextStep}`}</dd>
    </dl>
    {destination === 'reviews' ? <><h3>Review entry · missing prerequisites</h3><p>{deployment ? RELEASE.review : 'No result review is available for this job.'} A version-bound financial result, current source rights and an independent reviewer assignment are required before a service-backed decision. No approve or export action is offered for this unbound example.</p></> : <><h3>Evidence entry · recorded vs unavailable</h3><p>{deployment ? `${RELEASE.evaluation}. The full artifact digest and acceptance record are unavailable; no proof covers this classifier deployment.` : `The job specification has manifest digest ${job!.spec.manifestId} and specification digest ${job!.specDigest}. Those identify the compute request, not verified financial output bytes.`}</p><p>Data permission, financial artifact identity, current authorization, application proof binding and runtime acknowledgement are separate checks. No evidence is manufactured from a query parameter.</p></>}
    {context.kind === 'job' && context.origin && <p>Opened from DEP-009 · {DEPLOYMENT_STATES[context.origin].label}. This is a navigation origin only: this job is not proven to belong to that deployment or PRJ-011.</p>}
    <nav className="row" aria-label="Operation context destinations"><Link className="btn" href={destination === 'reviews' ? context.evidenceHref : context.reviewHref}>{destination === 'reviews' ? 'Inspect evidence for this example' : 'Inspect review prerequisites for this example'}</Link><Link className="btn p" href={context.returnHref}>{deployment ? 'Return to selected deployment' : 'Return to selected job'}</Link></nav>
  </section>;
}
