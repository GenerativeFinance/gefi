"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { z } from "zod";
import { cashCall, formatMinor, projectsResponse } from "@/lib/m8/authorized-cash";
import { acknowledgedResponse, AUDIENCE, copyResponse, explain, idList, inboxResponse, openedResponse, reportResponse, reportsResponse, type InboxCopy, type Projection, type Report } from "@/lib/m8/institutional-reports";
import { StatePanel } from "./state-panel";

const day = (iso: string) => iso.slice(0, 10);
const words = (code: string) => code.replaceAll("_", " ");
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** Send one change. The same entries reuse the same key until the owner answers, so a lost answer cannot record it twice. */
function usePost() {
  const sent = useRef(new Map<string, string>());
  return useCallback(async <T,>(path: string, parse: z.ZodType<T>, body: unknown = {}) => {
    const request = `${path} ${JSON.stringify(body)}`, key = sent.current.get(request) ?? crypto.randomUUID();
    sent.current.set(request, key);
    const result = await cashCall(path, parse, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify(body) });
    if (result.ok || (result.status >= 400 && result.status < 500)) sent.current.delete(request);
    return result;
  }, []);
}

export function InstitutionalReports() {
  const [projects, setProjects] = useState<string[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [reports, setReports] = useState<z.infer<typeof reportsResponse>["reports"]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [preview, setPreview] = useState<z.infer<typeof copyResponse> | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const post = usePost(), selection = useRef(0);
  const base = `/v1/projects/${encodeURIComponent(projectId)}/reports`;

  useEffect(() => { void cashCall("/v1/financial/cash-projects", projectsResponse).then(result => { if (result.ok) setProjects(result.data.projectIds); else { setProjects([]); if (result.status !== 403) setError(result.error); } }); }, []);
  /** A refused read clears what was shown: the reader may no longer be allowed to see it. */
  const refuse = (code: string, status: number) => { setError(code); setMessage(""); if ([401, 403, 404, 410, 503].includes(status) && !code.endsWith("_required")) { setReport(null); setPreview(null); } };

  async function choose(id: string) {
    const epoch = ++selection.current;
    setProjectId(id); setReports([]); setReport(null); setPreview(null); setError(""); setMessage("");
    if (!id) return;
    const result = await cashCall(`/v1/projects/${encodeURIComponent(id)}/reports`, reportsResponse);
    if (selection.current !== epoch) return;
    if (result.ok) setReports(result.data.reports); else refuse(result.error, result.status);
  }
  async function open(reportId: string) {
    const epoch = ++selection.current;
    setError(""); setMessage(""); setPreview(null); setReport(null);
    const result = await cashCall(`${base}/${reportId}`, reportResponse);
    if (selection.current !== epoch) return;
    if (result.ok) setReport(result.data); else refuse(result.error, result.status);
  }
  async function change(path: string, body: unknown, done: string) {
    const epoch = selection.current;
    setBusy(true); setError(""); setMessage("");
    const result = await post(path, reportResponse, body);
    setBusy(false);
    if (selection.current !== epoch) return;
    if (!result.ok) return refuse(result.error, result.status);
    setReport(result.data); setPreview(null); setMessage(done);
    const list = await cashCall(base, reportsResponse);
    if (selection.current === epoch && list.ok) setReports(list.data.reports);
  }
  const submit = (work: (form: FormData) => Promise<void>) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void work(new FormData(event.currentTarget)); };
  const request = (form: FormData, audience: string) => ({ audience, runId: field(form, "runId"), cashReviewId: field(form, "cashReviewId"), reviewerIds: idList(field(form, "reviewers")), approvalsRequired: Number(field(form, "approvals")), dissent: field(form, "dissent") });
  async function previewCopy(copyId: string) {
    const epoch = selection.current, result = await cashCall(`${base}/${report!.reportId}/copies/${copyId}`, copyResponse);
    if (selection.current !== epoch) return;
    if (result.ok) setPreview(result.data); else refuse(result.error, result.status);
  }

  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <RecipientCopies />
    <section className="card col" aria-labelledby="project-reports">
      <h2 className="b" id="project-reports">Reports in a project</h2>
      <label className="col sm">Project
        <select className="btn" value={projectId} disabled={!projects} onChange={event => void choose(event.target.value)}>
          <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : "No project available to you"}</option>
          {projects?.map(id => <option key={id} value={id}>{id}</option>)}
        </select>
      </label>
      {projectId && (reports.length ? <ul className="sm" aria-label="Reports">{reports.map(item => <li key={item.reportId}>
        <button type="button" className="btn s wrap" aria-pressed={report?.reportId === item.reportId} onClick={() => void open(item.reportId)}>{AUDIENCE[item.audience] ?? item.audience} · {day(item.preparedAt)} · version {item.revision}</button>{" "}
        {item.status === "released" ? "Released" : "Not released"}</li>)}</ul> : <p className="sm mu">No reports yet.</p>)}
      {projectId && <details><summary className="sm b">Prepare a report</summary>
        <form className="col" onSubmit={submit(form => change(base, request(form, field(form, "audience")), "Report prepared. Its reviewers can now decide."))}>
          <label className="col sm">Audience<select className="btn" name="audience">{Object.entries(AUDIENCE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <SourceFields />
          <button className="btn p wrap" disabled={busy}>Prepare report</button>
        </form></details>}
    </section>
    <div role="alert">{error && <StatePanel title="Not done" tone="error">{explain(error)}</StatePanel>}</div>
    <p role="status" className="sm">{message}</p>
    {report && <article className="col" style={{ gap: 16, minWidth: 0 }} aria-label="Selected report">
      <section className="card col">
        <h2 className="b">{AUDIENCE[report.audience] ?? report.audience} · version {report.revision}</h2>
        <p className="sm" data-testid="report-status"><b>{report.status === "released" ? "Released" : "Not released"}</b></p>
        {report.blocked.length > 0 && <ul className="sm" aria-label="Why it is not released">{report.blocked.map(code => <li key={code}>{explain(code)}</li>)}</ul>}
        <p className="sm">Every figure comes from run <code>{report.source.runId}</code>. <a href={`/reviews/cash?project=${encodeURIComponent(report.projectId)}&run=${report.source.runId}`}>Open the run</a></p>
        <Figures projection={report.projection} />
        <ul className="xs mu">{report.limitations.map(text => <li key={text}>{text}</li>)}</ul>
      </section>
      <section className="card col" aria-labelledby="report-review">
        <h2 className="b" id="report-review">Review</h2>
        <p className="sm">{report.review.approvals.length} of {report.review.approvalsRequired} required approvals. {report.review.dissentRule === "blocks" ? "One disagreement stops the report." : "A disagreement is recorded and shown with the report."}</p>
        {report.review.decisions.length ? <ul className="sm" aria-label="Decisions">{report.review.decisions.map((d, i) => <li key={i}><code>{d.reviewerId}</code> · {words(d.decision)}{d.counted ? "" : " (reviewer no longer has access)"} · {d.rationale}</li>)}</ul> : <p className="sm mu">No decision yet.</p>}
        {report.review.conditions.length > 0 && <ul className="sm" aria-label="Conditions">{report.review.conditions.map(c => <li key={c.id}>{c.statement} · due {day(c.dueAt)} · {words(c.state)}</li>)}</ul>}
        <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/decisions`, { kind: "decide", subjectDigest: report.subjectDigest, decision: field(form, "decision"), rationale: field(form, "rationale"), conditions: [] }, "Decision recorded."))}>
          <label className="col sm">Your decision on version {report.revision}
            <select className="btn" name="decision" required defaultValue=""><option value="" disabled>Choose</option><option value="approve">Approve</option><option value="request_changes">Ask for changes</option><option value="reject">Reject</option></select></label>
          <label className="col sm">Reason<input className="btn" name="rationale" required maxLength={2000} /></label>
          <button className="btn wrap" disabled={busy}>Record decision</button>
        </form>
      </section>
      <section className="card col" aria-labelledby="report-copies">
        <h2 className="b" id="report-copies">Copies for named readers</h2>
        {report.copies.length ? <ul className="sm col" aria-label="Copies">{report.copies.map(copy => <li key={copy.copyId}>
          <code>{copy.recipientId}</code> · {copy.purpose} · {explain(copy.state)} Opened {copy.openings} {copy.openings === 1 ? "time" : "times"}, refused {copy.refusedOpenings}. {copy.withheld} {copy.withheld === 1 ? "figure" : "figures"} withheld.
          {copy.notice && <b> {copy.notice.state === "waiting" ? "The reader has not yet confirmed the notice." : "The reader confirmed the notice."}</b>}
          <span className="row wrap">
            <button type="button" className="btn s" onClick={() => void previewCopy(copy.copyId)}>See what they get</button>
            {preview?.copyId === copy.copyId && copy.state === "awaiting_copy_approval" && <button type="button" className="btn s p" disabled={busy} onClick={() => void change(`${base}/${report.reportId}/copies/${copy.copyId}/decisions`, { copyDigest: preview.copyDigest, decision: "approve", rationale: "Read in full before approving" }, "Copy approved.")}>Approve this copy</button>}
            {copy.state !== "revoked" && <button type="button" className="btn s" disabled={busy} onClick={() => void change(`${base}/${report.reportId}/copies/${copy.copyId}/revocation`, { reason: "Revoked from the report page" }, "Copy revoked. Files already opened cannot be recalled.")}>Revoke</button>}
          </span>
          {preview?.copyId === copy.copyId && <Figures projection={preview.projection} />}
        </li>)}</ul> : <p className="sm mu">No copies yet.</p>}
        {report.status === "released" && <details><summary className="sm b">Prepare a copy</summary>
          <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/copies`, { recipientId: field(form, "recipientId"), purpose: field(form, "purpose"), expiresAt: `${field(form, "expires")}T23:59:59Z`, allowedFigureIds: form.getAll("figure").map(String), minimumContributors: 2 }, "Copy prepared. A reviewer has to approve it."))}>
            <label className="col sm">Recipient member ID<input className="btn" name="recipientId" required /></label>
            <label className="col sm">Purpose (letters, digits and hyphens)<input className="btn" name="purpose" required pattern="[A-Za-z0-9_\-]{1,128}" /></label>
            <label className="col sm">Last day it can be opened<input className="btn" type="date" name="expires" required /></label>
            <fieldset className="col sm"><legend>Figures to include</legend>
              {[...new Map(report.projection.sections.flatMap(s => s.rows.map(r => [r.figureId, r.label] as const)))].map(([id, label]) => <label key={id} className="row"><input type="checkbox" name="figure" value={id} /> {label}</label>)}
            </fieldset>
            <button className="btn wrap" disabled={busy}>Prepare copy</button>
          </form></details>}
      </section>
      <section className="card col" aria-labelledby="report-corrections">
        <h2 className="b" id="report-corrections">Corrections</h2>
        {report.revisions.filter(r => r.reason).map(r => <div key={r.revision} className="col">
          <p className="sm"><b>Version {r.revision}</b> · {day(r.at)} · {r.reason}</p>
          <Table label={`Changes in version ${r.revision}`} head={["Figure", "Before", "After"]} rows={r.changes.map(c => [c.label, ...[c.originalMinor, c.revisedMinor].map(v => v === null ? "not in this version" : formatMinor(v, report.projection.definition.minorDigits, c.currency))])} />
        </div>)}
        <details><summary className="sm b">Correct this report from another run</summary>
          <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/revisions`, { report: request(form, report.audience), reason: field(form, "reason") }, "Corrected version prepared. Earlier copies can no longer be opened."))}>
            <SourceFields /><label className="col sm">What was wrong<input className="btn" name="reason" required maxLength={2000} /></label>
            <button className="btn wrap" disabled={busy}>Prepare corrected version</button>
          </form></details>
        <details><summary className="sm b">Withdraw this report</summary>
          <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/withdrawal`, { reason: field(form, "reason") }, "Report withdrawn."))}>
            <label className="col sm">Reason<input className="btn" name="reason" required maxLength={2000} /></label>
            <button className="btn wrap" disabled={busy}>Withdraw for good</button>
          </form></details>
      </section>
    </article>}
  </div>;
}

