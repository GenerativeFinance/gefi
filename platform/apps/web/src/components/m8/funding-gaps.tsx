"use client";

import { useState } from "react";
import type { z } from "zod";
import { cashAmountText, cashCall, formatMinor } from "@/lib/m8/authorized-cash";
import { keptApart, problemText, unspentResponse, type Unspent } from "@/lib/m8/award-accounts";
import { explainFunding, gapResponse, gapsResponse, INSTRUMENT, RECEIPT_STATE, runReceipts, toUnits, type Ladder, type RunReceipts, type StoredGap } from "@/lib/m8/funding-records";
import { Table } from "./dataset-parts";
import { FinancingComparison } from "./financing-comparison";
import { Choice, Entries, field, submit, Text, useSend } from "./funding-parts";

type Listed = z.infer<typeof gapsResponse>["gaps"];
type WhatIf = { id: string; date: string; amount: string; instrument: string };
type Props = { base: string; gaps: Listed; gap: StoredGap | null; onGap: (gap: StoredGap | null) => void; onChanged: () => Promise<void>; onError: (code: string) => void };

/** #1568: how much money is needed by which day, from approved cash results. The service calculates; this page only asks and shows. */
export function FundingGaps({ base, gaps, gap, onGap, onChanged, onError }: Props) {
  async function open(id: string) { onGap(null); onError(""); const result = await cashCall(`${base}/gaps/${id}`, gapResponse); if (result.ok) onGap(result.data); else onError(result.error); }
  return <section className="card col" aria-labelledby="gaps" style={{ minWidth: 0 }}>
    <h2 className="b" id="gaps">How much is needed, and by when</h2>
    {gaps.length ? <ul className="sm col" aria-label="Calculations">{gaps.map(row => <li key={row.id}><button type="button" className="btn s wrap" aria-pressed={gap?.id === row.id} onClick={() => void open(row.id)}>Calculation {row.calculationSha256.slice(0, 8)} · {row.calculatedAt.slice(0, 10)}</button></li>)}</ul> : <p className="sm mu">No calculation yet.</p>}
    {gap && <><GapView stored={gap} /><FinancingComparison key={gap.id} base={base} gap={gap} onError={onError} onLost={() => onGap(null)} /></>}
    <details><summary className="sm b">Calculate from approved cash results</summary><GapForm base={base} onError={onError} onDone={async made => { onGap(made); await onChanged(); }} /></details>
  </section>;
}

const outcome = (ladder: Ladder, money: (minor: string) => string) => ladder.firstReserveBreach
  ? `On ${ladder.firstReserveBreach.date} cash falls ${money(ladder.firstReserveBreach.shortfallMinor)} below the reserve. ${money(ladder.minimumTimelyContributionMinor)} is needed before the shortfall starts.` : "Cash stays at or above the reserve on every day.";
function GapView({ stored: { gap, planIsIndependent, request } }: { stored: StoredGap }) {
  const { currency, minorDigits, entityId, cutoff } = gap.sources.dated, money = (minor: string) => formatMinor(minor, minorDigits, currency), ideas = Object.entries(gap.hypotheticalScenarios);
  return <div className="col" data-testid="gap" style={{ minWidth: 0 }}>
    <p className="b">{outcome(gap.base, money)}</p>
    <dl className="kvs sm"><dt>For</dt><dd>{entityId}, {gap.start} until {gap.endExclusive}</dd><dt>Information from</dt><dd>{cutoff}</dd><dt>Cash that may be spent at the start</dt><dd>{money(gap.openingSpendableMinor)}</dd><dt>Reserve to keep</dt><dd>{money(gap.reserveMinor)}</dd>
      <dt>Lowest balance</dt><dd>{money(gap.base.minimum.balanceMinor)} on {gap.base.minimum.date}</dd><dt>Balance at the end</dt><dd>{money(gap.base.closingMinor)}</dd></dl>
    {!planIsIndependent && <p className="sm">The plan and the dated result are the same calculation, so their agreement proves nothing.</p>}
    {ideas.length > 0 && <><h3 className="b sm">What if this money arrived? None of it is in the figures above.</h3><ul className="sm" aria-label="What if">{ideas.map(([id, ladder]) => { const idea = request.contributions.find(row => row.id === id); return <li key={id}><b>{id}</b>{idea && ` (${INSTRUMENT[idea.instrument]}, ${money(idea.amountMinor)} on ${idea.date})`}: {outcome(ladder, money)}</li>; })}</ul></>}
    <Table label="Each month" head={["From", "In", "Out", "Change"]} rows={gap.monthlyOverlap.map(row => [row.start, money(row.receiptsMinor), money(row.paymentsMinor), money(row.netMinor)])} />
    <details><summary className="sm">Every amount, in order</summary><Table label="Every amount" head={["Day", "What", "Amount", "Counts as", "Balance"]} rows={gap.base.eventReconciliation.map(row => [row.date, row.id, money(row.amountMinor), row.cashDeltaMinor === "0" ? "Not available for this" : money(row.cashDeltaMinor), money(row.closingMinor)])} /></details>
    <p className="xs mu" style={{ overflowWrap: "anywhere" }}>SHA-256 of the calculation <code>{gap.calculationSha256}</code></p>
  </div>;
}

