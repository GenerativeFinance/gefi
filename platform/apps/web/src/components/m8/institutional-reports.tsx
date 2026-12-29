"use client";

import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { z } from "zod";
import { cashCall, formatMinor, projectsResponse } from "@/lib/m8/authorized-cash";
import { endsReading, acknowledgedResponse, AUDIENCE, copyResponse, explain, idList, impactResponse, inboxResponse, openedResponse, questionsResponse, reportResponse, reportsResponse, type InboxCopy, type Projection, type Report } from "@/lib/m8/institutional-reports";
import { ReportSchedules } from "./report-schedules";
import { ReportFiles, RunUses } from "./institutional-report-reads";
import { ServiceProblem } from "./service-problem";
import { StatePanel } from "./state-panel";
import { addressedRecord, nameRecord, UnlistedProject, useProjectAddress } from "./use-project-address";
import { usePost } from "./use-report-post";

const day = (iso: string) => iso.slice(0, 10);
const words = (code: string) => code.replaceAll("_", " ");
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

export function InstitutionalReports() { return <Suspense fallback={<p className="sm">Loading…</p>}><Reports /></Suspense>; }
function Reports() {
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

  const [tries, setTries] = useState(0);
  useEffect(() => { void cashCall("/v1/financial/cash-projects", projectsResponse).then(result => { if (result.ok) setProjects(result.data.projectIds); else { setProjects([]); if (result.status !== 403) setError(result.error); } }); }, [tries]);
  /** A refused read clears what was shown: the reader may no longer be allowed to see it. A refused action does not. */
  const refuse = (code: string, status: number, reading = true) => { setError(code); setMessage(""); if (endsReading(status, code, reading)) { setReport(null); setPreview(null); } };

  /** Whether the project is open now: it was read, and no other choice was made meanwhile. */
  async function choose(id: string): Promise<boolean> {
    const epoch = ++selection.current;
    remember(id); setProjectId(id); setListed(false); setReports([]); setReport(null); setPreview(null); setError(""); setMessage("");
    if (!id) return false;
    const result = await cashCall(`/v1/projects/${encodeURIComponent(id)}/reports`, reportsResponse);
    if (selection.current !== epoch) return false;
    if (result.ok) { setReports(result.data.reports); setListed(true); } else refuse(result.error, result.status);
    return result.ok;
  }
  const [listed, setListed] = useState(false), { remember, unlisted } = useProjectAddress(projects, projectId, id => {
    const asked = addressedRecord("report");
    void choose(id).then(chosen => { if (chosen && asked) void open(asked, id); });
  });
  async function open(reportId: string, project = projectId) {
    const epoch = ++selection.current;
    setError(""); setMessage(""); setPreview(null); setReport(null); nameRecord("report", reportId);
    const result = await cashCall(`/v1/projects/${encodeURIComponent(project)}/reports/${reportId}`, reportResponse);
    if (selection.current !== epoch) return;
    if (result.ok) setReport(result.data); else refuse(result.error, result.status);
  }
  async function change(path: string, body: unknown, done: string) {
    const epoch = selection.current;
    setBusy(true); setError(""); setMessage("");
    const result = await post(path, reportResponse, body);
    setBusy(false);
    if (selection.current !== epoch) return;
    if (!result.ok) return refuse(result.error, result.status, false);
    setReport(result.data); setPreview(null); setMessage(done); nameRecord("report", result.data.reportId);
    const list = await cashCall(base, reportsResponse);
    if (selection.current === epoch && list.ok) setReports(list.data.reports);
  }
  const submit = (work: (form: FormData) => Promise<void>) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void work(new FormData(event.currentTarget)); };
  const request = (form: FormData, audience: string) => ({ audience, runId: field(form, "runId"), cashReviewId: field(form, "cashReviewId"), reviewerIds: idList(field(form, "reviewers")), approvalsRequired: Number(field(form, "approvals")), dissent: field(form, "dissent") });
  /** Record or clear an error in the run behind this report, then read the report again. */
  async function mark(kind: "holds" | "releases", body: unknown) {
    const epoch = selection.current, id = report!.reportId;
    setBusy(true); setError(""); setMessage("");
    const result = await post(`/v1/projects/${encodeURIComponent(projectId)}/run-impacts/${report!.source.runId}/${kind}`, impactResponse, body);
    setBusy(false);
    if (selection.current !== epoch) return;
    if (!result.ok) return refuse(result.error, result.status, false);
    await open(id);
    const { held, reports: affected, fundingApplicationIds } = result.data;
    setMessage(held ? `Error recorded. It affects ${affected.length} ${affected.length === 1 ? "report" : "reports"} and ${fundingApplicationIds.length} funding ${fundingApplicationIds.length === 1 ? "application" : "applications"}.` : "Error cleared.");
  }
  function decision(form: FormData) {
    const chosen = field(form, "decision"), conditional = chosen === "approve_with_conditions";
    return { kind: "decide", subjectDigest: report!.subjectDigest, decision: chosen, rationale: field(form, "rationale"), conditions: conditional ? [{ id: "condition-1", statement: field(form, "condition"), dueAt: `${field(form, "conditionDue")}T23:59:59Z`,
      amount: { currency: report!.projection.definition.currency, minor: toMinor(field(form, "conditionAmount"), report!.projection.definition.minorDigits) } }] : [] };
  }
  async function previewCopy(copyId: string) {
    const epoch = selection.current, result = await cashCall(`${base}/${report!.reportId}/copies/${copyId}`, copyResponse);
    if (selection.current !== epoch) return;
    if (result.ok) setPreview(result.data); else refuse(result.error, result.status);
  }

  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <RecipientCopies />
    <MyQuestions onOpen={(project, id) => void choose(project).then(() => open(id, project))} />
    <section className="card col" aria-labelledby="project-reports">
      <h2 className="b" id="project-reports">Reports in a project</h2>
      <label className="col sm">Project
        <select className="btn" value={projectId} disabled={!projects} onChange={event => void choose(event.target.value)}>
          <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : error ? "Your projects could not be read" : "No project available to you"}</option>
          {projects?.map(id => <option key={id} value={id}>{id}</option>)}
        </select>
      </label>
      {projectId && (reports.length ? <ul className="sm" aria-label="Reports">{reports.map(item => <li key={item.reportId}>
        <button type="button" className="btn s wrap" aria-pressed={report?.reportId === item.reportId} onClick={() => void open(item.reportId)}>{AUDIENCE[item.audience] ?? item.audience} · {day(item.preparedAt)} · version {item.revision}</button>{" "}
        {item.status === "released" ? "Released" : "Not released"}</li>)}</ul> : !listed ? !error && <p className="sm">Loading…</p> : <p className="sm mu">No reports yet.</p>)}
      {projectId && <details><summary className="sm b">Prepare a report</summary>
        <form className="col" onSubmit={submit(form => change(base, request(form, field(form, "audience")), "Report prepared. Its reviewers can now decide."))}>
          <label className="col sm">Audience<select className="btn" name="audience">{Object.entries(AUDIENCE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <SourceFields />
          <button className="btn p wrap" disabled={busy}>Prepare report</button>
        </form></details>}
    </section>
    {projectId && <ReportSchedules key={projectId} projectId={projectId} onOpen={reportId => void open(reportId)} />}
    <div role="alert">{error && <ServiceProblem code={error} explain={explain} onRetry={projectId ? listed ? undefined : () => void choose(projectId) : () => { setError(""); setProjects(null); setTries(tries + 1); }} />}</div>
    {unlisted && !error && <UnlistedProject />}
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
      <ReportFiles key={`${report.reportId} ${report.revision} ${report.status}`} base={base} reportId={report.reportId} revision={report.revision} released={report.status === "released"} />
      <section className="card col" aria-labelledby="report-review">
        <h2 className="b" id="report-review">Review</h2>
        <p className="sm">{report.review.approvals.length} of {report.review.approvalsRequired} required approvals. {report.review.dissentRule === "blocks" ? "One disagreement stops the report." : "A disagreement is recorded and shown with the report."}</p>
        {report.review.decisions.length ? <ul className="sm" aria-label="Decisions">{report.review.decisions.map((d, i) => <li key={i}><code>{d.reviewerId}</code> · {words(d.decision)}{d.counted ? "" : " (reviewer no longer has access)"} · {d.rationale}</li>)}</ul> : <p className="sm mu">No decision yet.</p>}
        {report.review.conditions.length > 0 && <ul className="sm" aria-label="Conditions">{report.review.conditions.map(c => <li key={c.id}>{c.statement} · due {day(c.dueAt)} · {words(c.state)}</li>)}</ul>}
        <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/decisions`, decision(form), "Decision recorded."))}>
          <label className="col sm">Your decision on version {report.revision}
            <select className="btn" name="decision" required defaultValue=""><option value="" disabled>Choose</option><option value="approve">Approve</option><option value="approve_with_conditions">Approve with a condition</option><option value="request_changes">Ask for changes</option><option value="reject">Reject</option></select></label>
          <label className="col sm">Reason<input className="btn" name="rationale" required maxLength={2000} /></label>
          <details><summary className="sm">Condition, if you chose one</summary>
            <label className="col sm">What has to happen<input className="btn" name="condition" maxLength={500} /></label>
            <label className="col sm">Amount in {report.projection.definition.currency}<input className="btn" name="conditionAmount" inputMode="decimal" /></label>
            <label className="col sm">Last day<input className="btn" type="date" name="conditionDue" /></label></details>
          <button className="btn wrap" disabled={busy}>Record decision</button>
        </form>
      </section>
      <section className="card col" aria-labelledby="report-questions">
        <h2 className="b" id="report-questions">Questions</h2>
        {report.questions.length ? <ul className="sm col" aria-label="Questions">{report.questions.map(q => <li key={q.threadId}>
          <b>{q.question}</b> · asked of version {q.askedOfRevision}{q.figureId && <> about {report.projection.sections.flatMap(s => s.rows).find(r => r.figureId === q.figureId)?.label ?? q.figureId}</>} · for <code>{q.assigneeId}</code> · due {day(q.dueAt)} · {q.state === "open" ? "Open" : "Answered"}
          {q.blocks && <b> {q.blocks === "asked_of_older_revision" ? "Asked of an earlier version, so it has to be asked again." : q.blocks === "assignee_left" ? "The person asked has left. Reassign it." : "Stops this report until it is answered."}</b>}
          {q.comments.map((c, i) => <p key={i} className="sm mu"><code>{c.actorId}</code> · version {c.artifactRevision} · {c.body}</p>)}
          {q.blocks === "asked_of_older_revision" ? <button type="button" className="btn s" disabled={busy} onClick={() => void change(`${base}/${report.reportId}/questions`, { kind: "carry_forward", threadId: q.threadId, revision: q.revision }, "Question asked again of this version.")}>Ask it of this version</button>
            : q.state === "open" && <details><summary className="sm">Reply, answer or reassign</summary>
              <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/questions`, { threadId: q.threadId, revision: q.revision, ...reply(form) }, "Recorded."))}>
                <label className="col sm">What do you want to do<select className="btn" name="kind"><option value="comment">Comment</option><option value="resolve">Answer and close</option><option value="reassign">Give it to someone else</option></select></label>
                <label className="col sm">Text<input className="btn" name="text" required maxLength={2000} /></label>
                <label className="col sm">SHA-256 of the evidence, to close it<input className="btn" name="evidence" pattern="[0-9a-f]{64}" /></label>
                <label className="col sm">New person&apos;s member ID, to reassign it<input className="btn" name="assignee" /></label>
                <button className="btn wrap" disabled={busy}>Send</button>
              </form></details>}
        </li>)}</ul> : <p className="sm mu">No questions.</p>}
        <details><summary className="sm b">Ask a question</summary>
          <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/questions`, { kind: "open", figureId: field(form, "figureId") || null, question: field(form, "question"), material: form.has("material"), assigneeId: field(form, "assigneeId"), role: field(form, "role"), dueAt: `${field(form, "due")}T23:59:59Z` }, "Question sent."))}>
            <label className="col sm">Question<input className="btn" name="question" required maxLength={2000} /></label>
            <label className="col sm">About<select className="btn" name="figureId"><option value="">The whole report</option>{figureOptions(report).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label className="col sm">Member ID of the person to answer<input className="btn" name="assigneeId" required /></label>
            <label className="col sm">They answer as<select className="btn" name="role"><option value="preparer">Someone who prepares reports</option><option value="reviewer">A reviewer</option></select></label>
            <label className="col sm">Due<input className="btn" type="date" name="due" required /></label>
            <label className="row sm"><input type="checkbox" name="material" /> Important: stop the report until it is answered</label>
            <button className="btn wrap" disabled={busy}>Send question</button>
          </form></details>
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
              {figureOptions(report).map(([id, label]) => <label key={id} className="row"><input type="checkbox" name="figure" value={id} /> {label}</label>)}
            </fieldset>
            <button className="btn wrap" disabled={busy}>Prepare copy</button>
          </form></details>}
      </section>
      <section className="card col" aria-labelledby="report-corrections">
        <h2 className="b" id="report-corrections">Corrections</h2>
        {report.revisions.filter(r => r.reason).map(r => <div key={r.revision} className="col">
          <p className="sm"><b>Version {r.revision}</b> · {day(r.at)} · {r.reason}</p>
          {r.changesWithheld ? <p className="sm">The changed amounts are not shown, because the permission to use the data behind one of the versions has ended.</p> : <Table label={`Changes in version ${r.revision}`} head={["Figure", "Before", "After"]} rows={r.changes.map(c => [c.label, ...[c.originalMinor, c.revisedMinor].map(v => v === null ? "not in this version" : formatMinor(v, report.projection.definition.minorDigits, c.currency))])} />}
        </div>)}
        <details><summary className="sm b">Correct this report from another run</summary>
          <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/revisions`, { report: request(form, report.audience), reason: field(form, "reason") }, "Corrected version prepared. Earlier copies can no longer be opened."))}>
            <SourceFields /><label className="col sm">What was wrong<input className="btn" name="reason" required maxLength={2000} /></label>
            <button className="btn wrap" disabled={busy}>Prepare corrected version</button>
          </form></details>
        <RunUses key={`${report.source.runId} ${report.status}`} projectId={report.projectId} runId={report.source.runId} />
        {report.blocked.includes("source_held") ? <details><summary className="sm b">Clear the recorded error</summary>
          <form className="col" onSubmit={submit(form => mark("releases", { reason: field(form, "reason") }))}>
            <label className="col sm">Why the run is right<input className="btn" name="reason" required maxLength={2000} /></label>
            <button className="btn wrap" disabled={busy}>Clear error</button>
          </form></details> : <details><summary className="sm b">Record an error in the run</summary>
          <form className="col" onSubmit={submit(form => mark("holds", { cause: field(form, "cause"), materiality: field(form, "materiality"), reason: field(form, "reason") }))}>
            <p className="sm">Every report, copy and funding application that uses this run stops at once.</p>
            <label className="col sm">Cause<select className="btn" name="cause"><option value="source_error">Wrong source data</option><option value="arithmetic_defect">Wrong calculation</option></select></label>
            <label className="col sm">Does it matter<select className="btn" name="materiality"><option value="undetermined">Not known yet</option><option value="material">Yes</option><option value="not_material">No</option></select></label>
            <label className="col sm">What is wrong<input className="btn" name="reason" required maxLength={2000} /></label>
            <button className="btn wrap" disabled={busy}>Record error</button>
          </form></details>}
        <details><summary className="sm b">Withdraw this report</summary>
          <form className="col" onSubmit={submit(form => change(`${base}/${report.reportId}/withdrawal`, { reason: field(form, "reason") }, "Report withdrawn."))}>
            <label className="col sm">Reason<input className="btn" name="reason" required maxLength={2000} /></label>
            <button className="btn wrap" disabled={busy}>Withdraw for good</button>
          </form></details>
      </section>
    </article>}
  </div>;
}

