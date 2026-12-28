// Recorded paper replay reference on /portfolio (#1562). Server-rendered; a GET form picks one recorded case.
import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import Link from "next/link";
import { Fragment } from "react";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { MarketReplayCarried } from "@/components/m8/market-replay-carried";
import { PORTFOLIO_KEYS, REPLAY_CASES, REPLAY_GROUPS, readMarketReplay, type ReplayKind, type ReplayTable } from "@/lib/m8/market-replay";

const RESULT = "pf-replay-result";
const STATE = { answer: ["ok", "Recorded answer"], withheld: ["", "Figure withheld"], refused: ["bad", "Refused"] } as const;
const SOURCE = "https://github.com/GenerativeFinance/gefi/blob";
const RELATED = [
  ["/evaluation/fx-reference", "Currency cash bridge study"], ["/evaluation/quoting-reference", "Quote refusals and fills study"], ["/evaluation", "All evaluation studies"],
] as const;
const UNITS: Record<ReplayKind, string> = {
  windows: "Values are synthetic currency units with two decimal places. The clock is a synthetic counter in milliseconds, not a date.",
  funding: "Amounts are synthetic currency units with two decimal places.",
  quotes: "Amounts are exact and not rounded. The clocks are synthetic counters in milliseconds, not dates.",
};

function RecordTable({ table }: { table: ReplayTable }) {
  return (
    <div className="tw" tabIndex={0} role="region" aria-label={table.caption} style={{ minWidth: 0 }}>
      <table className="tbl fit">
        <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>{table.caption}</caption>
        <thead><tr>{table.columns.map((column, index) => <th scope="col" key={column} className={table.numeric.includes(index) ? "r" : undefined}>{column}</th>)}</tr></thead>
        <tbody>{table.rows.map(([name, ...cells]) => (
          <tr key={name}>
            <th scope="row" style={{ whiteSpace: "normal" }}>{name}</th>
            {cells.map((cell, index) => (
              <td key={table.columns[index + 1]} className={table.numeric.includes(index + 1) ? "r num" : undefined} style={{ whiteSpace: "normal" }}>{cell}</td>
            ))}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function MarketReplayView({ params }: { params: Record<string, string | string[] | undefined> }) {
  const selection = params.replay;
  const read = readMarketReplay(selection);
  const view = read.kind === "ready" ? read.value : null;
  const requested = selection !== undefined;
  return (
    <section className="card col" id="pf-replay" aria-labelledby="pf-replay-h" data-testid="market-replay-reference" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h3 className="b" id="pf-replay-h" tabIndex={-1}>Paper replay reference: windows, funded shares and quote checks</h3>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          This is a separate synthetic reference. It is not PF-01, a registered model, a market result or an order.
          It shows the recorded output of the reference code for one hand-made case at a time.
        </p>
      </div>
      <Form action="/portfolio" scroll={false} className="row" style={{ alignItems: "flex-end" }}>
        <MarketReplayCarried names={PORTFOLIO_KEYS} />
        <label className="col sm b" style={{ gap: 4, minWidth: 0, maxWidth: "100%" }}>
          Recorded replay case
          <select className="btn" name="replay" defaultValue={view?.id ?? ""} required style={{ minHeight: 44, maxWidth: "100%" }}>
            {!view && <option value="" disabled>Choose a recorded case</option>}
            {(Object.keys(REPLAY_GROUPS) as ReplayKind[]).map((kind) => (
              <optgroup key={kind} label={REPLAY_GROUPS[kind]}>
                {REPLAY_CASES.filter((item) => item.kind === kind).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <button className="btn p" style={{ minHeight: 44 }}>Show this case</button>
        <FieldsFollowPage values={{ replay: view?.id ?? "" }} />
      </Form>
      {requested && <FocusOnMount key={`focus-${view?.id ?? "unavailable"}`} id={RESULT} />}
      {read.kind === "unavailable" || !view ? (
        <section className="st err" aria-labelledby={RESULT}>
          <h4 className="sm b" id={RESULT} tabIndex={-1}>Replay case unavailable</h4>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No figures are shown. Choose a recorded case above.</p>
        </section>
      ) : (
        <>
          <div className="col" style={{ gap: 6 }}>
            <p className="sm mu">{view.group} · {view.label}</p>
            <h4 className="b" id={RESULT} tabIndex={-1}>{view.heading}</h4>
            <p className="sm" data-testid="market-replay-reason">
              <span className={`chip ${STATE[view.state][0]}`}>{STATE[view.state][1]}</span>{" "}
              {view.reason}{view.code && <> Code: <code>{view.code}</code>.</>}
            </p>
            {view.note && <p className="sm" data-testid="market-replay-control">{view.note}</p>}
          </div>
          {view.facts.length > 0 && (
            <div className="tw" tabIndex={0} role="region" aria-label="Replay case figures" style={{ minWidth: 0 }}>
              <table className="tbl fit">
                <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>Figures for this case</caption>
                <thead><tr><th scope="col">Item</th><th scope="col">Recorded value</th></tr></thead>
                <tbody>{view.facts.map((item) => (
                  <tr key={item.name}><th scope="row" style={{ whiteSpace: "normal" }}>{item.name}</th><td style={{ whiteSpace: "normal" }}>{item.value}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {view.table && <RecordTable table={view.table} />}
          <p className="sm mu">{UNITS[view.kind]}</p>
          <details className="sm any">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Replay source and digests</summary>
            <dl className="kvs">
              {view.producers.map((producer) => (
                <Fragment key={producer.path}>
                  <dt>{producer.path.split("/").pop()}</dt>
                  <dd><a href={`${SOURCE}/${producer.sourceRevision}/platform/${producer.path}`}>{producer.version}</a> · <code>{producer.sha256}</code></dd>
                </Fragment>
              ))}
              <dt>Case plan</dt><dd>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
              <dt>Input digest</dt><dd><code>{view.inputSha256}</code></dd>
              <dt>Outcome digest</dt><dd><code>{view.outcomeSha256}</code></dd>
            </dl>
            <p className="mu">The quote check also runs the last two files, so all four are pinned. If any of them changes, the record must be made again.</p>
          </details>
        </>
      )}
      <div className="col sm" style={{ gap: 4, maxWidth: "72ch" }} data-testid="market-replay-not-covered">
        <h4 className="b">What this reference does not cover</h4>
        <ul style={{ paddingLeft: 18 }}>
          <li>Cash is only partly covered. The fee on a funded buy is included. Spread, borrowing, turnover and roll costs have no merged calculation yet, so no figure is shown for them.</li>
          <li>You cannot save a replay, place an order or fund an account here. No service stores replays, and no broker or account is connected.</li>
          <li>The cases are hand-made checks of the code. They are not a backtest of any portfolio on this page.</li>
        </ul>
        <h4 className="b" id="pf-replay-related">Related recorded studies</h4>
        <ul aria-labelledby="pf-replay-related" style={{ listStyle: "none", padding: 0, display: "flex", flexWrap: "wrap", gap: "0 20px" }}>
          {RELATED.map(([href, label]) => (
            <li key={href}><Link href={href} style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>{label}</Link></li>
          ))}
        </ul>
      </div>
    </section>
  );
}
