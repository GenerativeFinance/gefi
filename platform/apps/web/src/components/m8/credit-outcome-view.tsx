// Recorded credit outcome checks on /evaluation/allowance-bridge (#1561). Server-rendered; a GET form picks the recorded check.
// Kept outside the "Versioned allowance bridge" region: these are separate invented loans, not allowance records.
import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import Link from "next/link";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { CREDIT_CHECKS, allowanceValues, readCreditOutcome, type CreditOutcomeView as View } from "@/lib/m8/credit-outcome-view";
import { MODEL_EVIDENCE_REGISTER } from "@/lib/site/model-evidence";

const RESULT = "credit-outcome-result";
const ROUTE = "/evaluation/allowance-bridge";
const caption = { textAlign: "left", padding: "8px 10px" } as const;
const wrap = { whiteSpace: "normal" } as const;
const target = { minHeight: 44, display: "inline-flex", alignItems: "center" } as const;
type Exits = Extract<View, { check: "exits" }>;
type Recoveries = Extract<View, { check: "recoveries" }>;
type Rows = Extract<View, { check: "rows" }>;

/** What the committed register records for a study, in its own word. Null when it records nothing. */
function recordedStatus(slug: string, studyId: string) {
  return MODEL_EVIDENCE_REGISTER.models.find((model) => model.slug === slug)?.registeredStudies.find((study) => study.studyId === studyId)?.outcome?.recordedStatus ?? null;
}

