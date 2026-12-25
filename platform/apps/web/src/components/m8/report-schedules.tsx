"use client";

import { useEffect, useState, type FormEvent } from "react";
import { cashCall } from "@/lib/m8/authorized-cash";
import { AUDIENCE, explain, idList, scheduleResponse, schedulesResponse, sweepSummary, type Schedule } from "@/lib/m8/institutional-reports";
import { StatePanel } from "./state-panel";
import { usePost } from "./use-report-post";

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const FIGURES = [["opening", "Opening cash"], ["receipts", "Total receipts"], ["payments", "Total payments"], ["closing", "Closing cash"], ["lowest", "Lowest month-end cash"]] as const;
const PERIOD: Record<Schedule["periods"][number]["state"], string> = { issued: "Issued", paused: "Paused", clock_time_skipped: "Not run: the clocks change at that time", not_due: "Not due yet", missed: "Missed", due: "Due now" };
const NOTES: Record<string, string> = { late: "issued late", backfill: "issued after the next month was due", snapshot_changed: "the data changed", empty_period: "no data in this month" };
const at = (iso: string, zone: string) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(new Date(iso));

/** Month-end reports for one project (#1554). A person issues a month from an approved run, or asks for the due months that exactly one approved run covers. Nothing runs on a timer yet. */
export function ReportSchedules({ projectId, onOpen }: { projectId: string; onOpen: (reportId: string) => void }) {
  const base = `/v1/projects/${encodeURIComponent(projectId)}/report-schedules`, post = usePost();
  const [schedules, setSchedules] = useState<Schedule[]>([]), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { let shown = true; void cashCall(base, schedulesResponse).then(result => { if (!shown) return; if (result.ok) setSchedules(result.data.schedules); else setError(result.error); }); return () => { shown = false; }; }, [base]);

  async function send(path: string, body: unknown, done: string) {
    setBusy(true); setError(""); setMessage("");
    const result = await post(path, scheduleResponse, body);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    const next = result.data, refused = next.refused ?? [];
    const said = next.sweep ? `${done} ${sweepSummary(next.sweep)}` : done;
    setSchedules(all => all.some(s => s.scheduleId === next.scheduleId) ? all.map(s => s.scheduleId === next.scheduleId ? next : s) : [...all, next]);
    setMessage(refused.length ? `${said} No copy for ${refused.map(r => `${r.recipientId}: ${explain(r.reason)}`).join(" ")}` : said);
  }
  const submit = (work: (form: FormData) => Promise<void>) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void work(new FormData(event.currentTarget)); };
  const create = (form: FormData) => send(base, { audience: field(form, "audience"), reviewerIds: idList(field(form, "reviewers")), approvalsRequired: idList(field(form, "reviewers")).length, dissent: "blocks", firstPeriod: field(form, "first"), timeZone: field(form, "zone"), localTime: field(form, "time"),
    calendarId: "listed-holidays", holidays: idList(field(form, "holidays")), skippedTime: "shift_forward", repeatedTime: "first", maximumSnapshotAgeHours: Number(field(form, "age")) * 24, paused: false,
    recipients: idList(field(form, "readers")).map(recipientId => ({ recipientId, purpose: field(form, "purpose"), allowedFigureIds: form.getAll("figures").map(String), minimumContributors: 5, validDays: Number(field(form, "days")) })) }, "Schedule saved.");

  return <section className="card col" aria-labelledby="report-schedules" style={{ minWidth: 0 }}>
    <h2 className="b" id="report-schedules">Month-end reports</h2>
    <p className="sm mu">Nothing is issued on a timer or emailed. Each month needs an approved run, a review of the report and an approved copy for each reader.</p>
    <div role="alert">{error && <StatePanel title="Not done" tone="error">{explain(error)}</StatePanel>}</div>
    <p role="status" className="sm">{message}</p>
    {schedules.map(schedule => { const { terms } = schedule, path = `${base}/${schedule.scheduleId}`; return <article key={schedule.scheduleId} className="col" aria-label={`${AUDIENCE[terms.audience] ?? terms.audience} schedule`}>
      <p className="sm"><b>{AUDIENCE[terms.audience] ?? terms.audience}</b> · last working day of the month at {terms.localTime}, {terms.timeZone} · {terms.recipients.length} {terms.recipients.length === 1 ? "reader" : "readers"} · version {schedule.version}{terms.paused && <b> · Paused</b>}</p>
      {schedule.periods.some(p => p.state === "due") && <button type="button" className="btn s wrap" disabled={busy} onClick={() => void send(`${path}/due-periods`, undefined, "Due months checked.")}>Prepare due months that one approved run covers</button>}
      <ul className="sm col" aria-label="Months">{schedule.periods.map(p => <li key={p.period} className="col" data-testid={`period-${p.period}`}>
        <span><b>{p.period}</b> · {PERIOD[p.state]}{p.dueAt && p.state !== "issued" && <> · due {at(p.dueAt, terms.timeZone)}</>}{p.notes.length > 0 && <> · {p.notes.map(n => NOTES[n] ?? n).join(", ")}</>}{p.report && <> · version {p.report.revision} · {p.report.status === "released" ? "Released" : "Not released"}</>}</span>
        {p.report && <>
          <ul aria-label={`Readers for ${p.period}`}>{p.deliveries.map(d => <li key={d.recipientId}><code>{d.recipientId}</code> · {explain(d.state)}</li>)}</ul>
          <span className="row wrap"><button type="button" className="btn s" onClick={() => onOpen(p.reportId!)}>Open the {p.period} report</button>
            {p.report.status === "released" && <button type="button" className="btn s" disabled={busy} onClick={() => void send(`${path}/periods/${p.period}/copies`, {}, "Copies prepared. A reviewer has to approve each one.")}>Prepare readers&apos; copies</button>}</span>
        </>}
        {(p.state === "due" || p.state === "missed") && <details><summary className="sm">Issue {p.period}</summary>
          <form className="col" onSubmit={submit(form => send(`${path}/periods`, { period: p.period, runId: field(form, "runId"), cashReviewId: field(form, "cashReviewId"), backfill: form.has("backfill") }, "Report prepared. Its reviewers can now decide."))}>
            <label className="col sm">Run ID<input className="btn" name="runId" required /></label>
            <label className="col sm">Approved review ID<input className="btn" name="cashReviewId" required /></label>
            {p.state === "missed" && <label className="row sm"><input type="checkbox" name="backfill" required /> This month was missed. Issue it late.</label>}
            <button className="btn wrap" disabled={busy}>Prepare the {p.period} report</button>
          </form></details>}
      </li>)}</ul>
      <details><summary className="sm">{terms.paused ? "Resume" : "Pause"} this schedule</summary>
        <form className="col" onSubmit={submit(form => send(`${path}/versions`, { terms: { ...terms, paused: !terms.paused }, reason: field(form, "reason") }, terms.paused ? "Schedule resumed." : "Schedule paused."))}>
          <label className="col sm">Reason<input className="btn" name="reason" required maxLength={2000} /></label>
          <button className="btn wrap" disabled={busy}>{terms.paused ? "Resume" : "Pause"} schedule</button>
        </form>
        <ul className="xs mu" aria-label="Schedule changes">{schedule.versions.map(v => <li key={v.version}>Version {v.version} · {v.at.slice(0, 10)}{v.paused ? " · paused" : ""}{v.reason && ` · ${v.reason}`}</li>)}</ul></details>
    </article>; })}
    <details><summary className="sm b">Add a schedule</summary>
      <form className="col" onSubmit={submit(create)}>
        <label className="col sm">Audience<select className="btn" name="audience">{Object.entries(AUDIENCE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="col sm">Reviewers&apos; member IDs, at least two. All must approve.<input className="btn" name="reviewers" required /></label>
        <label className="col sm">First month<input className="btn" type="month" name="first" required pattern="[0-9]{4}-[0-9]{2}" placeholder="2027-01" /></label>
        <label className="col sm">Due time<input className="btn" type="time" name="time" required defaultValue="17:00" /></label>
        <label className="col sm">Time zone<input className="btn" name="zone" required defaultValue="America/New_York" /></label>
        <label className="col sm">Holidays, as dates like 2027-12-31<input className="btn" name="holidays" /></label>
        <label className="col sm">Oldest data allowed, in days<input className="btn" type="number" name="age" min={1} max={3660} required defaultValue={31} /></label>
        <label className="col sm">Readers&apos; member IDs<input className="btn" name="readers" required /></label>
        <label className="col sm">What they may use it for<input className="btn" name="purpose" required defaultValue="board-meeting" pattern="[A-Za-z0-9_-]+" /></label>
        <label className="col sm">Days each copy stays open<input className="btn" type="number" name="days" min={1} max={366} required defaultValue={30} /></label>
        <fieldset className="col sm"><legend>Figures they see</legend>{FIGURES.map(([id, label]) => <label key={id} className="row sm"><input type="checkbox" name="figures" value={id} defaultChecked /> {label}</label>)}</fieldset>
        <button className="btn wrap" disabled={busy}>Save schedule</button>
      </form></details>
  </section>;
}
