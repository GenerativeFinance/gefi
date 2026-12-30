"use client";

import { useEffect, useRef, useState } from "react";
import type { ReviewScope } from "@gefi/schemas/domain/evidence-bundle";
import { printedRequestRefusal, readSubjectReviews, requestReview, type SubjectReviews } from "@/lib/m8/bundle-review";
import { SCOPES } from "@/lib/m8/review-scopes";

/**
 * Asks other project members to review one or more results for one use (#1295). Each result gets its own request and its own
 * key; after a lost answer only the results not yet confirmed are sent again, under the same keys. Each result is read again just
 * before it is sent, and nothing more is sent once the page has moved to other results (#2325).
 */
export function RequestReview({ projectId, results, onRequested }: { projectId: string; results: { name: string; view: SubjectReviews }[]; onRequested: () => void }) {
  const [scope, setScope] = useState<ReviewScope>("numerical_validation");
  const [reviewers, setReviewers] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{ id: string; title: string; meaning: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sent = useRef<{ body: string; keys: string[]; done: boolean[] } | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const lists = results.map((result) => result.view.eligibleReviewers);
  if (lists.some((list) => list === null)) return <p className="mu">You need permission to write evidence in this project before you can ask for a review.</p>;
  // Only people who may review every result can be asked for all of them.
  const eligible = lists[0]!.filter((person) => lists.every((list) => list!.some((other) => other.userId === person.userId)));
  if (eligible.length === 0) return <p className="mu">Nobody else in this project may review now. The person who made the run cannot review it. Ask a project owner to add a reviewer.</p>;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (reviewers.length === 0) return setMessage({ id: "request-incomplete", title: "Choose at least one reviewer", meaning: "Nothing was sent." });
    if (!reason.trim()) return setMessage({ id: "request-incomplete", title: "Say what the reviewer should check", meaning: "Nothing was sent." });
    const body = JSON.stringify([scope, reviewers, reason.trim(), results.map((result) => result.view.subjectDigest)]);
    if (sent.current?.body !== body) sent.current = { body, keys: results.map(() => crypto.randomUUID()), done: results.map(() => false) };
    const { keys, done } = sent.current;
    setBusy(true);
    setMessage(null);
    for (const [index, { view }] of results.entries()) {
      if (done[index]) continue;
      const now = await readSubjectReviews(projectId, view.subject);
      if (!live.current) return;
      const problem = !now.ok ? { id: "request-unchecked", title: "The result could not be checked again", meaning: `The next request was not sent (${now.error}).` }
        : now.data.subjectDigest !== view.subjectDigest ? { id: "request-changed", title: "The evidence changed", meaning: "The next request was not sent. Reload, then read the result again." }
        : !reviewers.every((id) => now.data.eligibleReviewers?.some((person) => person.userId === id)) ? printedRequestRefusal(403, "reviewer_not_authorized") : null;
      if (problem) { setMessage(problem); setBusy(false); return; }
      const answer = await requestReview(projectId, view.subject, scope, reviewers, reason, keys[index]!);
      if (!live.current) return;
      if (!answer.ok) { setMessage(printedRequestRefusal(answer.status, answer.error)); setBusy(false); return; }
      done[index] = true;
    }
    sent.current = null;
    setBusy(false);
    onRequested();
  }

  return (
    <form className="col" style={{ gap: 12 }} onSubmit={submit} data-testid="request-review" noValidate>
      {results.length > 1 && <p>Sends one request for each: {results.map((result) => result.name).join(", ")}.</p>}
      <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="col"><legend className="b">For which use?</legend>
        {SCOPES.map((entry) => <label key={entry.scope} className="row" style={{ flexWrap: "nowrap", minHeight: 32 }}>
          <input type="radio" name="scope" checked={scope === entry.scope} onChange={() => setScope(entry.scope)} /><span>{entry.label}. <span className="mu">{entry.meaning}</span></span></label>)}
      </fieldset>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="col"><legend className="b">Who should decide? Each person chosen must approve.</legend>
        {eligible.map((person) => <label key={person.userId} className="row" style={{ flexWrap: "nowrap", minHeight: 32 }}>
          <input type="checkbox" checked={reviewers.includes(person.userId)} disabled={!reviewers.includes(person.userId) && reviewers.length >= 5}
            onChange={(event) => setReviewers(event.currentTarget.checked ? [...reviewers, person.userId] : reviewers.filter((id) => id !== person.userId))} />
          <span>{person.displayName} · {person.role}</span></label>)}
      </fieldset>
      <label className="col b">What should they check?
        <textarea rows={3} maxLength={2048} value={reason} onChange={(event) => setReason(event.currentTarget.value)} className="ctx" style={{ height: "auto", maxWidth: "none", padding: 10, fontWeight: 400 }} /></label>
      <div><button type="submit" className="btn p" style={{ minHeight: 44 }} disabled={busy}>Ask for a review</button></div>
      <div role="status" data-state={message?.id}>{busy ? "Sending…" : message && <><p className="b">{message.title}</p><p className="any">{message.meaning}</p></>}</div>
    </form>
  );
}
