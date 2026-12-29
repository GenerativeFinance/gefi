import { FieldsFollowPage } from "@/components/fields-follow-page";
import { CarveOutSourceContext } from "./carve-out-source-context";
import { carveOutReviewHref, readCarveOutReviewContext } from "@/lib/m8/carve-out-review-context";
import { CarveOutAllocationComparison } from "./carve-out-allocation-comparison";
import { Fragment, type ReactNode } from "react";
import { StatePanel } from "@/components/m8/state-panel";
import {
  carveOutCases,
  carveOutProfile,
  carveOutStudy,
  carveOutStudySource,
  readCarveOutCase,
} from "@/lib/m8/carve-out-reference";
import { formatMinor } from "@/lib/m8/report-format";

const statusLabels: Record<string, string> = {
  computed: "Computed",
  computed_with_diligence_gaps: "Provisional output · diligence open",
  blocked_unmapped_ledger: "Blocked · unmapped ledger line",
  blocked_funding: "Blocked · funding shortfall",
};

function AmountList({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="kvs">
    {rows.map(([label, value]) => (
      <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>
    ))}
  </dl>;
}

function Dates({ start, end }: { start: string; end: string }) {
  return <><time dateTime={start}>{start}</time> to <time dateTime={end}>{end}</time> (exclusive)</>;
}

export function CarveOutReferenceResult({ observation, comparison, context, receipt, line, route }: {
  observation?: string | string[];
  comparison?: string | string[];
  context?: string | string[];
  receipt?: string | string[];
  line?: string | string[];
  route: string;
}) {
  const view = readCarveOutCase(observation);
  const review=view?readCarveOutReviewContext(view,receipt,line):null;
  return <section className="card col" aria-label="Carve-out reference evidence">
    <h2>Carve-Out Model</h2>
    <p>Public synthetic evidence. Project execution is unavailable from this reference view.</p>
    <form className="row" method="get" action={route + "#case-result"}>
      <input type="hidden" name="profile" value={carveOutProfile} />
      {typeof comparison === "string" && <input type="hidden" name="comparison" value={comparison} />}
      <label className="col">
        Carve-out reference case
        <select className="btn" name="observation" defaultValue={view?.id ?? ""} required>
          {!view && <option value="" disabled>Select a case</option>}
          {carveOutCases.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <button className="btn p">Read case</button>
      <FieldsFollowPage values={{ observation: view?.id ?? "" }} />
    </form>
    {context===undefined&&review?.state!=="unavailable"&&<CarveOutAllocationComparison comparison={comparison} observation={observation} route={route} />}
    {context!==undefined&&context!=="source"?<StatePanel title="Source context unavailable" tone="warning">The context selection is unknown or ambiguous. Choose the retained case again.</StatePanel>
    :review?.state==="unavailable"?<StatePanel title="Retained result identity unavailable" tone="warning">{review.reason} Choose the case again to inspect its own recorded result.</StatePanel>
    :view&&context==="source"?<CarveOutSourceContext view={view} receipt={receipt} line={line} comparison={comparison}/>
    :view ? <CarveOutCase view={view} comparison={comparison} /> : <StatePanel title="Reference case unavailable" tone="warning">
      Choose a published carve-out case.
    </StatePanel>}
  </section>;
}

function CarveOutCase({ view,comparison }: { view: NonNullable<ReturnType<typeof readCarveOutCase>>;comparison?:string|string[] }) {
  const { result, terms, column, separation, allocations, periods } = view;
  const money = (value: string | undefined) => value === undefined
    ? "Unavailable"
    : formatMinor(value, result.minorDigits, result.currency);
  return <>
    <h3 id="case-result" tabIndex={-1}>{view.label}</h3>
    <AmountList rows={[
      ["Case source", view.workedReplay ? "Synthetic worked replay of the frozen reference ledger" : carveOutStudy],
      ["Model version", result.modelVersion],
      ["Case status", statusLabels[result.computationStatus] ?? result.computationStatus],
      ["Currency and precision", `${result.currency} · ${result.minorDigits} decimal places`],
    ]} />

    {result.unmappedLedgerIds.length > 0 && <StatePanel title="Ledger reconciliation blocked" tone="warning">
      {result.unmappedLedgerIds.map(id=>{const source=view.input.ledgerLines.find(x=>x.id===id);return <p key={id}>Unmapped line <code>{id}</code>{source?` · ${source.kind} · ${source.amountMinor} minor units (${money(source.amountMinor)})`:" · source metadata unavailable"}.</p>;})}
      <p><a className="btn" href={carveOutReviewHref(view,comparison,true,result.unmappedLedgerIds[0])}>Review the unmapped source line</a></p>
      Reported, allocated and standalone amounts are unavailable for this case. Review the original perimeter mapping; no zero amount or successful mapping is substituted.
    </StatePanel>}
    {periods?.some(p=>p.transition==="Expired")&&<StatePanel title="Transition term ended before this forecast" tone="warning">
      <p><a className="btn" href={carveOutReviewHref(view,comparison,true)}>Review the expired transition context</a></p>
      The retained fee is zero because the supplied transition term has ended. Evidence validity is unavailable: this receipt has no dated evidence-expiry metadata.
    </StatePanel>}
    {result.computationStatus === "blocked_funding" && <StatePanel title="Standalone funding shortfall" tone="warning">
      The recorded amounts below describe the blocked forecast. Funding remains unresolved.
    </StatePanel>}
    {result.unresolvedDependencyIds.length > 0 && <section className="col" aria-labelledby="carve-open-diligence">
      <h4 id="carve-open-diligence">Open diligence</h4>
      {result.unresolvedDependencyIds.map((id) => <p key={id}>
        <code>{id}</code> · {view.input.dependencies.find((item) => item.id === id)?.kind ?? "Dependency"} · Unresolved
      </p>)}
    </section>}

    {column && <section className="col" aria-labelledby="carve-reported">
      <h4 id="carve-reported">Reported segment history</h4>
      <p><Dates start={terms.historicalPeriodStart} end={terms.historicalPeriodEndExclusive} /></p>
      <AmountList rows={[
        ["Segment revenue", money(column.reportedHistory.revenueMinor)],
        ["Direct costs", money(column.reportedHistory.directCostMinor)],
        ["Reported direct contribution", money(column.reportedHistory.directContributionMinor)],
      ]} />
    </section>}

    {column && separation && <section className="col" aria-labelledby="carve-allocations">
      <h4 id="carve-allocations">Historical allocation adjustments</h4>
      <AmountList rows={[
        ["Shared costs allocated to segment", money(column.allocatedHistory.allocatedSharedCostMinor)],
        ["Contribution after allocation", money(column.allocatedHistory.allocatedContributionMinor)],
        ["Ledger reconciliation residual", money(result.ledgerResidualMinor)],
        ["Historical separation residual", money(separation.historicalResidualMinor)],
      ]} />
      {allocations?.map((row) => <section key={row.id} className="col">
        <h5>Shared pool <code>{row.id}</code></h5>
        <AmountList rows={[
          ["Allocation basis", row.basis],
          ["Pool cost in source input", money(row.pool?.costMinor)],
          ["Allocated to parent", money(row.parentAllocatedMinor)],
          ["Allocated to segment", money(row.spinAllocatedMinor)],
        ]} />
      </section>)}
    </section>}

    {periods?.map((period) => <section key={period.endExclusive} className="col" aria-label={`Standalone period ending ${period.endExclusive}`}>
      <h4>Standalone forecast and cost assumptions</h4>
      {period.terms && <p><Dates start={period.terms.startDate} end={period.endExclusive} /></p>}
      <AmountList rows={[
        ["Standalone direct costs · supplied", money(period.terms?.spinDirectCostMinor)],
        ["New standalone costs · supplied", money(period.terms?.spinNewCostMinor)],
        ["Standalone one-time costs · supplied", money(period.terms?.spinOneTimeCostMinor)],
        ["Standalone operating cash", money(period.operatingCashMinor)],
        ["Standalone closing cash", money(period.closingCashMinor)],
        ["Standalone funding shortfall", money(period.result?.spinFundingGapMinor)],
      ]} />
      {period.terms?.poolOutcomes.map((pool) => <section key={pool.poolId} className="col">
        <h5>Forecast shared pool <code>{pool.poolId}</code></h5>
        <AmountList rows={[
          ["Standalone pool cost · supplied", money(pool.spinCostMinor)],
          ["Parent retained pool cost · supplied", money(pool.parentCostMinor)],
          ["Eliminated pool cost · supplied", money(pool.eliminatedMinor)],
          ["Parent stranded portion of pool · supplied", money(pool.parentStrandedSubsetMinor)],
        ]} />
      </section>)}
      <h5>Parent stranded costs</h5>
      <AmountList rows={[["Parent stranded subtotal", money(period.result?.parentStrandedCostMinor)]]} />
      <p>The stranded subtotal is included in the parent’s retained pool costs.</p>
      <h5>Transition service</h5>
      <AmountList rows={[
        ["Supplied transition term", <Dates key="term" start={terms.transitionStartDate} end={terms.transitionEndExclusive} />],
        ["Transition in forecast period", period.transition ?? "Unavailable"],
        ["Recorded transition fee", money(period.transitionFeeMinor)],
      ]} />
    </section>)}

    <p>Legal applicability, contract sufficiency, and the completeness of the standalone cost base require separate review.</p>
    <p>The recorded case has experiment status <code>{result.experimentStatus}</code>. The registered GF-M26 study is separate.</p>
    <p><a href={carveOutReviewHref(view,comparison,true)}>Review source context</a> · <a href={carveOutReviewHref(view,comparison)}>Reopen this retained result</a></p>
    <ul>
      <li><a href={carveOutStudySource}>Frozen synthetic reference receipt</a></li>
      <li><a href="https://github.com/GenerativeFinance/gefi/pull/407">Registered GF-M26 experiment evidence</a></li>
    </ul>
  </>;
}
