import { FieldsFollowPage } from "@/components/fields-follow-page";
import { Fragment, type ReactNode } from "react";
import Form from "next/form";
import Link from "next/link";
import { StatePanel } from "./state-panel";
import { PurchaseMeasurementReview } from "./purchase-measurement-review";
import { formatRecordedMinor } from "@/lib/m8/owner-evaluation-values";
import { purchaseMeasurementHref } from "@/lib/m8/purchase-measurement";
import { journalReconciles, purchaseReviewHref, purchaseSources, readPurchaseArchive, readPurchaseCase } from "@/lib/m8/purchase-review";
import type { PurchaseStudy } from "@/lib/m8/purchase-review";
import allocationReceipt from "../../../../../services/quant-engine/tests/reference_studies/purchase-allocation-2026-12-04-observed.json";
import stepupReceipt from "../../../../../services/quant-engine/tests/reference_studies/purchase-allocation-stepup-2026-12-04-observed.json";
import journalReceipt from "../../../../../services/quant-engine/tests/reference_studies/purchase-journals-2026-12-04-observed.json";

const receipts = { allocation: allocationReceipt, stepup: stepupReceipt, journals: journalReceipt };
const text = (value: string) => value.replaceAll("_", " ");
const statuses: Record<string, string> = {
  computed_provisional: "Provisional",
  computed_final: "Final",
  bargain_review_required: "Bargain amount requires review",
  blocked_unresolved_valuations: "Blocked by unresolved valuations",
  blocked_book_or_purchase_review: "Step-up blocked by book inputs or purchase review",
  blocked_accounting_policy_required: "Journals blocked by missing accounting policy",
  blocked_stale_evidence_context: "Journals blocked by stale evidence",
};

function Amounts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="kvs">{rows.map(([name, value]) => <Fragment key={name}>
    <dt>{name}</dt><dd>{value}</dd>
  </Fragment>)}</dl>;
}

