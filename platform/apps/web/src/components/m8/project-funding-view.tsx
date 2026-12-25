// Recorded project funding reference on /evaluation/project-finance-reference (#1560). Server-rendered; every recorded
// case is shown, so the page's own configuration form and its address stay unchanged. This file only formats records.
import { fundingDay, fundingMoney, readProjectFunding, type ProjectFunding } from "@/lib/m8/project-funding";

const SOURCE = "https://github.com/GenerativeFinance/gefi/blob";
const CAPTION = { textAlign: "left", padding: "8px 10px" } as const;
const WRAP = { whiteSpace: "normal" } as const;
type Draw = ProjectFunding["draws"][number];
type Gap = ProjectFunding["gaps"][number];
type Shortfall = { date: string; amountMinor: string } | null;

const shortfall = (value: Shortfall) => (value ? `${fundingMoney(value.amountMinor)} on ${fundingDay(value.date)}` : "None");
/** The last day of a month slice, from its exclusive end: "2027-05-01" → "30 Apr 2027". */
function lastDay(endExclusive: string) {
  const day = new Date(`${endExclusive}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return fundingDay(day.toISOString().slice(0, 10));
}

function LoanTerms({ row }: { row: Extract<Draw, { status: "computed" }> }) {
  const { loan } = row;
  const pledge = loan.collateral;
  return (
    <div className="col" style={{ gap: 4 }}>
      <h4 className="b">{row.label}</h4>
      <dl className="kvs">
        <dt>Loan and terms record</dt><dd><code>{loan.facilityId}</code> · <code>{loan.termsEvidenceId}</code></dd>
        <dt>Limit and amount owed</dt><dd>{fundingMoney(loan.commitmentMinor)} limit · {fundingMoney(loan.outstandingPrincipalMinor)} owed · {fundingMoney(loan.cumulativeDrawsMinor)} drawn over the loan&apos;s life</dd>
        <dt>Drawing again after repayment</dt><dd>{loan.drawPolicy === "redrawable" ? "Allowed" : "Not allowed"}</dd>
        <dt>Draw period</dt><dd>From {fundingDay(loan.effectiveDate)}; settlement must be before {fundingDay(loan.maturityDate)}</dd>
        <dt>Dates tested</dt><dd>Position on {fundingDay(row.asOfDate)}; settlement asked for {fundingDay(row.settlementDate)}</dd>
        <dt>Conditions record</dt><dd>{loan.conditionsEvidenceId ? <code>{loan.conditionsEvidenceId}</code> : "None supplied"}</dd>
        <dt>Collateral</dt>
        <dd>{pledge ? (
          <>Pool <code>{pledge.poolId}</code> · certificate <code>{pledge.certificateEvidenceId}</code>, valid before {fundingDay(pledge.expiresExclusive)} · {fundingMoney(pledge.eligibleCollateralMinor)} eligible
            × {pledge.advanceRatePpm / 10_000}% − {fundingMoney(pledge.reserveMinor)} reserve = {fundingMoney(pledge.netBorrowingBaseMinor)} borrowing base</>
        ) : "No collateral on this loan"}</dd>
        <dt>Draw fee</dt><dd>{fundingMoney(loan.fixedDrawFeeMinor)}, charged only if the draw settles</dd>
        <dt>Cash after the fee if the draw settled</dt>
        <dd>{loan.netCashIfRequestSettlesMinor === null ? "Not shown: the amount asked for cannot be drawn in full" : fundingMoney(loan.netCashIfRequestSettlesMinor)}</dd>
      </dl>
    </div>
  );
}

function GapCase({ gap }: { gap: Gap }) {
  const heading = `project-funding-${gap.id}`;
  return (
    <section className="col" aria-labelledby={heading} data-testid={heading} style={{ gap: 8, minWidth: 0 }}>
      <h4 className="b" id={heading}>{gap.label}</h4>
      <p className="sm" style={{ maxWidth: "72ch" }}>
        Cash needed on time, before any borrowing cost: <b data-testid={`${heading}-requirement`}>{fundingMoney(gap.requirementMinor)}</b>. {gap.note}
      </p>
      <dl className="kvs sm">
        <dt>First shortfall</dt><dd>{shortfall(gap.first)}</dd>
        <dt>Largest shortfall</dt><dd>{shortfall(gap.largest)}</dd>
        <dt>Opening cash and reserve</dt><dd>{fundingMoney(gap.openingMinor)} opening · {fundingMoney(gap.reserveMinor)} reserve</dd>
      </dl>
      {gap.notCounted.map((item) => (
        <p className="sm" key={item.id} data-testid={`${heading}-not-counted`}>
          A {item.state} {item.instrument === "credit" ? "loan receipt" : "receipt"} of {fundingMoney(item.amountMinor)} on {fundingDay(item.date)} counts as {fundingMoney("0")} of cash. Every figure in this case is the same as without it.
        </p>
      ))}
      <div className="tw" tabIndex={0} role="region" aria-label={`${gap.label}: balance at each month end`} style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={CAPTION}>Balance at each month end</caption>
          <thead><tr><th scope="col">Month end</th><th scope="col" className="r">Cash balance</th><th scope="col" className="r">Shortfall still open</th></tr></thead>
          <tbody>{gap.monthEnds.map((row) => (
            <tr key={row.endExclusive}><th scope="row">{lastDay(row.endExclusive)}</th><td className="r num">{fundingMoney(row.balanceMinor)}</td><td className="r num">{fundingMoney(row.shortfallMinor)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label={`${gap.label}: test cash`} style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={CAPTION}>Test cash added before the first payment. The cash is hypothetical.</caption>
          <thead><tr><th scope="col">Test cash</th><th scope="col">Added on</th><th scope="col">First shortfall left</th><th scope="col">Largest shortfall left</th></tr></thead>
          <tbody>{gap.tests.map((row) => (
            <tr key={row.id}><th scope="row" className="num">{fundingMoney(row.amountMinor)}</th><td>{fundingDay(row.date)}</td><td>{shortfall(row.first)}</td><td>{shortfall(row.largest)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

export function ProjectFundingView() {
  const read = readProjectFunding();
  return (
    <section className="card col" id="project-funding" aria-labelledby="project-funding-heading" data-testid="project-funding-reference" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="project-funding-heading" tabIndex={-1}>Project funding reference: is any debt unpaid, and what can each loan lend?</h2>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          This is a separate synthetic reference. It is not the retained GF-M42 receipt above, not a registered run and not a lender&apos;s decision.
          Every loan, date and amount here is invented. It shows the recorded output of the reference code, and nobody has approved it.
        </p>
      </div>
      {read.kind === "unavailable" ? (
        <section className="st err" aria-labelledby="project-funding-unavailable">
          <h3 className="sm b" id="project-funding-unavailable">Project funding reference unavailable</h3>
          <p className="sm mu">{read.message} No figures are shown.</p>
        </section>
      ) : <Recorded view={read.value} />}
      <div className="col sm" style={{ gap: 4, maxWidth: "72ch" }} data-testid="project-funding-not-calculated">
        <h3 className="b">Not calculated or available here</h3>
        <ul style={{ paddingLeft: 18 }}>
          <li>The smallest draw after fees, interest, settlement delay, draw limits and covenant checks. That calculation is not merged.</li>
          <li>A draft funding brief with a dated requirement, assumptions and open conditions, and any handoff to Funding. No such brief exists yet.</li>
          <li>Requesting a draw or paying a distribution. Borrowing and payouts are not part of the pilot.</li>
          <li>Your own figures, a saved requirement, an export or a review. This page has no service that stores project records or runs this code.</li>
        </ul>
        <p className="mu">A chosen lender workflow, a treasury connection, evidence lookup and stored settlement are still open, so this section does not complete the project funding work.</p>
      </div>
    </section>
  );
}

function Recorded({ view }: { view: ProjectFunding }) {
  const computed = view.draws.filter((row): row is Extract<Draw, { status: "computed" }> => row.status === "computed");
  return (
    <>
      <section className="col" aria-labelledby="project-funding-payment" style={{ gap: 8, minWidth: 0 }}>
        <h3 className="b" id="project-funding-payment" data-testid="project-funding-unpaid">First unpaid debt: {view.payment.facts[0].value}</h3>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          One invented loan with zero interest, one year, no opening cash and no reserve. Read the unpaid amount first: the ratio below it passes all the same.
        </p>
        <div className="tw" tabIndex={0} role="region" aria-label="Unpaid debt, payments, ratio and distribution" style={{ minWidth: 0 }}>
          <table className="tbl fit">
            <caption className="sm b" style={CAPTION}>{view.payment.label}</caption>
            <thead><tr><th scope="col">Fact</th><th scope="col">Recorded value</th><th scope="col">What it means</th></tr></thead>
            <tbody>{view.payment.facts.map((fact) => (
              <tr key={fact.id} data-testid={`project-funding-fact-${fact.id}`}>
                <th scope="row" style={WRAP}>{fact.name}</th><td style={WRAP}><b>{fact.value}</b></td><td style={WRAP}>{fact.detail}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="sm" style={{ maxWidth: "72ch" }} data-testid="project-funding-later-periods">
          <b>{view.stopped.label}.</b> The reference code stopped after the first year, with the same {fundingMoney(view.stopped.unpaidMinor)} unpaid on {fundingDay(view.stopped.serviceDate)}.
          The later year is not calculated, because the terms that apply once debt is unpaid (default terms) do not exist. Recorded status: <code>{view.stopped.status}</code>.
        </p>
        <div className="tw" tabIndex={0} role="region" aria-label="What extra opening cash changes" style={{ minWidth: 0 }}>
          <table className="tbl fit">
            <caption className="sm b" style={CAPTION}>
              The same loan with a required reserve of {fundingMoney(view.edgeReserveMinor)}. Paying the unpaid debt does not at once allow a distribution: the reserve is refilled first.
            </caption>
            <thead><tr>
              <th scope="col">Opening cash added</th><th scope="col" className="r">Debt left unpaid</th><th scope="col" className="r">Reserve held</th>
              <th scope="col" className="r">Reserve still short</th><th scope="col" className="r">Distribution</th><th scope="col">Cash held back</th>
            </tr></thead>
            <tbody>{view.edges.map((row) => (
              <tr key={row.id}>
                <th scope="row" style={WRAP}><span className="num">{fundingMoney(row.openingCashMinor)}</span><br /><span className="mu">{row.label}</span></th>
                <td className="r num">{fundingMoney(row.unpaidMinor)}</td><td className="r num">{fundingMoney(row.reserveHeldMinor)}</td>
                <td className="r num">{fundingMoney(row.reserveShortMinor)}</td><td className="r num">{fundingMoney(row.distributionMinor)}</td><td>{row.held ? "Yes" : "No"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      <section className="col" aria-labelledby="project-funding-loans" style={{ gap: 8, minWidth: 0 }}>
        <h3 className="b" id="project-funding-loans">What each loan can lend</h3>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          The unused limit is not the amount that can be drawn. Each row is a separate recorded case of one invented loan.
          Settled cash is {fundingMoney("0")} in every case: a modelled draw never adds cash.
        </p>
        <div className="tw" tabIndex={0} role="region" aria-label="What each loan can lend" style={{ minWidth: 0 }}>
          <table className="tbl fit">
            <caption className="sm b" style={CAPTION}>Unused limit, borrowing base and the amount that can be drawn</caption>
            <thead><tr>
              <th scope="col">Case</th><th scope="col" className="r">Unused limit</th><th scope="col" className="r">Borrowing base</th><th scope="col" className="r">Can be drawn</th>
              <th scope="col" className="r">Asked for</th><th scope="col" className="r">Short</th><th scope="col">What limits or blocks it</th><th scope="col" className="r">Settled cash</th>
            </tr></thead>
            <tbody>{view.draws.map((row) => row.status === "refused" ? (
              <tr key={row.id} data-testid={`project-funding-${row.id}`}>
                <th scope="row" style={WRAP}>{row.label}</th>
                <td colSpan={7} style={WRAP}>{row.reason} Record named: <code>{row.evidenceId}</code>.</td>
              </tr>
            ) : (
              <tr key={row.id} data-testid={`project-funding-${row.id}`}>
                <th scope="row" style={WRAP}>{row.label}</th>
                <td className="r num">{fundingMoney(row.loan.nominalUndrawnMinor)}</td>
                <td className="r num">{row.loan.collateral ? fundingMoney(row.loan.collateral.netBorrowingBaseMinor) : "No collateral"}</td>
                <td className="r num"><b>{fundingMoney(row.loan.drawablePrincipalMinor)}</b></td>
                <td className="r num">{fundingMoney(row.loan.requestedDrawMinor)}</td>
                <td className="r num">{fundingMoney(row.loan.requestedDrawShortfallMinor)}</td>
                <td style={WRAP}>{row.reasons.length ? <>{row.blocked && <span className="chip bad">Blocked</span>} {row.reasons.join(" ")}</> : "Nothing: the amount asked for can be drawn"}</td>
                <td className="r num">{fundingMoney(row.loan.settledCashMinor)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <details className="sm">
          <summary style={{ minHeight: 44, paddingBlock: 12 }}>Loan terms, dates, fee and evidence records for each case</summary>
          <div className="col" style={{ gap: 14 }}>
            <p className="mu">The record names are invented labels in the fixture. They do not point to stored documents.</p>
            {computed.map((row) => <LoanTerms key={row.id} row={row} />)}
          </div>
        </details>
      </section>

      <section className="col" aria-labelledby="project-funding-gaps" style={{ gap: 14, minWidth: 0 }}>
        <div className="col" style={{ gap: 6 }}>
          <h3 className="b" id="project-funding-gaps">How much cash closes a shortfall</h3>
          <p className="sm" style={{ maxWidth: "72ch" }}>
            These amounts are before any borrowing cost. Fees, interest, settlement delay and draw limits are not included here. The test cash is hypothetical: nothing was raised or paid.
            {view.gaps.every((gap) => gap.placeholderSources) && " The source digests inside these inputs are placeholders, not digests of real files."}
          </p>
        </div>
        {view.gaps.map((gap) => <GapCase key={gap.id} gap={gap} />)}
      </section>

      <details className="sm any">
        <summary style={{ minHeight: 44, paddingBlock: 12 }}>Project funding source and digests</summary>
        <dl className="kvs">
          {view.producers.map((producer) => (
            <div key={producer.path} style={{ display: "contents" }}>
              <dt>Reference code</dt>
              <dd><a href={`${SOURCE}/${producer.sourceRevision}/platform/${producer.path}`}>{producer.path.split("/").pop()}</a> · <code>{producer.sha256}</code></dd>
            </div>
          ))}
          <dt>Case plan</dt><dd>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
        </dl>
        <div className="tw" tabIndex={0} role="region" aria-label="Input and outcome digests" style={{ minWidth: 0 }}>
          <table className="tbl fit">
            <caption className="sm b" style={CAPTION}>Input and outcome digest of each recorded case</caption>
            <thead><tr><th scope="col">Case</th><th scope="col">Input digest</th><th scope="col">Outcome digest</th></tr></thead>
            <tbody>{view.digests.map((row) => (
              <tr key={row.id}><th scope="row" style={WRAP}>{row.label}<br /><code>{row.id}</code></th><td className="any" style={WRAP}><code>{row.inputSha256}</code></td><td className="any" style={WRAP}><code>{row.outcomeSha256}</code></td></tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </>
  );
}
