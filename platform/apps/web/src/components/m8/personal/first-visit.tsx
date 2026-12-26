"use client";

// My workspace (#1256): the states before a workspace is open. Checking, signed out, another account signed in, not
// offered on this deployment, not answered, and the first visit, where the person makes "My workspace" themselves. None of them
// shows anything private, and none of them says saved.
import Link from "next/link";
import { useState, type RefObject } from "react";
import {
  NOTICE_TEXT, PERSONAL_ROUTE, REPORT_SOURCE_TEXT, SAVE_UNSURE, askingAgainCanHelp, calculatorHref, closedReason, closedRefusal, closedTitle, createWorkspace, forVisitor, isPageRefusal, signInHref,
  type ClosedRefusal, type Outcome, type PersonalView, type Refusal, type WorkspaceView,
} from "@/lib/m8/personal-workspace";
import css from "./personal.module.css";

const MODELS_HREF = "/explore/models";
type HeadingRef = RefObject<HTMLHeadingElement | null>;

/** What the page knows before a workspace is open, and what a person can do about it. */
export type GateProps = {
  access: Outcome<WorkspaceView> | null;
  /** The service offered My workspace earlier in this visit, so a refusal now is a change. */
  offered: boolean;
  /** "Check again" is waiting for its answer. The answer before it stays on the page until then. */
  busy: boolean;
  /** What "Check again", or a request that was just refused, has to say in this view, or "". */
  said: string;
  onCreated: (workspace: WorkspaceView) => void;
  onRefusal: (refusal: Refusal) => void;
  onRetry: () => void;
  /** The heading of a panel that replaced a control with focus. */
  panelTitle: HeadingRef;
};

/** Every state before a workspace is open, then the line that announces "Check again". That line never unmounts. */
export function Gate({ access, offered, busy, said, onCreated, onRefusal, onRetry, panelTitle, view, draftId, unsure = false }: GateProps & { view: PersonalView; draftId: string | null; unsure?: boolean }) {
  const refusal = closedRefusal(access);
  return (
    <>
      {access === null && <Checking draftId={draftId} />}
      {access?.kind === "signed_out" && <SignedOut view={view} draftId={draftId} unsure={unsure} title={panelTitle} />}
      {access?.kind === "changed" && <OtherAccount draftId={draftId} unsure={unsure} title={panelTitle} />}
      {access?.kind === "first_visit" && <FirstVisit visitor={access.visitor} view={view} onCreated={onCreated} onRefusal={onRefusal} />}
      {refusal && <Unavailable refusal={refusal} view={view} draftId={draftId} unsure={unsure} offered={offered} busy={busy} onRetry={onRetry} title={panelTitle} />}
      <p className={css.said} role="status" data-testid="personal-checked-again">{said}</p>
    </>
  );
}

/** The ways on, for a state whose own panel does not already hold them. */
export function WaysOn({ calculator, draftId = null }: { calculator: boolean; draftId?: string | null }) {
  return (
    <div className={css.row} data-testid="personal-ways-on">
      {calculator && <Link className={css.link} href={calculatorHref(draftId)}>Back to the calculator</Link>}
      <Link className={css.link} href={MODELS_HREF}>Browse models</Link>
    </div>
  );
}

function Checking({ draftId }: { draftId: string | null }) {
  return (
    <>
      <p className={css.message} role="status" data-testid="personal-checking">Checking My workspace. Nothing private is shown until the service answers.</p>
      <WaysOn calculator draftId={draftId} />
    </>
  );
}

