import Link from "next/link";

const recoveries = [
  { proceeds: 10, nonParticipating: 10, participating: 10, capped: 10 },
  { proceeds: 20, nonParticipating: 20, participating: 20, capped: 20 },
  { proceeds: 60, nonParticipating: 20, participating: 30, capped: 30 },
  { proceeds: 80, nonParticipating: 20, participating: 35, capped: 35 },
  { proceeds: 100, nonParticipating: 25, participating: 40, capped: 40 },
  { proceeds: 140, nonParticipating: 35, participating: 50, capped: 40 },
  { proceeds: 160, nonParticipating: 40, participating: 55, capped: 40 },
  { proceeds: 200, nonParticipating: 50, participating: 65, capped: 50 },
];

const repository = "https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine";

export function WaterfallResearch() {
  return (
    <section id="research" className="sec" aria-labelledby="waterfall-research-title">
      <div className="wrap" style={{ maxWidth: 900 }}>
        <div className="stack" style={{ gap: 32 }}>
          <div>
            <h2 id="waterfall-research-title" className="h2">How exit proceeds are distributed</h2>
            <p style={{ marginTop: 12 }}>
              Give the same company the same sale price and change the preferred stock terms. The amount common holders receive can change materially. GF-M35 models that allocation from net equity proceeds and a reviewed cap table. Read the result as a conditional payout for a specified transaction and set of terms.
            </p>
          </div>

          <section aria-labelledby="waterfall-inputs">
            <h3 id="waterfall-inputs" className="h3">Start with the closing statement and signed terms</h3>
            <p style={{ marginTop: 8 }}>
              Use the amount distributable to equity for the selected payment event. If starting from enterprise value, reconcile to the equity purchase price with the deal’s cash, debt-like items and purchase-price adjustments. Then reconcile to closing proceeds using the seller-borne expenses, escrows and holdbacks that apply. Deduct each adjustment once. Track contingent earn-outs, escrow releases and buyer stock in separate schedules with their own timing and allocation rules.
            </p>
            <p style={{ marginTop: 8 }}>
              Use the cap table immediately before the distribution, reconciled to the stock ledger and transaction schedule. Record each class’s original issue price or contractual preference basis, seniority and equal-ranking shortfall rule, as-converted shares, multiple, dividend treatment, participation cap and conversion rights. Confirm whether the transaction triggers a deemed-liquidation clause or a waiver. Use the charter and amendments for class rights and the signed deal documents for consideration, timing and treatment of securities. <a href="https://www.delcode.delaware.gov/title8/c001/sc05/index.html#151">Delaware Code § 151</a> and the <a href="https://nvca.org/model-legal-documents/">NVCA model charter</a> are US references.
            </p>
          </section>

          <section aria-labelledby="waterfall-method">
            <h3 id="waterfall-method" className="h3">Allocate by tier, then solve the conversion elections</h3>
            <ol style={{ paddingLeft: 24, marginTop: 10 }}>
              <li><strong>Pay retained preferences in seniority order.</strong> In the reference model the claim is invested capital times the preference multiple. If an equal-ranking tier is short, allocate what remains by each class’s fraction of that tier’s total preference claims. For example, with a $30M senior claim and $15M and $5M equal-ranking junior claims, $42M pays $30M, $9M and $3M respectively. Common receives zero.</li>
              <li><strong>Divide the residual by eligible shares.</strong> Common, converted preferred and participating preferred share the remainder using as-converted shares. For capped participating preferred, count the preference toward the modeled total cap. When a class reaches its cap, redistribute additional proceeds among the remaining eligible shares.</li>
              <li><strong>Recalculate each allowed conversion.</strong> A converting class relinquishes its preference and participation cap and enters the common pool. Its choice changes other classes’ proceeds and sometimes the share denominator, so comparing each preference with its fully diluted ownership times the exit can misstate a multi-class payout.</li>
              <li><strong>Reconcile before releasing results.</strong> The reference engine retains exact fractions through allocation and election, then apportions minor units using largest remainders, with a stable class ID tie-break. Report each class’s election, exact and rounded payout, and the conservation residual. A payment file also needs holder-level entitlement, rounding and transaction sign-off.</li>
            </ol>
            <p style={{ marginTop: 8 }}>
              GeFi’s bounded reference policy accepts up to ten classes and requires a positive-share common class. It compares each eligible class’s payout with its payout from switching alone, keeping preference on a tie. It blocks if no stable choice exists or stable choices yield different payouts. Collective votes, mandatory conversion triggers and negotiated reallocations need their own reviewed rules.
            </p>
          </section>

          <section aria-labelledby="waterfall-example">
            <h3 id="waterfall-example" className="h3">Worked example: a $20M investment for 25%</h3>
            <p style={{ marginTop: 8 }}>
              Assume one preferred class with a 1× preference and an optional conversion, one common class holding the remaining 75%, and no dividends or other claims. Each column applies a different preferred term to the same net proceeds. Amounts are in USD millions.
            </p>
            <div className="tw" tabIndex={0} role="region" aria-label="Worked payouts by exit and preference term" style={{ marginTop: 12 }}>
              <table className="tbl">
                <caption>Preferred / common payout by net equity proceeds</caption>
                <thead>
                  <tr>
                    <th scope="col" className="r">Net proceeds</th>
                    <th scope="col" className="r">Non-participating</th>
                    <th scope="col" className="r">Uncapped participating</th>
                    <th scope="col" className="r">Participating, 2× total cap</th>
                  </tr>
                </thead>
                <tbody>
                  {recoveries.map(({ proceeds, nonParticipating, participating, capped }) => (
                    <tr key={proceeds}>
                      <th scope="row" className="r num">{proceeds}</th>
                      <td className="r num">{nonParticipating} / {proceeds - nonParticipating}</td>
                      <td className="r num">{participating} / {proceeds - participating}</td>
                      <td className="r num">{capped} / {proceeds - capped}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul style={{ paddingLeft: 24, marginTop: 12 }}>
              <li><strong>$20M pays the full preference.</strong> Above $20M, common starts receiving cash in all three structures.</li>
              <li><strong>$80M is the non-participating conversion threshold.</strong> As-converted value equals the preference at $20M ÷ 25%. The preferred class converts above that value.</li>
              <li><strong>$100M fills the 2× cap.</strong> After the first $20M, the preferred class needs another $20M from 25% of the residual. Once it reaches $40M total, its payout stays flat until conversion is more valuable.</li>
              <li><strong>$160M is the capped conversion threshold.</strong> The 25% converted share equals the $40M cap there. Above $160M the class converts, and its common payout can exceed the cap. Uncapped participation retains a $15M advantage over conversion above $20M in this setup.</li>
            </ul>
          </section>

          <section aria-labelledby="waterfall-evaluation">
            <h3 id="waterfall-evaluation" className="h3">What the reference checks establish</h3>
            <p style={{ marginTop: 8 }}>
              Reference fixtures cover senior and equal-ranking tiers, cap exhaustion, conversion ties and minor-unit rounding. The scenario grid reruns the same allocation at each proceeds level. Breakpoint checks compare the brackets with independently specified thresholds, inspect payouts immediately before and after, and check whether the slopes between thresholds allocate each additional dollar. Missing terms, failed points and unresolved brackets should remain visible in a scenario comparison.
            </p>
            <p style={{ marginTop: 8 }}>
              Keep the reviewed terms, cap table date, proceeds bridge and rounding policy with every result. For a closing, compare class and holder totals with an independently prepared funds-flow schedule. Pay particular attention to out-of-the-money options, strike deductions, warrant or note conversion, unissued pool shares, management carve-outs and multiple payment dates. The class-level reference takes those decisions as reviewed inputs where representable. The public page is a research specification with a fictional worked example, and run access is unavailable.
            </p>
          </section>

          <section aria-labelledby="waterfall-valuation">
            <h3 id="waterfall-valuation" className="h3">How this fits into valuation and fund reporting</h3>
            <p style={{ marginTop: 8 }}>
              A transaction waterfall allocates a specified equity value. A fair-value analysis adds assumptions about possible exits, timing and risk. IPEV discusses probability-weighted scenarios, option pricing and hybrid approaches for allocating value across securities. Gornall and Strebulaev show why assigning every share the latest preferred price can misstate the value of classes with different rights.
            </p>
            <p style={{ marginTop: 8 }}>
              LP and GP distributions start one level later, once investments generate distributable proceeds at the fund. Contributions, preferred return, catch-up, carried interest and clawback follow the fund’s partnership agreement. ILPA’s whole-of-fund and deal-by-deal templates illustrate those distinct rules.
            </p>
          </section>

          <section aria-labelledby="waterfall-sources">
            <h3 id="waterfall-sources" className="h3">Sources and reproducibility</h3>
            <ul style={{ paddingLeft: 24, marginTop: 10 }}>
              <li>Charter rights and US drafting provisions. <a href="https://www.delcode.delaware.gov/title8/c001/sc05/index.html#151">Delaware Code, Title 8, § 151</a> and <a href="https://nvca.org/model-legal-documents/">NVCA model financing documents</a></li>
              <li>Equity value allocation and fair-value methods. <a href="https://www.privateequityvaluation.com/Valuation-Guidelines">IPEV Valuation Guidelines, December 2025</a> and <a href="https://www.nber.org/papers/w23895">Gornall and Strebulaev, Squaring Venture Capital Valuations with Reality, NBER Working Paper 23895</a></li>
              <li>Fund-level distribution structures. <a href="https://ilpa.org/industry-guidance/templates-standards-model-documents/model-limited-partnership-agreement/">ILPA Model Limited Partnership Agreements</a></li>
              <li>GeFi reference implementation and limitations. <a href={`${repository}/WATERFALL-HANDOFF.md`}>Allocation</a>, <a href={`${repository}/WATERFALL-GRID-HANDOFF.md`}>exit grid</a>, <a href={`${repository}/WATERFALL-CHECKS-HANDOFF.md`}>invariant checks</a> and <a href={`${repository}/tests/waterfall-fixtures.json`}>hand-reconciled fixtures</a></li>
            </ul>
            <p style={{ marginTop: 12 }}><Link href="/explore/models/cap-table-manager">Cap Table Manager research specification</Link></p>
          </section>
        </div>
      </div>
    </section>
  );
}
