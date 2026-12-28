"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cashCall, formatMinor } from "@/lib/m8/authorized-cash";
import { BLOCKED, blankOption, comparisonResponse, comparisonsResponse, FEE, formOfOption, givenAway, KIND, OPEN, optionOf, YES, type OptionForm, type StoredComparison } from "@/lib/m8/financing-comparison";
import type { StoredGap } from "@/lib/m8/funding-records";
import { Table } from "./dataset-parts";
import { Choice, Entries, submit, Text, useSend, utc } from "./funding-parts";

const name = { maxLength: 128, pattern: "[A-Za-z0-9][A-Za-z0-9._:\\-]*", placeholder: "Letters, digits and dashes" };

/** #1568: a grant, a credit or new shares side by side, against one stored gap. The service compares; nothing here changes the gap. */
export function FinancingComparison({ base, gap, onError, onLost }: { base: string; gap: StoredGap; onError: (code: string) => void; onLost: () => void }) {
  const path = `${base}/gaps/${gap.id}/comparisons`, send = useSend(), { currency, minorDigits: digits, entityId } = gap.gap.sources.dated, blank = () => blankOption(entityId, currency);
  const [stored, setStored] = useState<StoredComparison[]>([]), [openId, setOpenId] = useState(""), [forms, setForms] = useState<OptionForm[]>([blank()]), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false), [writing, setWriting] = useState(false), open = stored.find(row => row.id === openId);
  // The gap itself could not be shown any more either, so the page takes it off.
  const parent = useRef({ onError, onLost }); useEffect(() => { parent.current = { onError, onLost }; });
  const failed = useCallback((result: { status: number; error: string }) => { parent.current.onError(result.error); if ([401, 403, 404].includes(result.status) || /^funding_gap_(run|data|source)/.test(result.error)) parent.current.onLost(); }, []);
  const read = useCallback(async () => { const result = await cashCall(path, comparisonsResponse); if (result.ok) setStored(result.data.comparisons); else failed(result); }, [path, failed]);
  useEffect(() => { void read(); }, [read]);
  async function compare() {
    const made = forms.map(form => optionOf(form, digits)), wrong = made.find(row => "problem" in row);
    if (wrong && "problem" in wrong) return setProblem(wrong.problem);
    if (new Set(forms.map(form => form.id)).size !== forms.length) return setProblem("Give each way its own name.");
    setProblem(""); setBusy(true); onError("");
    const result = await send(path, comparisonResponse, { options: made.flatMap(row => "option" in row ? [row.option] : []) });
    setBusy(false);
    if (!result.ok) return failed(result);
    setStored(rows => [...rows.filter(row => row.id !== result.data.id), result.data]); setOpenId(result.data.id); setWriting(false);
  }
  return <section className="col" aria-label="Ways to close it" style={{ minWidth: 0 }}><h3 className="b">Ways to close it</h3><p className="sm">Compare what a grant, a credit or new shares would do. These are your entries, not offers. The calculation above stays as it is.</p>
    {stored.length > 0 && <ul className="sm col" aria-label="Comparisons">{stored.map(row => <li key={row.id}><button type="button" className="btn s wrap" aria-pressed={openId === row.id} onClick={() => setOpenId(openId === row.id ? "" : row.id)}>{row.options.map(option => option.id).join(", ")}</button> {utc(row.madeAt)}</li>)}</ul>}
    {open && <><Result stored={open} /><button type="button" className="btn wrap" onClick={() => { setForms(open.options.map(option => formOfOption(option, digits))); setProblem(""); setWriting(true); }}>Change these terms and compare again</button></>}
    <details open={writing} onToggle={event => setWriting(event.currentTarget.open)}><summary className="sm b">Compare ways to close it</summary><form className="col" aria-label="Compare ways to close it" onSubmit={submit(compare)}>
      <Entries title="Ways" one="Way" rows={forms} blank={blank} least={1} onChange={setForms}>{(row, set) => <>
        <Text label="Name" value={row.id} onChange={id => set({ id })} {...name} /><Choice label="Kind" options={KIND} empty="Choose" value={row.instrument} onChange={instrument => set({ instrument: instrument as OptionForm["instrument"] })} />
        <Text label="Where the terms come from" value={row.source} maxLength={200} placeholder="For example term sheet 3, or a guess" onChange={source => set({ source })} />
        <Text label="For the company or unit" value={row.entityId} onChange={entity => set({ entityId: entity })} {...name} /><Text label="Currency" value={row.currency} pattern="[A-Za-z]{3}" onChange={value => set({ currency: value })} />
        <Text label="Amount" value={row.amount} inputMode="decimal" onChange={amount => set({ amount })} /><Text label="Paid out on" type="date" value={row.expectedOn} onChange={expectedOn => set({ expectedOn })} /><Text label="Days until it can be spent" type="number" min={0} max={365} value={row.settlementDays} onChange={settlementDays => set({ settlementDays })} />
        {row.instrument === "grant" && <><Choice label="Is it awarded?" options={YES} empty="Choose" value={row.awarded} onChange={awarded => set({ awarded })} /><Choice label="May it pay only for something else?" options={YES} empty="Choose" value={row.restricted} onChange={restricted => set({ restricted })} /></>}
        {row.instrument === "credit" && <><Text label="Owed already" value={row.owed} inputMode="decimal" onChange={owed => set({ owed })} /><Text label="Most the company may owe, if there is a limit" required={false} value={row.limit} inputMode="decimal" onChange={limit => set({ limit })} />
          <Entries title="Repayments" one="Repayment" rows={row.repayments} blank={() => ({ paidOn: "", principal: "", cost: "0" })} onChange={repayments => set({ repayments })}>{(item, change) => <><Text label="Day" type="date" value={item.paidOn} onChange={paidOn => change({ paidOn })} /><Text label="Amount paid back" value={item.principal} inputMode="decimal" onChange={principal => change({ principal })} /><Text label="Interest and costs" value={item.cost} inputMode="decimal" onChange={cost => change({ cost })} /></>}</Entries></>}
        {row.instrument === "equity" && <><Text label="Shares before, with all options" value={row.sharesBefore} inputMode="numeric" onChange={sharesBefore => set({ sharesBefore })} /><Text label="New shares" value={row.sharesIssued} inputMode="numeric" onChange={sharesIssued => set({ sharesIssued })} /><Text label="Most of the company to give away in %, if there is a limit" required={false} value={row.maxDilution} inputMode="decimal" onChange={maxDilution => set({ maxDilution })} /></>}
        <Entries title="Fees" one="Fee" rows={row.fees} blank={() => ({ amount: "", when: "kept_back" as const, paidOn: "" })} onChange={fees => set({ fees })}>{(item, change) => <><Text label="Fee amount" value={item.amount} inputMode="decimal" onChange={amount => change({ amount })} /><Choice label="How it is paid" options={FEE} value={item.when} onChange={when => change({ when: when as keyof typeof FEE })} />{item.when === "day" && <Text label="Fee paid on" type="date" value={item.paidOn} onChange={paidOn => change({ paidOn })} />}</>}</Entries></>}</Entries>
      {problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p wrap" disabled={busy}>Compare and store</button></form></details></section>;
}

