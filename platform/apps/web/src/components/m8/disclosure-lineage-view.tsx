'use client';
import { FieldsFollowPage } from "@/components/fields-follow-page";
import { useEffect, useState, useRef } from 'react';
import { bytesSha, disclosureArchivePin, disclosureCase, disclosureReadinessFixture, disclosureReviewReadiness, evidenceWaitingSelection, readDisclosureArchive, type DisclosureArchive } from '@/lib/m8/disclosure-lineage';

function DraftReadiness({ draft }: { draft: Parameters<typeof disclosureReviewReadiness>[0] }) {
    const readiness = disclosureReviewReadiness(draft);
    if (readiness.kind === 'unavailable')
        return <p role="status">Draft readiness unavailable. This reference contains no saved evidence checks for the selected draft.</p>;
    if (readiness.kind === 'ready')
        return <div role="status">
            <p><strong>Draft · ready for reviewer action</strong></p>
            <p>The captured draft has no recorded source blockers. Required-section completeness and legal sign-off need separate checks.</p>
        </div>;
    return <div role="status">
        <p><strong>Draft · waiting for evidence</strong></p>
        <ul>{readiness.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
    </div>;
}

export function DisclosureLineageView({ selected }: {
    selected: string | null;
}) {
    const selection = useRef(selected);
    selection.current = selected;
    const [state, setState] = useState<{
        archive: DisclosureArchive | null;
        error: string | null;
    }>({ archive: null, error: null });
    const [retry, setRetry] = useState(0), [downloadError, setDownloadError] = useState<string | null>(null);
    const needsArchive = selected !== null && selected !== evidenceWaitingSelection;
    useEffect(() => {
        if (!needsArchive)
            return;
        const controller = new AbortController();
        let active = true;
        fetch(disclosureArchivePin.path, { cache: 'no-store', signal: controller.signal }).then(async (r) => { if (!r.ok)
            throw new Error('Reference archive unavailable. No disclosure is shown.'); return readDisclosureArchive(await r.text()); })
            .then(archive => { if (active)
            setState({ archive, error: null }); }).catch(e => { if (active)
            setState({ archive: null, error: e instanceof Error ? e.message : 'Reference unavailable.' }); });
        return () => { active = false; controller.abort(); };
    }, [needsArchive, retry]);
    const waitingFixture = selected === evidenceWaitingSelection ? disclosureReadinessFixture : null;
    const current = selected && !waitingFixture && state.archive ? disclosureCase(state.archive, selected) : null;
    async function download() {
        setDownloadError(null);
        if (!current?.package)
            return;
        const originalSelection = selected;
        const text = current.item.responseText;
        if (await bytesSha(text) !== current.item.responseSha256) {
            setDownloadError('Package bytes changed. Download withheld.');
            return;
        }
        if (selection.current !== originalSelection)
            return;
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `synthetic-disclosure-${current.item.id}-${current.item.responseSha256}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return <div className="col" style={{ gap: 16, minWidth: 0 }}>
  <div className="call"><p>Public synthetic reference · retained API component observations. No tenant document, professional review or delivered filing. The language provider and production disclosure workflow remain unavailable.</p></div>
  <form action="/reports/disclosure-lineage" className="row" style={{ flexWrap: 'wrap' }}><label>Retained revision or failure <select name="case" defaultValue={selected ?? ''}><option value="reviewed-original">Reviewed original</option><option value="corrected-draft">Correction awaiting review</option><option value="corrected-reviewed">Correction independently reviewed</option><option value="revision-draft">New source selection awaiting review</option><option value={evidenceWaitingSelection}>Draft missing risk evidence</option><option value="held">Held export</option><option value="unavailable">Delivery backend unavailable</option></select></label><button className="btn p">Inspect reference</button><FieldsFollowPage values={{ case: selected ?? '' }} /></form>
  {selected === null ? <p role="alert">Unknown or repeated selection. No revision or package shown. <a href="/reports/disclosure-lineage">Reset selection</a></p> : waitingFixture ? <section className="card col" aria-label="Disclosure lineage result" style={{ minWidth: 0 }}>
    <h2>Draft missing risk evidence</h2>
    <DraftReadiness draft={waitingFixture.draft} />
    <p>Reporting period {waitingFixture.draft.period.start} to {waitingFixture.draft.period.end}.</p>
    <p>The fixture approval request was refused before any review decision was recorded.</p>
    <dl className="kvs" style={{ overflowWrap: 'anywhere' }}>
        <dt>Saved draft</dt><dd>{waitingFixture.draft.id}</dd>
        <dt>Saved body SHA256</dt><dd>{waitingFixture.draft.digest}</dd>
        <dt>Recorded review decisions</dt><dd>{waitingFixture.approvalAttempt.recordedReviews}</dd>
    </dl>
  </section> : state.error ? <div role="alert"><p>{state.error}</p><button className="btn" onClick={() => { setState({ archive: null, error: null }); setRetry(n => n + 1); }}>Retry reference</button></div> : !current ? <p role="status">Checking the retained reference…</p> : <>
   <section className="card col" aria-label="Disclosure lineage result" style={{ minWidth: 0 }}>
    <h2>{current.item.label}</h2>
    {!current.package ? <><p>{current.item.status === 409 ? 'The captured request returned no approved package.' : 'Unavailable: the configured backend returned no package. No delivery occurred.'}</p>{current.item.status === 409 && <DraftReadiness draft={null} />}<p>Returned reason: <code>{JSON.parse(current.item.responseText).error}</code></p></> : <>
     {current.package.watermark === 'REVIEWED' ? <p><strong>Reviewed by an independent fixture actor.</strong> Legal approval and filing authorization remain unavailable.</p> :
        current.package.status === 'draft' ? <DraftReadiness draft={current.package} /> : <p><strong>Draft · rejected in fixture review</strong></p>}
     <p>Reporting period: {current.body!.context.period.start} to {current.body!.context.period.end}. Historical financial facts in USD major currency amounts.</p>
     <div className="tw" tabIndex={0} role="region" aria-label="Selected financial facts"><table className="tbl"><thead><tr><th>Financial fact</th><th>Value</th><th>Unit</th></tr></thead><tbody>{current.package.draft.facts.filter(f => f.id === 'current-net_income' || f.id === 'comparative-net_income' || f.id === 'restated-prior-net_income').map(f => <tr key={f.id}><td>{f.id.replaceAll('-', ' ')}</td><td>{f.value ?? 'Unavailable'}</td><td>{f.currency} · {f.unit}</td></tr>)}</tbody></table></div>
     <p>{current.item.id === 'reviewed-original' ? 'Original comparative USD400 is retained with its own source and review. It is not asserted to be the latest approved disclosure.' : 'The corrected source supplies comparative USD390 and current USD500. This distinct version retains its own review state; earlier approval is not inherited.'}</p>
     <dl className="kvs"><dt>Recorded review events at export</dt><dd>{current.item.reviewEvents.length} independent fixture event(s) for this exact draft digest</dd><dt>Requested recipient</dt><dd>{current.item.request?.recipientSubject} · authorization input in the captured request</dd><dt>Recorded destination</dt><dd>Unavailable · the service returns no durable artifact/destination record</dd><dt>Delivery</dt><dd>Not performed · no transmission or filing receipt</dd></dl>
     <button className="btn" onClick={download}>Download captured reference package (JSON)</button>{downloadError && <p role="alert">{downloadError}</p>}
     <p className="sm mu">Downloads are the exact captured API response bytes, not a newly generated or delivered disclosure.</p>
     <details><summary>Revision, review and source identities</summary><div style={{ overflowWrap: 'anywhere' }}>
      <dl className="kvs"><dt>Saved draft</dt><dd>{current.saved!.id}</dd><dt>Saved body SHA256</dt><dd>{current.saved!.sha256}</dd><dt>Exported JSON SHA256</dt><dd>{current.item.responseSha256}</dd><dt>Attempt</dt><dd>{current.body!.attemptId}</dd><dt>Parent attempt</dt><dd>{String(current.attempt?.body.parentAttemptId ?? 'None recorded')}</dd><dt>Parent draft</dt><dd>{current.body!.parentDraftId ?? 'None recorded · a retry link is not a draft revision link'}</dd></dl>
      <p>The saved-body digest and downloaded-file digest identify different byte sequences. Neither is a delivery receipt.</p>
      <h3>Source-bound financial facts and original review events</h3><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 }}>{JSON.stringify({ facts: current.package.draft.facts, reviewEvents: current.item.reviewEvents }, null, 2)}</pre>
     </div></details>
    </>}
   </section>
   <section className="card col"><h2>Retained review history</h2><p>Earlier events remain attached to their original revision. A correction or a new citation selection does not reassign them.</p><ul>{state.archive!.records.filter(r => r.kind === 'review').map(r => <li key={r.id} style={{ overflowWrap: 'anywhere' }}>{String(r.body.decision)} · draft {String(r.body.draftId)} · {r.createdAt} · {String(r.body.reason)}</li>)}</ul><p>All distribution states remain not performed. #795’s separate failed risk-section-omission study is preserved; this reader does not score disclosure quality.</p></section>
  </>}
 </div>;
}