function SourceFields() {
  return <>
    <label className="col sm">Approved cash run ID<input className="btn" name="runId" required /></label>
    <label className="col sm">Its cash review ID<input className="btn" name="cashReviewId" required /></label>
    <label className="col sm">Reviewer member IDs (at least two, comma or space separated)<input className="btn" name="reviewers" required /></label>
    <label className="col sm">Approvals required<input className="btn" name="approvals" type="number" min={2} max={5} defaultValue={2} required /></label>
    <label className="col sm">If a reviewer disagrees<select className="btn" name="dissent"><option value="blocks">Stop the report</option><option value="recorded">Record it and show it with the report</option></select></label>
  </>;
}

function Table({ label, head, rows }: { label: string; head: string[]; rows: ReactNode[][] }) {
  return <div className="tw" style={{ maxWidth: "100%", minWidth: 0 }} tabIndex={0} role="region" aria-label={label}><table className="tbl">
    <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map((cells, i) => <tr key={i}>{cells.map((cell, j) => j ? <td key={j}>{cell}</td> : <th key={j} scope="row">{cell}</th>)}</tr>)}</tbody>
  </table></div>;
}

function Figures({ projection }: { projection: Projection }) {
  const { definition } = projection;
  return <div className="col"><p className="sm">{definition.periodFrom} to {definition.periodTo}</p>
    {projection.sections.map(section => <div key={section.id} className="col">
      <h3 className="sm b">{section.title}</h3>
      {section.rows.length > 0 && <Table label={section.title} head={["Figure", "Amount"]} rows={section.rows.map(r => [<>{r.label}{r.caveats.map(c => <span key={c} className="xs mu" style={{ display: "block" }}>{c}</span>)}</>, r.minor === null ? r.omission ?? "Not available" : formatMinor(r.minor, definition.minorDigits, definition.currency)])} />}
      {section.withheld > 0 && <p className="sm">{section.withheld} {section.withheld === 1 ? "figure is" : "figures are"} withheld.</p>}
    </div>)}</div>;
}

