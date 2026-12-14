import Link from 'next/link';
import { Shell } from '@/components/m8/shell';
import { TradeEvidenceHeading } from '@/components/m8/trade-evidence-heading';
import {
    readTradeDocumentEvidence, tradeDocumentEvidenceHref, tradeDocumentSelection,
    tradeDraftSha256, tradeEvidencePath,
    type TradeDocumentEvidence,
} from '@/lib/m8/trade-document-evidence';
import styles from './trade-document-evidence.module.css';

export const metadata = { title: 'Trade document evidence — GeFi' };

const ruleLabels: Record<string, string> = {
    'MATCH-TRANSPORT-MASS': 'Invoice and bill of lading quantity mismatch',
    'MATCH-INSPECTION-MASS': 'Inspection certificate and bill of lading quantity mismatch',
};
const documentLabels: Record<string, string> = {
    commercial_invoice: 'Commercial invoice',
    bill_of_lading: 'Bill of lading',
    inspection_certificate: 'Inspection certificate',
};
type Source = TradeDocumentEvidence['discrepancies'][number]['sources'][number];

function PageLocator({ bounds }: { bounds: Source['bbox'] }) {
    const [left, top, right, bottom] = bounds.map(Number);
    return <figure className={styles.locator}>
        <div className={styles.pageOutline} aria-hidden="true">
            <div className={styles.fieldBox} style={{
                left: `${left * 100}%`, top: `${top * 100}%`,
                width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%`,
            }} />
        </div>
        <figcaption>
            <strong>Annotation position</strong>
            <p>Normalized bounds from the top left, in left, top, right, bottom order.</p>
            <code>{bounds.join(', ')}</code>
        </figcaption>
    </figure>;
}

export default async function TradeDocumentEvidencePage({ searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const query = await searchParams;
    const evidence = readTradeDocumentEvidence();
    const selection = tradeDocumentSelection(evidence, query.rule, query.source);
    const finding = 'finding' in selection ? selection.finding : null;
    const annotation = selection.kind === 'annotation' ? selection.annotation : null;
    const selectedTitle = finding && (ruleLabels[finding.ruleId] ?? finding.ruleId);

    return <Shell project="Synthetic Ledger Study" active="reports" crumbs={['Reports', 'Trade document evidence']}
        axes={[{ icon: 'db', label: 'Data', value: 'Public synthetic fixture' },
            { icon: 'shield', label: 'Review', value: 'Draft' },
            { icon: 'flag', label: 'Experiment', value: 'Not run' }]}>
        <div className="ph">
            <div><h1>Trade document evidence</h1><p>Trace a recorded quantity discrepancy to its source annotation.</p></div>
            <Link className="btn" href="/reports">Back to Reports</Link>
        </div>
        <div className={styles.reader}>
            <p>Public synthetic draft · GF-M13 · {evidence.modelVersion}. Page diagrams use retained coordinates. Source scans and operational review are unavailable.</p>

            {!finding && <section className="card col" aria-labelledby="trade-discrepancies">
                <h2 className="b" id="trade-discrepancies">Recorded discrepancies</h2>
                {selection.kind === 'unknown-finding' && <p role="alert">This discrepancy selection is unavailable. Choose a recorded discrepancy below.</p>}
                <ul className={styles.discrepancies}>
                    {evidence.discrepancies.map(row => <li key={row.ruleId}>
                        <Link href={tradeDocumentEvidenceHref(row.ruleId)}>{ruleLabels[row.ruleId] ?? row.ruleId}</Link>
                    </li>)}
                </ul>
            </section>}

            {finding && selectedTitle && !annotation && <section className="card col" aria-labelledby="trade-discrepancy">
                <TradeEvidenceHeading key={finding.ruleId} id="trade-discrepancy">{selectedTitle}</TradeEvidenceHeading>
                <p>The retained rule flagged differing quantities. <code>{finding.ruleCitation}</code></p>
                {selection.kind === 'unknown-source' && <p role="alert">This source annotation does not belong to the selected discrepancy. Choose one of its recorded sources.</p>}
                <ul className={styles.discrepancies}>
                    {finding.sources.map(source => <li key={source.key}>
                        <Link href={tradeDocumentEvidenceHref(finding.ruleId, source.key)}>
                            {documentLabels[source.documentType] ?? source.documentId} · page {source.receivedPage}
                        </Link>
                        <span> · {source.rawValue}{!source.pageAvailable && ' · page unavailable in fixture'}</span>
                    </li>)}
                </ul>
                <Link href={tradeEvidencePath}>All recorded discrepancies</Link>
            </section>}

            {finding && annotation && <section className="card col" aria-labelledby="trade-annotation">
                <TradeEvidenceHeading key={`${finding.ruleId}/${annotation.key}`} id="trade-annotation">
                    {`${documentLabels[annotation.documentType] ?? annotation.documentId} · page ${annotation.receivedPage}`}
                </TradeEvidenceHeading>
                <p>Discrepancy · {selectedTitle}</p>
                {!annotation.pageAvailable && <p role="status">Page unavailable in this fixture. Its saved citation remains, and the annotation position is withheld.</p>}
                <dl className={`kvs ${styles.identity}`}>
                    <dt>Document</dt><dd>{annotation.documentId}</dd>
                    <dt>Declared document version (SHA-256)</dt><dd><code>{annotation.declaredArtifactSha256}</code></dd>
                    <dt>Received page</dt><dd>{annotation.receivedPage}</dd>
                    <dt>Manifest page</dt><dd>{annotation.manifestPage ?? 'Unavailable'}</dd>
                    <dt>Declared page SHA-256</dt><dd><code>{annotation.declaredPageSha256}</code></dd>
                    <dt>Field</dt><dd>{annotation.field}</dd>
                </dl>
                {annotation.pageAvailable && <PageLocator bounds={annotation.bbox} />}
                <Link href={tradeDocumentEvidenceHref(finding.ruleId)}>Return to discrepancy</Link>
            </section>}
            <p className={`sm mu ${styles.identity}`}>Retained draft SHA-256 <code>{tradeDraftSha256}</code></p>
        </div>
    </Shell>;
}
