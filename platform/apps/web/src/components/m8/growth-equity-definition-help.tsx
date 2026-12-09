import { Fragment } from "react";
import { formatMinor } from "@/lib/m8/report-format";
import {
  growthEquityDefinitionAvailability,
  growthEquityDefinitionEvidence as evidence,
  growthEquityDefinitionSourceHref as sourceHref,
} from "@/lib/m8/growth-equity-definition-help";

export function GrowthEquityDefinitionHelp() {
  const [primary, secondary] = evidence.fundingExamples;
  const preference = evidence.preferenceExample;
  const money = (value: string) => formatMinor(value, primary.minorDigits, primary.currency);
  const fundingRows = [
    ["New company funding", primary.issuerGrossPrimaryMinor, secondary.issuerGrossPrimaryMinor],
    ["Selling-holder proceeds", primary.secondarySellerProceedsMinor, secondary.secondarySellerProceedsMinor],
    ["Company opening cash", primary.issuerOpeningCashMinor, secondary.issuerOpeningCashMinor],
    ["Company closing cash", primary.issuerClosingCashMinor, secondary.issuerClosingCashMinor],
  ];

  return <section className="card col" aria-labelledby="growth-equity-help-heading" style={{ minWidth: 0 }}>
    <h2 id="growth-equity-help-heading">How funding and preferred rights differ</h2>
    <p>Worked public synthetic examples from <code>{primary.modelVersion}</code>. These are retained numerical references, not admitted project results.</p>
    <dl className="kvs" aria-label="Growth-equity help availability">
      {growthEquityDefinitionAvailability.map(item => <Fragment key={item.label}>
        <dt>{item.label}</dt><dd>{item.value}</dd>
      </Fragment>)}
    </dl>

    <section className="col" aria-labelledby="growth-funding-heading">
      <h3 id="growth-funding-heading">Primary funds the company; secondary pays selling holders</h3>
      <p>Both records use a {money(primary.issuerGrossPrimaryMinor)} investment on <time dateTime={primary.entryDate}>{primary.entryDate}</time>, with zero issuer and investor fees. The company starts with {money(primary.issuerOpeningCashMinor)}.</p>
      <div className="tw" role="region" aria-label="Primary and secondary funding example" tabIndex={0}>
        <table className="tbl fit">
          <caption>Recorded funding destination · {primary.currency}</caption>
          <thead><tr><th scope="col">Cash flow</th><th scope="col">Primary only</th><th scope="col">Secondary only</th></tr></thead>
          <tbody>{fundingRows.map(([label, left, right]) => <tr key={label}>
            <th scope="row">{label}</th><td>{money(left)}</td><td>{money(right)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>Primary issuance takes the recorded share count to {primary.postRoundUnits} units. Secondary transfers existing shares, leaving {secondary.postRoundUnits} units outstanding; its purchase price does not become new company cash.</p>
      <p><a href={sourceHref(primary.sourceLine)}>Inspect the primary-only evidence</a> · <a href={sourceHref(secondary.sourceLine)}>Inspect the secondary-only evidence</a></p>
    </section>

    <section className="col" aria-labelledby="growth-preference-heading">
      <h3 id="growth-preference-heading">A supplied 1× non-participating preference</h3>
      <p>The primary security in this example has a 1× preference before common and a right to convert to common. It takes the preference or the conversion outcome, not both.</p>
      <p>At the recorded <time dateTime={preference.exitDate}>{preference.exitDate}</time> exit of {money(preference.exitEquityProceedsMinor)}, the election retains the preference: {money(preference.primaryPayoutMinor)} goes to the primary investor and {money(preference.remainingCommonPayoutMinor)} to remaining common holders.</p>
      <p>These payouts follow the supplied terms and exit value. Different rights, available proceeds or conversion choices can change the outcome.</p>
      <a href={sourceHref(preference.sourceLine)}>Inspect the preference and payout evidence</a>
    </section>

    <details style={{ overflowWrap: "anywhere" }}>
      <summary>Source identity and scope</summary>
      <dl className="kvs">
        <dt>Evidence scope</dt><dd>Authored synthetic numerical conformance</dd>
        <dt>Admission status</dt><dd><code>{evidence.source.admissionStatus}</code></dd>
        <dt>Model version</dt><dd><code>{primary.modelVersion}</code></dd>
        <dt>Money convention</dt><dd>{primary.currency}, {primary.minorDigits} decimal places; 200 minor units = {money("200")}</dd>
        <dt>Source revision</dt><dd><code>{evidence.source.revision}</code></dd>
        <dt>Report SHA-256</dt><dd><code>{evidence.source.sha256}</code></dd>
        <dt>Report pointers</dt><dd><code>{primary.sourcePointer}</code>, <code>{secondary.sourcePointer}</code>, <code>{preference.sourcePointer}</code></dd>
      </dl>
      <a href={sourceHref()}>Read the complete retained source report</a>
    </details>
  </section>;
}
