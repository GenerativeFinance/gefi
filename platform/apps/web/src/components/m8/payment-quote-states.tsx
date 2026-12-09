import Link from "next/link";
import { formatMinor } from "@/lib/m8/report-format";
import { describeQuoteState, expiredHops, quoteStateSource, quoteStates, rejectionLabel, selectQuoteState } from "@/lib/m8/payment-quote-states";

const modelPath = "/models/cross-border-payment-router";
const anchor = "#payment-quote-states-heading";
const sourcePath = `https://github.com/GenerativeFinance/gefi/blob/${quoteStateSource.revision}`;
const LABELS: Record<string, string> = {
  "expired-fallback": "Expired quote excluded",
  "expired-at-request": "Quote expired",
  "all-unavailable": "Route unavailable",
  "search-truncated": "Search truncated",
};

function UtcTime({ value }: { value: string }) {
  return <time dateTime={value}>{value.replace("T", " ").replace("Z", " UTC")}</time>;
}

export function PaymentQuoteStates({ quote }: { quote: string | string[] | undefined }) {
  const selection = selectQuoteState(quote);
  return (
    <section className="card col" aria-labelledby="payment-quote-states-heading">
      <h2 id="payment-quote-states-heading">Quote availability examples</h2>
      <p>Synthetic quotes from the retained GF-M14 quote-decision conformance cases. Research display only: no state here can initiate a payment.</p>
      <nav className="row" aria-label="Quote availability examples">
        <Link href={modelPath + anchor} aria-current={selection.kind === "none" ? "true" : undefined}>Current quote</Link>
        {quoteStates.map((state) => (
          <Link key={state.id} href={`${modelPath}?quote=${state.id}${anchor}`}
            aria-current={selection.kind === "state" && selection.state.id === state.id ? "true" : undefined}>{LABELS[state.id]}</Link>
        ))}
      </nav>
      {selection.kind === "none" && <p>The current quote is shown in the corridor readback above. Choose an example to see how expired or unavailable quotes are presented.</p>}
      {selection.kind === "unknown" && (
        <div role="alert">
          <p>Quote example <code>{selection.requested}</code> is not in the retained set. Nothing is shown for it.</p>
          <Link href={modelPath + anchor}>Return to the current quote</Link>
        </div>
      )}
      {selection.kind === "state" && <QuoteState state={selection.state} />}
      <dl className="kvs">
        <dt>Decision version</dt><dd><code>{quoteStateSource.modelVersion}</code></dd>
        <dt>Retained result</dt><dd><code>{quoteStateSource.resultSha256.slice(0, 12)}</code> · source <code>{quoteStateSource.revision.slice(0, 12)}</code></dd>
      </dl>
      <a href={sourcePath + "/platform/evaluation/GFM14-QUOTE-DECISION.md"}>Read the pinned quote-decision evidence and limitations</a>
    </section>
  );
}

function QuoteState({ state }: { state: (typeof quoteStates)[number] }) {
  const view = describeQuoteState(state);
  const route = state.recommendedRoute;
  return (
    <section className="col" aria-labelledby="payment-quote-state-heading" data-outcome={view.outcome}>
      <h3 id="payment-quote-state-heading">{view.heading}</h3>
      <p>{view.summary}</p>
      <dl className="kvs">
        <dt>Requested</dt><dd>{formatMinor(state.amountMinor, state.minorDigits.source, state.sourceCurrency)} to {state.destinationCurrency} at <UtcTime value={state.requestTime} /></dd>
        {view.showsLandedAmount && route ? (
          <>
            <dt>Quoted landed amount</dt><dd>{formatMinor(route.landedAmountMinor, state.minorDigits.destination, state.destinationCurrency)}</dd>
            <dt>Estimated arrival</dt><dd><UtcTime value={route.arrivalTime} /></dd>
          </>
        ) : (
          <><dt>Landed amount</dt><dd>Unavailable</dd></>
        )}
      </dl>
      <h4>Excluded routes</h4>
      <ul>
        {state.rejectedRoutes.map((rejected) => (
          <li key={rejected.routeId}>
            Route <code>{rejected.routeId}</code>: {rejected.rejections.map((r) => `${r.hopId} ${rejectionLabel(r.reason)}`).join("; ")}
            {expiredHops(rejected).map((hop) => <span key={hop.hopId}> (quote {hop.quoteId} expired <UtcTime value={hop.expiresAt} />)</span>)}
          </li>
        ))}
      </ul>
      <p><strong>Next step:</strong> {view.recovery}</p>
      <Link href={modelPath + anchor}>Return to the current quote</Link>
    </section>
  );
}
