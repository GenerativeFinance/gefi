"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  actionLabels,
  actionOutcome,
  actionRequest,
  offeredActions,
  type ActionOutcome,
  type NoticeAction,
  type ReviewAction,
} from "@/lib/m8/governance-actions";
import {
  attemptKey,
  authorizationOutcome,
  executable,
  executionOutcome,
  releaseRequest,
  releaseTargets,
} from "@/lib/m8/governance-release-actions";
import type { ReviewRecord } from "@/lib/m8/governance-review";
import { StatePanel } from "./state-panel";

export type ActionNoticeValue = ActionOutcome & { action: NoticeAction };

const titles: Record<ActionOutcome["tone"], string> = {
  recorded: "Action recorded",
  refused: "Action refused · nothing was recorded",
  unknown: "Outcome not confirmed",
};

/**
 * Forms for the next governance steps on one loaded record. The owner API
 * authorizes every action; the record is re-read after each response.
 */
export function ActionNotice({ notice }: { notice: ActionNoticeValue }) {
  return (
    <div role={notice.tone === "recorded" ? "status" : "alert"}>
      <StatePanel
        title={`${actionLabels[notice.action]}: ${notice.title ?? titles[notice.tone]}`}
        tone={notice.tone === "recorded" ? "info" : notice.tone === "refused" ? "error" : "warning"}
      >
        {notice.message}
      </StatePanel>
    </div>
  );
}