function Table({ title, headings, rows }: { title: string; headings: string[]; rows: ReactNode[][] }) {
  return <div className="tw" tabIndex={0} role="region" aria-label={title}>
    <table className="tbl"><caption>{title}</caption>
      <thead><tr>{headings.map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
      <tbody>{rows.map(([header, ...cells], index) => <tr key={index}>
        <th scope="row">{header}</th>{cells.map((cell, column) => <td key={column}>{cell}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

export function PurchaseReview({ view, observation, revision }: { view?: string | string[]; observation?: string | string[]; revision?: string | string[] }) {
  const measurement = view === "measurement-period";
  const study = typeof view === "string" && Object.hasOwn(receipts, view) ? view as PurchaseStudy : "journals";
  const source = purchaseSources[study];
  const archive = measurement ? null : readPurchaseArchive(study, receipts[study]);
  const row = observation === undefined ? archive?.cases[0] : archive?.cases.find((item) => item.id === observation);
  const result = row ? readPurchaseCase(study, row) : null;
  const receiptLink = "https://github.com/GenerativeFinance/gefi/blob/048be1cfd372c2ad1f2b9ff2775baff564b7b87c" +
    "/platform/services/quant-engine/tests/reference_studies/" + source.profile + "-observed.json";
  return <>
    <header className="ph"><div>
      <h1>Purchase price allocation review</h1>
      <p>GF-M28 · Recorded public synthetic evidence</p>
    </div></header>
    <StatePanel title="Authorized execution unavailable" tone="warning">
      Review the admitted reference cases here. The registered GF-M28 numerical experiment passed on seven frozen allocation cases and 14 executions.
      These results confer no authorization to run or post journals.
    </StatePanel>
    <nav aria-label="Purchase allocation studies" className="card row">
      <Link className="btn" href="/evaluation/owner-reference">Other recorded financial studies</Link>
      {(Object.keys(purchaseSources) as PurchaseStudy[]).map((key) => <Link key={key} className={!measurement && key === study ? "btn p" : "btn"}
        aria-current={!measurement && key === study ? "page" : undefined}
        href={purchaseReviewHref + "&view=" + key}>{purchaseSources[key].label}</Link>)}
      <Link className={measurement ? "btn p" : "btn"} aria-current={measurement ? "page" : undefined}
        href={purchaseMeasurementHref}>Measurement-period adjustments</Link>
    </nav>
    {measurement && <PurchaseMeasurementReview revision={revision} archive={allocationReceipt} />}
    {archive && <section className="card col" aria-label="Purchase allocation case">
      <Form className="row" action="/evaluation/owner-reference#ppa-case">
        <input type="hidden" name="profile" value="purchase-price-allocation" />
        <input type="hidden" name="view" value={study} />
        <label className="col">Reference case
          <select className="btn" name="observation" defaultValue={row?.id ?? ""} required>
            {!row && <option value="" disabled>Select a case</option>}
            {archive.cases.map((item) => <option key={item.id} value={item.id}>{item.id.replaceAll("-", " ")}</option>)}
          </select>
        </label>
        <button className="btn p">Read case</button>
        <FieldsFollowPage values={{ observation: row?.id ?? "" }} />
      </Form>
      <h2 id="ppa-case" tabIndex={-1} className="b">{row ? row.id.replaceAll("-", " ") : "Case unavailable"}</h2>
      {result?.kind === "refused" && <StatePanel title="Recorded input rejected" tone="warning">
        <code>{result.error.errorCode}</code> · {result.error.field}
      </StatePanel>}
      {result?.kind === "result" && <PurchaseValues result={result} />}
      {!result && <StatePanel title="Case evidence unavailable" tone="warning">
        Select a recorded case or inspect the original receipt.
      </StatePanel>}
    </section>}
    {!measurement && <section className="card col" aria-label="Purchase reference sources">
      <h2>Source evidence</h2>
      <Amounts rows={[
        ["Reference study", source.profile], ["Producer version", source.version],
        ["Recorded source revision", archive?.sourceRevision ?? "Unavailable"],
        ["Original receipt SHA-256", <code className="wrap-json" key="sha">{source.sha}</code>],
      ]} />
      <div className="row">
        <Link className="btn" href={receiptLink}>Open original receipt</Link>
        <Link className="btn" href="https://github.com/GenerativeFinance/gefi/pull/407">Registered GF-M28 experiment</Link>
      </div>
    </section>}
  </>;
}

type Result = Extract<NonNullable<ReturnType<typeof readPurchaseCase>>, { kind: "result" }>;

function PurchaseValues({ result }: { result: Result }) {
  const { input, allocation, top, step, journalResult, entries } = result;
  const money = (value: string | null | undefined) => formatRecordedMinor(value, input.currency, input.minorDigits) ?? "Unavailable";
  return <>
    <p><strong>{statuses[top.computationStatus] ?? text(top.computationStatus)}</strong> · Valuation date{" "}
      <time dateTime={input.valuationDate}>{input.valuationDate}</time> · {input.currency}</p>
    <p>Experiment status on this producer output · {text(top.experimentStatus)}</p>
    {allocation.signedResidualMinor !== null && BigInt(allocation.signedResidualMinor) < 0n &&
      <StatePanel title="Bargain review required" tone="warning">The recorded negative residual requires accounting review. Recorded goodwill is {money(allocation.goodwillMinor)}.</StatePanel>}
    {allocation.unresolvedValuationIds.length > 0 && <StatePanel title="Unresolved fair-value inputs" tone="warning">
      {allocation.unresolvedValuationIds.join(", ")}. Residual and goodwill are unavailable.
    </StatePanel>}
    {!!step?.unresolvedBookIds.length && <StatePanel title="Unresolved book inputs" tone="warning">{step.unresolvedBookIds.join(", ")}</StatePanel>}
    <h3>Consideration to goodwill</h3>
    <Amounts rows={[
      ["Cash consideration", money(input.cashConsiderationMinor)],
      ["Stock fair value", money(input.stockFairValueMinor)],
      ["Contingent fair value", money(input.contingentFairValueMinor)],
      ["Consideration", money(allocation.considerationMinor)],
      ["Noncontrolling interest", money(input.noncontrollingFairValueMinor)],
      ["Previously held interest", money(input.previousInterestFairValueMinor)],
      ["Measurement total", money(allocation.measurementTotalMinor)],
      ["Identifiable net assets", money(allocation.netIdentifiableAssetsMinor)],
      ["Signed residual", money(allocation.signedResidualMinor)],
      ["Goodwill", money(allocation.goodwillMinor)],
      ["Bargain amount for review", money(allocation.bargainAmountRequiringReviewMinor)],
      ["Allocation reconciliation residual", money(allocation.allocationResidualMinor)],
      ["Transaction costs outside consideration", money(allocation.transactionExpenseExcludedFromConsiderationMinor)],
    ]} />
    <h3>Deferred tax and supplied liabilities</h3>
    <Amounts rows={[
      ["Fair-value deferred tax liability", money(input.deferredTaxLiabilityMinor)],
      ...(result.book ? [["Book deferred tax liability", money(result.book.bookDeferredTaxLiabilityMinor)] as [string, string]] : []),
      ...input.liabilities.map((item): [string, string] => [item.id, money(item.fairValueMinor)]),
    ]} />
    <p>Deferred tax is supplied by the source. Period charges shown here are pre-tax.</p>
    <h3>Identifiable asset schedules</h3>
    <p>Amortization start <time dateTime={input.amortizationStartDate}>{input.amortizationStartDate}</time></p>
    <Table title="Identifiable assets and source inputs" headings={["Asset", "Fair value", "Tax base", "Useful life"]}
      rows={input.assets.map((asset) => [asset.id, money(asset.fairValueMinor), money(asset.taxBaseMinor),
        asset.usefulLifeMonths === null ? "No life supplied" : asset.usefulLifeMonths + " months"])} />
    {allocation.assets.map((asset) => asset.schedule.length > 0 && <Table key={asset.id} title={asset.id + " fair-value amortization"}
      headings={["Period end", "Fair-value charge", "Closing carrying amount"]}
      rows={asset.schedule.map((period) => [period.date, money(period.chargeMinor), money(period.closingBookMinor)])} />)}
    {allocation.unresolvedValuationIds.length > 0 && <p>Fair-value schedules are unavailable for unresolved inputs.</p>}
    {step && <>
      <h3>Book-to-fair-value step-up</h3>
      <Amounts rows={[
        ["Supplied target book equity", money(result.book?.bookEquityMinor)],
        ["Book net identifiable assets", money(step.bookNetIdentifiableMinor)],
        ["Net fair-value adjustment", money(step.fairValueNetAdjustmentMinor)],
        ["Goodwill bridge residual", money(step.goodwillBridgeResidualMinor)],
      ]} />
      {result.book && <Table title="Standalone book inputs" headings={["Asset", "Book value", "Remaining life"]}
        rows={result.book.bookAssets.map((asset) => [asset.id, money(asset.bookValueMinor),
          asset.remainingLifeMonths === null ? "No life supplied" : asset.remainingLifeMonths + " months"])} />}
      {step.assetBookSchedules?.map((asset) => asset.schedule.length > 0 && <Table key={asset.id} title={asset.id + " standalone book amortization"}
        headings={["Period end", "Book charge", "Closing carrying amount"]}
        rows={asset.schedule.map((period) => [period.date, money(period.chargeMinor), money(period.closingBookMinor)])} />)}
      {step.months ? <Table title="Incremental amortization by period" headings={["Period end", "Fair value", "Standalone book", "Incremental", "Cumulative incremental"]}
        rows={step.months.map((month) => [month.date, money(month.fairValueChargeMinor), money(month.standaloneBookChargeMinor),
          money(month.incrementalChargeMinor), money(month.cumulativeIncrementalChargeMinor)])} /> : <p>Incremental charges are unavailable for this case.</p>}
    </>}
    <h3>Proposed journals</h3>
    {journalResult?.detail && <p>Unresolved journal input · {Array.isArray(journalResult.detail) ? journalResult.detail.join(", ") : journalResult.detail}</p>}
    {entries.length === 0 ? <p>Proposed journals are unavailable for this case.</p> : <>
      <p>Proposed entries require authorized accounting review.</p>
      {entries.map((entry) => <details key={entry.id}>
        <summary>{text(entry.id)} · {entry.date} · {entry.journalStatus === "no_adjustment_zero" ? "No adjustment" : "Proposed"}</summary>
        <p>{journalReconciles(entry) ? "Debit and credit totals reconcile" : "Journal reconciliation mismatch"} · Residual {money(entry.residualMinor)}</p>
        <Amounts rows={[["Recorded debits", money(entry.debitTotalMinor)], ["Recorded credits", money(entry.creditTotalMinor)]]} />
        {entry.lines.length > 0 && <Table title={text(entry.id) + " journal lines"} headings={["Account", "Debit", "Credit"]}
          rows={entry.lines.map((line) => [line.account, money(line.debitMinor), money(line.creditMinor)])} />}
      </details>)}
    </>}
    <h3>Exact reconciliation checks</h3>
    <Amounts rows={result.checks.map((item) => [item.label, item.state])} />
  </>;
}
