"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  applyReply, pending, readRetainedReply, recovery, selectionStatus, startJourney, unreadable,
  type Journey, type Route, type Selection,
} from "@/lib/m8/payment-quote-recovery";
import { formatMinor } from "@/lib/m8/report-format";

const sourcePath = `https://github.com/GenerativeFinance/gefi/blob/${recovery.source.revision}`;
const utc = (value: string) => <time dateTime={value}>{value.replace("T", " ").replace("Z", " UTC")}</time>;

function RouteDetail({ route, decision }: { route: Route; decision: Selection["decision"] }) {
  return <ul>
    {route.hops.map(hop => <li key={hop.hopId}>
      Hop {hop.hopId} · {hop.provider} · {hop.fromCurrency} to {hop.toCurrency} · quote <code>{hop.quoteId}</code> quoted {utc(hop.quotedAt)}, expires {utc(hop.expiresAt)}
    </li>)}
    {route.landedAmountMinor && <li>Quoted landed amount {formatMinor(route.landedAmountMinor, decision.minorDigits.destination, decision.destinationCurrency)}</li>}
    {route.rejections.length > 0 && <li>Rejected: {route.rejections.map(reason => reason.replaceAll("_", " ")).join(", ")}</li>}
  </ul>;
}

function SelectionCard({ selection, heading, replaced = false }: { selection: Selection; heading: string; replaced?: boolean }) {
  const { decision } = selection;
  const status = selectionStatus(selection, replaced);
  const route = decision.recommendedRoute ?? decision.rejectedRoutes[0] ?? null;
  return <article className="card col" aria-label={heading} data-usable={status.usable} data-executable={status.executable}>
    <h4>{heading} · {status.label}</h4>
    <p>{status.usable ? "Recommended" : "Selected"} route <code>{route?.routeId ?? "none"}</code> for {formatMinor(decision.amountMinor, decision.minorDigits.source, decision.sourceCurrency)} to {decision.destinationCurrency}.
      Retained decision time {utc(decision.decisionAt)} · case <code>{decision.caseId}</code>.</p>
    {route && <RouteDetail route={route} decision={decision} />}
    <p>{replaced ? "Kept as it was read. A replaced selection cannot be used or sent." : status.usable
      ? "Fresh only at its retained decision time. Any later time needs a new quote. This is a recommendation; the workspace cannot initiate a payment."
      : "This selection cannot be used or sent. Read a retained reply to choose a fresh selection."}</p>
  </article>;
}

export function PaymentQuoteRecovery() {
  const [journey, setJourney] = useState<Journey>(startJourney);
  const [choice, setChoice] = useState(recovery.replies[0].id);
  const outcome = useRef<HTMLDivElement>(null);
  const focusOutcome = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    if (focusOutcome.current && journey.phase !== "pending") {
      focusOutcome.current = false;
      outcome.current?.focus();
    }
  }, [journey]);

  async function read(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (journey.phase === "pending") return;
    const owner = ++generation.current;
    setJourney(pending);
    let next: (current: Journey) => Journey;
    try {
      const reply = await readRetainedReply(choice);
      next = current => applyReply(current, reply);
    } catch (error) {
      next = current => unreadable(current, error);
    }
    if (owner !== generation.current) return;
    focusOutcome.current = true;
    setJourney(next);
  }
  function reset() {
    generation.current += 1;
    focusOutcome.current = true;
    setJourney({ ...startJourney(), message: "Returned to the retained expired selection." });
  }

  const busy = journey.phase === "pending";
  const refused = journey.phase === "refused" || journey.phase === "no_route" || journey.phase === "unreadable";
  return (
    <section className="card col" aria-labelledby="payment-quote-recovery-heading" style={{ overflowWrap: "anywhere" }}>
      <h2 id="payment-quote-recovery-heading">Recover from an expired quote</h2>
      <p>Synthetic conformance cases from the retained GF-M14 attempt (<a href={`${sourcePath}/${recovery.source.result}`}>result</a>, SHA-256 <code>{recovery.source.resultSha256.slice(0, 12)}</code>).
        No provider is contacted and no quote here is live. Recommendation only: nothing in this panel can initiate a payment.</p>

      <SelectionCard selection={journey.current} heading="Current selection" />

      <form className="card col" onSubmit={read} aria-labelledby="quote-recovery-request-heading" aria-busy={busy}>
        <h3 id="quote-recovery-request-heading">Request a fresh selection</h3>
        <fieldset disabled={busy}>
          <legend>Retained reply to read</legend>
          {recovery.replies.map(reply => <label key={reply.id} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
            <input type="radio" name="quote-recovery-reply" value={reply.id} checked={choice === reply.id} onChange={() => setChoice(reply.id)} />
            <span>{reply.label} · case <code>{reply.caseId}</code></span>
          </label>)}
        </fieldset>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button className="btn p" disabled={busy}>Read retained reply</button>
          <button className="btn" type="button" onClick={reset} disabled={busy || (journey.current.origin === "retained" && !journey.replaced.length && journey.phase === "idle")}>Return to the retained expired selection</button>
        </div>
      </form>

      <div ref={outcome} tabIndex={-1} aria-label="Quote recovery outcome" className="col">
        {busy ? <p role="status">Reading the retained reply… The current selection stays unusable until a usable reply is read.</p>
          : refused ? <div role="alert"><b>{journey.phase === "refused" ? "Reply refused" : journey.phase === "no_route" ? "No usable route" : "Reply unreadable"}</b> · {journey.message}</div>
          : journey.message ? <p role="status">{journey.message}</p> : null}
      </div>

      <h3>Replaced selections</h3>
      {journey.replaced.length ? <ol className="col" aria-label="Replaced selections">{journey.replaced.map((selection, index) =>
        <li key={`${selection.origin}-${index}`}><SelectionCard selection={selection} heading={`Replaced selection ${journey.replaced.length - index}`} replaced /></li>)}</ol>
        : <p>None. The retained expired selection has not been replaced.</p>}
    </section>
  );
}