export function GovernanceReviewActions({ record, refresh, notice: shown, onNotice: setShown }: {
  record: ReviewRecord;
  refresh: () => Promise<void>;
  notice: ActionNoticeValue | null;
  onNotice: (notice: ActionNoticeValue | null) => void;
}) {
  const offered = offeredActions(record);
  const [busy, setBusy] = useState<string | null>(null);
  const [inputError, setInputError] = useState<{ form: string; message: string } | null>(null);
  const [focus, setFocus] = useState(0);
  const outcome = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focus) outcome.current?.focus(); }, [focus]);

  async function submit(event: FormEvent<HTMLFormElement>, form: string, findingId?: string) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const data = new FormData(element);
    const action = (submitter?.value ?? data.get("action")) as ReviewAction;
    const request = actionRequest(record.review.id, {
      action,
      reason: String(data.get("reason") ?? ""),
      findingId,
      severity: data.get("severity") === "advisory" ? "advisory" : "blocking",
    });
    if ("error" in request) {
      setInputError({ form, message: request.error ?? "Check the form." });
      element.querySelector<HTMLTextAreaElement>("textarea")?.focus();
      return;
    }
    setInputError(null);
    setShown(null);
    setBusy(form);
    const known = record.events.map((item) => item.id);
    let result: ActionOutcome;
    try {
      const response = await fetch(request.path, {
        method: "POST",
        cache: "no-store",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify(request.body),
      });
      const body = await response.json().catch(() => null);
      result = actionOutcome(action, response.status, body, known);
    } catch {
      result = actionOutcome(action, null, null);
    }
    if (result.tone === "recorded") element.reset();
    // Re-read whatever happened: refusals such as review_findings_open are themselves recorded.
    await refresh().catch(() => undefined);
    setShown({ ...result, action });
    setBusy(null);
    setFocus((value) => value + 1);
  }

  // One Idempotency-Key per release attempt, kept across reloads in this tab so a lost reply can be retried safely.
  const storageKey = "gefi.release-attempts." + record.review.id;
  const keys = useRef<Map<string, string> | null>(null);
  function attempts() {
    if (!keys.current) {
      let saved: [string, string][] = [];
      try { saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]"); } catch { saved = []; }
      keys.current = new Map(Array.isArray(saved) ? saved : []);
    }
    return keys.current;
  }
  function saveAttempts() {
    try { sessionStorage.setItem(storageKey, JSON.stringify([...attempts()])); } catch { /* storage unavailable: keys live for this page only */ }
  }

  async function finish(result: ActionOutcome, action: NoticeAction) {
    await refresh().catch(() => undefined);
    setShown({ ...result, action });
    setBusy(null);
    setFocus((value) => value + 1);
  }

  async function authorize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const data = new FormData(element);
    const target = String(data.get("targetId") ?? "");
    const request = releaseRequest({
      reviewId: record.review.id,
      action: String(data.get("releaseAction")) as "promote" | "retire" | "rollback",
      environment: data.get("environment") === "paper" ? "paper" : "research",
      targetId: target ? target : null,
      reason: String(data.get("reason") ?? ""),
    });
    if ("error" in request) {
      setInputError({ form: "release", message: request.error ?? "Check the form." });
      element.querySelector<HTMLTextAreaElement>("textarea")?.focus();
      return;
    }
    setInputError(null);
    setShown(null);
    setBusy("release");
    const key = attemptKey(attempts(), request.identity);
    saveAttempts();
    let result;
    try {
      const response = await fetch(request.path, {
        method: "POST",
        cache: "no-store",
        headers: { accept: "application/json", "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify(request.body),
      });
      result = authorizationOutcome(response.status, await response.json().catch(() => null));
    } catch {
      result = authorizationOutcome(null, null);
    }
    // A refusal ends this attempt; a recorded or unconfirmed one keeps its key so a resubmission replays it.
    if (result.definitive && result.tone !== "recorded") { attempts().delete(request.identity); saveAttempts(); }
    if (result.tone === "recorded") element.reset();
    await finish(result, "authorize");
  }

  async function execute(event: FormEvent<HTMLFormElement>, authorizationId: string) {
    event.preventDefault();
    if (busy) return;
    setShown(null);
    setBusy("execute-" + authorizationId);
    let result;
    try {
      const response = await fetch(`/api/control/v1/governance/releases/${authorizationId}/executions`, {
        method: "POST",
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      result = executionOutcome(authorizationId, response.status, await response.json().catch(() => null));
    } catch {
      result = executionOutcome(authorizationId, null, null);
    }
    await finish(result, "execute");
  }

  const reasonField = (form: string, label: string, noteId?: string) => (
    <label className="col">
      {label}
      <textarea
        className="btn"
        name="reason"
        rows={2}
        maxLength={2048}
        required
        aria-invalid={inputError?.form === form || undefined}
        aria-describedby={[noteId, inputError?.form === form && form + "-error"].filter(Boolean).join(" ") || undefined}
      />
      {inputError?.form === form && <span id={form + "-error"} role="alert">{inputError.message}</span>}
    </label>
  );

  return (
    <section className="card col" aria-labelledby="review-actions-heading" aria-busy={busy !== null}>
      <h3 id="review-actions-heading">Act on this review</h3>
      <p>
        The review service checks your current membership and assignment for each action. A form shown here is not a
        permission grant; a refusal names who can act instead.
      </p>
      <div ref={outcome} tabIndex={-1} aria-label="Review action outcome">
        {busy && <p role="status">Sending to the review service…</p>}
        {shown && <ActionNotice notice={shown} />}
      </div>
      {offered.closedReason ? (
        <p>{offered.closedReason}</p>
      ) : (
        <>
          {offered.findings.map((finding) => {
            const form = "finding-" + finding.id;
            return (
              <form key={finding.id} className="card col" onSubmit={(event) => submit(event, form, finding.id)} aria-labelledby={form + "-title"}>
                <h4 id={form + "-title"}>Open blocking finding</h4>
                <p>{finding.reason}</p>
                <p>
                  Owner <code>{finding.ownerId}</code> ·{" "}
                  {finding.remediations.length
                    ? `remediation recorded ${finding.remediations.length} time${finding.remediations.length === 1 ? "" : "s"}; awaiting the owner’s resolution.`
                    : "no remediation recorded yet."}
                </p>
                {reasonField(form, "Reason for this remediation or resolution")}
                <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <button className="btn" value="remediate" disabled={busy !== null}>{actionLabels.remediate}</button>
                  <button className="btn" value="resolve" disabled={busy !== null}>{actionLabels.resolve}</button>
                </div>
                <p>Remediation is recorded by the review requester. Only the finding owner can resolve it.</p>
              </form>
            );
          })}
          {offered.finding && (
            <form className="card col" onSubmit={(event) => submit(event, "new-finding")} aria-labelledby="new-finding-title">
              <h4 id="new-finding-title">Record a finding</h4>
              <fieldset className="col">
                <legend>Severity</legend>
                <label><input type="radio" name="severity" value="blocking" defaultChecked /> Blocking · approval waits until its owner resolves it</label>
                <label><input type="radio" name="severity" value="advisory" /> Advisory · recorded without blocking approval</label>
              </fieldset>
              {reasonField("new-finding", "Finding reason")}
              <div><button className="btn" value="finding" disabled={busy !== null}>{actionLabels.finding}</button></div>
            </form>
          )}
          {offered.reject && (
            <form className="card col" onSubmit={(event) => submit(event, "decision")} aria-labelledby="decision-title">
              <h4 id="decision-title">Record a decision</h4>
              <p>
                Decisions apply to the submitted scope and cannot be changed once recorded.
                {!offered.approve && " Approval is unavailable while blocking findings are open."}
              </p>
              {offered.approve && (
                <p id="decision-limits">
                  Approve is unconditional. This service has no conditional approval: a condition written in the reason
                  is kept as text and is not checked. If a condition must be met first, an assigned reviewer can record a
                  blocking finding instead. Approval then waits until that reviewer resolves it.
                </p>
              )}
              {reasonField("decision", "Decision reason", offered.approve ? "decision-limits" : undefined)}
              <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                {offered.approve && <button className="btn p" value="approve" disabled={busy !== null}>{actionLabels.approve}</button>}
                <button className="btn" value="reject" disabled={busy !== null}>{actionLabels.reject}</button>
              </div>
            </form>
          )}
          {offered.decisionClosed && (
            <section className="card col" aria-labelledby="decision-closed-title">
              <h4 id="decision-closed-title">No further decision can be recorded</h4>
              <p>{offered.decisionClosed}</p>
            </section>
          )}
        </>
      )}
      {(record.effectiveStatus === "approved" || record.releases.some((release) => executable(release))) && (
        <section className="col" aria-labelledby="release-actions-heading">
          <h4 id="release-actions-heading">Release authorization and execution</h4>
          <p>
            Authorization and execution are separate records. An authorization does not deploy anything; a release
            counts as deployed only when the runtime adapter reports completion. Only an organization owner or admin
            who is neither the requester nor an assigned reviewer can authorize or execute. Live release is not offered.
          </p>
          {record.releases.map((release) => {
            const mode = executable(release);
            if (!mode) return null;
            const form = "execute-" + release.id;
            return (
              <form key={release.id} className="card col" onSubmit={(event) => execute(event, release.id)} aria-labelledby={form + "-title"}>
                <h5 id={form + "-title"}>{release.action} · {release.environment} · {mode === "continue" ? "dispatched, outcome unknown" : "authorized, awaiting execution"}</h5>
                <p>
                  Authorization <code>{release.id}</code>.{" "}
                  {mode === "continue"
                    ? "Continuing asks the deployment adapter again under the same execution identity; it does not start a second deployment."
                    : "Executing dispatches this exact artifact and monitoring policy through the runtime deployment adapter."}
                </p>
                <div>
                  <button className="btn" disabled={busy !== null}>{mode === "continue" ? "Continue execution" : actionLabels.execute}</button>
                </div>
              </form>
            );
          })}
          {record.effectiveStatus === "approved" && (
            <form className="card col" onSubmit={authorize} aria-labelledby="authorize-title">
              <h5 id="authorize-title">Authorize a release</h5>
              <label className="col">
                Action
                <select className="btn" name="releaseAction" defaultValue="promote">
                  <option value="promote">Promote</option>
                  <option value="retire">Retire</option>
                  <option value="rollback">Roll back</option>
                </select>
              </label>
              <label className="col">
                Environment
                <select className="btn" name="environment" defaultValue="research">
                  <option value="research">Research</option>
                  <option value="paper">Paper</option>
                </select>
              </label>
              <label className="col">
                Target authorization
                <select className="btn" name="targetId" defaultValue="">
                  <option value="">None · first promotion to research</option>
                  {releaseTargets(record.releases).map((release) => (
                    <option key={release.id} value={release.id}>
                      {release.action} · {release.environment} · {release.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                Environments allowed by current evidence: {record.observation?.allowedEnvironments.join(", ") || "none reported"}.
                Promotion to paper names the research authorization it follows; retirement and rollback name the authorization they apply to.
              </p>
              {reasonField("release", "Authorization reason")}
              <div><button className="btn p" disabled={busy !== null}>{actionLabels.authorize}</button></div>
            </form>
          )}
        </section>
      )}
    </section>
  );
}
