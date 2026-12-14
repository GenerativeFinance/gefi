import Link from "next/link";
import fixture from "@/lib/m8/payment-readback-fixture.json";
import { formatMinor } from "@/lib/m8/report-format";

const modelPath = "/models/cross-border-payment-router";
const sourcePath = `https://github.com/GenerativeFinance/gefi/blob/${fixture.source.revision}`;

function UtcTime({ value }: { value: string }) {
  return <time dateTime={value}>{value.replace("T", " ").replace("Z", " UTC")}</time>;
}

export function PaymentReadback({ hasObservation }: { hasObservation: boolean }) {
  const { quote, source, destinationCurrency } = fixture;
  const settlement = hasObservation ? fixture.settlement : null;
  const landed = (minor: string) => formatMinor(minor, quote.destinationMinorDigits, destinationCurrency);

  return (
    <section className="card col" aria-labelledby="payment-readback-heading">
      <h2 id="payment-readback-heading">Synthetic corridor readback</h2>
      <p>{fixture.sourceCurrency} to {destinationCurrency} · <code>{fixture.paymentId}</code> · public development fixture</p>
      <p>Research display only. The workspace cannot initiate a payment from this result.</p>
      <nav className="row" aria-label="Settlement observation examples">
        <Link href={modelPath + "#payment-readback-heading"} aria-current={hasObservation ? "true" : undefined}>Observed simulation</Link>
        <Link href={modelPath + "?settlement=absent#payment-readback-heading"} aria-current={!hasObservation ? "true" : undefined}>Missing observation</Link>
      </nav>

      <section className="col" aria-labelledby="payment-quote-heading">
        <h3 id="payment-quote-heading">Quoted fees and amount</h3>
        <ul>
          {quote.fees.map(({ currency, minor, minorDigits }) => (
            <li key={currency}>{formatMinor(minor, minorDigits, currency)} in quoted fees</li>
          ))}
        </ul>
        <dl className="kvs">
          <dt>Quote read at</dt><dd><UtcTime value={fixture.requestedAt} /></dd>
          <dt>Earliest quote expiry</dt><dd><UtcTime value={quote.expiresAt} /></dd>
          <dt>Quoted landed amount</dt><dd>{landed(quote.quotedLandedMinor)}</dd>
        </dl>
      </section>

      <section className="col" aria-labelledby="payment-arrival-heading">
        <h3 id="payment-arrival-heading">Estimated arrival</h3>
        <p><UtcTime value={quote.estimatedArrival} /></p>
        <p className="sm">Point estimate from declared hop durations. This route output has no arrival interval. Cut-off waits, retries, and requotes can change the outcome.</p>
      </section>

      <section className="col" aria-labelledby="payment-settlement-heading">
        <h3 id="payment-settlement-heading">Settled outcome</h3>
        {settlement ? (
          <>
            <dl className="kvs">
              <dt>Simulated arrival</dt><dd><UtcTime value={settlement.arrivedAt} /></dd>
              <dt>Simulated landed amount</dt><dd>{landed(settlement.landedMinor)}</dd>
            </dl>
            <p className="sm">One simulated settlement with {settlement.hiddenDeductions} hidden deduction. It establishes no live settlement or delivery guarantee.</p>
          </>
        ) : (
          <p>No settlement observation is available for this view. Arrival and landed amount at settlement are unknown.</p>
        )}
      </section>

      <dl className="kvs">
        <dt>Router version</dt><dd><code>{source.router}</code></dd>
        <dt>Simulator version</dt><dd><code>{source.generator}</code></dd>
        <dt>Study protocol</dt><dd>{source.protocol} · development seed {source.developmentSeed}</dd>
      </dl>
      <a href={sourcePath + "/platform/evaluation/GFM14-PAYMENT-ROUTING.md"}>Read the pinned GF-M14 study and limitations</a>
    </section>
  );
}
