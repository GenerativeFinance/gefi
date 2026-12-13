import Link from "next/link";
import { incompleteTermsScope, ipoReviewHref } from "@/lib/m8/ipo-incomplete-terms";
import type { incompleteIpoTerms } from "@/lib/m8/ipo-incomplete-terms";
import { formatMinor } from "@/lib/m8/report-format";

export function IpoIncompleteTerms({ evidence }: { evidence: NonNullable<ReturnType<typeof incompleteIpoTerms>> }) {
  const terms = evidence.input;
  const security = terms.securities[1];
  return (
    <section className="col" aria-labelledby="ipo-conversion-input">
      <h2 id="ipo-conversion-input" tabIndex={-1}>Review preferred conversion input</h2>
      <p>{incompleteTermsScope.label}. {incompleteTermsScope.detail}</p>
      <p>The ratio is supplied, but {security.units} preferred units converted at {security.commonNumerator}/{security.commonDenominator}
        {" "}common share per unit produce a fractional share count. This kernel requires integral common shares and provides no fractional-share treatment.</p>
      <p><b>Next actor: the offering-terms owner.</b> Confirm the approved conversion and how fractional entitlements are resolved in the source terms.
        Return reviewed terms to the authorized modeling workflow. This reader cannot round the shares or substitute a ratio.</p>
      <dl className="kvs" style={{ overflowWrap: "anywhere" }} aria-label="Conversion input identity">
        <dt>Security</dt><dd>{security.id}</dd>
        <dt>Input path</dt><dd><code>{evidence.source.pointer}/input/securities/1</code></dd>
        <dt>Units</dt><dd>{security.units} preferred units</dd>
        <dt>Common-share ratio</dt><dd>{security.commonNumerator}/{security.commonDenominator} common share per preferred unit</dd>
        <dt>Split</dt><dd>{terms.splitNumerator}/{terms.splitDenominator}</dd>
        <dt>Recorded conversion assertion</dt><dd><code>{security.conversionStatus}</code> · supplied input, not verified approval</dd>
        <dt>Offering date</dt><dd>{terms.offeringDate}</dd>
      </dl>
      <a href={`https://github.com/GenerativeFinance/gefi/blob/${evidence.source.revision}/${evidence.source.path}#L542`}>Open the exact input in its receipt</a>
      <h3>Which amounts remain supported?</h3>
      <p>The recorded price assumptions remain {terms.pricePointsMinor.map((price) => formatMinor(price, terms.minorDigits, terms.currency)).join(" and ")} per common share.
        Issuer fixed fees {formatMinor(terms.issuerFixedFeesMinor, terms.minorDigits, terms.currency)} and selling-holder fixed fees {formatMinor(terms.sellerFixedFeesMinor, terms.minorDigits, terms.currency)} are supplied inputs, not calculated payments.</p>
      <p>{incompleteTermsScope.unavailable}. No gross or net proceeds, fees payable, funding gaps, ownership or dilution were calculated for this rejected case. No zero result is implied.</p>
      <Link className="btn" href={ipoReviewHref(evidence.scenarioId)}>Return to the provisional scenario</Link>
      <p className="xs">The same frozen scenario and receipt remain selected. This does not create a corrected result.</p>
    </section>
  );
}
