"use client";

// #83: the approvals (activations) of one model version in one project, and withdrawing one of them. The parent holds
// what is typed and the last answer, because every re-read of access takes this part off the screen for a moment.
import { useEffect, useRef, useState, type Ref } from "react";
import { button, field } from "./model-use-parts";
import type { ProjectModelVersion } from "@/lib/m8/project-model-registry";
import { checkReason, mayWithdraw, withdrawApproval, type WithdrawalAnswer } from "@/lib/m8/model-withdrawal";

export type WithdrawalDraft = { activationId: string | null; reason: string; answer: Pick<WithdrawalAnswer, "message"> & { kind: WithdrawalAnswer["kind"] | "invalid" } | null };
export const emptyWithdrawalDraft: WithdrawalDraft = { activationId: null, reason: "", answer: null };

export function ModelApprovals({ projectId, versionId, roles, activations, draft, onDraft, onChanged, messageRef }: {
  projectId: string; versionId: string; roles: readonly string[]; activations: ProjectModelVersion["activations"];
  draft: WithdrawalDraft; onDraft: (change: (draft: WithdrawalDraft) => WithdrawalDraft) => void;
  /** Reads access and the version again. "message" puts the focus on the outcome afterwards. */
  onChanged: (focus: "message" | "page") => void; messageRef: Ref<HTMLParagraphElement>;
}) {
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true), problem = useRef<HTMLParagraphElement>(null), reason = useRef<HTMLTextAreaElement>(null);
  const openers = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const allowed = mayWithdraw(roles);
  const done = draft.answer && (draft.answer.kind === "stored" || draft.answer.kind === "earlier") &&
    activations.some((item) => item.activationId === draft.activationId && item.status === "revoked") ? draft.answer.message : null;
  const later = (focus: () => void) => requestAnimationFrame(() => { if (mounted.current) focus(); });

  const open = (activationId: string) => {
    onDraft(() => ({ activationId, reason: "", answer: null }));
    later(() => reason.current?.focus());
  };
  const close = (activationId: string) => {
    const unknown = draft.answer?.kind === "unknown";
    onDraft(() => emptyWithdrawalDraft);
    // The approval may be gone already, so the page reads it again instead of showing it as it was.
    if (unknown) return onChanged("page");
    later(() => openers.current.get(activationId)?.focus());
  };
  const send = async (activationId: string) => {
    if (busy) return;
    const checked = checkReason(draft.reason);
    if (!checked.ok) {
      onDraft((held) => ({ ...held, answer: { kind: "invalid", message: checked.problem } }));
      return void later(() => reason.current?.focus());
    }
    setBusy(true);
    const answer = await withdrawApproval(projectId, versionId, activationId, checked.reason);
    // The parent drops this when the person has moved to another project or version in the meantime.
    onDraft((held) => held.activationId === activationId ? { ...held, answer } : held);
    if (!mounted.current) return;
    setBusy(false);
    if (answer.kind === "stored" || answer.kind === "earlier") onChanged("message");
    else if (answer.kind === "signed_out") onChanged("page");
    else later(() => problem.current?.focus());
  };

  return (
    <section aria-labelledby="registry-approvals-heading" className="min-w-0 space-y-2">
      <h3 id="registry-approvals-heading" className="font-semibold">Capability activations</h3>
      <p className="text-sm text-slate-300">An activation is the approval to run this version in this project. Someone with the role of owner or administrator can withdraw it.</p>
      {done && <p ref={messageRef} tabIndex={-1} role="status" data-testid="withdrawal-done" className="break-words rounded-md border border-emerald-400/60 p-3 text-sm focus:outline focus:outline-2 focus:outline-cyan-300">{done}</p>}
      {activations.length === 0 ? (
        <p className="text-sm" data-testid="registry-activations-none">No capability has been activated for this version in this project.</p>
      ) : (
        <ul className="space-y-3 text-sm" data-testid="registry-activations">
          {activations.map((item, index) => (
            <li key={item.activationId} className="min-w-0 space-y-2 break-words">
              <p id={`registry-approval-${index}`}>
                <span className="font-semibold">{item.capability}</span>: {item.status}
                {item.reason ? ` (${item.reason.replaceAll("_", " ")})` : ""} · recorded {item.createdAt}
                {item.revocation && <> · withdrawn {item.revocation.createdAt}{item.revocation.reason ? `. Reason: ${item.revocation.reason}` : ""}</>}
              </p>
              {allowed && item.status !== "revoked" && (draft.activationId !== item.activationId ? (
                <button type="button" className={button} aria-describedby={`registry-approval-${index}`} onClick={() => open(item.activationId)}
                  ref={(node) => { if (node) openers.current.set(item.activationId, node); else openers.current.delete(item.activationId); }}>
                  Withdraw this approval
                </button>
              ) : (
                <form noValidate aria-busy={busy} data-testid="withdrawal-form" className="flex min-w-0 flex-col gap-3 rounded-md border border-slate-600 p-3"
                  onSubmit={(event) => { event.preventDefault(); void send(item.activationId); }}>
                  <p id="withdrawal-effect">No new run can use this approval after that. Stored runs and the approval stay on record, with your account and reason. This cannot be undone. To run the version again, someone must approve it again.</p>
                  <label htmlFor="withdrawal-reason" className="font-semibold">Why is it withdrawn?</label>
                  <textarea ref={reason} id="withdrawal-reason" rows={3} required className={field} value={draft.reason} readOnly={busy}
                    aria-invalid={draft.answer?.kind === "invalid" || undefined}
                    aria-describedby={draft.answer ? "withdrawal-problem withdrawal-effect" : "withdrawal-effect"}
                    onChange={(event) => { const text = event.currentTarget.value; onDraft((held) => ({ ...held, reason: text, answer: null })); }} />
                  {draft.answer && draft.answer.kind !== "stored" && draft.answer.kind !== "earlier" && (
                    <p ref={problem} id="withdrawal-problem" tabIndex={-1} role="alert" data-testid="withdrawal-problem"
                      className="rounded-md border border-amber-400/60 p-3 focus:outline focus:outline-2 focus:outline-cyan-300">{draft.answer.message}</p>
                  )}
                  <div className="flex flex-wrap gap-3">
                    <button type="submit" className={button} aria-disabled={busy}>{busy ? "Withdrawing…" : "Withdraw the approval"}</button>
                    <button type="button" className={button} aria-disabled={busy} onClick={() => { if (!busy) close(item.activationId); }}>{draft.answer?.kind === "unknown" ? "Check what is stored" : "Keep the approval"}</button>
                  </div>
                </form>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
