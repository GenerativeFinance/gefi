"use client";
// Collaboration (#109): invitation and source-linked remediation drafts with per-form, per-field errors, a review of
// exactly what would be kept, project/access/offline guards, cancellation, and editor text that survives navigation.
// Everything is session-local: no invitation, email, permission, task or message is created.
import Link from "next/link";
import { CollaborationProjectOverview } from "./collaboration-project-overview";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { LocalDraftKind } from "@/lib/m8/module-workflows";
import type { RunSnapshot } from "@/lib/m8/model-workspace";
import {
  ACCESS_CONDITIONS, COLLAB_PROJECTS, EMPTY_INVITATION, EMPTY_TASK, INVITATION_ORDER, ROLES, STORAGE_KEY, TASK_ORDER, TIMEZONES,
  contextBlock, firstInvalid, invitationErrors, keepRefusal, parseEditorState, projectName, reviewInvitation, taskErrors,
  type AccessCondition, type EditorState, type InvitationInput, type InvitationReview, type TaskInput, type TaskReview,
} from "@/lib/m8/collaboration-drafts";

type Keep = (kind: LocalDraftKind, scope: string, payload: Record<string, string>) => void;
// Workspace runs are MDL-0007 runs, which belong to PRJ-014. PRJ-011 has no runs in this session.
const RUN_PROJECT = "PRJ-014";

function Field({ id, label, error, help, children }: { id: string; label: string; error?: string; help: string; children: ReactNode }) {
  return (
    <div className="col">
      <label className="sm" htmlFor={id}>{label}</label>
      {children}
      <p id={`${id}-help`} className={`xs ${error ? "bad-t" : "mu"}`}>{error ?? help}</p>
    </div>
  );
}

