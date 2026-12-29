"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { earlierReviewText, newReviewOutcome, newReviewRequest, type NewReviewField, type NewReviewOutcome } from "@/lib/m8/governance-new-review";
import type { ReviewRecord } from "@/lib/m8/governance-review";
import { ActionNotice } from "./governance-review-actions";

const TARGET = { minHeight: 44 };

/** Requests a separate review of the same model and intended use. Nothing from the earlier review is copied silently. */
export function GovernanceNewReviewForm({ record, onOutcome }: {
  record: ReviewRecord;
  /** The reader opens a recorded review, and reports a late answer if another record was opened since. */
  onOutcome: (outcome: NewReviewOutcome) => void;
}) {
  const { review } = record;
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState<{ field: NewReviewField; error: string } | null>(null);
  const [outcome, setOutcome] = useState<NewReviewOutcome | null>(null);
  const result = useRef<HTMLDivElement>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  // The route has no idempotency key, so a second send would create a second review. State alone can lag a fast repeat.
  const sending = useRef(false);
  useEffect(() => { if (outcome) result.current?.focus(); }, [outcome]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || sending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const request = newReviewRequest(record, {
      artifactId: String(data.get("artifactId") ?? ""), reviewers: String(data.get("reviewers") ?? ""), reason,
    });
    if ("error" in request) {
      setInvalid(request);
      form.querySelector<HTMLElement>(`[name="${request.field}"]`)?.focus();
      return;
    }
    sending.current = true;
    setInvalid(null);
    setOutcome(null);
    setBusy(true);
    let answered: NewReviewOutcome;
    try {
      const response = await fetch(request.path, {
        method: "POST",
        cache: "no-store",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify(request.body),
      });
      answered = newReviewOutcome(review.id, request.body, response.status, await response.json().catch(() => null));
    } catch {
      answered = newReviewOutcome(review.id, request.body, null, null);
    }
    sending.current = false;
    setBusy(false);
    if (answered.tone !== "recorded") setOutcome(answered);
    onOutcome(answered);
  }

  const field = (name: NewReviewField) => ({
    name,
    className: "btn",
    style: TARGET,
    "aria-invalid": invalid?.field === name || undefined,
    "aria-describedby": `new-review-${name}-help` + (invalid?.field === name ? ` new-review-${name}-error` : ""),
  });
  const error = (name: NewReviewField) => invalid?.field === name &&
    <p id={`new-review-${name}-error`} role="alert" className="sm" style={{ color: "var(--bad)" }}>{invalid.error}</p>;

  return (
    <section className="card col" aria-labelledby="new-review-heading" aria-busy={busy} style={{ overflowWrap: "anywhere" }}>
      <h3 id="new-review-heading">Request a new review</h3>
      <p>
        This opens a separate review of the same model and intended use. No earlier decision is copied, and this
        record stays unchanged. The person who submits it becomes the requester and cannot review it. The service
        checks whether you may request a review.
      </p>
      <div ref={result} tabIndex={-1} aria-label="New review request outcome">
        {busy && <p role="status">Sending to the review service…</p>}
        {outcome && <ActionNotice notice={{ ...outcome, action: "request" }} />}
      </div>
      <form className="col" noValidate onSubmit={(event) => void submit(event)} aria-labelledby="new-review-heading">
        <dl className="kvs">
          <dt>Model</dt><dd><code>{review.modelId}</code></dd>
          <dt>Intended use</dt><dd>{review.scope.intendedUse}</dd>
          <dt>Reviewers on this record</dt><dd><code>{review.reviewerIds.join(", ")}</code></dd>
        </dl>
        <label className="col">
          Artifact ID
          <input {...field("artifactId")} defaultValue={review.artifactId} autoComplete="off" spellCheck={false} required />
        </label>
        <p id="new-review-artifactId-help" className="sm">This is the artifact of the earlier review. If the model has a newer version, enter the artifact of that version.</p>
        {error("artifactId")}
        <label className="col">
          Reviewer member IDs (comma or space separated)
          <input {...field("reviewers")} autoComplete="off" spellCheck={false} required />
        </label>
        <p id="new-review-reviewers-help" className="sm">
          Name 1 to 10 different members, not the person who submits. Each one can read the new review record and,
          when its evidence is supported, the submitted artifact.
        </p>
        {error("reviewers")}
        <label className="col">
          Reason for the new review
          <textarea {...field("reason")} ref={reasonField} rows={3} maxLength={2048} required value={reason}
            onChange={(event) => setReason(event.target.value)} />
        </label>
        <p id="new-review-reason-help" className="sm">The service records no link between the two reviews. Add the earlier review ID to the reason if readers need it.</p>
        {error("reason")}
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <button type="button" className="btn" style={{ ...TARGET, height: "auto", whiteSpace: "normal" }}
            disabled={busy || reason.includes(review.id) || reason.length + earlierReviewText(review.id).length + 1 > 2048}
            onClick={() => {
              setReason((typed) => (typed.trim() ? `${typed.trimEnd()} ` : "") + earlierReviewText(review.id));
              reasonField.current?.focus();
            }}>
            Add the earlier review ID to the reason
          </button>
          <button className="btn p" style={{ ...TARGET, height: "auto", whiteSpace: "normal" }} disabled={busy}>Request new review</button>
        </div>
      </form>
    </section>
  );
}