function Result({ stored: { comparison, options } }: { stored: StoredComparison }) {
  const money = (minor: string) => formatMinor(minor, comparison.minorDigits, comparison.currency), none = "Not calculated";
  return <div className="col" data-testid="comparison" style={{ minWidth: 0 }}>
    <p className="sm">{comparison.firstBreachOn === null ? "Nothing is missing in this calculation." : comparison.lastUsefulDay === null ? `${money(comparison.neededMinor)} is missing from the first day, so money that arrives later cannot prevent it.` : `One payment of ${money(comparison.neededMinor)} by ${comparison.lastUsefulDay} closes the gap. Money that arrives later does not repair the shortfall that starts on ${comparison.firstBreachOn}.`}</p>
    <Table label="Comparison" head={["Way", "Can be spent from", "Still missing", "Lowest balance", "Costs in the 91 days", "Owed at the end", "Given away"]} rows={comparison.options.map(row => [row.id, row.arrivesOn, row.figures ? money(row.figures.stillNeededMinor) : none, row.figures ? `${money(row.figures.minimum.balanceMinor)} on ${row.figures.minimum.date}` : none,
      row.figures ? money((BigInt(row.figures.keptBackMinor) + BigInt(row.figures.costsInWindowMinor)).toString()) : none, row.figures?.owedAtEndMinor ? money(row.figures.owedAtEndMinor) : "None", row.dilution ? givenAway(row.dilution) : "None"])} />
    <ul className="sm col" aria-label="Results">{comparison.options.map(row => <li key={row.id}><b>{row.id}</b> ({KIND[row.instrument]}, {options.find(option => option.id === row.id)?.source}): {row.closes ? "closes the gap." : "does not close the gap."}{row.blocked.length > 0 && ` ${row.blocked.map(code => BLOCKED[code]).join(" ")}`}{row.open.length > 0 && <> Still open: {row.open.map(code => OPEN[code]).join(" ")}</>}
      {row.figures && row.figures.costsLaterMinor !== "0" && ` ${money(row.figures.costsLaterMinor)} of costs come after the 91 days.`}</li>)}</ul>
    <p className="xs mu" style={{ overflowWrap: "anywhere" }}>SHA-256 of the comparison <code>{comparison.comparisonSha256}</code></p></div>;
}
