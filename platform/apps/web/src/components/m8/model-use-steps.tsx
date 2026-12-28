"use client";

import { button, field, heading } from "./model-use-parts";
import { nextSteps, openCase, triggersOf, type Step, type Use } from "@/lib/m8/model-uses";

export type Draft = { of: string; step: Step; text: string; expires: string; review: string; accepted: string[] };
const STEPS: Record<Step, { open: string; send: string; label: string; help: string }> = {
  validate: { open: "Approve this use", send: "Record approval", label: "Why the evidence is enough", help: "You approve the use on its newest observation until the evidence expires. A missed review suspends it." },
  suspend: { open: "Suspend this use", send: "Suspend now", label: "Reason", help: "This also suspends every approved use of the same model version and every use that depends on one, and cancels their waiting releases. Only a separate person can reinstate it, after a remediation and new evidence." },
  remediate: { open: "Record a remediation", send: "Record remediation", label: "What was fixed", help: "This does not lift the suspension. A new observation and a separate person are still needed." },
  reinstate: { open: "Reinstate this use", send: "Reinstate now", label: "Why it can be relied on again", help: "You confirm the remediation and the newest observation. Cancelled releases stay cancelled." },
  object: { open: "Object", send: "Record objection", label: "Your objection", help: "It stays in the history and is counted wherever the result is shown. It does not suspend the use." },
};
/** Sources whose change caused the open case, with the content a remediation can accept. */
const revised = (use: Use) => {
  const current = use.detail && openCase(use.detail), found = new Map<string, string>();
  for (const { kind, detail } of current?.faults.flatMap(triggersOf) ?? []) if (kind === "revised_feed") found.set(String(detail.sourceId), String(detail.observedSha256));
  return [...found];
};
/** The request a draft stands for. A chosen day starts at midnight UTC. */
export function requestOf(draft: Draft, use: Use, evidenceId: string | null) {
  const text = draft.text.trim(), day = (value: string) => `${value}T00:00:00.000Z`;
  if (draft.step === "suspend") return { reason: text };
  if (draft.step === "object") return { statement: text };
  if (draft.step === "remediate") return { statement: text, sourceBaselines: revised(use).filter(([id]) => draft.accepted.includes(id)).map(([id, sha256]) => ({ id, sha256 })) };
  return { observationId: evidenceId, evidenceExpiresAt: day(draft.expires), nextReviewAt: day(draft.review), statement: text };
}

export function ModelUseSteps({ of, use, userId, roles, draft, busy, onDraft, onSend }: {
  of: string; use: Use; userId: string; roles: string[]; draft: Draft | null; busy: boolean; onDraft: (draft: Draft | null) => void; onSend: (draft: Draft, body: unknown) => void;
}) {
  const { steps, needs, evidenceId } = nextSteps(use, userId, roles);
  const open = draft && steps.includes(draft.step) ? draft : null, words = open && STEPS[open.step];
  const dated = open?.step === "validate" || open?.step === "reinstate", sources = open?.step === "remediate" ? revised(use) : [];
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const edit = (change: Partial<Draft>) => onDraft({ ...open!, ...change });
  return <>
    <h3 className={heading}>What you can do</h3>
    {needs.length > 0 && <><p className="text-sm">{use.status === "suspended" ? "Before this use can be active again:" : use.status === "active" ? "To keep this use active:" : "Before this use can be active:"}</p>
      <ul className="flex flex-col gap-1 text-sm" aria-label="What is still needed">{needs.map(({ text, met }) => <li key={text}><strong>{met ? "Done" : met === null ? "Check" : "To do"}:</strong> {text}</li>)}</ul></>}
    <div className="flex flex-wrap gap-3">{steps.map(step => <button key={step} type="button" className={button} disabled={busy} aria-expanded={open?.step === step} aria-controls={open?.step === step ? "use-step" : undefined}
      onClick={() => onDraft(open?.step === step ? null : { of, step, text: "", expires: "", review: "", accepted: [] })}>{STEPS[step].open}</button>)}</div>
    {steps.length === 0 && <p className="text-sm">Nothing. Your role can only read this use.</p>}
    {open && words && <form id="use-step" aria-label={words.open} className="flex flex-col gap-3 rounded-md border border-slate-700 p-3" onSubmit={event => { event.preventDefault(); if (!busy) onSend(open, requestOf(open, use, evidenceId)); }}>
      <p id="use-step-help" className="text-sm text-slate-300">{words.help}</p>
      <label htmlFor="use-step-text" className="block text-sm font-semibold">{words.label}</label>
      <textarea id="use-step-text" required rows={3} maxLength={2048} aria-describedby="use-step-help" className={field} value={open.text} onChange={event => edit({ text: event.currentTarget.value })} />
      {dated && <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="use-step-review" className="block text-sm font-semibold">Next review (day begins, UTC)</label><input id="use-step-review" type="date" required min={tomorrow} className={field} value={open.review} onChange={event => edit({ review: event.currentTarget.value })} /></div>
        <div><label htmlFor="use-step-expires" className="block text-sm font-semibold">Evidence expires (day begins, UTC)</label><input id="use-step-expires" type="date" required min={tomorrow} className={field} value={open.expires} onChange={event => edit({ expires: event.currentTarget.value })} /></div>
      </div>}
      {sources.length > 0 && <fieldset className="flex flex-col gap-2"><legend className="text-sm font-semibold">Accept the changed data as the new baseline</legend>
        {sources.map(([id, sha256]) => <label key={id} className="flex min-h-11 min-w-0 items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={open.accepted.includes(id)}
          onChange={event => edit({ accepted: event.currentTarget.checked ? [...open.accepted, id] : open.accepted.filter(row => row !== id) })} /><span className="min-w-0">Source {id}, now with SHA-256 <code className="break-all">{sha256}</code></span></label>)}</fieldset>}
      <button type="submit" className={button} disabled={busy || !open.text.trim() || dated && (!open.expires || !open.review)}>{busy ? "Sending…" : words.send}</button>
    </form>}
  </>;
}
