"use client";

import { useCallback, useEffect, useState } from "react";
import { cashAmountText, cashCall, formatMinor } from "@/lib/m8/authorized-cash";
import { accountsResponse, copyResponse, HIDDEN, HIDE, NOT_COUNTED, REPORT_KIND, REPORT_STATE, verifyCopy, type Accounts, type AwardView, type ExpenseView, type ReportView } from "@/lib/m8/award-accounts";
import { DUTY, explainFunding, toUnits } from "@/lib/m8/funding-records";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { Table } from "./dataset-parts";
import { Choice, DocumentDigest, Entries, field, submit, Text, useSend, utc } from "./funding-parts";
import { StatePanel } from "./state-panel";

type Part = "terms" | "receipts" | "expenses" | "charges" | "reports" | "reviews";
type Shared = { data: Accounts; busy: boolean; save: (part: Part, body: unknown, done: string) => Promise<boolean> };
const name = { maxLength: 128, pattern: "[A-Za-z0-9_\\-]+", placeholder: "Letters, digits and dashes" };
const problemText = (code: string) => NOT_COUNTED[code as keyof typeof NOT_COUNTED] ?? explainFunding(code);
const Input = ({ label, name: key, ...rest }: { label: string; name: string } & React.InputHTMLAttributes<HTMLInputElement>) => <label className="col sm">{label}<input className="btn" name={key} required maxLength={200} {...rest} /></label>;

/** #1573: the money side of an award. It pays nobody, sends nothing and never adds to cash. */
export function AwardAccounts() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null), [projectId, setProjectId] = useState(""), [error, setError] = useState("");
  useEffect(() => { void listProjects().then(result => { setProjects(result.ok ? result.projects : []); if (!result.ok) setError(result.error); }); }, []);
  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <section className="card col"><label className="col sm">Project<select className="btn" value={projectId} disabled={!projects} onChange={event => { setProjectId(event.target.value); setError(""); }}>
      <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : "No project available to you"}</option>{projects?.map(row => <option key={row.id} value={row.id}>{row.name ?? row.id}</option>)}</select></label></section>
    {error && <div role="alert"><StatePanel title="Not done" tone="error">{explainFunding(error)}</StatePanel></div>}
    {projectId && <ProjectAwards key={projectId} base={`/v1/projects/${encodeURIComponent(projectId)}/funding/awards`} />}
  </div>;
}