/** Copies addressed to the signed-in person, who needs no access to the project. */
function RecipientCopies() {
  const [copies, setCopies] = useState<InboxCopy[] | null>(null);
  const [opened, setOpened] = useState<z.infer<typeof openedResponse> | null>(null);
  const [error, setError] = useState("");
  const post = usePost();
  const load = useCallback(async () => { const result = await cashCall("/v1/report-copies", inboxResponse); if (result.ok) setCopies(result.data.copies); else { setCopies([]); setError(result.error); } }, []);
  useEffect(() => { void load(); }, [load]);
  async function open(copy: InboxCopy) {
    setError(""); setOpened(null);
    const result = await post(`/v1/report-copies/${copy.copyId}/openings`, openedResponse, { purpose: copy.purpose });
    if (result.ok) setOpened(result.data);
    await load();
    if (!result.ok) setError(result.error);
  }
  async function acknowledge(copyId: string) {
    setError(""); setOpened(null);
    const result = await post(`/v1/report-copies/${copyId}/acknowledgment`, acknowledgedResponse);
    await load();
    if (!result.ok) setError(result.error);
  }
  return <section className="card col" aria-labelledby="my-copies">
    <h2 className="b" id="my-copies">Sent to you</h2>
    {copies === null ? <p className="sm">Loading…</p> : !copies.length ? <p className="sm mu">Nothing has been sent to you.</p> : <ul className="sm col" aria-label="Copies sent to you">{copies.map(copy => <li key={copy.copyId}>
      {AUDIENCE[copy.audience] ?? copy.audience} · {copy.periodFrom} to {copy.periodTo} · {explain(copy.state)}
      <span className="row wrap">
        {copy.state === "available" && <button type="button" className="btn s p" onClick={() => void open(copy)}>Open (recorded)</button>}
        {copy.noticeWaiting && <><b>Do not rely on the copy you opened.</b><button type="button" className="btn s" onClick={() => void acknowledge(copy.copyId)}>I have read this</button></>}
      </span></li>)}</ul>}
    <div role="alert">{error && <StatePanel title="Not opened" tone="error" headingLevel={3}>{explain(error)}</StatePanel>}</div>
    {opened && <div className="col" data-testid="opened-copy">
      <h3 className="sm b">Your copy</h3>
      <iframe title="Your copy of the report" sandbox="" srcDoc={opened.files.find(f => f.path.endsWith(".html"))?.text ?? ""} style={{ width: "100%", minHeight: 480, border: "1px solid var(--line, #ccc)", background: "#fff" }} />
      <p className="row wrap">{opened.files.map(file => <a key={file.path} className="btn s" download={file.path} href={`data:application/octet-stream;charset=utf-8,${encodeURIComponent(file.text)}`}>Save {file.path}</a>)}</p>
    </div>}
  </section>;
}
