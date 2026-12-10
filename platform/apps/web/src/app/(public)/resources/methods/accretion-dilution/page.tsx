import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

const researchUrl =
  "https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/accretion-dilution-research.md";

export const metadata: Metadata = publicPageMetadata(
  "/resources/methods/accretion-dilution",
  {
    title: "Accretion / Dilution — GF-M22 research method",
    description:
      "How acquisition consideration, interest, purchase accounting, synergies and closing dates change EPS. Worked GF-M22 example and research limitations.",
  },
);

/**
 * Research education only. GF-M22 has synthetic numerical reference evidence,
 * but the public catalogue does not authorize users to run the producer.
 * This page deliberately has no executable input form or implied forecast.
 */
export default function AccretionDilutionResearchPage() {
  return (
    <article className="sec" style={{ paddingTop: "48px" }} aria-labelledby="method-title">
      <div className="wrap split" style={{ gap: "48px" }}>
        <div className="a read">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/resources">Resources</Link>
            <span className="mu"> / </span>
            <Link href="/explore/models/accretion-dilution">Accretion / Dilution</Link>
          </nav>

          <h1 id="method-title" className="h2" style={{ marginTop: "14px" }}>
            How a merger changes earnings per share
          </h1>
          <p className="sm mu" style={{ marginTop: "10px" }}>
            Research method · GF-M22 · 7 December 2026
          </p>
          <p className="lead" style={{ marginTop: "24px" }}>
            EPS accretion asks whether the acquirer earns more per share after a deal,
            accounting for acquired profit, the financing used, new shares, tax,
            integration costs and purchase accounting. It does not answer whether
            shareholders receive more economic value.
          </p>

          <div className="prov inf" style={{ marginTop: "22px" }}>
            <SiteIcon name="info" size={16} />
            <span>
              <b>Research specification; not runnable here.</b> GeFi has synthetic
              numerical reference tests for GF-M22, but no public user-run model
              or demonstrated real-world forecast accuracy. All figures below are
              fictional and illustrative.
            </span>
          </div>

          <h2 id="equation" className="h3" style={{ marginTop: "36px" }}>
            1. The EPS comparison
          </h2>
          <p style={{ marginTop: "10px" }}>
            Compare earnings attributable to ordinary shareholders with
            the corresponding weighted-average ordinary shares, using the
            same period and accounting policy in both cases.
          </p>
          <div className="card" style={{ marginTop: "16px", padding: "18px" }}>
            <p className="mono sm">Standalone EPS = buyer net income / buyer weighted shares</p>
            <p className="mono sm" style={{ marginTop: "8px" }}>
              Pro forma EPS = combined attributable net income / pro forma weighted shares
            </p>
            <p className="mono sm" style={{ marginTop: "8px" }}>
              Accretion (%) = (pro forma EPS / standalone EPS − 1) × 100
            </p>
          </div>
          <p style={{ marginTop: "10px" }}>
            The relative percentage is meaningful only when standalone EPS
            is positive. If it is zero or negative, report both EPS figures
            and the absolute change instead. Basic and diluted EPS require
            separate share-denominator policies; the applicable rules differ
            for instruments that are anti-dilutive.
          </p>

          <h2 id="example" className="h3" style={{ marginTop: "36px" }}>
            2. A fictional $240m acquisition
          </h2>
          <p style={{ marginTop: "10px" }}>
            Suppose the buyer earns $100m on 50m shares ($2.00 EPS) and buys
            a company earning $12m. It pays $120m in stock at $40 per
            buyer share, $60m with existing cash and $60m with debt.
            This issues 3m shares. Assume annual pre-tax synergies of $12m,
            incremental amortization of $8m, integration expenses of $4m,
            6% debt interest, 2% foregone cash yield, and a simplified 25%
            incremental tax rate.
          </p>
          <div className="card" style={{ marginTop: "16px", padding: "18px" }}>
            <p className="mono sm">
              Pro forma income = 100 + 12 + (12 − 8 − 4 − 3.6 − 1.2) × 0.75 = $108.4m
            </p>
            <p className="mono sm" style={{ marginTop: "8px" }}>
              Pro forma EPS = $108.4m / 53m shares = $2.04528
            </p>
            <p className="mono sm" style={{ marginTop: "8px" }}>
              Year-one accretion = +2.264%
            </p>
          </div>

          <h2 id="break-even" className="h3" style={{ marginTop: "36px" }}>
            3. The conditional break-even synergy
          </h2>
          <p style={{ marginTop: "10px" }}>
            Hold financing, shares and acquisition accounting fixed and solve
            for the synergy that makes pro forma EPS equal the buyer’s
            $2.00 standalone EPS. This case requires $8.8m of annual
            <b> pre-tax </b>
            synergy, or $6.6m after incremental tax. The zero-synergy
            version is dilutive by approximately 6.23%.
          </p>
          <div
            className="tw"
            role="region"
            tabIndex={0}
            aria-label="Fictional earnings per share synergy sensitivity, scrolls sideways on small screens"
            style={{ marginTop: "16px" }}
          >
            <table className="tbl">
              <caption className="sm" style={{ textAlign: "left", marginBottom: "10px" }}>
                Same deal terms; changing pre-tax annual synergy only
              </caption>
              <thead>
                <tr>
                  <th scope="col">Synergy ($m)</th>
                  <th scope="col" className="r">Pro forma EPS</th>
                  <th scope="col" className="r">Accretion / (dilution)</th>
                </tr>
              </thead>
              <tbody>
                <tr><th scope="row">0.0</th><td className="r num">$1.87547</td><td className="r num">−6.226%</td></tr>
                <tr><th scope="row">6.0</th><td className="r num">$1.96038</td><td className="r num">−1.981%</td></tr>
                <tr><th scope="row">8.8</th><td className="r num">$2.00000</td><td className="r num">0.000%</td></tr>
                <tr><th scope="row">12.0</th><td className="r num">$2.04528</td><td className="r num">+2.264%</td></tr>
                <tr><th scope="row">18.0</th><td className="r num">$2.13019</td><td className="r num">+6.509%</td></tr>
              </tbody>
            </table>
          </div>
          <p style={{ marginTop: "10px" }}>
            Break-even synergies <b>change</b> when consideration, borrowing
            rates, new share issuance, tax or closing date changes. In this
            case, an all-stock structure at the same issuance price would
            require $12m of pre-tax synergy to break even—not $8.8m.
          </p>

          <h2 id="timing" className="h3" style={{ marginTop: "36px" }}>
            4. Close timing and financial feasibility
          </h2>
          <p style={{ marginTop: "10px" }}>
            The acquisition date determines when target earnings, issued shares
            and most operating adjustments enter the result. In a simplified
            half-year close scenario, with the full $4m integration charge
            booked on closing, the same transaction becomes approximately
            0.29% dilutive for that year despite full-year accretion.
            Actual models must use dated earnings, weighted shares and
            explicit financing calendars rather than an unqualified 50% rule.
          </p>
          <p style={{ marginTop: "10px" }}>
            A cell that breaches available cash, financing or a debt covenant
            must be labelled <b>blocked</b>, not plotted as zero. Even a fully
            funded accretive result does not establish a positive transaction NPV.
          </p>

          <h2 id="evidence" className="h3" style={{ marginTop: "36px" }}>
            5. What the evidence does and does not show
          </h2>
          <p style={{ marginTop: "10px" }}>
            The repository documents exact-rational single-period and
            multi-period EPS functions, a bounded sensitivity engine and
            dated-share reference work. A frozen synthetic GF-M22 reference
            experiment is reported passed (8 cases, 33 reference checks).
            Those checks establish specified arithmetic behavior on the
            declared test population, not real-world synergy realization,
            approved accounting treatment, execution access or a validated
            investment forecast.
          </p>
          <p style={{ marginTop: "10px" }}>
            The full research specification details the earnings, share,
            funding and purchase-accounting bridges; IFRS and US GAAP
            differences; scenario design; data provenance; numerical tests
            and the remaining integration gates.
          </p>
          <p style={{ marginTop: "18px" }}>
            <a href={researchUrl}>Read the complete GF-M22 research, formulas and references</a>
          </p>
          <p className="sm mu" style={{ marginTop: "14px" }}>
            Primary references:{" "}
            <a href="https://www.ifrs.org/issued-standards/list-of-standards/ias-33-earnings-per-share.html">
              IAS 33
            </a>,{" "}
            <a href="https://www.ifrs.org/issued-standards/list-of-standards/ifrs-3-business-combinations.html">
              IFRS 3
            </a>,{" "}
            <a href="https://www.sec.gov/resources-small-businesses/small-business-compliance-guides/financial-disclosures-about-acquired-disposed-businesses">
              SEC Regulation S-X Article 11 guidance
            </a>, and{" "}
            <a href="https://www.sec.gov/rules-regulations/staff-guidance/corporation-finance-interpretations/non-gaap-financial-measures">
              SEC non-GAAP financial measure guidance
            </a>.
          </p>
        </div>
        <aside className="b" style={{ flexBasis: "280px", maxWidth: "320px" }}>
          <div className="card" style={{ padding: "18px" }}>
            <p className="b sm">In this method</p>
            <ol
              className="sm"
              style={{ marginTop: "8px", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "8px" }}
            >
              <li><a href="#equation">EPS comparison</a></li>
              <li><a href="#example">Worked example</a></li>
              <li><a href="#break-even">Break-even synergies</a></li>
              <li><a href="#timing">Close timing and funding</a></li>
              <li><a href="#evidence">Evidence and limits</a></li>
            </ol>
          </div>
          <div className="card" style={{ padding: "18px", marginTop: "16px" }}>
            <p className="b sm">Related model</p>
            <Link href="/explore/models/accretion-dilution" className="sm" style={{ display: "block", marginTop: "8px" }}>
              Accretion / Dilution · GF-M22
            </Link>
            <p className="xs mu" style={{ marginTop: "8px" }}>Research specification · not runnable</p>
          </div>
        </aside>
      </div>
    </article>
  );
}