function ProjectAwards({ base }: { base: string }) {
  const send = useSend(), [data, setData] = useState<Accounts | null>(null), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const read = useCallback(async () => { const result = await cashCall(base, accountsResponse); setData(result.ok ? result.data : null); return result.ok ? "" : result.error; }, [base]);
  useEffect(() => { void read().then(setError); }, [read]);
  /** Someone who lost access keeps nothing on the page. */
  const failed = async (code: string, status: number) => { setError(code); if ([401, 403, 404].includes(status)) await read(); };
  const save: Shared["save"] = async (part, body, done) => {
    setBusy(true); setError(""); setMessage("");
    const result = await send(`${base}/${part}`, accountsResponse, body);
    setBusy(false);
    if (result.ok) { setData(result.data); setMessage(done); return true; }
    await failed(result.error, result.status); return false;
  };
  async function copy(report: ReportView, recipientId: string, hide: string[]) {
    setBusy(true); setError(""); setMessage("");
    const result = await send(`${base}/copies`, copyResponse, { reportId: report.id, version: report.version, packSha256: report.packSha256, recipientId, hide });
    if (!result.ok) await failed(result.error, result.status);
    else if (!await verifyCopy(result.data.bytes, result.data.sha256)) setError("unexpected_response_shape");
    else {
      const link = document.createElement("a"), address = URL.createObjectURL(new Blob([result.data.bytes], { type: "application/json" }));
      link.href = address; link.download = `${report.id}-${recipientId}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(address), 1000);
      setData(result.data.accounts); setMessage("File saved on your computer. Nothing was sent.");
    }
    setBusy(false);
  }
  const shared = data && { data, busy, save };
  return <>
    <div role="alert">{error && <StatePanel title="Not done" tone="error">{explainFunding(error)}</StatePanel>}</div>
    <p role="status" className="sm">{message}</p>
    {!data && !error && <p className="sm mu">Loading…</p>}
    {shared && (shared.data.awards.length === 0 ? <StatePanel title="No award yet" action={{ href: "/funding/applications", label: "Funding needs and applications" }}>An award appears here once the funder&apos;s answer is recorded with its application.</StatePanel> : <>
      {shared.data.awards.map(award => <Award key={award.applicationId} award={award} {...shared} />)}
      <Costs {...shared} /><Reports {...shared} onCopy={copy} /></>)}
  </>;
}

const moneyOf = (currency: string, digits: number) => (minor: string) => formatMinor(minor, digits, currency);
function Award({ award, ...shared }: { award: AwardView } & Shared) {
  const { data } = shared, { figures, terms } = award, digits = terms?.minorDigits ?? 2, money = moneyOf(award.currency, digits), receipts = data.receipts.filter(row => row.applicationId === award.applicationId);
  return <section className="card col" aria-label={`Award ${award.applicationId}`} style={{ minWidth: 0 }}><h2 className="b">Award {award.applicationId}</h2>
    {award.problem && <StatePanel title="No figures now" tone="warning" headingLevel={3}>{problemText(award.problem)}</StatePanel>}
    {figures && <><dl className="kvs sm"><dt>Promised</dt><dd>{money(figures.award.documentedAwardMinor)}</dd><dt>Arrived</dt><dd>{money(figures.award.settledReceiptsMinor)}</dd><dt>Still to come</dt><dd>{money(figures.award.outstandingMinor)}{figures.holdbackMinor !== "0" && `, of which ${money(figures.holdbackMinor)} only at the end`}</dd>
      <dt>Spent under the award</dt><dd>{money(figures.award.eligibleSpendMinor)}</dd><dt>Arrived and not spent</dt><dd>{money(figures.award.unspentReceiptsMinor)}</dd>{figures.award.eligibleSpendAheadOfReceiptsMinor !== "0" && <><dt>Spent before it arrived</dt><dd>{money(figures.award.eligibleSpendAheadOfReceiptsMinor)}</dd></>}</dl>
      <p className="sm">{figures.award.unspentReceiptsMinor === "0" ? "No money from this award is left." : `The ${money(figures.award.unspentReceiptsMinor)} left may only be spent on this award, not on other salaries or bills. When you calculate a funding need, enter it as cash that may not be spent.`}</p>
      <Table label={`Budget of ${award.applicationId}`} head={["Kind of cost", "Budget", "Spent", "Left"]} rows={figures.budget.map(row => [row.category, money(row.budgetMinor), money(row.spentMinor), money(row.leftMinor)])} />
      {figures.open.length > 0 && <StatePanel title="Not counted" tone="warning" headingLevel={3}><ul>{figures.open.map(row => <li key={row.expenseId}>{row.expenseId}, {money(row.amountMinor)}: {problemText(row.reason)}</li>)}</ul></StatePanel>}</>}
    {award.obligations.length > 0 && <><h3 className="b sm">What the award requires</h3><ul className="sm" aria-label={`Requirements of ${award.applicationId}`}>{award.obligations.map(row => <li key={row.obligationId}>{row.obligationId}, due {row.dueOn}: {DUTY[row.state]}{row.missing.length > 0 && `. Missing: ${row.missing.join(", ")}`}</li>)}</ul></>}
    {receipts.length > 0 && <Table label={`Receipts of ${award.applicationId}`} head={["Receipt", "Day", "Amount", "Bank reference", ""]} rows={receipts.map(row => [row.id, row.date, money(row.amountMinor), row.settlementRef, row.voided ? "Taken back" : data.may.write ? <button key="void" type="button" className="btn s" disabled={shared.busy} aria-label={`Take back ${row.id}`} onClick={() => { const { version, ...rest } = row; void shared.save("receipts", { ...rest, after: version, voided: true }, "The receipt is taken back."); }}>It was a mistake</button> : "Counted"])} />}
    {data.may.write && !award.disputed && award.termsDigest && <details><summary className="sm b">{terms ? "Change the money terms" : "Enter the money terms"}</summary><TermsForm key={`${terms?.version} ${award.termsDigest}`} award={award} {...shared} /></details>}
    {data.may.write && !award.problem && <details key={receipts.length}><summary className="sm b">Record money that arrived</summary><ReceiptForm award={award} {...shared} /></details>}
  </section>;
}

function TermsForm({ award, busy, save }: { award: AwardView } & Shared) {
  const terms = award.terms, [digits, setDigits] = useState(String(terms?.minorDigits ?? 2)), [rows, setRows] = useState(terms?.categories.map(row => ({ id: row.id, amount: cashAmountText(row.budgetMinor, terms.minorDigits) })) ?? [{ id: "", amount: "" }]), [problem, setProblem] = useState("");
  return <form className="col" onSubmit={submit(async form => {
    const minorDigits = Number(digits), holdbackMinor = toUnits(field(form, "holdback"), minorDigits), amounts = rows.map(row => toUnits(row.amount, minorDigits));
    if (holdbackMinor === null || amounts.some(row => row === null || row === "0")) return setProblem(`Enter each amount as a number above zero with at most ${minorDigits} decimals. What is paid at the end may be zero.`);
    if (new Set(rows.map(row => row.id)).size !== rows.length || !rows.length) return setProblem("Enter each kind of cost once.");
    if (field(form, "from") >= field(form, "until")) return setProblem("The first day has to be before the day it ends.");
    setProblem(""); await save("terms", { applicationId: award.applicationId, after: terms?.version ?? 0, termsDigest: award.termsDigest, minorDigits, eligibleFrom: field(form, "from"), eligibleUntil: field(form, "until"), categories: rows.map((row, i) => ({ id: row.id, budgetMinor: amounts[i] })), holdbackMinor }, "Money terms saved.");
  })}><p className="sm">Copy them from the terms that were accepted. The amount of the award stays as the funder gave it.</p>
    <Input label="Costs count from" name="from" type="date" defaultValue={terms?.eligibleFrom} /><Input label="Costs no longer count from" name="until" type="date" defaultValue={terms?.eligibleUntil} /><Text label={`Decimals of ${award.currency}`} type="number" min={0} max={4} value={digits} onChange={setDigits} />
    <Entries title="What it pays for" one="Kind of cost" rows={rows} blank={() => ({ id: "", amount: "" })} onChange={setRows} least={1}>{(row, set) => <><Text label="Name" value={row.id} onChange={id => set({ id })} {...name} /><Text label={`Budget in ${award.currency}`} value={row.amount} onChange={amount => set({ amount })} inputMode="decimal" /></>}</Entries>
    <Input label={`Paid only at the end, in ${award.currency}`} name="holdback" inputMode="decimal" defaultValue={terms ? cashAmountText(terms.holdbackMinor, terms.minorDigits) : "0"} />{problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p" disabled={busy}>Save the money terms</button></form>;
}
function ReceiptForm({ award, busy, save }: { award: AwardView } & Shared) {
  const digits = award.terms!.minorDigits, [problem, setProblem] = useState("");
  return <form className="col" onSubmit={submit(async form => {
    const amountMinor = toUnits(field(form, "amount"), digits); if (amountMinor === null || amountMinor === "0") return setProblem(`Enter the amount as a number above zero with at most ${digits} decimals.`);
    setProblem(""); await save("receipts", { id: field(form, "id"), after: 0, applicationId: award.applicationId, date: field(form, "date"), amountMinor, settlementRef: field(form, "reference"), evidenceSha256: field(form, "evidence"), voided: false }, "Receipt recorded.");
  })}><Input label="Name of this receipt" name="id" {...name} /><Input label="Day it arrived" name="date" type="date" /><Input label={`Amount in ${award.currency}`} name="amount" inputMode="decimal" /><Input label="Reference of the bank" name="reference" {...name} /><DocumentDigest label="Bank document" name="evidence" />{problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p" disabled={busy}>Record this receipt</button></form>;
}

function Costs(shared: Shared) {
  const { data } = shared, [openId, setOpenId] = useState(""), open = data.expenses.find(row => row.id === openId);
  return <section className="card col" aria-labelledby="costs" style={{ minWidth: 0 }}><h2 className="b" id="costs">Costs</h2><p className="sm">One cost can be split between awards, but never charged twice.</p>
    {data.expenses.length === 0 ? <p className="sm mu">No cost yet.</p> : <Table label="Costs" head={["Cost", "Day", "Kind", "An award may pay", "Charged", "Left", "State"]} rows={data.expenses.map(row => { const money = moneyOf(row.currency, row.minorDigits); return [<button key="open" type="button" className="btn s wrap" style={{ minWidth: 120 }} aria-pressed={openId === row.id} onClick={() => setOpenId(openId === row.id ? "" : row.id)}>{row.id}: {row.description}</button>, row.date, row.category, money(row.eligibleMinor), money(row.chargedMinor), money(row.leftMinor), row.withdrawn ? "Withdrawn" : row.version > 1 ? `Corrected, version ${row.version}` : "First version"]; })} />}
    {open && <OpenCost key={`${open.id} ${open.version} ${data.charges.map(row => row.version).join()}`} cost={open} {...shared} />}
    {data.may.write && <details key={data.expenses.length}><summary className="sm b">Add a cost</summary><CostForm {...shared} /></details>}
  </section>;
}
function CostForm({ before, data, busy, save }: { before?: ExpenseView } & Shared) {
  const [problem, setProblem] = useState(""), first = data.awards.find(row => row.terms);
  return <form className="col" onSubmit={submit(async form => {
    const minorDigits = Number(field(form, "digits")), eligibleMinor = toUnits(field(form, "amount"), minorDigits); if (eligibleMinor === null) return setProblem(`Enter the amount as a number with at most ${minorDigits} decimals.`);
    setProblem(""); await save("expenses", { id: before?.id ?? field(form, "id"), after: before?.version ?? 0, date: field(form, "date"), category: field(form, "category"), description: field(form, "description"), currency: field(form, "currency").toUpperCase(), minorDigits, eligibleMinor, evidenceSha256: field(form, "evidence"), withdrawn: false }, before ? "Corrected. Enter again what each award pays." : "Cost recorded.");
  })}>{!before && <Input label="Name of this cost" name="id" {...name} />}<Input label="What it was for" name="description" defaultValue={before?.description} /><Input label="Day it was paid" name="date" type="date" defaultValue={before?.date} />
    <Input label="Kind of cost" name="category" defaultValue={before?.category} list="kinds" {...name} /><datalist id="kinds">{[...new Set(data.awards.flatMap(row => row.terms?.categories.map(item => item.id) ?? []))].map(id => <option key={id} value={id} />)}</datalist>
    <Input label="Currency" name="currency" pattern="[A-Za-z]{3}" defaultValue={before?.currency ?? first?.currency} /><Input label="Decimals" name="digits" type="number" min={0} max={4} defaultValue={before?.minorDigits ?? first?.terms?.minorDigits ?? 2} /><Input label="Part that an award may pay" name="amount" inputMode="decimal" defaultValue={before ? cashAmountText(before.eligibleMinor, before.minorDigits) : ""} />
    <DocumentDigest label="Paid invoice" name="evidence" />{problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p" disabled={busy}>{before ? "Save the correction" : "Record this cost"}</button></form>;
}
function OpenCost({ cost, ...shared }: { cost: ExpenseView } & Shared) {
  const { data, busy, save } = shared, money = moneyOf(cost.currency, cost.minorDigits), charges = data.charges.filter(row => row.expenseId === cost.id && row.amountMinor !== "0"), [problem, setProblem] = useState(""), open = data.awards.filter(row => !row.problem);
  return <section className="col" aria-label={`Cost ${cost.id}`}><h3 className="b">{cost.id}: {cost.description}</h3>
    {charges.length > 0 ? <ul className="sm" aria-label="Paid by">{charges.map(row => <li key={row.applicationId}>{row.applicationId}: {money(row.amountMinor)}{row.problem && `. Not counted. ${problemText(row.problem)}`}</li>)}</ul> : <p className="sm mu">No award pays for it yet.</p>}
    {data.may.write && <>{!cost.withdrawn && open.length > 0 && <form className="col" onSubmit={submit(async form => {
      const amountMinor = toUnits(field(form, "amount"), cost.minorDigits), applicationId = field(form, "award"); if (amountMinor === null) return setProblem(`Enter the amount as a number with at most ${cost.minorDigits} decimals.`);
      setProblem(""); await save("charges", { applicationId, expenseId: cost.id, after: data.charges.find(row => row.applicationId === applicationId && row.expenseId === cost.id)?.version ?? 0, expenseVersion: cost.version, amountMinor }, amountMinor === "0" ? "This award no longer pays for it." : "Charged to the award.");
    })}><Choice label="Award" name="award" options={Object.fromEntries(open.map(row => [row.applicationId, row.applicationId]))} /><Input label={`Amount this award pays in ${cost.currency}, 0 for none`} name="amount" inputMode="decimal" />{problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p" disabled={busy}>Charge it to this award</button></form>}
      <details><summary className="sm b">Correct this cost</summary><CostForm before={cost} {...shared} /></details>
      {!cost.withdrawn && <button type="button" className="btn s wrap" disabled={busy} onClick={() => { const { version, chargedMinor: _charged, leftMinor: _left, ...rest } = cost; void save("expenses", { ...rest, after: version, withdrawn: true }, "Withdrawn. It no longer counts under any award."); }}>The document may no longer be used</button>}</>}
  </section>;
}

function Reports({ onCopy, ...shared }: Shared & { onCopy: (report: ReportView, recipientId: string, hide: string[]) => Promise<void> }) {
  const { data } = shared, [openId, setOpenId] = useState(""), open = data.reports.find(row => row.id === openId), ready = data.awards.some(row => !row.problem);
  return <section className="card col" aria-labelledby="reports" style={{ minWidth: 0 }}><h2 className="b" id="reports">Reports for a funder</h2><p className="sm">A second person approves a report. Making its file sends nothing and proves no delivery.</p>
    {data.reports.length === 0 ? <p className="sm mu">No report yet.</p> : <ul className="sm col" aria-label="Reports">{data.reports.map(row => <li key={row.id}><button type="button" className="btn s wrap" aria-pressed={openId === row.id} onClick={() => setOpenId(openId === row.id ? "" : row.id)}>{row.id}</button> {row.pack.applicationId}, {row.pack.from} to {row.pack.through}. {REPORT_STATE[row.state]}{row.state === "waiting" && row.outdated ? ". The entries behind it changed: save it again" : ""}</li>)}</ul>}
    {open && <OpenReport key={`${open.id} ${open.version} ${open.state}`} report={open} {...shared} onCopy={onCopy} />}
    {data.may.write && ready && <details key={data.reports.length}><summary className="sm b">Prepare a report</summary><ReportForm {...shared} /></details>}
  </section>;
}
function ReportForm({ before, data, busy, save }: { before?: ReportView } & Shared) {
  const people = Object.fromEntries((data.people ?? []).map(row => [row.userId, row.name])), [actions, setActions] = useState(before?.pack.actions.map(row => ({ ...row, ownerId: people[row.ownerId] ? row.ownerId : "" })) ?? []), [problem, setProblem] = useState("");
  return <form className="col" onSubmit={submit(async form => {
    const from = field(form, "from"), through = field(form, "through"); if (from > through) return setProblem("The first day is after the last."); setProblem("");
    await save("reports", { id: before?.id ?? field(form, "id"), after: before?.version ?? 0, applicationId: before?.pack.applicationId ?? field(form, "award"), kind: field(form, "kind"), from, through, summary: field(form, "summary"), actions }, "Report saved. A second person has to approve it.");
  })}>{!before && <><Input label="Name of this report" name="id" {...name} /><Choice label="Award of the report" name="award" options={Object.fromEntries(data.awards.filter(row => !row.problem).map(row => [row.applicationId, row.applicationId]))} /></>}
    <Choice label="Kind of report" name="kind" options={REPORT_KIND} value={before?.pack.kind} /><Input label="First day of the report" name="from" type="date" defaultValue={before?.pack.from} /><Input label="Last day of the report" name="through" type="date" max={data.on} defaultValue={before?.pack.through} />
    <label className="col sm">What happened<textarea className="btn" name="summary" required maxLength={2000} rows={3} defaultValue={before?.pack.summary} /></label>
    <Entries title="Next steps" one="Step" rows={actions} blank={() => ({ text: "", ownerId: data.readerId, dueOn: "" })} onChange={setActions}>{(row, set) => <><Text label="What has to be done" value={row.text} onChange={text => set({ text })} maxLength={2000} /><Choice label="Who does it" options={people} value={row.ownerId} onChange={ownerId => set({ ownerId })} empty="Choose a person" /><Text label="By" type="date" value={row.dueOn} onChange={dueOn => set({ dueOn })} /></>}</Entries>
    {problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p" disabled={busy}>{before ? "Save this version" : "Save this report"}</button></form>;
}
function OpenReport({ report, onCopy, ...shared }: { report: ReportView; onCopy: (report: ReportView, recipientId: string, hide: string[]) => Promise<void> } & Shared) {
  const { data, busy, save } = shared, { pack } = report, { figures } = pack, money = moneyOf(figures.award.currency, figures.award.minorDigits), person = (userId: string) => userId === data.readerId ? "You" : data.people?.find(row => row.userId === userId)?.name ?? userId, award = data.awards.find(row => row.applicationId === pack.applicationId);
  return <section className="col" aria-label={`Report ${report.id}`} style={{ minWidth: 0 }}><h3 className="b">{report.id}, version {report.version}</h3>
    {report.outdated && <StatePanel title="Out of date" tone="warning" headingLevel={4}>The entries behind this report changed. What is shown is what it said. Save a new version and have it approved again.</StatePanel>}
    <p className="sm" style={{ overflowWrap: "anywhere" }}>{pack.summary}</p>
    <dl className="kvs sm"><dt>Days</dt><dd>{pack.from} to {pack.through}</dd><dt>Kind</dt><dd>{REPORT_KIND[pack.kind]}</dd><dt>Arrived in these days</dt><dd>{money(figures.period.receivedMinor)}</dd><dt>Spent in these days</dt><dd>{money(figures.period.spentMinor)}</dd><dt>Promised</dt><dd>{money(figures.award.documentedAwardMinor)}</dd><dt>Still to come</dt><dd>{money(figures.award.outstandingMinor)}</dd><dt>Arrived and not spent</dt><dd>{money(figures.award.unspentReceiptsMinor)}</dd></dl>
    <Table label="Budget in this report" head={["Kind of cost", "Budget", "Spent", "Left"]} rows={figures.budget.map(row => [row.category, money(row.budgetMinor), money(row.spentMinor), money(row.leftMinor)])} />
    <Table label="Costs in this report" head={["Cost", "Day", "Amount", "Invoice (SHA-256)"]} rows={figures.costs.map(row => [`${row.expenseId}: ${row.description}`, row.date, money(row.amountMinor), <code key="sha">{row.evidenceSha256.slice(0, 12)}</code>])} />
    {(pack.requirements.length > 0 || figures.open.length > 0) && <ul className="sm" aria-label="Open points">{pack.requirements.map(row => <li key={row.obligationId}>{row.obligationId}, due {row.dueOn}: {DUTY[row.state]}{row.missing.length > 0 && `. Missing: ${row.missing.join(", ")}`}</li>)}{figures.open.map(row => <li key={row.expenseId}>{row.expenseId}, {money(row.amountMinor)}, not counted: {problemText(row.reason)}</li>)}</ul>}
    {pack.actions.length > 0 && <ul className="sm" aria-label="Next steps">{pack.actions.map((row, i) => <li key={i}>{row.text}: {person(row.ownerId)}, by {row.dueOn}</li>)}</ul>}
    {report.reviews.length > 0 && <ul className="sm" aria-label="Decisions">{report.reviews.map((row, i) => <li key={i}>Version {row.version}: {row.decision === "approve" ? "approved" : "sent back"} by {person(row.by)}, {utc(row.at)}. {row.reason}</li>)}</ul>}
    {report.copies.length > 0 && <ul className="sm" aria-label="Who has it">{report.copies.map((row, i) => <li key={i}>{row.recipientId}: version {row.version}, file made {utc(row.at)}{row.leftOut.length > 0 && `, without ${row.leftOut.map(item => HIDDEN[item].toLowerCase()).join(", ")}`}. {row.older ? "This file is out of date." : "This is the approved version."}</li>)}</ul>}
    {report.state === "waiting" && report.mayReview && <form className="col" aria-label="Decide on this report" onSubmit={submit(async form => { await save("reviews", { reportId: report.id, version: report.version, packSha256: report.packSha256, decision: field(form, "decision"), reason: field(form, "reason") }, "Decision recorded."); })}>
      <Choice label="Decision" name="decision" options={{ approve: "Approve", return: "Send back" }} empty="Choose" /><label className="col sm">Reason<textarea className="btn" name="reason" required maxLength={2000} rows={2} /></label><button className="btn p" disabled={busy}>Record the decision</button></form>}
    {report.state === "waiting" && !report.mayReview && data.may.write && <p className="sm">Someone else has to approve it: a reviewer with no entry of their own in this report.</p>}
    {report.state === "approved" && data.may.write && <form className="col" aria-label="Make a file" onSubmit={submit(form => onCopy(report, field(form, "recipient"), HIDE.filter(item => form.get(item) === "on")))}>
      <Input label="Recipient (fictional only for now)" name="recipient" defaultValue="fictional-" {...name} pattern="(fictional|synthetic)-[A-Za-z0-9_\-]+" /><fieldset className="col sm"><legend className="b">Leave out for this recipient</legend>{HIDE.map(item => <label key={item} className="row sm"><input type="checkbox" name={item} /> {HIDDEN[item]}</label>)}</fieldset>
      <p className="xs mu">The file names what was left out. It never names the people of this project.</p><button className="btn p" disabled={busy}>Make the file</button></form>}
    {data.may.write && award && !award.problem && <details><summary className="sm b">Save a new version</summary><ReportForm before={report} {...shared} /></details>}
    <p className="xs mu" style={{ overflowWrap: "anywhere" }}>SHA-256 of this version <code>{report.packSha256}</code></p></section>;
}
