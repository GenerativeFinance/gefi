"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";

const discussions = [
  { id: "runway", title: "Why did this changed-assumption case cross zero?", model: "MDL-0007 v1.3", href: "/models/builder?run=RUN-2292", evidence: "RUN-2292, compared with RUN-2291: inspect all 24 periods and the changed growth input.", disclosure: "Illustrative model-builder author; assumes the sample input sources. No real person or community activity is represented." },
  { id: "evidence", title: "Does a matching digest prove the financial calculation?", model: "MDL-0012 v0.5", href: "/evidence?dataset=DS-0102%403", evidence: "DS-0102 v3 metadata envelope: byte and context checks are separate from runtime proof and current permission.", disclosure: "Illustrative reviewer author; no independent verifier result, certification or commercial relationship is asserted." },
];
export function LearningCommunity({ title = "Discuss the evidence · labelled examples", groupsLink = true, onDraftCount }: {
  title?: string; groupsLink?: boolean;
  /** Told how many unsubmitted report drafts are in page memory (0 or 1), so a summary can show the real count. */
  onDraftCount?: (count: number) => void;
} = {}) {
  const [selected, setSelected] = useState<string | null>(null), [reason, setReason] = useState("");
  const [draft, setDraft] = useState<{ title: string; reason: string } | null>(null), [error, setError] = useState("");
  const panel = useRef<HTMLElement>(null), status = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (error) status.current?.focus(); }, [error]);
  useEffect(() => { if (selected || draft) panel.current?.focus(); }, [selected, draft]);
  // Before the paint, so the summary never shows the old count beside a draft that was just kept.
  useLayoutEffect(() => { onDraftCount?.(draft ? 1 : 0); }, [draft, onDraftCount]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const discussion = discussions.find(d => d.id === selected);
    if (!discussion || !reason.trim() || reason.length > 2000) return setError("Describe the concern in up to 2000 characters. Do not include private data or credentials.");
    setDraft({ title: discussion.title, reason: reason.trim() }); setSelected(null); setError("");
  }
  function close() { setSelected(null); setDraft(null); setReason(""); setError(""); opener.current?.focus(); }
  return <section className="col" aria-labelledby="learning-community-heading">
    <h2 id="learning-community-heading" className="b">{title}</h2>
    <p className="sm mu">These are sample discussion prompts, not live posts or endorsements. Popularity is not technical validation. Joining a group grants no data access and commits no capital. Live posting, membership and moderation are not connected.</p>
    {groupsLink && <p className="sm">Groups, live posting and moderation are held for an owner decision. <Link href="/community/groups">Read what is held and why</Link>.</p>}
    {discussions.map(item => <article className="card col" key={item.id}>
      <h3 className="b">{item.title}</h3><p className="sm">Model/version: <Link href={item.href}>{item.model}</Link></p>
      <p className="sm">Evidence to inspect: {item.evidence}</p><p className="xs mu">Conflict / authorship disclosure: {item.disclosure}</p>
      <button type="button" className="btn wrap" onClick={event => { opener.current = event.currentTarget; setSelected(item.id); setDraft(null); setReason(""); setError(""); }}>Prepare a report draft for “{item.title}”</button>
    </article>)}
    {(selected || draft) && <section ref={panel} className="card col" tabIndex={-1} aria-label="Unsubmitted community report">
      {error && <p className="st err sm" role="alert" tabIndex={-1} ref={status}>{error}</p>}
      {selected ? <form className="col" onSubmit={submit} noValidate><h3 className="b">Prepare a report · nothing is sent</h3>
        <p className="sm">For: {discussions.find(item => item.id === selected)?.title}. Include public model/run references only. Do not paste raw data, personal details or credentials.</p>
        <label className="col sm">Report concern<textarea className="btn" rows={4} style={{ minHeight: 96, width: "100%", boxSizing: "border-box", textAlign: "left" }} value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} /></label>
        <button type="submit" className="btn">Keep an unsubmitted report draft</button>
      </form> : <><h3 className="b">Unsubmitted report draft</h3><p className="sm">{draft?.title}</p><p className="sm">{draft?.reason}</p><p className="sm mu" role="status">Kept in page memory only. No moderator was contacted; reloading clears this draft.</p></>}
      <button type="button" className="btn" onClick={close}>Discard draft and return to discussion</button>
    </section>}
  </section>;
}