function SignedOut({ view, draftId, unsure, title }: { view: PersonalView; draftId: string | null; unsure: boolean; title: HeadingRef }) {
  return (
    <section className={css.panel} aria-labelledby="personal-signed-out" data-testid="personal-signed-out">
      <h2 id="personal-signed-out" ref={title} tabIndex={-1} className={css.h2}>You are signed out</h2>
      <p>My workspace belongs to one signed-in person. Sign in to open it. {unsure ? SAVE_UNSURE : view === "save" ? "Nothing has been saved." : "Nothing private is shown until you do."}</p>
      {draftId && <p>Your calculation is still in this tab. After signing in you come back to this step.</p>}
      {view === "report" && <p>{REPORT_SOURCE_TEXT} After signing in you come back to your saved runs. Choose Make a private report there.</p>}
      {view === "run" && <p>After signing in you come back to your saved runs. Open the run from that list.</p>}
      <div className={css.row}>
        <Link className={`${css.button} ${css.primary}`} href={signInHref(view === "save" ? "save" : null)}>Sign in</Link>
        <Link className={css.link} href={calculatorHref(draftId)}>Back to the calculator</Link>
        <Link className={css.link} href={MODELS_HREF}>Browse models</Link>
      </div>
      <p className={css.muted}>
        If the sign-in page says that sign-in is unavailable, nothing can be saved here for now. The calculator works without an account:
        choose <b>Download result (JSON)</b> or <b>Keep in this browser</b> there to keep a result.
      </p>
    </section>
  );
}

/**
 * Another account signed in with this browser while the page was open. A full page load starts the page again for that
 * account, so nothing of the earlier one stays in memory. A save or an erasure of the earlier account can still be on its
 * way, so this panel does not say what became of the last request: the page adds that where it knows.
 */
function OtherAccount({ draftId, unsure, title }: { draftId: string | null; unsure: boolean; title: HeadingRef }) {
  return (
    <section className={`${css.panel} ${css.warn}`} aria-labelledby="personal-other-account" data-testid="personal-other-account">
      <h2 id="personal-other-account" ref={title} tabIndex={-1} className={css.h2}>Another account is signed in now</h2>
      <p>This page was opened for a different account, so its records are no longer shown. Nothing was read or changed in the account that is signed in now.</p>
      {draftId && <p>Your calculation is still in this tab. {unsure ? "Your last save was not confirmed, so it may already be in the earlier workspace." : "It was not saved."}</p>}
      <div className={css.row}>
        <button type="button" className={`${css.button} ${css.primary}`} onClick={() => window.location.assign(PERSONAL_ROUTE)}>Open My workspace</button>
        <Link className={css.link} href={calculatorHref(draftId)}>Back to the calculator</Link>
        <Link className={css.link} href={MODELS_HREF}>Browse models</Link>
      </div>
      <p className={css.muted}>To return to the earlier workspace, sign out and sign in with that account again.</p>
    </section>
  );
}

/** What a person can still do with a result or for a report. The names are those of the calculator's own controls. */
function WhatNow({ view, draftId }: { view: PersonalView; draftId: string | null }) {
  if (view === "report") return (
    <p data-testid="personal-what-now">To make a report today, calculate the example and choose <b>Open in the demo workspace</b>. The Reports page there can print one from your result.</p>
  );
  if (draftId) return (
    <p data-testid="personal-what-now">
      To keep this result today, go back to the calculator. It shows this calculation again. Then choose <b>Download result (JSON)</b> or <b>Keep in this browser</b>,
      or <b>Open in the demo workspace</b> to print a report.
    </p>
  );
  return <p data-testid="personal-what-now">The calculator works without an account. To keep a result today, choose <b>Download result (JSON)</b> or <b>Keep in this browser</b> there.</p>;
}

/**
 * Any answer that is neither a workspace, a first visit nor signed out. The title and the reason are one pair: a
 * service that did not answer is not called "not available". "Check again" is there only where asking again can help:
 * when the service did not answer, or when My workspace was offered earlier in this visit and the answer has changed.
 */
