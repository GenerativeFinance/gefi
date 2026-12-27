// Recorded three-statement reference on /models/builder (#1542). Server-rendered; a GET form picks the recorded case.
import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { STATEMENT_CASES, journeyValues, periodName, readThreeStatement, statementMoney, type StatementResult } from "@/lib/m8/three-statement";

const RESULT = "three-statement-result";
const TONE = { Passes: "ok", Fails: "bad", "Not reached": "" } as const;
type Period = StatementResult["periods"][number];
type Line = readonly [label: string, read: (period: Period) => string, strong?: boolean];

const CASH: Line[] = [
  ["Opening cash", (p) => p.cashFlow.openingCashMinor],
  ["From operations", (p) => p.cashFlow.operationsMinor],
  ["Spent on equipment", (p) => p.cashFlow.investingMinor],
  ["Borrowing, less repayments", (p) => p.cashFlow.financingMinor],
  ["Closing cash", (p) => p.cashFlow.closingCashMinor, true],
];
const INCOME: Line[] = [
  ["Revenue", (p) => p.income.revenueMinor],
  ["Cost of sales", (p) => p.income.costOfSalesMinor],
  ["Operating expenses", (p) => p.income.operatingExpenseMinor],
  ["Depreciation", (p) => p.income.depreciationMinor],
  ["Operating profit", (p) => p.income.operatingProfitMinor, true],
  ["Interest", (p) => p.income.interestMinor],
  ["Tax", (p) => p.income.taxMinor],
  ["Net income", (p) => p.income.netIncomeMinor, true],
];
const FLOW: Line[] = [
  ["Net income", (p) => p.cashFlow.netIncomeMinor],
  ["Depreciation added back", (p) => p.cashFlow.depreciationMinor],
  ["Change in working capital", (p) => p.cashFlow.workingCapitalMinor],
  ["Cash from operations", (p) => p.cashFlow.operationsMinor, true],
  ["Cash spent on equipment", (p) => p.cashFlow.investingMinor, true],
  ["Term debt repaid", (p) => p.cashFlow.debtRepaymentMinor],
  ["Credit line drawn or repaid", (p) => p.cashFlow.revolverMinor],
  ["Cash from financing", (p) => p.cashFlow.financingMinor, true],
];
const BALANCE: Line[] = [
  ["Cash", (p) => p.balanceSheet.cashMinor],
  ["Owed by customers", (p) => p.balanceSheet.receivablesMinor],
  ["Inventory", (p) => p.balanceSheet.inventoryMinor],
  ["Equipment", (p) => p.balanceSheet.ppeMinor],
  ["Total assets", (p) => p.balanceSheet.totalAssetsMinor, true],
  ["Owed to suppliers", (p) => p.balanceSheet.payablesMinor],
  ["Term debt", (p) => p.balanceSheet.termMinor],
  ["Credit line", (p) => p.balanceSheet.revolverMinor],
  ["Paid-in capital", (p) => p.balanceSheet.paidInMinor],
  ["Retained earnings", (p) => p.balanceSheet.retainedMinor],
  ["Total liabilities and equity", (p) => p.balanceSheet.totalLiabilitiesAndEquityMinor, true],
];

