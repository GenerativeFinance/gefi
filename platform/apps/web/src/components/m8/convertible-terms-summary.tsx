import type { ConvertibleTermsView } from "../../lib/m8/convertible-terms";

export function ConvertibleTermsSummary({ terms }: { terms: ConvertibleTermsView }) {
  return <section className="col" aria-label="Recorded convertible assumptions">
    <h3>Recorded convertible assumptions</h3>
    <p>{terms.source === "synthetic_fixture" ? "Synthetic terms fixture. Version IDs and effective dates are supplied fixture metadata, not authenticated contractual terms." : "Versioned terms provenance is unavailable for this retained result."} No pricing or hedge calculation runs here.</p>
    <dl className="kvs">
      <dt>Security</dt><dd>{terms.security}</dd>
      <dt>Terms version used</dt><dd>{terms.version}</dd>
      <dt>Valuation date</dt><dd>{terms.valuationDate}</dd>
      <dt>Terms effective date</dt><dd>{terms.effectiveDate}</dd>
      <dt>Conversion ratio</dt><dd>{terms.conversionRatio}</dd>
      <dt>Coupon payments</dt><dd><ul>{terms.coupons.map((text, i) => <li key={i}>{text}</li>)}</ul></dd>
    </dl>
    <p>Coupon amounts use the producer’s relative-year convention. Currency code, annual coupon rate and absolute payment dates are not inferred.</p>
    {terms.missing.length > 0 && <div role="status"><p>Some terms are unknown; zero has not been substituted.</p><ul>{terms.missing.map((text, i) => <li key={i}>{text}</li>)}</ul></div>}
    {terms.amendments.length > 0 && <div><p>Later recorded amendments exist. This historical result keeps its selected terms.</p><ul>{terms.amendments.map(a => <li key={a.version}>{a.version} · effective {a.effectiveDate}</li>)}</ul></div>}
    <details><summary>Recorded terms identity</summary><dl className="kvs">
      <dt>Recorded at</dt><dd>{terms.recordedAt}</dd>
      <dt>Terms snapshot digest</dt><dd><code>{terms.digest}</code></dd>
    </dl></details>
  </section>;
}