function Unavailable({ refusal, view, draftId, unsure, offered, busy, onRetry, title }: {
  refusal: ClosedRefusal; view: PersonalView; draftId: string | null; unsure: boolean; offered: boolean; busy: boolean; onRetry: () => void; title: HeadingRef;
}) {
  // The limit is no change: a first visit never says whether there is room, and asking again only leads back to Create.
  const full = refusal.kind === "not_offered" && refusal.code === "workspace_limit_reached";
  const changed = offered && !full && !askingAgainCanHelp(refusal);
  return (
    <section className={`${css.panel} ${css.warn}`} aria-labelledby="personal-unavailable" data-testid="personal-unavailable">
      <h2 id="personal-unavailable" ref={title} tabIndex={-1} className={css.h2}>{closedTitle(refusal, view)}</h2>
      <p data-testid="personal-unavailable-reason">{closedReason(refusal)}</p>
      {changed && <p>My workspace was offered earlier in this visit, so this has just changed and may change back.</p>}
      {view === "report"
        ? <p>{REPORT_SOURCE_TEXT} None can be shown until My workspace is available.</p>
        : <p>{unsure ? `Your calculation is still in this tab. ${SAVE_UNSURE}` : draftId ? "Your calculation is still in this tab, unsaved. Nothing was copied." : view === "save" ? "This page copied nothing. No saved run is shown." : "No saved run is shown."}</p>}
      <WhatNow view={view} draftId={draftId} />
      <div className={css.row}>
        <Link className={`${css.button} ${css.primary}`} href={calculatorHref(draftId)}>Back to the calculator</Link>
        {(changed || askingAgainCanHelp(refusal)) && <button type="button" className={css.button} onClick={onRetry} aria-disabled={busy}>Check again</button>}
      </div>
      <div className={css.row}>
        <Link className={css.link} href="/home">Open the demo workspace</Link>
        <Link className={css.link} href={MODELS_HREF}>Browse models</Link>
        <Link className={css.link} href="/contact?topic=access">Request access</Link>
      </div>
    </section>
  );
}

/**
 * First visit: the person has no workspace yet. It is made only when they choose Create; nothing is made for them
 * silently. The request names them by the service's mark (`visitor`), so it never makes a workspace for someone who has signed
 * in since. An organization invitation is a separate choice and leads to the organization's own access page.
 */
function FirstVisit({ visitor, view, onCreated, onRefusal }: { visitor: string; view: PersonalView; onCreated: (workspace: WorkspaceView) => void; onRefusal: (refusal: Refusal) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function create() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const outcome = await createWorkspace(undefined, forVisitor(visitor));
    setBusy(false);
    if (outcome.kind === "ok") return onCreated(outcome.data);
    if (isPageRefusal(outcome)) return onRefusal(outcome);
    if (outcome.kind === "unconfirmed") return setProblem("My workspace was not confirmed as created: the request was cut off or the answer could not be read. Choosing Create again is safe, because there is one workspace for each person.");
    const code = outcome.kind === "refused" ? outcome.code : "";
    setProblem(code === "notice_required"
      ? "My workspace was not created: the synthetic-data notice has changed since this page was loaded. Reload the page and read the notice."
      : code === "personal_store_failed" ? "My workspace was not created: the workspace service could not store it just now. You can choose Create again."
      : "My workspace was not created: the workspace service refused the request.");
  }
  return (
    <section className={css.panel} aria-labelledby="personal-first-visit" data-testid="personal-first-visit">
      <h2 id="personal-first-visit" className={css.h2}>My workspace (Only you)</h2>
      <p>You do not have a workspace yet. Creating one gives you a private place for saved runs of the runway example.</p>
      {view === "report" && <p>{REPORT_SOURCE_TEXT} Create My workspace first, then save a run.</p>}
      <dl className={css.facts}>
        <dt>Who can open it</dt><dd>Only you. It has no members, no invitations and no organization.</dd>
        <dt>What it holds</dt><dd>Saved runs of the six-input runway example: six numbers and the result the service calculates. If you save a report draft, it holds your choices only, with no figure.</dd>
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