const figureOptions = (report: Report) => [...new Map(report.projection.sections.flatMap(s => s.rows.map(r => [r.figureId, r.label] as const)))];
/** "1,250.5" with 2 digits is "125050". Anything else is sent as typed, and the owner refuses it. */
function toMinor(text: string, digits: number) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.replaceAll(",", ""));
  return match && (match[2] ?? "").length <= digits ? BigInt(match[1] + (match[2] ?? "").padEnd(digits, "0")).toString() : text;
}
function reply(form: FormData) {
  const kind = field(form, "kind"), said = field(form, "text");
  return kind === "resolve" ? { kind, rationale: said, evidenceSha256: field(form, "evidence") } : kind === "reassign" ? { kind, reason: said, assigneeId: field(form, "assignee") } : { kind, body: said, mentions: [] };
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

/** Open questions for the signed-in person, by due date. The list carries no question text or amount. */
function MyQuestions({ onOpen }: { onOpen: (projectId: string, reportId: string) => void }) {
  const [items, setItems] = useState<z.infer<typeof questionsResponse>["items"]>([]);
  useEffect(() => { void cashCall("/v1/report-questions", questionsResponse).then(result => { if (result.ok) setItems(result.data.items); }); }, []);
  if (!items.length) return null;
  return <section className="card col" aria-labelledby="my-questions">
    <h2 className="b" id="my-questions">Waiting for your answer</h2>
    <ul className="sm" aria-label="Questions for you">{items.map(item => <li key={item.reportId + item.threadId}>
      <button type="button" className="btn s wrap" onClick={() => onOpen(item.projectId, item.reportId)}>{item.projectId} · due {day(item.dueAt)}</button>{item.overdue && <b> Overdue</b>}</li>)}</ul>
  </section>;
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
