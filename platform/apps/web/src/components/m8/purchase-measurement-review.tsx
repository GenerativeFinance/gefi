import Link from "next/link";
import { StatePanel } from "./state-panel";
import { originalAllocationHref, purchaseMeasurementHref, readMeasurementComparison } from "@/lib/m8/purchase-measurement";
import evidence from "@/lib/m8/purchase-measurement-evidence.json";
import { formatAmount, formatMinor } from "@/lib/m8/report-format";

export async function PurchaseMeasurementReview({ revision, archive }: {
  revision?: string | string[];
  archive: unknown;
}) {
  const comparison = await readMeasurementComparison(evidence, archive);
  if (!comparison) return <StatePanel title="Measurement-period comparison unavailable" tone="warning"
    action={{ href: originalAllocationHref, label: "Open the original allocation" }}>
    The revision identity or allocation bridge could not be verified.
  </StatePanel>;
  const { original, revised, signedResidualChangeMinor } = comparison;
  const versions = [original, revised];
  const selected = revision === undefined ? revised : versions.find(item => item.source.allocationId === revision);
  const before = original.view.allocation;
  const after = revised.view.allocation;
  const amount = (value: string | null) => value === null ? "Unavailable" : formatAmount(value, before.minorDigits);
  const rows = [
    ["Contingent consideration", original.source.contingentFairValueMinor, revised.source.contingentFairValueMinor],
    ["Measurement total", before.measurementTotalMinor, after.measurementTotalMinor],
    ["Technology fair value", original.source.fairValueMinor, revised.source.fairValueMinor],
    ["Supplied deferred tax liability", original.source.deferredTaxLiabilityMinor, revised.source.deferredTaxLiabilityMinor],
    ["Identifiable net assets", before.netIdentifiableAssetsMinor, after.netIdentifiableAssetsMinor],
    ["Signed residual", before.signedResidualMinor, after.signedResidualMinor],
    ["Goodwill", before.goodwillMinor, after.goodwillMinor],
    ["Bargain amount for review", before.bargainAmountRequiringReviewMinor, after.bargainAmountRequiringReviewMinor],
    ["Allocation reconciliation residual", before.allocationResidualMinor, after.allocationResidualMinor],
  ] as const;

  return <>
    <section className="card col" aria-labelledby="ppa-measurement" data-testid="ppa-measurement-comparison" style={{ minWidth: 0 }}>
      <h2 id="ppa-measurement" className="b">Measurement-period adjustments</h2>
      <p className="sm">Synthetic acquisition-date revisions · <code>{before.modelVersion}</code> · {before.currency}</p>
      <p className="sm mu" style={{ maxWidth: "72ch" }}>
        Effective valuation date for both records: <time dateTime={original.source.valuationDate}>{original.source.valuationDate}</time>.
        Source release dates identify when each supplied revision became available.
      </p>
      <div className="tw" tabIndex={0} role="region" aria-label="Versioned goodwill bridge">
        <table className="tbl fit">
          <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>Versioned goodwill bridge · {before.currency}</caption>
          <thead><tr>
            <th scope="col">Line item</th>
            <th scope="col" className="r">Original · Provisional<br />Source {original.source.reportRevision}<br /><time className="nw" dateTime={original.source.releasedOn}>{original.source.releasedOn}</time></th>
            <th scope="col" className="r">Revised · Review required<br />Source {revised.source.reportRevision}<br /><time className="nw" dateTime={revised.source.releasedOn}>{revised.source.releasedOn}</time></th>
            <th scope="col" className="r">Change</th>
          </tr></thead>
          <tbody>{rows.map(([label, previous, current]) => {
            const change = previous === null || current === null ? null : (BigInt(current) - BigInt(previous)).toString();
            return <tr key={label}>
              <th scope="row" style={{ whiteSpace: "normal" }}>{label}</th>
              <td className="r" data-minor={previous}>{amount(previous)}</td>
              <td className="r" data-minor={current}>{amount(current)}</td>
              <td className="r" data-minor={change}>{amount(change)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <section aria-label="Nature of the recorded adjustments" className="col sm">
        <h3 className="b">What changed</h3>
        <p>These are revisions to supplied acquisition-date inputs:</p>
        <ul>
          <li>Contingent consideration: a revised supplied fair-value amount changes consideration by {formatMinor((BigInt(revised.source.contingentFairValueMinor) - BigInt(original.source.contingentFairValueMinor)).toString(), before.minorDigits, before.currency)}.</li>
          <li>Technology: a revised supplied fair-value estimate changes identifiable assets by {formatMinor((BigInt(revised.source.fairValueMinor) - BigInt(original.source.fairValueMinor)).toString(), before.minorDigits, before.currency)}.</li>
          <li>Deferred tax: a revised supplied liability changes liabilities by {formatMinor((BigInt(revised.source.deferredTaxLiabilityMinor) - BigInt(original.source.deferredTaxLiabilityMinor)).toString(), before.minorDigits, before.currency)}.</li>
        </ul>
        <p>Accounting classification, valuation support and tax treatment require review. The source revisions do not record an approved or posted adjustment.</p>
      </section>
      <p className="sm"><b>Signed residual change {formatMinor(signedResidualChangeMinor, before.minorDigits, before.currency)}.</b> The change in measurement less the change
        in identifiable net assets reconciles exactly.</p>
      <p className="sm">Original status · Provisional. Revised status · Bargain amount requires accounting review.</p>
      <div className="row"><Link className="btn" href={originalAllocationHref}>Open the retained original allocation</Link></div>
    </section>
    <section className="card col" aria-labelledby="ppa-version-source" style={{ overflowWrap: "anywhere", minWidth: 0 }}>
      <h2 className="b" id="ppa-version-source" tabIndex={-1}>Source by allocation revision</h2>
      <nav className="row" aria-label="Allocation revisions">
        {versions.map((item, index) => <Link key={item.source.allocationId}
          className={selected === item ? "btn p" : "btn"} aria-current={selected === item ? "page" : undefined}
          href={purchaseMeasurementHref + "&revision=" + item.source.allocationId + "#ppa-version-source"}>
          {index === 0 ? "Original provisional source" : "Revised source"}
        </Link>)}
      </nav>
      {selected ? <dl className="kvs" data-testid="ppa-selected-revision">
        <dt>Allocation revision</dt><dd><code>{selected.source.allocationId}</code></dd>
        {selected.source.supersedes && <><dt>Revises</dt><dd><code>{selected.source.supersedes}</code></dd></>}
        <dt>Source schedule</dt><dd><code>{selected.source.reportId}</code> · {selected.source.reportRevision}</dd>
        <dt>Effective valuation date</dt><dd><time dateTime={selected.source.valuationDate}>{selected.source.valuationDate}</time></dd>
        <dt>Source release date</dt><dd><time dateTime={selected.source.releasedOn}>{selected.source.releasedOn}</time></dd>
        <dt>Source SHA-256</dt><dd><code>{selected.sourceSha256}</code></dd>
        <dt>Input SHA-256</dt><dd><code>{selected.inputSha256}</code></dd>
        <dt>Result SHA-256</dt><dd><code>{selected.outputSha256}</code></dd>
      </dl> : <p role="status">That allocation revision is unavailable. Select one of the retained sources above.</p>}
    </section>
  </>;
}
