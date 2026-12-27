"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cashCall } from "@/lib/m8/authorized-cash";
import { ABOUT, explainQuestion, myQuestionsResponse, pointsAt, questionHref, questionsOfResponse, questionsPath, ROLE, standingOf, type MyQuestion, type ProjectQuestion, type QuestionsOf } from "@/lib/m8/project-questions";
import { DocumentDigest, field, submit, useSend, utc } from "./funding-parts";

type Props = { projectId: string; type: QuestionsOf["subjectType"]; id: string; onChanged?: () => void };

/** Questions about one exact cash result or application. The caller gives it a `key`, so that another version starts afresh. */
export function ProjectQuestions({ projectId, type, id, onChanged }: Props) {
  const path = questionsPath(projectId, type, id), heading = useId(), send = useSend();
  const [shown, setShown] = useState<QuestionsOf | null>(null), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [asked, setAsked] = useState(0);
  const current = useRef(path);
  const read = useCallback(async () => {
    current.current = path;
    const result = await cashCall(path, questionsOfResponse);
    if (current.current !== path) return;
    // Whoever may not read this sees nothing of it, not even what was on the page.
    setShown(result.ok ? result.data : null);
    if (!result.ok && ![401, 403, 404].includes(result.status)) setError(result.error);
  }, [path]);
  useEffect(() => { void read(); }, [read]);
  async function record(body: unknown, done: string) {
    setBusy(true); setError(""); setMessage("");
    const result = await send(path, questionsOfResponse, body);
    if (current.current !== path) return;
    if (result.ok) { setShown(result.data); setMessage(done); onChanged?.(); } else { setError(result.error); await read(); }
    setBusy(false);
    return result.ok;
  }
  if (!shown && !error) return null;
  return <section className="card col" aria-labelledby={heading} style={{ minWidth: 0 }}>
    <h2 className="b" id={heading}>Questions</h2>
    <div role="alert">{error && <p className="sm b">{explainQuestion(error)}</p>}</div>
    <p role="status" className="sm">{message}</p>
    {shown && <>
      {shown.withheld && <p className="sm">The permission to use the data has ended, so what people wrote is not shown.</p>}
      {shown.questions.length ? <ul className="sm col" aria-label="Questions" style={{ listStyle: "none", padding: 0, margin: 0, gap: 12 }}>{shown.questions.map(question =>
        <Question key={`${question.threadId} ${question.revision}`} question={question} all={shown} busy={busy} onRecord={record} />)}</ul> : <p className="sm mu">No questions.</p>}
      {shown.mayAsk && <details><summary className="sm b">Ask a question</summary>
        <form key={asked} className="col" aria-label="Ask a question" data-unsent="question" onSubmit={submit(async form => {
          const [kind, figure] = field(form, "about").split(" ", 2);
          if (await record({ kind: "open", target: figure ? { type: kind, id: figure } : null, question: field(form, "question"), material: form.has("material"), ...person(field(form, "person")), dueAt: `${field(form, "due")}T23:59:59Z` }, "Question recorded. The person sees it in GeFi. Nobody was sent an email.")) setAsked(asked + 1);
        })}>
          <label className="col sm">Your question<textarea className="btn" name="question" rows={2} required maxLength={2000} /></label>
          <label className="col sm">About<select className="btn" name="about"><option value="">All of it</option>{shown.figures.map(figure => <option key={`${figure.type} ${figure.id}`} value={`${figure.type} ${figure.id}`}>{figure.label}</option>)}</select></label>
          <PersonChoice label="Who answers" people={shown.people} without={shown.readerId} />
          <label className="col sm">Answer by<input className="btn" type="date" name="due" required /></label>
          <label className="row sm"><input type="checkbox" name="material" defaultChecked /> Important: nobody can approve until it is answered</label>
          <button className="btn wrap" disabled={busy}>Send question</button>
        </form></details>}
    </>}
  </section>;
}

