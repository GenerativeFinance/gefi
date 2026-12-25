"use client";

// My workspace (#1256): the states before a workspace is open. Checking, signed out, not offered on this
// deployment, and the first visit, where the person makes "My workspace" themselves. None of them shows anything
// private, and none of them says saved.
import Link from "next/link";
import { useState } from "react";
import {
  CALCULATOR_HREF, NOTICE_TEXT, UNAVAILABLE_TITLE, createWorkspace, signInHref, type Refusal, type WorkspaceView,
} from "@/lib/m8/personal-workspace";
import css from "./personal.module.css";

export function Checking() {
  return <p className={css.message} role="status" data-testid="personal-checking">Checking My workspace. Nothing private is shown until the service answers.</p>;
}

export function SignedOut({ step, draftKept }: { step: "save" | null; draftKept: boolean }) {
  return (
    <section className={css.panel} aria-labelledby="personal-signed-out" data-testid="personal-signed-out">
      <h2 id="personal-signed-out" className={css.h2}>You are signed out</h2>
      <p>My workspace belongs to one signed-in person. Sign in to open it. Nothing has been saved.</p>
      {draftKept && <p>Your calculation is still in this tab. It has not been sent anywhere.</p>}
      <div className={css.row}>
        <Link className={`${css.button} ${css.primary}`} href={signInHref(step)}>Sign in</Link>
        <Link className={css.link} href={CALCULATOR_HREF}>Back to the calculator</Link>
      </div>
      <p className={css.muted}>If the sign-in page says sign-in is unavailable, saving is not offered on this deployment. The calculator works without an account.</p>
    </section>
  );
}

/** Any answer that is neither a workspace, a first visit nor signed out. The words depend on what was answered. */
export function Unavailable({ refusal, draftKept, onRetry }: { refusal: Exclude<Refusal, { kind: "signed_out" | "first_visit" }>; draftKept: boolean; onRetry: () => void }) {
  const offered = refusal.kind !== "not_offered";
  const title = offered ? "My workspace could not be checked" : UNAVAILABLE_TITLE;
  const reason = refusal.kind === "not_found" ? "The workspace service did not find this workspace." : refusal.reason;
  return (
    <section className={`${css.panel} ${css.warn}`} aria-labelledby="personal-unavailable" data-testid="personal-unavailable">
      <h2 id="personal-unavailable" className={css.h2}>{title}</h2>
      <p data-testid="personal-unavailable-reason">{reason}</p>
      <p>{draftKept ? "Your calculation is still in this tab, unsaved. Nothing was copied." : "This page copied nothing. No saved run is shown."}</p>
      <div className={css.row}>
        <button type="button" className={css.button} onClick={onRetry}>Check again</button>
        <Link className={css.link} href={CALCULATOR_HREF}>Back to the calculator</Link>
        <Link className={css.link} href="/contact?topic=access">Ask about access</Link>
      </div>
    </section>
  );
}

/**
 * First visit: the person has no workspace yet. It is made only when they choose Create; nothing is made for them
 * silently. An organization invitation is a separate choice and leads to the organization's own access page.
 */
export function FirstVisit({ onCreated, onRefusal }: { onCreated: (workspace: WorkspaceView) => void; onRefusal: (refusal: Refusal) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function create() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const outcome = await createWorkspace();
    setBusy(false);
    if (outcome.kind === "ok") return onCreated(outcome.data);
    if (outcome.kind === "signed_out" || outcome.kind === "not_offered") return onRefusal(outcome);
    if (outcome.kind === "unconfirmed") return setProblem("My workspace was not confirmed as created: the request was cut off or the answer could not be read. Choosing Create again is safe, because there is one workspace for each person.");
    setProblem(outcome.kind === "refused" && outcome.code === "notice_required"
      ? "My workspace was not created: the synthetic-data notice has changed since this page was loaded. Reload the page and read the notice."
      : "My workspace was not created: the workspace service refused the request.");
  }
  return (
    <section className={css.panel} aria-labelledby="personal-first-visit" data-testid="personal-first-visit">
      <h2 id="personal-first-visit" className={css.h2}>My workspace (Only you)</h2>
      <p>You do not have a workspace yet. Creating one gives you a private place for saved runs of the runway example.</p>
      <dl className={css.facts}>
        <dt>Who can open it</dt><dd>Only you. It has no members, no invitations and no organization.</dd>
        <dt>What it holds</dt><dd>Saved runs of the six-input runway example: six numbers and the result the service calculates.</dd>
        <dt>What it does not hold</dt><dd>No email address, no notes, no files and no other model.</dd>
        <dt>Where it is kept</dt><dd>On this deployment&rsquo;s workspace service. &ldquo;Only you&rdquo; describes who can open it, not a separate system.</dd>
      </dl>
      <p className={css.notice}>{NOTICE_TEXT}</p>
      <div className={css.row}>
        <button type="button" className={`${css.button} ${css.primary}`} onClick={create} aria-disabled={busy}>
          {busy ? "Creating My workspace…" : "Create My workspace"}
        </button>
      </div>
      {problem && <p className={`${css.message} ${css.bad}`} role="alert">{problem}</p>}
      <p className={css.muted}>Invited by an organization? That is a separate space with its own members.</p>
      <div className={css.row}><Link className={css.link} href="/workspace/access">Open organization access</Link></div>
    </section>
  );
}
