"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  actionLabels,
  actionOutcome,
  actionRequest,
  offeredActions,
  type ActionOutcome,
  type ReviewAction,
} from "@/lib/m8/governance-actions";
import type { ReviewRecord } from "@/lib/m8/governance-review";
import { StatePanel } from "./state-panel";

export type ActionNoticeValue = ActionOutcome & { action: ReviewAction };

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
        title={`${actionLabels[notice.action]}: ${titles[notice.tone]}`}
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

  const reasonField = (form: string, label: string) => (
    <label className="col">
      {label}
      <textarea
        className="btn"
        name="reason"
        rows={2}
        maxLength={2048}
        required
        aria-invalid={inputError?.form === form || undefined}
        aria-describedby={inputError?.form === form ? form + "-error" : undefined}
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
              {reasonField("decision", "Decision reason")}
              <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                {offered.approve && <button className="btn p" value="approve" disabled={busy !== null}>{actionLabels.approve}</button>}
                <button className="btn" value="reject" disabled={busy !== null}>{actionLabels.reject}</button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
