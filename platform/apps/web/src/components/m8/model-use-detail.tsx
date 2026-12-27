"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { button, Facts, heading, link, Note, panel, ProblemNote, When } from "./model-use-parts";
import { ModelUseResult } from "./model-use-result";
import { ModelUseSteps, type Draft } from "./model-use-steps";
import { causeText, CLAIM_LABEL, findingText, openCase, openUse, STATUS_LABEL, takeStep, triggersOf, utc, wasRecorded, words, type Answer, type Sent, type Step, type Use, type UseEvent } from "@/lib/m8/model-uses";

const DONE: Record<Step, string> = { validate: "Your approval is recorded.", suspend: "The use is suspended.", remediate: "Your remediation is recorded.", reinstate: "The use is reinstated.", object: "Your objection is recorded." };
const EVENT: Record<string, string> = { validated: "Approved", suspended: "Suspended", trigger_added: "Another cause added", remediated: "Remediation", reinstated: "Reinstated", dissent: "Objection", out_of_scope: "Asked for an unapproved purpose" };
const RELEASE = { scheduled: "Waiting", released: "Released", invalidated: "Cancelled by a suspension" };
type Message = { tone: "alert" | "status"; text: string; id: number };

export function ModelUseDetail({ project, useId, userId, roles, refresh, draft, sent, focus, href, onDraft, onLost, onChanged }: {
  project: string; useId: string; userId: string; roles: string[]; refresh: number; draft: Draft | null; sent: RefObject<Sent | null>; focus: RefObject<boolean>;
  href: (useId: string) => string; onDraft: (draft: Draft | null) => void; onLost: () => void; onChanged: () => void;
}) {
  const of = `${project}/${useId}`;
  const [load, setLoad] = useState<Answer<Use> | null>(null), [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState(false), [taken, setTaken] = useState(0);
  const page = useRef<AbortController>(null), title = useRef<HTMLHeadingElement>(null), sending = useRef(false);
  useEffect(() => { page.current = new AbortController(); return () => page.current?.abort(); }, []);
  const tell = (tone: Message["tone"], text: string) => setMessage({ tone, text, id: Date.now() });
  useEffect(() => {
    const controller = new AbortController();
    openUse(project, useId, controller.signal).then(answer => {
      if (answer.kind === "signed_out" || answer.kind === "denied") return onLost();
      // A step whose answer never arrived is looked up in the history before anyone can send it again.
      const open = !sending.current && sent.current?.of === of ? sent.current : null;
      if (answer.kind === "ok" && open) {
        sent.current = null;
        if (wasRecorded(open, answer.data, userId)) { onDraft(null); tell("status", `The answer was lost, but the register shows it. ${DONE[open.step]}`); }
        else tell("alert", "The answer was lost, and the register did not show your step when it was read again. Your entries are kept. Check the history below before you send it again.");
      }
      setLoad(answer);
    }, () => {});
    return () => controller.abort();
  }, [project, useId, of, userId, refresh, sent, onDraft, onLost]);
  const ready = load?.kind === "ok";
  useEffect(() => { if (ready && focus.current) { focus.current = false; title.current?.focus(); } }, [ready, focus]);

  if (!load) return <p role="status">Reading the use…</p>;
  if (load.kind !== "ok") return <ProblemNote problem={load} retry={() => { setLoad(null); onChanged(); }} />;
  const use = load.data, { detail } = use, current = detail && openCase(detail);
  const person = (id: string | null) => id === null ? "the register" : <><code className="break-all">{id}</code>{id === userId && " (you)"}</>;
  const other = (id: string) => <Link className={link} scroll={false} href={href(id)}>{id}</Link>;

  async function send(step: Draft, body: unknown) {
    if (sending.current) return;
    sending.current = true;
    sent.current = { of, step: step.step, text: step.text.trim(), after: Math.max(0, ...detail!.history.map(event => event.sequence)) };
    setBusy(true); setMessage(undefined);
    try {
      const answer = await takeStep(project, useId, step.step, body, page.current!.signal);
      sending.current = false; setBusy(false); setTaken(n => n + 1);
      if (answer.kind === "signed_out") return onLost();
      // Anything but a clear answer leaves `sent` in place and hides the use until it has been read again.
      if (answer.kind === "unavailable" || answer.kind === "malformed") setLoad(null);
      else {
        sent.current = null;
        if (answer.kind === "ok") { onDraft(null); setLoad(answer); tell("status", DONE[step.step]); }
        else if (answer.kind === "refused") tell("alert", answer.text);
        else { setLoad(null); tell("alert", "Your access does not cover this step, so nothing was recorded. Ask the project administrator for the permission."); }
      }
      onChanged();
    } catch { /* the page was left; the next reading looks the step up */ }
  }

  return <section className={panel} aria-labelledby="model-use">
    <h2 id="model-use" ref={title} tabIndex={-1} className="break-words text-xl font-semibold focus:outline focus:outline-2 focus:outline-cyan-300">{use.versionId} · {words(use.modelClass)}</h2>
    <p data-testid="use-status"><strong>{STATUS_LABEL[use.status]}</strong></p>
    {message && <Note key={message.id} tone={message.tone} testId="use-message"><p className="break-words">{message.text}</p></Note>}
    {!detail && <p data-testid="use-summary-only">Your access covers only this summary. To see the people, approved purposes, evidence and reasons, ask the project administrator for permission to read evidence.</p>}

    {detail && current && <div className="flex flex-col gap-2" data-testid="use-case">
      <h3 className={heading}>Open case</h3>
      <p className="text-sm">Suspended on <When at={current.start.createdAt} /> by {person(current.start.actorId)}.</p>
      <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="Causes">{current.faults.flatMap(event => triggersOf(event).map((trigger, i) => <li key={`${event.eventId}/${i}`} className="break-words">{causeText(trigger)}</li>))}</ul>
      {current.relation !== "origin" && <p className="text-sm">The fault was found in {current.relation === "same_version" ? "another use of this model version" : "a use this one depends on"}: {other(current.originUseId)}</p>}
    </div>}
    {detail && use.status === "upstream_unavailable" && <p className="text-sm">It depends on: {detail.record.dependencies.upstreamUseIds.map(id => <span key={id} className="block">{other(id)}</span>)}</p>}

    {detail && <ModelUseSteps of={of} use={use} userId={userId} roles={roles} draft={draft?.of === of ? draft : null} busy={busy} onDraft={onDraft} onSend={(step, body) => void send(step, body)} />}
    <ModelUseResult key={`${use.status}/${use.evidenceExpiresAt}/${taken}`} project={project} use={use} onLost={onLost} onAsked={onChanged} />

    <h3 className={heading}>Approved scope</h3>
    <Facts rows={[["Kind of claim", CLAIM_LABEL[use.claim]], ["Evidence expires", use.evidenceExpiresAt ? <When at={use.evidenceExpiresAt} /> : "Not approved yet"], ["Requests outside the scope", String(use.outOfScopeFlags)],
      ...(detail ? [["Purposes", detail.record.approvedUses.join("; ")], ["Restrictions", detail.record.restrictions.map(row => row.statement).join("; ") || "None"],
        ["Importance", `${words(detail.record.materiality.level)}: ${detail.record.materiality.rationale}`], ["Exceptions", detail.record.exceptions.map(row => `${row.statement} (until ${utc(row.expiresAt)})`).join("; ") || "None"],
        ["Next review", detail.nextReviewAt ? <><When at={detail.nextReviewAt} />{detail.reviewOverdue && " (overdue)"}</> : "Not set"],
        ["Relied on by", detail.record.dependencies.downstream.map(row => row.reference).join("; ") || "Nothing listed"], ["Fallback", detail.record.fallbackUseId ? other(detail.record.fallbackUseId) : "None"]] as Parameters<typeof Facts>[0]["rows"] : [])]} />
    {detail && <>
      <h3 className={heading}>People</h3>
      <Facts rows={[["Decides on the use", person(detail.record.decisionOwner)], ["Developer", person(detail.record.developer)], ["Named validator", person(detail.record.validator)], ["Registered by", person(detail.registeredBy)],
        ["Last approved by", detail.validatedBy ? person(detail.validatedBy) : "Nobody yet"]]} />
      <h3 className={heading}>Thresholds</h3>
      <Facts rows={[["Set", `Version ${detail.thresholds.setVersion} for ${words(use.modelClass).toLowerCase()}`], ["Registered", <When key="at" at={detail.thresholds.registeredAt} />], ["Record SHA-256", <code key="sha" className="break-all">{detail.thresholds.recordDigest}</code>]]} />
      <p className="text-sm text-slate-300">The register does not send the limits to this page. Where a limit was missed or could not be judged, the evidence below names it.</p>
      <h3 className={heading}>Evidence history</h3>
      {detail.observations.length === 0 ? <p className="text-sm">No observation has been recorded.</p> : <ol className="flex flex-col gap-3 text-sm" aria-label="Evidence history">{detail.observations.toReversed().map(row => <li key={row.observationId} className="break-words border-l-2 border-slate-600 pl-3">
        <strong>{words(row.outcome)}</strong> · recorded <When at={row.createdAt} /> by {person(row.recordedBy)}
        <span className="block">Covers <When at={row.observation.window.from} /> to <When at={row.observation.window.to} /> · {row.observation.sampleSize} rows · {row.observation.labelCount} outcomes</span>
        {row.findings.map((finding, i) => <span key={i} className="block">{findingText(finding)}</span>)}</li>)}</ol>}
      <h3 className={heading}>Releases</h3>
      {detail.releases.length === 0 ? <p className="text-sm">Nothing has been scheduled.</p> : <ul className="flex flex-col gap-1 text-sm" aria-label="Releases">{detail.releases.map(row => <li key={row.releaseId} className="break-words">
        <strong>{RELEASE[row.status]}</strong> · receipt {row.receiptId} · {row.decidedAt ? <When at={row.decidedAt} /> : <>due <When at={row.scheduledFor} /></>}</li>)}</ul>}
      <h3 className={heading}>History and objections</h3>
      {detail.history.length === 0 ? <p className="text-sm">Nothing has happened since it was registered.</p> : <ol className="flex flex-col gap-3 text-sm" aria-label="History and objections">{detail.history.toReversed().map(event => <li key={event.eventId} className="break-words border-l-2 border-slate-600 pl-3">
        <strong>{EVENT[event.kind] ?? words(event.kind)}</strong> · <When at={event.createdAt} /> · {person(event.actorId)}<span className="block">{eventText(event)}</span></li>)}</ol>}
    </>}
    <button type="button" className={button} disabled={busy} onClick={() => { setMessage(undefined); onChanged(); }}>Read this use again</button>
  </section>;
}
const eventText = (event: UseEvent) => typeof event.body.statement === "string" ? event.body.statement : typeof event.body.requestedUse === "string" ? event.body.requestedUse : triggersOf(event).map(causeText).join(" ");