function PeriodTable({ caption, lines, periods }: { caption: string; lines: Line[]; periods: Period[] }) {
  return (
    <div className="tw" tabIndex={0} role="region" aria-label={caption} style={{ minWidth: 0 }}>
      <table className="tbl fit">
        <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>{caption}</caption>
        <thead><tr><th scope="col">Line</th>{periods.map((period) => <th scope="col" className="r" key={period.id}>{periodName(period.id)}</th>)}</tr></thead>
        <tbody>{lines.map(([label, read, strong]) => (
          <tr key={label}>
            <th scope="row" style={{ whiteSpace: "normal" }}>{strong ? <b>{label}</b> : label}</th>
            {periods.map((period) => <td className="r num" key={period.id}>{strong ? <b>{statementMoney(read(period))}</b> : statementMoney(read(period))}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function ThreeStatementView({ params }: { params: Record<string, string | string[] | undefined> }) {
  const selection = params.statements;
  const read = readThreeStatement(selection);
  const view = read.kind === "ready" ? read.value : null;
  const requested = selection !== undefined;
  return (
    <section className="card col" aria-labelledby="three-statement-reference" data-testid="three-statement-reference" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="three-statement-reference">Three-statement reference: does the cash add up?</h2>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          This is a separate synthetic reference. It is not MDL-0007, the run selected above or your company.
          It shows the recorded output of the reference code. It is not a registered model, and nobody has approved it.
        </p>
      </div>
      <Form action="/models/builder" scroll={false} className="row" style={{ alignItems: "flex-end" }}>
        {journeyValues(params).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="col sm b" style={{ gap: 4 }}>
          Recorded three-statement case
          <select className="btn" name="statements" defaultValue={view?.id ?? ""} required style={{ minHeight: 44 }}>
            {!view && <option value="" disabled>Choose a recorded case</option>}
            {STATEMENT_CASES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button className="btn p" style={{ minHeight: 44 }}>Show this case</button>
        <FieldsFollowPage values={{ statements: view?.id ?? "" }} />
      </Form>
      {requested && <FocusOnMount key={`focus-${view?.id ?? "unavailable"}`} id={RESULT} />}
      {read.kind === "unavailable" || !view ? (
        <section className="st err" aria-labelledby={RESULT}>
          <h3 className="sm b" id={RESULT} tabIndex={-1}>Three-statement case unavailable</h3>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No figures are shown. Choose a recorded case above.</p>
        </section>
      ) : (
        <>
          <div className="col" style={{ gap: 6 }}>
            <h3 className="b" id={RESULT} tabIndex={-1}>{view.label}. {view.heading}</h3>
            {view.status === "refused" && <p className="sm" data-testid="three-statement-refusal">{view.reason}</p>}
            {view.changes.length > 0 && (
              <p className="sm mu">Changed from the worked case: {view.changes.map((item) => `${item.name} ${item.value}`).join("; ")}.</p>
            )}
          </div>
          <div className="tw" tabIndex={0} role="region" aria-label="Three-statement checks" style={{ minWidth: 0 }}>
            <table className="tbl fit">
              <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>Checks</caption>
              <thead><tr><th scope="col">Check</th><th scope="col">Result</th><th scope="col">Detail</th></tr></thead>
              <tbody>{view.checks.map((check) => (
                <tr key={check.name}>
                  <th scope="row" style={{ whiteSpace: "normal" }}>{check.name}</th>
                  <td><span className={`chip ${TONE[check.state]}`}>{check.state}</span></td>
                  <td>{check.detail}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {view.status === "computed" && (
            <>
              <PeriodTable caption="How cash moves from opening to closing" lines={CASH} periods={view.result.periods} />
              <div className="tw" tabIndex={0} role="region" aria-label="Money raised and money used" style={{ minWidth: 0 }}>
                <table className="tbl fit">
                  <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>Money raised and money used, before Year 1</caption>
                  <thead><tr><th scope="col">Item</th><th scope="col" className="r">Raised</th><th scope="col" className="r">Used</th></tr></thead>
                  <tbody>
                    {([["New debt", view.sources.newDebtMinor], ["New equity", view.sources.newEquityMinor], ["Existing cash", view.sources.cashUsedMinor]] as const).map(([label, value]) => (
                      <tr key={label}><th scope="row">{label}</th><td className="r num">{statementMoney(value)}</td><td className="r">–</td></tr>
                    ))}
                    {([["Repay old debt", view.uses.repayDebtMinor], ["Buy equipment", view.uses.assetPurchaseMinor], ["Transaction fees", view.uses.feesMinor]] as const).map(([label, value]) => (
                      <tr key={label}><th scope="row">{label}</th><td className="r">–</td><td className="r num">{statementMoney(value)}</td></tr>
                    ))}
                    <tr><th scope="row"><b>Total</b></th>
                      <td className="r num"><b>{statementMoney(view.result.sourcesAndUsesMinor)}</b></td><td className="r num"><b>{statementMoney(view.result.sourcesAndUsesMinor)}</b></td></tr>
                  </tbody>
                </table>
              </div>
              <details className="sm">
                <summary style={{ minHeight: 44, paddingBlock: 12 }}>The three statements</summary>
                <div className="col" style={{ gap: 14 }}>
                  <PeriodTable caption="Income statement" lines={INCOME} periods={view.result.periods} />
                  <PeriodTable caption="Cash flow statement" lines={FLOW} periods={view.result.periods} />
                  <PeriodTable caption="Balance sheet at year end" lines={BALANCE} periods={view.result.periods} />
                </div>
              </details>
              <div className="col sm" style={{ gap: 4 }}>
                <h4 className="b">What this reference assumes</h4>
                <ul style={{ paddingLeft: 18 }}>{view.result.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            </>
          )}
          <details className="sm any">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Three-statement source and digests</summary>
            <dl className="kvs">
              <dt>Reference code</dt><dd><a href={`https://github.com/GenerativeFinance/gefi/blob/${view.producer.sourceRevision}/platform/${view.producer.path}`}>{view.producer.version}</a> · <code>{view.producer.sha256}</code></dd>
              <dt>Case plan</dt><dd>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
              <dt>Input digest</dt><dd><code>{view.inputSha256}</code></dd>
              <dt>Outcome digest</dt><dd><code>{view.outcomeSha256}</code></dd>
            </dl>
          </details>
        </>
      )}
      <p className="sm mu" style={{ maxWidth: "72ch" }} data-testid="three-statement-unavailable-actions">
        You cannot edit these inputs, run your own figures, save a version or ask for a review here. This page has no service that stores definitions or runs this code.
      </p>
    </section>
  );
}
