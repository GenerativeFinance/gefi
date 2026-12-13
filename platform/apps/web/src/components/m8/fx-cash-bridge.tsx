"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { fxArchiveSource, fxAmountText, fxCashBridge, type FxArchiveRead } from "@/lib/m8/fx-cash-bridge";

export function FxCashBridge({ read, initialId }: { read: FxArchiveRead; initialId?: string }) {
  const archive = read.state === "available" ? read.archive : null;
  const [id, setId] = useState(initialId ?? archive?.records[0].id ?? "");
  const [shown, setShown] = useState({ id, revision: 0 });
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (shown.revision) heading.current?.focus(); }, [shown]);
  const record = archive?.records.find((r) => r.id === shown.id);
  const view = fxCashBridge(record);
  function submit(event: FormEvent) { event.preventDefault(); setShown({ id, revision: shown.revision + 1 }); }
  const money = (v: Parameters<typeof fxAmountText>[0], c: string) => `${fxAmountText(v)} ${c}`;
  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <header className="ph"><div><h1>Recorded FX cash bridge</h1>
      <p>Original currency → two intermediary currencies → original currency. Inspect exact synthetic #820 ledger entries;
        no scan, feasibility assessment, order placement or settlement occurs here.</p></div></header>
    <Link href="/evaluation/evidence">Return to evaluation evidence</Link>
    {!archive ? <section className="card"><h2>Archive unavailable</h2><p role="status">{read.state === "unavailable" ? read.reason : ""} Reload to retry the shipped archive.</p></section> : <>
      <p>Public hand-constructed synthetic records · {archive.producer.version} · empirical experiment <strong>not_run</strong>.
        Ten registered cases and eighteen supported cycles; partial variants are additional views of those cycles.</p>
      <form className="card col" style={{ gap: 12 }} onSubmit={submit} aria-label="Choose retained FX cash bridge">
        <label className="col" style={{ gap: 8 }}>Recorded case and path
          <select className="btn" value={id} onChange={(e) => setId(e.target.value)}>
            {!archive.records.some((r) => r.id === id) && <option value={id}>Unavailable record · choose a retained case</option>}
            {archive.records.map((r) => <option key={r.id} value={r.id}>{r.caseId} · {r.path?.join(" → ") ?? "missing leg"} · {r.id.includes(":partial:") ? `partial variant ${Number(r.id.split(":").at(-1)) + 1}` : "full cycle"}</option>)}
          </select>
        </label>
        <button className="btn p" type="submit">Open cash bridge</button>
        {id !== shown.id && <p role="status">Selection changed. The displayed record stays identified below until you open the selected cash bridge.</p>}
      </form>
      {view.state === "unavailable" ? <section className="card col" role="status">
        <h2 tabIndex={-1} ref={heading}>Cash bridge unavailable</h2><p>{record ? view.reason : "This record is absent from the retained archive."}</p>
        <p>Ending cash and residual exposure are unavailable, not zero. Choose a supported retained case to recover.</p>
        {record && <p>Archive record <code>{record.id}</code> · <a href={fxArchiveSource(archive, "report")}>Original refusal</a> · JSON pointer <code>{record.sourcePointer}</code></p>}
      </section> : <section className="card col" style={{ gap: 16, minWidth: 0 }} aria-label="Displayed FX cash bridge">
        <h2 tabIndex={-1} ref={heading}>{view.record.caseId} · {view.record.path?.join(" → ")}</h2>
        <p style={{ overflowWrap: "anywhere" }}>Displayed record <code>{view.record.id}</code> · <strong>{view.record.diagnosticOnly ? "Counterfactual diagnostic arithmetic" : "Simulated paper arithmetic"}</strong>.</p>
        <p>Retained quote label: <strong>{view.record.quoteState.replaceAll("_", " ")}</strong>. This is the original scanner label, not a new eligibility decision or evidence that a cycle can execute.</p>
        <dl className="kvs">
          <dt>Original requested cash</dt><dd>{money(view.record.requested, view.currency)}</dd>
          <dt>Allocated to this paper cycle</dt><dd>{money(view.record.allocated!, view.currency)}</dd>
          <dt>Requested but unallocated</dt><dd>{money(view.record.unallocated!, view.currency)}</dd>
          <dt>Returned by final leg</dt><dd>{money(view.returnedCash, view.currency)}</dd>
          <dt>Unspent allocated cash</dt><dd>{money(view.unspentAllocated, view.currency)}</dd>
          <dt>Allocated wallet closing cash</dt><dd>{money(view.allocatedWalletCash, view.currency)}</dd>
          <dt>Ending cash, including unallocated</dt><dd><strong>{money(view.endingCash, view.currency)}</strong></dd>
          <dt>Change in original-currency cash</dt><dd>{money(view.cashChange, view.currency)} · excludes the market value of foreign residuals</dd>
        </dl>
        <p>Ending cash = unallocated cash + unspent allocated cash + final-leg return. Residual {view.currency} is already included once; it is not added again.</p>
        <ol className="col" style={{ gap: 16, paddingInlineStart: 24 }} aria-label="Three signed conversion legs">
          {view.rows.map((row) => <li key={row.index}><h3>Leg {row.index} · {row.from} → {row.to}</h3><dl className="kvs">
            <dt>Debit</dt><dd>{money(row.debit, row.from)}</dd><dt>Gross output before this leg’s fee</dt><dd>{money(row.grossOutput, row.to)}</dd>
            <dt>Output-currency fee</dt><dd>{money(row.fee, row.feeCurrency)}</dd><dt>Net credit</dt><dd>{money(row.netCredit, row.to)}</dd>
            <dt>Retained quote ID</dt><dd>{row.quoteId}</dd></dl></li>)}
        </ol>
        <h3>Residual exposure · not marked</h3>
        {view.foreignExposure.length ? <><ul>{view.foreignExposure.map((r) => <li key={r.currency}>{money(r.amount, r.currency)} · market value unavailable</li>)}</ul>
          <p>The negative cash-only change is not an economic loss measurement. These currency positions still exist, and no reporting-currency mark is supplied.</p></> : <p>All recorded foreign wallet balances are exactly zero. Funding, settlement, market impact and empirical profitability remain unmeasured.</p>}
        <details style={{ overflowWrap: "anywhere" }}><summary>Exact wallet reconciliation, legacy cash convention and source identity</summary>
          <p>Amounts are exact currency units with no minor-unit posting or rounding. Terminating fractions are shown as exact decimals; recurring values remain fractions. Debit and fee movements are negative; gross receipts and net credits are positive magnitudes. Fees in different currencies are never summed.</p>
          <p>The original scanner cash-only difference is {money(view.record.ledger!.cashDifferenceExcludingResidual, view.currency)} = returned final-leg cash − allocated start cash. It excludes unspent allocated cash as well as foreign residuals. It is preserved separately from the change in total original-currency cash above.</p>
          <ul>{Object.entries(view.record.ledger!.walletByCurrency).map(([c, w]) => <li key={c}>{c}: opening {fxAmountText(w.allocatedOpening)} − debits {fxAmountText(w.debited)} + gross receipts {fxAmountText(w.grossReceived)} − fees {fxAmountText(w.feesPaid)} = closing {fxAmountText(w.closingBalance)} {c}</li>)}</ul>
          <p>Before-fee full-cycle margin is not supplied for this record. The producer field named grossFactorAfterFees is an after-fee factor; it is not presented as a before-fee gross margin.</p>
          <p>Study {archive.studyId}; attempt {archive.attemptId}; registration <code>{archive.registrationCommit}</code>. Source head <code>{archive.sourceRevision}</code>.</p>
          <p><a href={fxArchiveSource(archive, "report")}>Original retained report</a> · JSON pointer <code>{view.record.sourcePointer}</code> · SHA-256 <code>{archive.sources.report.sha256}</code>.</p>
          <p><a href={fxArchiveSource(archive, "protocol")}>Frozen protocol</a> · SHA-256 <code>{archive.sources.protocol.sha256}</code>.</p>
          <p>Source and study byte identity are checked against this build. This is not an authenticated quote feed, durable project execution or a shared authorized attempt-admission receipt.</p>
        </details>
      </section>}
    </>}
  </div>;
}