function ExitsResult({ view }: { view: Exits }) {
  const { lead } = view;
  return (
    <>
      <p className="sm" style={{ maxWidth: "72ch" }} data-testid="credit-two-shares">
        Of {lead.loans} loans, {lead.defaults} defaulted, {lead.prepayments} were repaid early and {lead.active} were still active at the end of the period.
        The share that defaulted is <b>{lead.observedShare}</b>. A different question, &ldquo;what share would have defaulted if nobody could repay early?&rdquo;,
        gives <b>{lead.hypotheticalShare}</b>. The two are different measures and neither replaces the other.
      </p>
      <ul className="sm" style={{ paddingLeft: 18, maxWidth: "72ch" }}>
        <li><b>Observed default share: {lead.observedShare}.</b> {lead.defaults} of all {lead.loans} loans. This counts what happened.</li>
        <li><b>Hypothetical share with no early repayment: {lead.hypotheticalShare}.</b> {lead.defaults} of the {lead.atRisk.find((row) => row.defaults > 0)?.atRisk} loans still open when the defaults happened.
          It assumes that loans repaid early would have defaulted at the same rate as the others. Nothing here tests that assumption.</li>
      </ul>
      <div className="tw" tabIndex={0} role="region" aria-label="Loans still open at each date" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>Loans still open at each date, all {lead.loans} followed to the end</caption>
          <thead><tr><th scope="col">Date</th><th scope="col" className="r">Still open before</th><th scope="col" className="r">Defaulted</th><th scope="col" className="r">Repaid early</th><th scope="col" className="r">Active at the end</th></tr></thead>
          <tbody>{lead.atRisk.map((row) => (
            <tr key={row.date}><th scope="row">{row.date}</th><td className="r num">{row.atRisk}</td><td className="r num">{row.defaults}</td><td className="r num">{row.prepayments}</td><td className="r num">{row.active}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label="When the shares are shown and when they are not" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>When the shares are shown and when they are not</caption>
          <thead><tr><th scope="col">Recorded case</th><th scope="col" className="r">Loans</th><th scope="col" className="r">Outcome not known</th><th scope="col">Observed default share</th><th scope="col">Hypothetical share</th></tr></thead>
          <tbody>{view.rows.map((row) => (
            <tr key={row.id} data-testid={`credit-exit-${row.id}`}>
              <th scope="row" style={wrap}>{row.label}</th>
              <td className="r num">{row.loans}</td>
              {row.status === "refused" ? <td colSpan={3} style={wrap}>{row.reason}</td> : (
                <>
                  <td className="r num">{row.unknown}</td>
                  <td style={wrap}>{row.observedShare ?? `Not shown: ${row.unknown} of ${row.loans} outcomes are not known yet`}</td>
                  <td style={wrap}>{row.hypotheticalShare ?? "Not shown for the same reason"}</td>
                </>
              )}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

function RecoveriesResult({ view }: { view: Recoveries }) {
  const [first, second] = view.rows;
  return (
    <>
      <p className="sm" style={{ maxWidth: "72ch" }} data-testid="credit-recovery-summary">
        One defaulted loan of {first.exposure}. Cash is valued back to the default date at {first.discountRate} a year, simple interest on actual days over 365.
        {first.loss && second.loss && <> The same recovery gives a loss of <b>{first.loss}</b> when it arrives on the default date and <b>{second.loss}</b> when it arrives a year later.</>}
      </p>
      <div className="tw" tabIndex={0} role="region" aria-label="Loss by recovery date" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>Loss by recovery date</caption>
          <thead><tr><th scope="col">Recorded case</th><th scope="col">Data date</th><th scope="col" className="r">Recovery less costs, valued at default</th><th scope="col">Loss</th><th scope="col">Loss as a share of the loan</th></tr></thead>
          <tbody>{view.rows.map((row) => (
            <tr key={row.id} data-testid={`credit-workout-${row.id}`}>
              <th scope="row" style={wrap}>{row.label}</th>
              <td>{row.dataDate}</td>
              {row.open ? <td colSpan={3} style={wrap}>{row.open}. No loss figure is shown.</td> : (
                <><td className="r num">{row.netRecovery}</td><td className="num"><b>{row.loss}</b></td><td className="num">{row.lossShare}</td></>
              )}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label="Cash dates in each recovery case" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>Cash dates in each case</caption>
          <thead><tr><th scope="col">Case and cash line</th><th scope="col">Cash date</th><th scope="col">Published</th><th scope="col" className="r">Amount</th><th scope="col">Value at default</th></tr></thead>
          <tbody>{view.rows.flatMap((row) => row.cash.map((line) => (
            <tr key={`${row.id}-${line.id}`}>
              <th scope="row" style={wrap}>{row.label}: {line.kind.toLowerCase()}</th>
              <td>{line.cashOn}</td><td>{line.publishedOn}</td><td className="r num">{line.amount}</td>
              <td style={wrap}>{line.valueAtDefault ?? `Not counted: published after the data date ${row.dataDate}`}</td>
            </tr>
          )))}</tbody>
        </table>
      </div>
    </>
  );
}

function RowsResult({ view }: { view: Rows }) {
  return (
    <>
      <p className="sm" style={{ maxWidth: "72ch" }} data-testid="credit-rows-summary">
        {view.received} rows were received. <b>{view.usable}</b> may be counted and <b>{view.withheld}</b> are withheld, each with a reason. Withheld rows stay in the total.
        Loans that started before {view.cutoff} belong to the fitting set and later ones to the test set. An outcome counts only when the {view.horizonMonths}-month period has finished
        and the outcome was published in time. The data date is {view.dataDate}.
        {view.bothSetsHaveRows ? " Both sets keep at least one usable row." : " One set has no usable row, so no comparison could follow."}
      </p>
      <div className="tw" tabIndex={0} role="region" aria-label="Rows received, usable and withheld by month" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>Rows by set and starting month</caption>
          <thead><tr><th scope="col">Set and month</th><th scope="col" className="r">Received</th><th scope="col" className="r">Usable</th><th scope="col" className="r">Withheld</th><th scope="col">Why withheld</th></tr></thead>
          <tbody>
            {view.months.map((row) => (
              <tr key={row.key}><th scope="row">{row.set}, {row.month}</th><td className="r num">{row.received}</td><td className="r num">{row.usable}</td><td className="r num">{row.withheld}</td>
                <td style={wrap}>{row.reasons.length ? row.reasons.join("; ") : "Nothing withheld"}</td></tr>
            ))}
            <tr><th scope="row"><b>All rows</b></th><td className="r num"><b>{view.received}</b></td><td className="r num"><b>{view.usable}</b></td><td className="r num"><b>{view.withheld}</b></td><td style={wrap}>Every received row is kept in the total</td></tr>
          </tbody>
        </table>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label="Decision for each received row" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>Decision for each received row</caption>
          <thead><tr><th scope="col">Row</th><th scope="col">Borrower group</th><th scope="col">Set and month</th><th scope="col">Decision</th><th scope="col">Outcome</th></tr></thead>
          <tbody>{view.records.map((row) => (
            <tr key={row.key}><th scope="row">{row.position}. {row.facility}</th><td>{row.borrowerGroup}</td><td>{row.set}, {row.month}</td><td style={wrap}>{row.decision}</td><td>{row.outcome}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

export function CreditOutcomeView({ params }: { params: Record<string, string | string[] | undefined> }) {
  const selection = params.outcome;
  const read = readCreditOutcome(selection);
  const view = read.kind === "ready" ? read.value : null;
  const calibration = recordedStatus("credit-oracle", "gfm06-credit-calibration");
  const competing = recordedStatus("mortgage-default-prepay", "gfm08-mortgage-competing-risk");
  return (
    <section className="card col" aria-labelledby="credit-outcome-checks" data-testid="credit-outcome-checks" id="credit-outcomes" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="credit-outcome-checks">Credit outcome checks on invented loans</h2>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          These checks are separate from the allowance records above. They use invented loans and show the recorded output of reference code.
          They are not a registered model, and nobody has reviewed them.
        </p>
      </div>
      <Form action={ROUTE} scroll={false} className="row" style={{ alignItems: "flex-end" }}>
        {allowanceValues(params).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="col sm b" style={{ gap: 4, minWidth: 0, maxWidth: "100%" }}>
          Recorded credit check
          <select className="btn" name="outcome" defaultValue={view?.check ?? ""} required style={{ minHeight: 44, maxWidth: "100%" }}>
            {!view && <option value="" disabled>Choose a recorded check</option>}
            {CREDIT_CHECKS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button className="btn p" style={{ minHeight: 44 }}>Show this check</button>
        <FieldsFollowPage values={{ outcome: view?.check ?? "" }} />
      </Form>
      {selection !== undefined && <FocusOnMount key={`focus-${view?.check ?? "unavailable"}`} id={RESULT} />}
      {read.kind === "unavailable" || !view ? (
        <section className="st err" aria-labelledby={RESULT}>
          <h3 className="sm b" id={RESULT} tabIndex={-1}>Credit check unavailable</h3>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No figures are shown. Choose a recorded check above.</p>
        </section>
      ) : (
        <>
          <h3 className="b" id={RESULT} tabIndex={-1}>{view.label}</h3>
          {view.check === "exits" ? <ExitsResult view={view} /> : view.check === "recoveries" ? <RecoveriesResult view={view} /> : <RowsResult view={view} />}
          <details className="sm any">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Credit check source and digests</summary>
            <dl className="kvs">
              {view.producers.map((producer, index) => (
                <div key={producer.path} style={{ display: "contents" }}>
                  <dt>{index < 2 ? "Reference code" : "Code it imports"}</dt>
                  <dd><a href={`https://github.com/GenerativeFinance/gefi/blob/${producer.sourceRevision}/platform/${producer.path}`}>{producer.path}</a> · <code>{producer.sha256}</code></dd>
                </div>
              ))}
              <dt>Case plan</dt><dd>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
              {(view.check === "rows" ? [{ id: "rows", label: "Nine received rows", inputSha256: view.inputSha256, outcomeSha256: view.outcomeSha256 }] : view.rows).map((row) => (
                <div key={row.id} style={{ display: "contents" }}>
                  <dt>{row.label}</dt><dd>input <code>{row.inputSha256}</code> · outcome <code>{row.outcomeSha256}</code></dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
      <div className="col sm" style={{ gap: 6, maxWidth: "72ch" }} data-testid="credit-outcome-limits">
        <h3 className="b">What is not here</h3>
        <p>
          Scoring predicted defaults against observed defaults, group by group, is not on this page. The code for it has not been merged.
          The register records the retained GF-M06 calibration study as <b>{calibration ?? "not recorded"}</b> and the GF-M08 competing-outcome study as <b>{competing ?? "not recorded"}</b>.
        </p>
        <p className="row" style={{ gap: 12 }}>
          <Link href="/resources/methods/credit-oracle" style={target}>Read how the GF-M06 study was judged</Link>
          <Link href="/models/credit-oracle" style={target}>Open the Credit Oracle register record</Link>
          <Link href="/models/mortgage-default-prepay" style={target}>Open the mortgage model register record</Link>
        </p>
        <p>
          <Link href="/evaluation/evidence" style={target}>The evidence page</Link> shows defaults, early repayments and loans no longer followed for synthetic GF-M08 mortgages, month by month, as running totals.
          That is a different measure from the fixed-period shares on this page, and the two sets of loans are unrelated.
        </p>
        <p className="mu" data-testid="credit-outcome-unavailable-actions">
          You cannot change the period or the definition of default, add your own loans, or run these checks again here. This page has no service that runs this code.
          Nothing here supports a lending decision, a regulatory filing or a model approval.
        </p>
      </div>
    </section>
  );
}
