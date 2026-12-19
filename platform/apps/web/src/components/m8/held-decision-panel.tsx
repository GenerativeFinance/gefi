"use client";

import { useId, useState } from "react";
import styles from "./g10-reference.module.css";
import { heldActionMessage, type G10Gate } from "@/lib/m8/g10-components";

/**
 * G10-S10 (#96, #112): HeldDecisionPanel for a commercial function that is not built (payouts, billing, trading,
 * funding …). Fixed parts in order: what is held, why, who decides, what is needed first, what applies until then,
 * the options, and the held action. The action is aria-disabled with its reason beside it; pressing it only
 * announces the reason. It never sends a request and never shows a success message.
 */
export function HeldDecisionPanel({ gate }: { gate: G10Gate }) {
  const id = useId();
  const [said, setSaid] = useState("");
  return <section className="card col" aria-labelledby={`${id}-title`} data-held-decision style={{ gap: "12px" }}>
    <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
      <h2 id={`${id}-title`} style={{ fontSize: "16px" }}>{gate.title}</h2>
      <span className="chip bad">Held · not available</span>
    </div>
    <dl className={styles.held}>
      <dt>What is held</dt><dd>{gate.title}</dd>
      <dt>Why</dt><dd>{gate.text}</dd>
      <dt>Who decides</dt><dd data-held-owner>{gate.owner}</dd>
      <dt>Needed first</dt><dd data-held-needs>{gate.needs}</dd>
      <dt>Until then</dt><dd data-held-until>{gate.until}</dd>
      <dt>Options</dt><dd><ul style={{ margin: 0, paddingLeft: "18px" }} data-held-options>{gate.options.map((option) => <li key={option}>{option}</li>)}</ul></dd>
    </dl>
    <div className="col" style={{ gap: "6px" }}>
      <button type="button" className={`btn wrap ${styles.target}`} aria-disabled="true" aria-describedby={`${id}-reason`} data-held-action
        onClick={(event) => { event.preventDefault(); setSaid(heldActionMessage(gate)); }}>{gate.cta}</button>
      <p id={`${id}-reason`} className="sm mu">Not available: needs an owner decision. Pressing it does nothing and nothing is sent.</p>
      <p className="sm" role="status" aria-live="polite" data-held-status>{said}</p>
    </div>
  </section>;
}

/** A single held action with its reason beside it (for example submitting a grant request with no grant service). */
export function HeldAction({ label, reason }: { label: string; reason: string }) {
  const id = useId();
  const [said, setSaid] = useState("");
  return <div className="col" style={{ gap: "6px" }}>
    <button type="button" className={`btn wrap ${styles.target}`} aria-disabled="true" aria-describedby={`${id}-reason`} data-held-action
      onClick={(event) => { event.preventDefault(); setSaid(`${label} is not available. Nothing was sent.`); }}>{label}</button>
    <p id={`${id}-reason`} className="sm mu">{reason}</p>
    <p className="sm" role="status" aria-live="polite" data-held-status>{said}</p>
  </div>;
}
