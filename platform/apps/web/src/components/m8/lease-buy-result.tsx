"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LeaseBuyReceiptContext } from "./lease-buy-receipt-context";
import { parseLeaseComparison } from "@/lib/m8/lease-buy-receipt";
import type { LeaseBuyCase } from "@/lib/m8/lease-buy-cases";
import type { leaseBuyResultView } from "@/lib/m8/lease-buy-result";

export function LeaseBuyResults({ cases, initialSelection = "worked" }: { cases: readonly [LeaseBuyCase, ...LeaseBuyCase[]]; initialSelection?: string | null }) {
  const [selected, setSelected] = useState<string | null>(initialSelection);
  const current = cases.find(item => item.id === selected);
  useEffect(() => {
    const restore = () => {
      const values = new URL(window.location.href).searchParams.getAll('comparison');
      setSelected(parseLeaseComparison(values.length > 1 ? values : values[0], cases.map(item => item.id)));
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [cases]);
  function choose(id: string) {
    const url = new URL(window.location.href); url.searchParams.set('comparison', id);
    window.history.pushState(null, '', url); setSelected(id);
  }
  return (
    <section className="card col" aria-labelledby="lease-buy-result-heading">
      <div>
        <h2 id="lease-buy-result-heading">Lease vs. Buy results</h2>
        <p className="sm mu">Read-only fixture replay · unlevered, pre-tax economic cash costs</p>
      </div>
      <label className="col sm" htmlFor="lease-buy-case">
        Reference case
        <select id="lease-buy-case" className="btn w-full max-w-sm" value={selected ?? ""} onChange={event => choose(event.target.value)}>
          <option value="" disabled>Select a retained reference</option>
          {cases.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {current ? <>
        <LeaseBuyResult view={current.view} />
        <LeaseBuyReceiptContext context={current.context} selected={current.id} />
      </> : <p role="alert">Unknown or repeated comparison selection. No result or current assumptions are substituted. <Link href="/models/lease-vs-buy-analyzer" onClick={() => setSelected("worked")}>Reset selection</Link></p>}
      <a className="btn s" href="https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/lease-buy-model.md">View calculation evidence</a>
    </section>
  );
}

export function LeaseBuyResult({ view }: { view: ReturnType<typeof leaseBuyResultView> }) {
  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="col min-w-0 break-words">
        {view.kind === "unavailable" ? (
          <div className="st warn">
            <h3 className="sm b">Comparison unavailable</h3>
            <p className="sm">{view.reason}</p>
          </div>
        ) : (
          <>
            <p className="b">{view.direction}</p>
            <dl className="kvs">
              <dt>Lease present cost</dt><dd>{view.lease}</dd>
              <dt>Buy present cost</dt><dd>{view.buy}</dd>
              <dt>Exact difference (lease − buy)</dt><dd className="[overflow-wrap:anywhere]">{view.difference}</dd>
              <dt>Common comparison horizon</dt>
              <dd>
                <time dateTime={view.start}>{view.start}</time> to <time dateTime={view.end}>{view.end}</time>
                {" · "}{view.periods} {view.periods === 1 ? "period" : "periods"}
                {view.periodDays ? ` of ${view.periodDays} days` : ""}
              </dd>
              <dt>Assumed terminal purchase residual</dt><dd>{view.residual ?? "Unavailable · matching assumptions required"}</dd>
              <dt>Break-even terminal residual</dt>
              <dd className="[overflow-wrap:anywhere]">{view.breakEven}{view.breakEvenOutsideRange && " · outside the supported nonnegative residual range"}</dd>
              <dt>Lease termination</dt>
              <dd>
                {view.termination ? (
                  <>
                    <time dateTime={view.termination.date}>{view.termination.date}</time> · period {view.termination.period}
                    <p>Termination fee {view.termination.fee} · deposit refund {view.termination.refund}</p>
                    {view.termination.replacements.length > 0 && (
                      <ul className="mt-1 space-y-1">
                        {view.termination.replacements.map(item => (
                          <li key={item.date}>Replacement service on <time dateTime={item.date}>{item.date}</time> · {item.amount}</li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : view.termsAvailable ? "No early termination modeled" : "Unavailable · matching assumptions required"}
              </dd>
            </dl>
          </>
        )}
      </div>
      <dl className="kvs">
        <dt>Accounting schedules</dt><dd>Unavailable · a reviewed, dated accounting policy pack is required</dd>
        <dt>Tax effects</dt><dd>Excluded by the pre-tax policy</dd>
        <dt>Flexibility and optionality</dt><dd>Unpriced · no option-value model supplied</dd>
      </dl>
    </>
  );
}