/** Money from an award that was in the opening balance and may only be spent on that award. The person can still change the amount. */
function AwardsAtStart({ apart, read, error, runs }: { apart: ReturnType<typeof keptApart> | null; read: Unspent | null; error: string; runs: RunReceipts }) {
  const money = (minor: string) => formatMinor(minor, runs.digits, runs.currency);
  if (!apart || !read) return <p className="sm" role="alert">The awards could not be read: {explainFunding(error)} Enter the amount yourself.</p>;
  if (!apart.counted.length && !apart.unknown.length) return <p className="sm mu">No award of this project had money left before {read.before}.</p>;
  return <div className="col sm" role="group" aria-label="Money left from awards">
    {apart.counted.length > 0 && <><p>Filled in from the award records, before {read.before}:</p><ul>{apart.counted.map(row => <li key={row.applicationId}>{row.applicationId}: {money(row.unspentMinor!)}</li>)}</ul><p className="mu">Lower it only if this money is not in the opening balance of the cash result, for example because it is in a separate account.</p></>}
    {apart.unknown.length > 0 && <><p>Not known, and not in the amount above:</p><ul>{apart.unknown.map(row => <li key={row.applicationId}>{row.applicationId}: {row.problem ? problemText(row.problem) : "It is counted with other decimals than the cash result."}</li>)}</ul></>}
  </div>;
}

