import Link from "next/link";
import { StatePanel } from "@/components/m8/state-panel";
import fixture from "@/lib/m8/ipo-review-fixture.json";
import { formatMinor, ratioText } from "@/lib/m8/report-format";
import { IpoIncompleteTerms } from "@/components/m8/ipo-incomplete-terms";
import { incompleteIpoTerms, incompleteTermsScope, ipoReviewHref, ipoTermsView } from "@/lib/m8/ipo-incomplete-terms";

const reader = "/evaluation/owner-reference";

export function IpoRecordedReview({ scenarioId, terms }: { scenarioId: string | string[]; terms?: string | string[] }) {
  const scenario = fixture.find(({ id }) => id === scenarioId);
  const dilution = scenario?.primaryDilutionFraction;
  const context = incompleteIpoTerms(scenario);
  const view = ipoTermsView(terms);

  return (
    <section className="card col" aria-labelledby="ipo-review-heading">
      <h1 id="ipo-review-heading">Recorded IPO offering review</h1>
      <p>Public synthetic offering scenarios. Prices are indicative assumptions per common share.</p>
      <nav className="row" aria-label="Recorded offering scenarios">
        {fixture.map(({ id, label }) => (
          <Link className="btn" key={id} href={{ pathname: reader, query: { ipoScenario: id }, hash: "ipo-scenario-result" }}
            aria-current={id === scenario?.id ? "true" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {scenario ? (
        <section className="col" aria-labelledby="ipo-scenario-result">
          <h2 id="ipo-scenario-result" tabIndex={-1}>{scenario.label}</h2>
          <p className="sm">Scenario <code>{scenario.id}</code>{scenario.modelVersion && <> · calculator <code>{scenario.modelVersion}</code></>}</p>

          {view !== "scenario" ? (
            view === "security" && context ? <IpoIncompleteTerms evidence={context} /> : (
              <StatePanel title="Conversion input context unavailable" tone="warning">
                No bound conversion context is available for this selection. No other scenario is substituted.
                <p><Link className="btn" href={ipoReviewHref(scenario.id)}>Return to the selected scenario</Link></p>
              </StatePanel>
            )
          ) : scenario.endpoints ? (
            <>
              <p>Primary issuance supplies issuer proceeds. Secondary sales supply selling-holder proceeds and issue no new shares.</p>
              <div className="tw" tabIndex={0} role="region" aria-label="Indicative offering proceeds">
                <table className="tbl sm">
                  <caption>Recorded proceeds and funding status by indicative price</caption>
                  <thead>
                    <tr>
                      <th scope="col">Result</th>
                      {scenario.endpoints.map(({ priceMinorPerShare }, i) => (
                        <th key={priceMinorPerShare} scope="col">
                          {i === 0 ? "Low" : "High"} · {formatMinor(priceMinorPerShare, scenario.minorDigits, scenario.currency)} per share
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {([
                      ["Primary gross", "primaryGrossMinor"],
                      ["Issuer net proceeds", "issuerNetProceedsMinor"],
                      ["Secondary gross", "secondaryGrossMinor"],
                      ["Selling-holder net proceeds", "sellerNetProceedsMinor"],
                      ["Issuer funding gap", "issuerFundingGapMinor"],
                      ["Selling-holder fee gap", "sellerFeeGapMinor"],
                    ] as const).map(([label, field]) => (
                      <tr key={field}><th scope="row">{label}</th>{scenario.endpoints.map((row) => (
                        <td key={row.priceMinorPerShare}>{formatMinor(row[field], scenario.minorDigits, scenario.currency)}</td>
                      ))}</tr>
                    ))}
                    <tr><th scope="row">Funding status</th>{scenario.endpoints.map((row) => (
                      <td key={row.priceMinorPerShare}>{row.computationStatus === "blocked_fee_funding" ? "Blocked · fees unfunded" : "Computed"}</td>
                    ))}</tr>
                  </tbody>
                </table>
              </div>
              {scenario.endpoints.some(({ computationStatus }) => computationStatus === "blocked_fee_funding") && (
                <StatePanel title="Offering blocked pending fee funding" tone="warning">
                  The recorded amounts show the funding gaps. Net figures are indicative calculations for the blocked terms.
                </StatePanel>
              )}
              {dilution && (
                <p>Primary dilution at both indicative prices: <b>{ratioText((BigInt(dilution.numerator) * 100n).toString(), dilution.denominator)}%</b>
                  {" "}(exactly {dilution.numerator}/{dilution.denominator} of post-offering shares).</p>
              )}
            </>
          ) : (
            <StatePanel title="Proceeds and dilution unavailable" tone="warning">
              The source rejected the unresolved conversion terms (<code>{scenario.errorCode}</code>).
              Indicative inputs: {scenario.pricePointsMinor.map((price) => formatMinor(price, scenario.minorDigits, scenario.currency)).join(" and ")} per share.
              This scenario has no calculated offering result.
              {context && <>
                <p>{incompleteTermsScope.unavailable}. The supplied prices are assumptions, not offering proceeds.</p>
                <p>The preferred security produces fractional common shares. The offering-terms owner must resolve the conversion before analysis can continue.</p>
                <Link className="btn" href={ipoReviewHref(scenario.id, true)}>Review the unresolved conversion input</Link>
              </>}
            </StatePanel>
          )}

          <a href={`https://github.com/GenerativeFinance/gefi/blob/${scenario.source.revision}/${scenario.source.path}`}>Open the pinned receipt for this scenario</a>
          <p className="xs" style={{ overflowWrap: "anywhere" }}>Receipt SHA-256 <code>{scenario.source.sha256}</code></p>
        </section>
      ) : (
        <StatePanel title="Recorded scenario unavailable" tone="warning">
          Choose one of the recorded scenarios to review its own calculation and receipt.
        </StatePanel>
      )}
    </section>
  );
}