function Question({ question: q, all, busy, onRecord }: { question: ProjectQuestion; all: QuestionsOf; busy: boolean; onRecord: (body: unknown, done: string) => Promise<boolean | undefined> }) {
  const who = (id: string) => id === all.readerId ? "you" : <code className="xs">{id}</code>, name = q.question ?? "a question", older = q.blocks === "asked_of_older_revision", about = pointsAt(q);
  const change = { threadId: q.threadId, revision: q.revision }, answers = q.assigneeId === all.readerId && q.askedBy !== all.readerId && q.state === "open";
  const role = all.people.find(p => p.userId === q.assigneeId)?.roles.includes(q.role);
  return <li className="col" style={{ borderLeft: "2px solid var(--line, #445)", paddingLeft: 12, overflowWrap: "anywhere" }}>
    <p className="b">{q.question ?? "Not shown"}</p>
    {about && <p>{about}</p>}
    <p>{standingOf(q, all.closed)}</p>
    <p className="xs mu">Asked by {who(q.askedBy)} of version {q.askedOfRevision}. For {who(q.assigneeId)} by {q.dueAt.slice(0, 10)}.{q.evidenceSha256 && <> Evidence: SHA-256 <code>{q.evidenceSha256}</code></>}</p>
    {q.comments.map((c, i) => <p key={i} className="mu">{c.body ?? "Not shown"} <span className="xs">{who(c.actorId)}, {utc(c.at)}, version {c.artifactRevision}</span></p>)}
    {all.mayAsk && <div className="col">
      {older && <button type="button" className="btn s wrap" aria-label={`Ask again of this version: ${name}`} disabled={busy} onClick={() => void onRecord({ kind: "carry_forward", ...change }, "Asked again of this version.")}>Ask again of this version</button>}
      {answers && role && !older && <details><summary aria-label={`Answer: ${name}`}>Answer</summary><form className="col" aria-label="Answer" data-unsent="question" onSubmit={submit(form => void onRecord({ kind: "resolve", ...change, rationale: field(form, "rationale"), evidenceSha256: field(form, "evidence") }, "Answered. This approves nothing."))}>
        <label className="col sm">Your answer<textarea className="btn" name="rationale" rows={2} required maxLength={2000} /></label><DocumentDigest label="The document that shows it" name="evidence" />
        <button className="btn wrap" disabled={busy}>Send answer</button></form></details>}
      {q.state === "open" && <><details><summary aria-label={`Comment: ${name}`}>Comment</summary><form className="col" aria-label="Comment" data-unsent="question" onSubmit={submit(form => void onRecord({ kind: "comment", ...change, body: field(form, "body"), mentions: [] }, "Comment recorded."))}>
        <label className="col sm">Your comment<textarea className="btn" name="body" rows={2} required maxLength={2000} /></label><button className="btn wrap" disabled={busy}>Send comment</button></form></details>
      {!older && <details><summary aria-label={`Give it to someone else: ${name}`}>Give it to someone else</summary><form className="col" aria-label="Give it to someone else" data-unsent="question" onSubmit={submit(form => void onRecord({ kind: "reassign", ...change, assigneeId: person(field(form, "person")).assigneeId, reason: field(form, "reason") }, "Given to someone else."))}>
        <PersonChoice label="Who answers now" people={all.people.filter(p => p.roles.includes(q.role)).map(p => ({ ...p, roles: [q.role] }))} without={q.askedBy} /><label className="col sm">Reason<input className="btn" name="reason" required maxLength={2000} /></label>
        <button className="btn wrap" disabled={busy}>Give it to them</button></form></details>}</>}
    </div>}
  </li>;
}

const person = (value: string) => { const [assigneeId = "", role = ""] = value.split(" "); return { assigneeId, role }; };
/** The people who can answer here now. Nobody can settle their own question, so `without` is left out. */
function PersonChoice({ label, people, without }: { label: string; people: QuestionsOf["people"]; without: string }) {
  return <label className="col sm">{label}<select className="btn" name="person" required defaultValue=""><option value="" disabled>Choose</option>{people.filter(p => p.userId !== without).flatMap(p => p.roles.map(role => <option key={`${p.userId} ${role}`} value={`${p.userId} ${role}`}>{ROLE[role]} {p.userId}</option>))}</select></label>;
}

/** Questions about results and applications that wait for the signed-in person, by due date. It has no question text or amount. */
export function QuestionInbox({ onOpen }: { onOpen?: (item: MyQuestion) => void }) {
  const [items, setItems] = useState<MyQuestion[]>([]), heading = useId();
  useEffect(() => { void cashCall("/v1/questions", myQuestionsResponse).then(result => { if (result.ok) setItems(result.data.items); }); }, []);
  if (!items.length) return null;
  return <section className="card col" aria-labelledby={heading}><h2 className="b" id={heading}>Questions for you</h2>
    <ul className="sm col" aria-label="Questions for you">{items.map(item => { const text = `${item.projectId}: ${ABOUT[item.subjectType]}, by ${item.dueAt.slice(0, 10)}`; return <li key={`${item.subjectId} ${item.threadId}`} style={{ overflowWrap: "anywhere" }}>
      {onOpen && item.subjectType === "funding_application" ? <button type="button" className="btn s wrap" onClick={() => onOpen(item)}>{text}</button> : <a href={questionHref(item)}>{text}</a>}{item.overdue && <b> Overdue</b>}</li>; })}</ul></section>;
}