function GapForm({ base, onDone, onError }: { base: string; onDone: (gap: StoredGap) => Promise<void>; onError: (code: string) => void }) {
  const send = useSend(), [ids, setIds] = useState({ dated: "", plan: "" }), [runs, setRuns] = useState<{ dated: RunReceipts; plan: RunReceipts } | null>(null), [ideas, setIdeas] = useState<WhatIf[]>([]), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false);
  const [awards, setAwards] = useState<{ read: Unspent | null; error: string }>({ read: null, error: "" });
  const planId = ids.plan || ids.dated, change = (next: Partial<typeof ids>) => { setIds({ ...ids, ...next }); setRuns(null); };
  const apart = runs && awards.read && keptApart(awards.read, runs.dated.currency, runs.dated.digits);
  async function read() {
    setBusy(true); onError(""); setProblem("");
    const [dated, plan] = await Promise.all([ids.dated, planId].map(id => cashCall(`/v1/financial/cash-runs/${encodeURIComponent(id)}/artifact`, runReceipts)));
    if (!dated!.ok || !plan!.ok) { setBusy(false); return onError(!dated!.ok ? dated!.error : !plan!.ok ? plan!.error : ""); }
    // The opening balance is from the start of the cash result, so only what was left before that day is in it.
    const left = await cashCall(`${base}/awards/unspent/${dated!.data.startDate}`, unspentResponse);
    setBusy(false); setAwards(left.ok ? { read: left.data, error: "" } : { read: null, error: left.error });
    setRuns({ dated: dated!.data, plan: plan!.data });
  }
  async function calculate(form: FormData) {
    const { digits } = runs!.dated, reserve = toUnits(field(form, "reserve"), digits), restricted = toUnits(field(form, "restricted"), digits), amounts = ideas.map(row => toUnits(row.amount, digits));
    if (reserve === null || restricted === null || amounts.some(row => row === null)) return setProblem(`Enter each amount as a number with at most ${digits} decimals.`);
    const classes = (which: "dated" | "plan") => runs![which].receipts.map(row => ({ eventId: row.id, state: field(form, `${which}-${row.id}-state`), restriction: field(form, `${which}-${row.id}-restriction`), instrument: field(form, `${which}-${row.id}-instrument`) }));
    setProblem(""); setBusy(true); onError("");
    const datedReceipts = classes("dated"), result = await send(`${base}/gaps`, gapResponse, { datedRunId: ids.dated, planRunId: planId, entityId: field(form, "entity"), cutoff: field(form, "cutoff"), start: field(form, "start"), reserveMinor: reserve, restrictedOpeningMinor: restricted, restrictedOpeningSource: field(form, "source") || "none",
      datedReceipts, planReceipts: planId === ids.dated ? datedReceipts : classes("plan"), // Money that arrives on a day counts after that day's payments, as every receipt here does.
      contributions: ideas.map((row, i) => ({ id: row.id.trim(), date: row.date, order: 9999, instrument: row.instrument, amountMinor: amounts[i], sourceRef: "hypothetical" })) });
    setBusy(false);
    if (result.ok) await onDone(result.data); else onError(result.error);
  }
  return <div className="col">
    <form className="col" onSubmit={submit(read)}>
      <Text label="Dated cash result (run identifier)" value={ids.dated} onChange={dated => change({ dated: dated.trim() })} />
      <Text label="Longer plan it must agree with, if there is one (run identifier)" required={false} value={ids.plan} onChange={plan => change({ plan: plan.trim() })} />
      {!runs && <button className="btn wrap" disabled={busy}>Read these results</button>}</form>
    {runs && <form className="col" onSubmit={submit(calculate)}>
      <label className="col sm">Company or unit<input className="btn" name="entity" required maxLength={128} pattern="[A-Za-z0-9][A-Za-z0-9._:\-]*" placeholder="Letters, digits and dashes" /></label>
      <label className="col sm">First of the 91 days<input className="btn" type="date" name="start" required /></label>
      <label className="col sm">Information from this day or earlier<input className="btn" type="date" name="cutoff" required /></label>
      <label className="col sm">Reserve to keep in {runs.dated.currency}<input className="btn" name="reserve" inputMode="decimal" required /></label>
      <label className="col sm">Cash at the start that may not be spent on this, in {runs.dated.currency}<input className="btn" name="restricted" inputMode="decimal" defaultValue={apart ? cashAmountText(apart.minor, runs.dated.digits) : ""} required /></label>
      <AwardsAtStart apart={apart} read={awards.read} error={awards.error} runs={runs.dated} />
      <label className="col sm">Where that restriction is recorded<input className="btn" name="source" defaultValue={apart?.source} maxLength={128} pattern="[A-Za-z0-9][A-Za-z0-9._:\-]*" placeholder="For example bank-letter-3" /></label>
      {(planId === ids.dated ? ["dated"] as const : ["dated", "plan"] as const).flatMap(which => runs[which].receipts.map(row => <fieldset key={`${which}-${row.id}`} className="col sm"><legend className="b">{which === "plan" ? "Plan: " : ""}{row.id}, {formatMinor(row.amountMinor, runs[which].digits, runs[which].currency)} on {row.date}</legend>
        <Choice label="How certain is it?" name={`${which}-${row.id}-state`} options={RECEIPT_STATE} empty="Choose" /><Choice label="Where does it come from?" name={`${which}-${row.id}-instrument`} options={INSTRUMENT} empty="Choose" />
        <Choice label="What may it pay for?" name={`${which}-${row.id}-restriction`} options={{ unrestricted: "Anything", restricted: "Only a stated purpose" }} empty="Choose" /></fieldset>))}
      <Entries title="What if this money arrived?" one="Idea" rows={ideas} onChange={setIdeas} blank={(): WhatIf => ({ id: "", date: "", amount: "", instrument: "" })}>{(row, set) => <>
        <Text label="Name" value={row.id} maxLength={128} pattern="[A-Za-z0-9][A-Za-z0-9._:\-]*" onChange={id => set({ id })} /><Choice label="Kind" options={INSTRUMENT} empty="Choose" value={row.instrument} onChange={instrument => set({ instrument })} />
        <Text label={`Amount in ${runs.dated.currency}`} value={row.amount} inputMode="decimal" onChange={amount => set({ amount })} /><Text label="Day it arrives" type="date" value={row.date} onChange={date => set({ date })} /></>}</Entries>
      {problem && <p className="sm" role="alert">{problem}</p>}
      <button className="btn p wrap" disabled={busy}>Calculate and store</button></form>}
  </div>;
}
