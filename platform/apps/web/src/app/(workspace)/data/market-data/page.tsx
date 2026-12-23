import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import styles from "@/components/m8/provider-records.module.css";

export const metadata = { title: "Licensed market data — GeFi" };

// Design source: G03-S17 "Licensed market data" (#100). A held decision: no vendor licence and no entitlement
// service exist, so nothing here is a working control and no market figure is shown. Static; no request is made.
const ELEMENTS: readonly (readonly [string, string, string])[] = [
  ["Market coverage and availability by asset class", "A vendor licence that names the instruments and dates", "Held"],
  ["Sample symbols and frequency", "Licensed symbol list and bar frequency", "Held"],
  ["Date range and preview", "Right to display samples to users who are not licensees", "Held"],
  ["Export", "Redistribution rights in the licence", "Held"],
  ["Start stream", "Real-time rights, latency and freshness terms, an entitlement check per user", "Held"],
  ["Paid access to a provider’s dataset, or a recurring feed", "A provider agreement, an approved price and billing", "Held · see Data feeds and paid dataset access"],
];
const OPTIONS = [
  "A · Do not offer licensed market data; providers bring their own data under their own terms (current behaviour)",
  "B · Offer delayed, end-of-day reference data under a display-only licence, with no export and no stream",
  "C · Offer licensed real-time data with per-user entitlements, after a vendor contract and an entitlement service exist",
];
const COLUMNS = ["Function", "What it would need", "Status here"] as const;

export default function MarketDataPage() {
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Licensed market data"]} role="Data provider">
      <div className="ph">
        <div>
          <h1>Licensed market data</h1>
          <p>
            Not available: no licensed market data source is connected. Market coverage, symbols, previews, export and
            streams need a licence from a market-data vendor, and nothing here can be switched on until that decision is made.
          </p>
        </div>
      </div>
      <p className="sm mu">
        <span className="chip wa">Held · owner decision</span>{" "}
        <span className={`mono ${styles.wrap}`}>No dataset · no vendor · no licence · decision held</span>
      </p>

      <section className="card col" aria-labelledby="h-market-held">
        <h2 id="h-market-held" className="b">Nothing here is available until the decision is made</h2>
        <p className="sm">
          Licensed market data is not offered. There is no coverage, price or symbol to show, and nothing here can start a
          stream or an export.
        </p>
        <p className="sm mu">You can still: register and share your own datasets; nothing in that journey waits for this.</p>
        <div className="row"><Link prefetch={false} className={`btn p ${styles.action}`} href="/data/provider">Back to your provider profile</Link></div>
      </section>

      <section className="card col" aria-labelledby="h-market-decision">
        <h2 id="h-market-decision" className="b">Licensed market data: coverage, symbols, previews, streams and export</h2>
        <p id="market-gate" className="sm">
          Offering licensed market data is a commercial commitment with a market-data vendor. Sharing your own data inside
          your workspace under your own terms, and running models on datasets your project already holds, do not depend on it.
        </p>
        <dl className="kvs sm">
          <dt>Owner</dt><dd>GeFi commercial owner, with the data module owner</dd>
          <dt>What it would need</dt>
          <dd className={styles.wrap}>A vendor data licence that names coverage, symbols, latency and freshness, sample and date preview, and stream and export rights, with an entitlement check per user</dd>
          <dt>Until then</dt>
          <dd className={styles.wrap}>The data pages list only datasets registered by providers in the workspace. No market-data coverage, quote, stream or price is shown, and no control starts a stream or an export.</dd>
        </dl>
        <h3 className="sm b">Options for the owner</h3>
        <ul className={styles.options}>{OPTIONS.map((o) => <li key={o} className="sm">{o}</li>)}</ul>
        <div>
          <button type="button" className={`btn ${styles.action}`} disabled aria-describedby="market-gate market-held-note">Start stream</button>
          <p id="market-held-note" className="xs mu">Held: no licence and no entitlement service exist, so a stream cannot start.</p>
        </div>
      </section>

      <div className="col">
        <h2 id="h-market-elements" className="sm b">Elements held</h2>
        <div className="tw" role="region" tabIndex={0} aria-label="Elements held">
          <table className={`tbl fit sm ${styles.stack}`}>
            <thead><tr>{COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>
              {ELEMENTS.map(([fn, needs, status]) => (
                <tr key={fn}>
                  <th scope="row" className={styles.wrap}>{fn}</th>
                  <td data-label={COLUMNS[1]} className={styles.wrap}>{needs}</td>
                  <td data-label={COLUMNS[2]}>{status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <section className="col" aria-labelledby="h-market-questions" style={{ gap: "12px" }}>
        <h2 id="h-market-questions" className="sm b">Related questions</h2>
        <StatePanel title="Market data is unavailable" headingLevel={3} action={{ href: "/data?dataset=DS-0102%403", label: "Open dataset inputs" }}>
          <p>
            No licensed market data source is connected, so there is no asset-class coverage, symbol list, preview, stream
            or export to show. This is not an empty list: nothing has been licensed. You can still use datasets your
            project already holds, or share your own data inside the workspace.
          </p>
        </StatePanel>
        <StatePanel title="Exporting your own dataset is a different question" headingLevel={3} action={{ href: "/data/sharing/methods?state=termsno", label: "Compare what each method needs" }}>
          <p>
            Time-limited export of a dataset you provide is one of the five sharing methods and depends on your own recorded
            terms. Exporting licensed market data depends on a vendor licence GeFi does not hold.
          </p>
        </StatePanel>
      </section>
    </Shell>
  );
}
