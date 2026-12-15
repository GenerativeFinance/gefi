import Link from 'next/link';
import type { LeaseComparisonContext } from '@/lib/m8/lease-buy-receipt';
import { formatMinor } from '@/lib/m8/report-format';
export function LeaseBuyReceiptContext({ context, selected }: {
    context?: LeaseComparisonContext;
    selected: string;
}) {
    return <section className="col" aria-labelledby="lease-receipt-context-heading" style={{ minWidth: 0 }}>
  <h3 id="lease-receipt-context-heading">Comparison receipt context</h3>
  <p className="sm mu">Public synthetic reference. These content revisions identify numerical assumptions; they do not establish approved accounting policy, current project authority or actual execution in this workspace.</p>
  {!context ? <p>Receipt-bound context unavailable for this example. Its supplied reference inputs are not historical manifest evidence. No newer assumptions are attached.</p> : context.kind === 'context_unavailable' ? <div className="st warn"><p>{context.reason}</p><p>Historical artifact SHA256 <code style={{ overflowWrap: 'anywhere' }}>{context.artifactDigest}</code></p></div> : <>
   <dl className="kvs" data-testid="lease-bound-context">
    <dt>Bound horizon</dt><dd>{context.horizon.valuationDate} to {context.horizon.dates.at(-1)} · {context.horizon.dates.length} explicit period(s) of {context.horizon.periodDays} days</dd>
    <dt>Discount-rate method and value</dt><dd>{context.discount.methodVersion} · {(context.discount.ratePpm / 10000).toLocaleString("en-GB", { maximumFractionDigits: 4 })}% ({context.discount.ratePpm} ppm) per explicit {context.discount.periodDays}-day period. No annualisation inferred.</dd>
    <dt>Terminal residual assumption</dt><dd>{formatMinor(context.residual.amountMinor, context.residual.minorDigits, context.residual.currency)} on {context.residual.terminalDate}</dd>
   </dl>
   <details><summary>Inspect bound assumption revisions and receipt</summary><div style={{ overflowWrap: 'anywhere' }}>
    <dl className="kvs"><dt>Horizon revision</dt><dd data-testid="lease-horizon-revision">{context.horizon.revision}</dd><dt>Discount-policy content revision</dt><dd data-testid="lease-discount-revision">{context.discount.revision}</dd><dt>Residual-assumption revision</dt><dd data-testid="lease-residual-revision">{context.residual.revision}</dd><dt>Complete input revision</dt><dd>{context.inputRevision}</dd><dt>Receipt</dt><dd data-testid="lease-context-receipt">{context.receiptId}</dd><dt>Manifest</dt><dd>{context.manifestId}</dd><dt>Run / attempt</dt><dd>{context.runId} / {context.attemptId}</dd><dt>Output artifact SHA256</dt><dd>{context.artifactDigest}</dd></dl>
    <p>Revisions use the accepted canonical serializer and configuration digest. They remain bound through this reference receipt’s manifest input. The producer method is pinned; a reviewed policy approval/version is not supplied.</p>
   </div></details>
  </>}
  <Link className="btn s" href={`/models/lease-vs-buy-analyzer?comparison=${encodeURIComponent(selected)}`}>Reopen this reference comparison</Link>
  <p className="sm mu">Public URL selection only. Authorized project history remains at <Link href="/workspace/models">workspace model versions</Link> when the owner service supports it. Historical assumption context is unavailable from its current projection; no project records are simulated here.</p>
 </section>;
}
