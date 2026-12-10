const researchRoot = "https://github.com/GenerativeFinance/gefi/blob/main/platform";

export function WorkingCapitalResearch() {
  return (
    <>
      <div>
        <h2 className="h3">Forecast method</h2>
        <p style={{ marginTop: 8 }}>
          Start with reconciled bank cash, open invoices and supplier bills. Schedule receipts and payments over 13 weeks
          using settlement history, approved payment runs and explicit assumptions for overdue items. Add future trading
          from sales, procurement and inventory plans. Include payroll, taxes, debt service and other committed outflows
          when projecting liquidity.
        </p>
        <p style={{ marginTop: 8 }}>
          Report cash tied up in receivables, inventory and payables alongside the cash-conversion cycle. DSO measures
          receivables against credit sales, DIO measures inventory against cost of sales, and DPO measures payables against
          matching credit purchases. The cycle adds DSO and DIO and subtracts DPO.
        </p>
        <p style={{ marginTop: 8 }}>
          Flag the first week cash falls below the operating minimum and show the lowest cash point. Stress slower
          collections, inventory buildup and overdue supplier bills clearing together. Show any available financing and
          its timing separately so readers can see the shortfall before and after feasible draws.
        </p>
      </div>
      <div>
        <h2 className="h3">What the studies found</h2>
        <p style={{ marginTop: 8 }}>
          The accounting study passed its reconciliation and ratio checks across six frozen cases. A separate synthetic
          study of 2,108 forecasts across 120 entities improved weekly collections and payments errors against a
          contractual due-date baseline, but made the 13-week cash-gap error about $2,471 worse per forecast on average.
          The study failed its cash-gap criterion.
        </p>
        <p style={{ marginTop: 8 }}>
          In the largest misses, the scheduler left overdue supplier bills out of the cash path and the bills cleared
          within the forecast window. The study covered items open at the forecast date. Accuracy on real ledgers,
          inventory forecasts and forecast intervals remains unmeasured.
        </p>
      </div>
      <div>
        <h2 className="h3">Research and sources</h2>
        <ul className="stack" style={{ gap: 6, marginTop: 8, paddingLeft: 20 }}>
          <li><a href={`${researchRoot}/docs/financial/working-capital-forecast-research.md`}>Full specification and proposed validation</a></li>
          <li><a href={`${researchRoot}/evaluation/GFM49-FORECAST-ACCURACY.md`}>Synthetic forecast study and holdout results</a></li>
          <li><a href="https://www.accaglobal.com/uk/en/student/exam-support-resources/fundamentals-exams-study-resources/f9/technical-articles/wcm.html">ACCA working capital management</a></li>
          <li><a href="https://www.ifrs.org/issued-standards/list-of-standards/ias-7-statement-of-cash-flows/">IFRS Foundation IAS 7 cash-flow guidance</a></li>
        </ul>
      </div>
    </>
  );
}
