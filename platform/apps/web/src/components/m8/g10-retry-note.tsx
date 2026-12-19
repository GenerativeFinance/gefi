"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ServiceRecoveryPanel } from "./service-recovery-panel";
import { StatePanel } from "./g10-state-panel";
import styles from "./g10-reference.module.css";
import { isExampleOnly, recoveryForState, screenHref, type G10State } from "@/lib/m8/g10-components";

const NOTE = "Shortfall in Sep 2028 needs a funding plan before approval.";

/**
 * G10-S08 (#96, #1095): a review note kept in its form through every service answer. Failure states render the
 * merged ServiceRecoveryPanel with the merged wording, waits and focus rules. No review-note service exists, so
 * nothing is sent: pressing the panel's action moves this example to the state the board names as next, and
 * every answer that would come from the service is marked as an example.
 */
export function RetryNote({ states, initial, baseKv }: { states: G10State[]; initial: string; baseKv: [string, string][] }) {
  const [current, setCurrent] = useState(initial);
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState(NOTE);
  const heading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const state = states.find((s) => s.key === current) ?? states[0];
  const recovery = useMemo(() => recoveryForState(state.key), [state.key]);
  const example = isExampleOnly("retry", state.key);
  // Where focus lands after the user's action (G10-S08 keyboard notes): back in the note after loading the latest
  // version, on the page heading after the page loads again, otherwise on the heading of the new answer.
  useEffect(() => {
    if (!attempt || recovery) return;
    if (state.key === "latest") field.current?.focus();
    else if (state.key === "reloaded") document.getElementById("g10-heading")?.focus();
    else heading.current?.focus();
  }, [attempt, recovery, state.key]);
  const advance = () => { if (state.next) { setCurrent(state.next); setAttempt((n) => n + 1); } };
  const kv = (state.noKv ? null : state.kv ?? baseKv)?.map(([term, value]) => [term, term === "Your note" ? `“${note}”` : value]);

  return <section className="col" style={{ gap: "12px" }} aria-label="Review note" data-g10-retry={state.key}>
    {kv && <dl className={styles.tiles} aria-label="Review note: what is kept">
      {kv.map(([term, value]) => <div key={term} className={styles.tile}><dt>{term}</dt><dd>{value}</dd></div>)}
    </dl>}
    {!state.noKv && <label className={styles.note}>
      <span className="sm b">Your note for the review of Custom 3% growth</span>
      <textarea ref={field} className="btn" rows={3} value={note} onChange={(event) => setNote(event.target.value)} data-g10-note />
      <span className="xs mu">Kept in this form only. It is not saved anywhere and is gone after a reload.</span>
    </label>}
    {recovery ? <>
      <ServiceRecoveryPanel recovery={recovery} attempt={attempt} focusOnMount={false} onRetry={() => {
        if (state.key === "denied") return;
        advance();
      }} />
      <p className="xs mu">Example answer: no review-note service exists, so no request was made. The wording, wait and focus are the shared recovery panel’s.</p>
    </> : <StatePanel state={state} example={example} headingRef={heading}>
      {state.next && <button type="button" className={`btn p wrap ${styles.target}`} onClick={advance} data-g10-advance>{state.cta}</button>}
    </StatePanel>}
    {!recovery && state.to && <Link className={`btn wrap ${styles.target}`} href={screenHref(state.to, state.toSt)}>{state.cta}</Link>}
  </section>;
}
