import Link from 'next/link';
import { Fragment } from 'react';
import { Shell } from '@/components/m8/shell';
import { VendorCaseHeading } from '@/components/m8/vendor-case-heading';
import { readVendorCases, selectVendorCase, vendorCaseEvidenceUrl, vendorCasePath } from '@/lib/m8/vendor-case-triage';

export const metadata = { title: 'Vendor case triage — GeFi' };

type Case = ReturnType<typeof readVendorCases>[number];
type Ratio = Case['proposedScore'];
const score = (value: Ratio) => value ? `${value.numerator}/${value.denominator}` : 'Unavailable';

const componentLabels: Record<string, string> = {
    financial: 'Financial', operational: 'Operational', cyber: 'Cyber', concentration: 'Concentration',
};

function VendorCaseDetail({ row }: { row: Case }) {
    return <section className="card col" aria-labelledby="vendor-case-heading">
        <VendorCaseHeading title={row.title} />
        <dl className="kvs">
            <dt>Review state</dt><dd>{row.review.state === 'open' ? 'Open · reviewer disposition unrecorded' : 'Resolved · simulated reviewer disposition'}</dd>
            <dt>Retained case</dt><dd><code>{row.assessmentCaseId}</code></dd>
            <dt>Assessment date</dt><dd><time dateTime={row.openedOn}>{row.openedOn}</time></dd>
            <dt>Rule version</dt><dd><code>{row.ruleVersion}</code></dd>
            <dt>Producer</dt><dd><code>{row.modelVersion}</code></dd>
            <dt>Proposed score</dt><dd>{score(row.proposedScore)}</dd>
            <dt>Published score in the assessment</dt><dd>{score(row.publishedScore)} · held</dd>
        </dl>
        <p>{row.reason}</p>
        {row.review.state === 'resolved' && <p>
            The fixture triage task was closed on <time dateTime={row.review.resolvedOn}>{row.review.resolvedOn}</time>.
            {' '}The retained assessment case remains open with its score held.
        </p>}

        {row.contributions && <details>
            <summary>Retained score contributions</summary>
            <dl className="kvs">
                {Object.entries(row.contributions).map(([component, contribution]) => <Fragment key={component}>
                    <dt>{componentLabels[component] ?? component}</dt><dd>{score(contribution)}</dd>
                </Fragment>)}
            </dl>
        </details>}

        <section className="col" aria-labelledby="vendor-sources">
            <h3 className="b" id="vendor-sources">Supporting evidence</h3>
            <p>Source records below show the captured metadata. Original source files are unavailable in this fixture.</p>
            <ul className="col">
                {row.sources.map(source => <li key={source.id}>
                    <strong>{source.label}</strong> · {source.use}
                    {source.metadata && <>
                        <p><code>{source.id}</code> · {source.metadata.sourceId} · version <code>{source.metadata.sourceVersion}</code></p>
                        <p>Observed <time dateTime={source.metadata.observedOn}>{source.metadata.observedOn}</time>
                            {' · available '}<time dateTime={source.metadata.availableOn}>{source.metadata.availableOn}</time></p>
                    </>}
                </li>)}
            </ul>
        </section>
        <div className="row" style={{ flexWrap: 'wrap' }}>
            <Link className="btn" href={vendorCasePath}>Back to triage queue</Link>
            <a href={vendorCaseEvidenceUrl}>Inspect the retained fixture evidence</a>
        </div>
    </section>;
}

export default async function VendorCasesPage({ searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const cases = readVendorCases();
    const selected = selectVendorCase(cases, (await searchParams).case);

    return <Shell project="Synthetic Ledger Study" active="cases" crumbs={['Governance', 'Vendor case triage']} role="Risk reviewer"
        axes={[{ icon: 'db', label: 'Data', value: 'Public synthetic fixture' },
            { icon: 'shield', label: 'Review', value: 'Read-only example' }]}>
        <div className="ph">
            <div><h1>Vendor case triage</h1><p>Open a case to inspect its score, evidence and review state.</p></div>
            <Link className="btn" href="/governance">Back to Governance</Link>
        </div>
        <div className="col" style={{ gap: 16, minWidth: 0, overflowWrap: 'anywhere' }}>
            <p>Public synthetic evidence from GF-M09. Operational case access and reviewer actions are unavailable.</p>
            {selected.kind === 'case' ? <VendorCaseDetail row={selected.selected} /> :
                <section className="card col" aria-labelledby="vendor-case-queue">
                    <h2 className="b" id="vendor-case-queue">Triage queue</h2>
                    {selected.kind === 'unavailable' && <p role="alert">This case selection is unavailable. Choose a case from the queue.</p>}
                    <ul className="col">
                        {cases.map(row => <li key={row.id}>
                            <Link href={`${vendorCasePath}?case=${encodeURIComponent(row.id)}`}>{row.title}</Link>
                            <p>{row.review.state === 'open' ? 'Open' : 'Resolved (simulated)'} · {row.summary}</p>
                        </li>)}
                    </ul>
                </section>}
        </div>
    </Shell>;
}