export function CollaborationDrafts({ keep, runs }: { keep: Keep; runs: readonly RunSnapshot[] }) {
  const [project, setProject] = useState<string>("PRJ-014");
  const [access, setAccess] = useState<Record<string, AccessCondition>>({});
  const [online, setOnline] = useState(true);
  const [editor, setEditor] = useState<EditorState>({ invitations: {}, tasks: {} });
  const [restored, setRestored] = useState<"pending" | "restored" | "empty">("pending");
  const [invErrors, setInvErrors] = useState<ReturnType<typeof invitationErrors>>({});
  const [taskErrs, setTaskErrs] = useState<ReturnType<typeof taskErrors>>({});
  const [invBlock, setInvBlock] = useState("");
  const [taskBlock, setTaskBlock] = useState("");
  const [invReview, setInvReview] = useState<InvitationReview | null>(null);
  const [taskReview, setTaskReview] = useState<TaskReview | null>(null);
  const [status, setStatus] = useState("");
  const focusQueue = useRef<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const focus = (id: string) => { focusQueue.current = id; setFocusTick(t => t + 1); };
  useEffect(() => {
    if (focusQueue.current) document.getElementById(focusQueue.current)?.focus();
    focusQueue.current = null;
  }, [focusTick]);

  // Editor text lives in this tab's session storage, per project, so it survives navigation and reload.
  useEffect(() => {
    const saved = parseEditorState(sessionStorage.getItem(STORAGE_KEY));
    setEditor(saved);
    setRestored(Object.keys(saved.invitations).length || Object.keys(saved.tasks).length ? "restored" : "empty");
    setOnline(navigator.onLine);
    const up = () => { setOnline(true); setStatus("Back online. Review again to continue; nothing was sent while offline."); };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  useEffect(() => {
    if (restored !== "pending") sessionStorage.setItem(STORAGE_KEY, JSON.stringify(editor));
  }, [editor, restored]);

  const projectRuns = project === RUN_PROJECT ? runs.map(r => r.id) : [];
  const ctx = { project, access: access[project] ?? "active" as AccessCondition, online, runs: projectRuns };
  const blocked = contextBlock(ctx);
  const inv = editor.invitations[project] ?? EMPTY_INVITATION;
  const task = editor.tasks[project] ?? EMPTY_TASK(projectRuns);
  const run = runs.find(r => r.id === task.sourceRun && projectRuns.includes(r.id));

  function editInvitation(patch: Partial<InvitationInput>) {
    setEditor(e => ({ ...e, invitations: { ...e.invitations, [project]: { ...inv, ...patch } } }));
    setInvReview(null); setInvBlock("");
    // Clear only the errors of fields that changed; the others stay until the next review.
    setInvErrors(errs => Object.fromEntries(Object.entries(errs).filter(([k]) => !(k in patch))));
  }
  function editTask(patch: Partial<TaskInput>) {
    setEditor(e => ({ ...e, tasks: { ...e.tasks, [project]: { ...task, ...patch } } }));
    setTaskReview(null); setTaskBlock("");
    setTaskErrs(errs => Object.fromEntries(Object.entries(errs).filter(([k]) => !(k in patch))));
  }
  function switchProject(next: string) {
    setProject(next);
    setInvReview(null); setTaskReview(null); setInvErrors({}); setTaskErrs({}); setInvBlock(""); setTaskBlock("");
    setStatus(`Now showing ${next} drafts. Text written for ${project} stays with ${project}; nothing was moved to ${next}.`);
  }
  function changeAccess(next: AccessCondition) {
    setAccess(a => ({ ...a, [project]: next }));
    setInvReview(null); setTaskReview(null);
    setStatus(next === "active" ? `Access to ${project} is active. Review again to continue.`
      : `Access to ${project} changed, so any open review was closed. Your text is kept in this tab.`);
  }

  function reviewInvitationDraft(event: FormEvent) {
    event.preventDefault();
    const errors = invitationErrors(inv);
    setInvErrors(errors); setInvReview(null); setStatus("");
    const first = firstInvalid(INVITATION_ORDER, errors);
    if (first) { setInvBlock(""); focus(`inv-${first}`); return; }
    if (blocked) { setInvBlock(blocked); focus("inv-block"); return; }
    setInvBlock("");
    setInvReview(reviewInvitation(project, inv));
    focus("inv-review");
  }
  function reviewTaskDraft(event: FormEvent) {
    event.preventDefault();
    const errors = taskErrors(task, projectRuns);
    setTaskErrs(errors); setTaskReview(null); setStatus("");
    const first = firstInvalid(TASK_ORDER, errors);
    if (first) { setTaskBlock(""); focus(`task-${first}`); return; }
    if (blocked) { setTaskBlock(blocked); focus("task-block"); return; }
    setTaskBlock("");
    setTaskReview({ kind: "task", project, sourceRun: task.sourceRun, comment: task.comment.trim(), remediation: task.remediation.trim() });
    focus("task-review");
  }
  function keepInvitation() {
    if (!invReview) return;
    const refusal = keepRefusal(invReview, ctx, inv);
    if (refusal) { setInvReview(null); setInvBlock(refusal); focus("inv-block"); return; }
    const role = ROLES[invReview.role];
    keep("invitation", invReview.project, {
      project: `${invReview.project} · ${projectName(invReview.project)}`, recipient: invReview.email, role: role.label, scope: role.scope,
      expires: `${invReview.local} ${invReview.timezone} (${invReview.utc})`,
      state: "Unsubmitted invitation draft; no email, token or permission was created",
    });
    setInvReview(null);
    focus("inv-email");
  }
  function keepTask() {
    if (!taskReview) return;
    const refusal = keepRefusal(taskReview, ctx, task);
    if (refusal) { setTaskReview(null); setTaskBlock(refusal); focus("task-block"); return; }
    const source = runs.find(r => r.id === taskReview.sourceRun)!;
    keep("task", `${taskReview.project}/${taskReview.sourceRun}`, {
      project: taskReview.project, sourceRun: taskReview.sourceRun,
      sourceVersion: `${source.modelId} v${source.modelVersion} · ${source.assumptionVersion} · ${source.scenario}`,
      comment: taskReview.comment, remediation: taskReview.remediation,
      state: "Unsubmitted task draft; no task, assignment or message was created",
    });
    setTaskReview(null);
    focus("task-comment");
  }
  function cancelInvitation() {
    setEditor(e => { const invitations = { ...e.invitations }; delete invitations[project]; return { ...e, invitations }; });
    setInvReview(null); setInvErrors({}); setInvBlock("");
    setStatus(`Invitation draft for ${project} cancelled: its text was discarded from this tab. Nothing was sent. Drafts already kept in the session list are unchanged.`);
    focus("inv-email");
  }
  function cancelTask() {
    setEditor(e => { const tasks = { ...e.tasks }; delete tasks[project]; return { ...e, tasks }; });
    setTaskReview(null); setTaskErrs({}); setTaskBlock("");
    setStatus(`Task draft for ${project} cancelled: its text was discarded from this tab. Nothing was sent. Drafts already kept in the session list are unchanged.`);
    focus("task-comment");
  }

  const describe = (id: string, error?: string) => ({ id, "aria-invalid": !!error, "aria-describedby": `${id}-help` });
  return (
    <section className="col" aria-labelledby="collab-title">
      <div className="card col">
        <h2 className="b" id="collab-title">Project collaboration drafts</h2>
        <div className="row" style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <label className="col sm" htmlFor="collab-project">
            Project
            <select id="collab-project" className="btn" value={project} onChange={e => switchProject(e.target.value)}>
              {COLLAB_PROJECTS.map(p => <option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}
            </select>
          </label>
          <label className="col sm" htmlFor="collab-access">
            Your access to {project} (demo condition)
            <select id="collab-access" className="btn" value={ctx.access} onChange={e => changeAccess(e.target.value as AccessCondition)}>
              {ACCESS_CONDITIONS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        </div>
        <p className="xs mu">Access here is a labelled fixture, not a grant check. The authorized project picker reads real grants when the control API is connected. Fixture clock: Dec 1, 2026 00:00 UTC.</p>
        <details className="sm">
          <summary>What each action does · all session-local</summary>
          <dl className="kvs sm">
            <dt>Review</dt><dd>Checks the fields and the fixture access in this browser. Nothing is sent.</dd>
            <dt>Keep draft</dt><dd>Copies the reviewed draft into this browser session’s draft list. Refresh clears it.</dd>
            <dt>Cancel</dt><dd>Discards this form’s text for the selected project, in this tab only.</dd>
            <dt>Editor text</dt><dd>Saved in this tab’s session storage while you work, separately per project. It survives navigation and reload, and is cleared by Cancel or by closing the tab.</dd>
            <dt>Send</dt><dd>Not available. No invitation, email, permission, task or message is created.</dd>
          </dl>
        </details>
        {!online && <p className="call wa sm" role="status">Offline. Your text stays in this tab. Reviewing and keeping are paused because access cannot be re-checked.</p>}
        {online && blocked && <p className="call bad sm">{blocked}</p>}
        {restored === "restored" && <p className="xs mu" data-testid="collab-restored">Unsaved text for your projects was restored from this tab.</p>}
        {status && <p role="status" className="sm">{status}</p>}
      </div>

      <CollaborationProjectOverview key={project} project={project} blocked={blocked} runs={runs.filter(r => projectRuns.includes(r.id))} task={task} />

      <form noValidate className="card col" aria-labelledby="inv-title" onSubmit={reviewInvitationDraft}>
        <h2 className="b" id="inv-title">{project} · invitation draft</h2>
        <p className="sm mu">Review the project, role, scope, timezone and expiry before keeping a draft. No email, token or permission is created.</p>
        {Object.keys(invErrors).length > 0 && <p role="alert" className="bad-t sm">Fix {Object.keys(invErrors).length === 1 ? "1 field" : `${Object.keys(invErrors).length} fields`} in this invitation.</p>}
        {invBlock && <p id="inv-block" tabIndex={-1} role="alert" className="call bad sm">{invBlock}</p>}
        <Field id="inv-email" label="Invitee email" error={invErrors.email} help="The person this draft would invite. Do not paste secrets.">
          <input className="btn" type="email" maxLength={254} value={inv.email} onChange={e => editInvitation({ email: e.target.value })} {...describe("inv-email", invErrors.email)} />
        </Field>
        <Field id="inv-role" label="Role" error={invErrors.role} help={ROLES[inv.role as keyof typeof ROLES]?.scope ?? ""}>
          <select className="btn" value={inv.role} onChange={e => editInvitation({ role: e.target.value })} {...describe("inv-role", invErrors.role)}>
            {Object.entries(ROLES).map(([id, r]) => <option key={id} value={id}>{r.label}</option>)}
          </select>
        </Field>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <Field id="inv-date" label="Expiry date" error={invErrors.date} help="After Dec 1, 2026; at most 90 days.">
            <input className="btn" type="date" value={inv.date} onChange={e => editInvitation({ date: e.target.value })} {...describe("inv-date", invErrors.date)} />
          </Field>
          <Field id="inv-time" label="Expiry time" error={invErrors.time} help="24-hour clock.">
            <input className="btn" type="time" value={inv.time} onChange={e => editInvitation({ time: e.target.value })} {...describe("inv-time", invErrors.time)} />
          </Field>
          <Field id="inv-timezone" label="Timezone" error={invErrors.timezone} help="The review shows the UTC instant too.">
            <select className="btn" value={inv.timezone} onChange={e => editInvitation({ timezone: e.target.value })} {...describe("inv-timezone", invErrors.timezone)}>
              {TIMEZONES.map(z => <option key={z} value={z}>{z}</option>)}
            </select>
          </Field>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button className="btn p" type="submit">Review invitation draft</button>
          <button className="btn" type="button" onClick={cancelInvitation}>Cancel invitation draft</button>
        </div>
        {invReview && (
          <section className="col" aria-labelledby="inv-review">
            <h3 className="b" id="inv-review" tabIndex={-1}>Review invitation draft · not sent</h3>
            <dl className="kvs sm">
              <dt>Project</dt><dd>{invReview.project} · {projectName(invReview.project)}</dd>
              <dt>Recipient</dt><dd>{invReview.email}</dd>
              <dt>Role</dt><dd>{ROLES[invReview.role].label}</dd>
              <dt>Scope</dt><dd>{ROLES[invReview.role].scope}</dd>
              <dt>Visibility</dt><dd>{ROLES[invReview.role].visibility}</dd>
              <dt>Expires</dt><dd>{invReview.local} {invReview.timezone}</dd>
              <dt>Expires (UTC)</dt><dd>{invReview.utc}</dd>
              <dt>Timezone</dt><dd>{invReview.timezone}</dd>
              <dt>Status</dt><dd>Local review only. Nothing has been sent, requested or confirmed by a server.</dd>
            </dl>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button className="btn p" type="button" onClick={keepInvitation}>Keep invitation draft · this session only</button>
              <button className="btn" type="button" onClick={() => { setInvReview(null); focus("inv-email"); }}>Back to editing</button>
            </div>
          </section>
        )}
      </form>

      <form noValidate className="card col" aria-labelledby="task-title" onSubmit={reviewTaskDraft}>
        <h2 className="b" id="task-title">{project} · discuss an exact run and propose remediation</h2>
        {Object.keys(taskErrs).length > 0 && <p role="alert" className="bad-t sm">Fix {Object.keys(taskErrs).length === 1 ? "1 field" : `${Object.keys(taskErrs).length} fields`} in this task.</p>}
        {taskBlock && <p id="task-block" tabIndex={-1} role="alert" className="call bad sm">{taskBlock}</p>}
        <Field id="task-sourceRun" label="Source run" error={taskErrs.sourceRun}
          help={run ? `Exact source: ${run.id} · ${run.modelId} v${run.modelVersion} · ${run.assumptionVersion} · ${run.scenario}.` : `${project} has no runs in this session. A run from another project cannot be attached here.`}>
          <select className="btn" value={projectRuns.includes(task.sourceRun) ? task.sourceRun : ""} aria-disabled={projectRuns.length ? undefined : true}
            onChange={e => editTask({ sourceRun: e.target.value })} {...describe("task-sourceRun", taskErrs.sourceRun)}>
            {!projectRuns.length && <option value="">No runs in {project}</option>}
            {runs.filter(r => projectRuns.includes(r.id)).map(r => <option key={r.id} value={r.id}>{r.id} · {r.assumptionVersion} · {r.scenario}</option>)}
          </select>
        </Field>
        <Field id="task-comment" label="Discussion text" error={taskErrs.comment} help="What you found in this exact run.">
          <textarea className="btn resize-none" style={{ height: 100 }} maxLength={1000} value={task.comment}
            onChange={e => editTask({ comment: e.target.value })} {...describe("task-comment", taskErrs.comment)} />
        </Field>
        <Field id="task-remediation" label="Remediation task" error={taskErrs.remediation} help="The concrete change a reviewer can check and close.">
          <input className="btn" maxLength={256} value={task.remediation} onChange={e => editTask({ remediation: e.target.value })} {...describe("task-remediation", taskErrs.remediation)} />
        </Field>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button className="btn p" type="submit">Review source-linked task draft</button>
          <button className="btn" type="button" onClick={cancelTask}>Cancel task draft</button>
          {run && <Link className="btn" href={`/reviews?model=MDL-0007&source=demo&run=${encodeURIComponent(run.id)}`}>Inspect {run.id} packet</Link>}
        </div>
        {taskReview && (
          <section className="col" aria-labelledby="task-review">
            <h3 className="b" id="task-review" tabIndex={-1}>Review task draft · not sent</h3>
            <dl className="kvs sm">
              <dt>Project</dt><dd>{taskReview.project} · {projectName(taskReview.project)}</dd>
              <dt>Source run</dt><dd>{taskReview.sourceRun} (frozen for this draft)</dd>
              <dt>Discussion</dt><dd>{taskReview.comment}</dd>
              <dt>Remediation</dt><dd>{taskReview.remediation}</dd>
              <dt>Status</dt><dd>Local review only. No task, assignment or message has been created.</dd>
            </dl>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button className="btn p" type="button" onClick={keepTask}>Keep task draft · this session only</button>
              <button className="btn" type="button" onClick={() => { setTaskReview(null); focus("task-comment"); }}>Back to editing</button>
            </div>
          </section>
        )}
      </form>
    </section>
  );
}
