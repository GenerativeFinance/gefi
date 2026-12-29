"use client";

import { useState } from "react";
import Link from "next/link";
import evidence from "@/lib/m8/vc-valuation-evidence.json";
import { formatMinor, ratioText } from "@/lib/m8/report-format";
import { VC_REFUSAL_MESSAGES } from "@/lib/m8/vc-valuation-refusals";
import { VENTURE_SENSITIVITY } from "@/lib/m8/venture-sensitivity-view";

const SOURCE = "https://github.com/GenerativeFinance/gefi/blob/2abe4c40457c3ecf4fc5372892b9a078a11c73db/platform";
const labels = {
  "reference-two-round-dilution": "Two rounds and a 10× return target",
  "net-debt-bridge": "Net debt at exit",
  "annual-rate-target": "20% annual return target",
  "full-future-dilution": "Full future dilution",
  "ownership-above-one": "Ownership above 100%",
  "dilution-after-exit": "Dilution after exit",
  "moic-with-day-count": "MOIC with a day-count convention",
} satisfies Record<keyof typeof evidence.cases, string>;
const ranges = {
  exitMultiple: "Exit multiple from 8× to 12×",
  roundCount: "No future rounds versus three",
  moicHoldingPeriod: "3–7 years at a fixed 10× MOIC",
  annualHoldingPeriod: "3–7 years at a 20% annual target",
} satisfies Record<keyof typeof evidence.ranges, string>;
const reasons = VC_REFUSAL_MESSAGES;
type CaseId = keyof typeof labels;
type Fraction = { numerator: string; denominator: string };

function money(value: string | null) {
  return value === null ? "Unavailable" : formatMinor(value, evidence.minorDigits, evidence.currency);
}

function percent(numerator: string, denominator: string) {
  return ratioText((100n * BigInt(numerator)).toString(), denominator).replace(/\.0$/, "") + "%";
}

function ownership(value: Fraction | null) {
  return value ? `${percent(value.numerator, value.denominator)} (${value.numerator}/${value.denominator})` : "Unavailable";
}

function multiple(value: Fraction) {
  const rounded = ratioText(value.numerator, value.denominator).replace(/\.0$/, "") + "×";
  return value.denominator === "1" ? rounded : `${rounded} (${value.numerator}/${value.denominator} exact)`;
}

export function VcValuationResults() {
  const [id, setId] = useState<CaseId>("reference-two-round-dilution");
  const result = evidence.cases[id];
  const status = result.status === "undefined" ? "Undefined"
    : result.status === "rejected" ? "Input rejected"
      : result.feasibility === "infeasible_ownership_above_one" ? "Infeasible"
        : result.feasibility === "feasible" ? "Feasible" : "Unavailable";
  const reason = result.reason ?? (status === "Infeasible" ? result.feasibility : null);
  const target = result.target.kind === "annual_rate"
    ? `${percent(String(result.target.valuePpm), "1000000")} annual · ACT/365 fixed, whole years`
    : `${result.target.valuePpm / 1000000}× MOIC`;
  const hold = Intl.NumberFormat("en-US").format(result.holdingDays) + " days"
    + (result.holdingDays % 365 === 0 ? ` · ${result.holdingDays / 365} × 365-day years` : "");

  return (
    <section className="card col" aria-labelledby="vc-result-heading" data-testid="vc-valuation-evidence" style={{ minWidth: 0 }}>
      <div className="col" style={{ gap: 4 }}>
        <h2 id="vc-result-heading" className="b">Recorded VC valuation results</h2>
        <p className="sm mu" data-testid="vc-result-identity">
          {evidence.model} · <code>{evidence.version}</code> · {evidence.currency} ({evidence.minorDigits} minor-unit digits)
        </p>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          Public synthetic reference cases and a replay of the registered sensitivity grid. The project registry shows current execution availability.
          Project receipt readback is unavailable in this view.
        </p>
      </div>
      <div className="col" style={{ gap: 4, maxWidth: 360 }}>
        <label className="sm b" htmlFor="vc-recorded-case">Reference case</label>
        <select className="btn" id="vc-recorded-case" value={id} onChange={event => setId(event.currentTarget.value as CaseId)}>
          {(Object.keys(labels) as CaseId[]).map(key => <option key={key} value={key}>{labels[key]}</option>)}
        </select>
      </div>
      <div role="status" data-testid="vc-case-status" className="col" style={{ gap: 6 }}>
        <p><span className={`chip ${status === "Feasible" ? "ok" : status === "Undefined" ? "wa" : "bad"}`}>{status}</span></p>
        {reason && <p className="sm">{reasons[reason]}</p>}
      </div>
      <div className="g2">
        <section className="col" aria-labelledby="vc-terms" style={{ gap: 8 }}>
          <h3 className="b" id="vc-terms">Return and exit assumptions</h3>
          <dl className="kvs" data-testid="vc-case-terms">
            <dt>Return target</dt><dd>{target}</dd>
            <dt>Effective MOIC</dt><dd>{result.targetMoic ? multiple(result.targetMoic) : "Unavailable"}</dd>
            <dt>Valuation and exit</dt><dd><time dateTime={result.valuationDate}>{result.valuationDate}</time> to <time dateTime={result.exitDate}>{result.exitDate}</time></dd>
            <dt>Holding period</dt><dd>{hold}</dd>
            <dt>Exit {result.metricBasis === "ebitda" ? "EBITDA" : "revenue"}</dt><dd>{money(result.exitMetricMinor)}</dd>
            <dt>Exit multiple</dt><dd>{result.exitMultiplePpm / 1000000}×</dd>
            <dt>Exit net debt</dt><dd>{money(result.exitNetDebtMinor)}</dd>
            <dt>Retention at exit</dt><dd>{ownership(result.retention)}</dd>
          </dl>
        </section>
        <section className="col" aria-labelledby="vc-valuation" style={{ gap: 8 }}>
          <h3 className="b" id="vc-valuation">Implied valuation and ownership</h3>
          <dl className="kvs" data-testid="vc-case-money">
            <dt>Pre-money</dt><dd>{money(result.preMoneyMinor)}</dd>
            <dt>Investment</dt><dd>{money(result.investmentMinor)}</dd>
            <dt>Post-money</dt><dd>{money(result.postMoneyMinor)}</dd>
            <dt>Required ownership now</dt><dd>{ownership(result.currentOwnership)}</dd>
            <dt>Required ownership at exit</dt><dd>{ownership(result.exitOwnership)}</dd>
          </dl>
          <p className="sm mu">Post-money includes the investment.</p>
        </section>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label="Dated dilution rounds" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>Dated dilution rounds</caption>
          <thead><tr><th scope="col">Round date</th><th scope="col">Dilution</th><th scope="col">Cumulative retention</th></tr></thead>
          <tbody>{result.rounds.map(round => <tr key={round.date}>
            <th scope="row"><time dateTime={round.date}>{round.date}</time></th>
            <td>{percent(String(round.dilutionPpm), "1000000")}</td><td>{ownership(round.retention)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="col" style={{ gap: 6, minWidth: 0 }}>
        <h3 className="b">Valuation sensitivity</h3>
        <p className="sm mu" style={{ maxWidth: "72ch" }}>
          Each row changes one assumption in the registered grid. These rounded endpoints show the effect of those inputs on valuation.
        </p>
        <div className="tw" tabIndex={0} role="region" aria-label="Registered valuation ranges">
          <table className="tbl fit">
            <caption className="sm" style={{ textAlign: "left", padding: "8px 10px" }}>Feasible endpoints from the registered grid</caption>
            <thead><tr><th scope="col">Changed assumption</th><th scope="col">Pre-money</th><th scope="col">Post-money</th></tr></thead>
            <tbody>{(Object.keys(ranges) as (keyof typeof ranges)[]).map(key => <tr key={key}>
              <th scope="row" style={{ whiteSpace: "normal" }}>{ranges[key]}</th>
              <td>{evidence.ranges[key].impliedPreMoneyMinor.map(money).join(" to ")}</td>
              <td>{evidence.ranges[key].impliedPostMoneyMinor.map(money).join(" to ")}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="sm mu">These scenario ranges carry no probability or market-price estimate.</p>
      </div>
      <section className="col" aria-labelledby="vc-one-at-a-time" data-testid="vc-one-at-a-time" style={{ gap: 6, minWidth: 0 }}>
        <h3 className="b" id="vc-one-at-a-time">What moves the valuation, one assumption at a time</h3>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          Base case: {VENTURE_SENSITIVITY.base} This table always uses that case. It does not follow the reference case chosen above.
        </p>
        <p className="sm mu" style={{ maxWidth: "72ch" }}>
          This is a separate synthetic replay. It is not one of the {evidence.executions} registered executions.
        </p>
        <div className="tw" tabIndex={0} role="region" aria-label="Valuation by changed assumption" style={{ minWidth: 0 }}>
          <table className="tbl">
            <caption className="sm" style={{ textAlign: "left", padding: "8px 10px" }}>Post-money value when one assumption changes, including rows with no valuation</caption>
            <thead><tr><th scope="col">Changed value</th><th scope="col" className="r">Post-money</th><th scope="col" className="r">Change from base</th><th scope="col">Status</th></tr></thead>
            {VENTURE_SENSITIVITY.groups.map(group => <tbody key={group.driver}>
              <tr><th scope="rowgroup" colSpan={4} className="b">{group.label}</th></tr>
              {group.rows.map(row => <tr key={row.value}>
                <th scope="row">{row.value}</th>
                <td className="r num">{row.postMoney}</td>
                <td className="r num">{row.change}</td>
                <td><span className={`chip ${row.status === "Base case" ? "inf" : row.status === "Calculated" ? "" : row.status === "Undefined" ? "wa" : "bad"}`}>{row.status}</span>
                  {row.reason && <p className="sm" style={{ marginTop: 4 }}>{row.reason}</p>}</td>
              </tr>)}
            </tbody>)}
          </table>
        </div>
        <ul className="sm mu" style={{ paddingLeft: 18 }}>{VENTURE_SENSITIVITY.assumptions.map(item => <li key={item}>{item}</li>)}</ul>
        <h4 className="b sm">What this table does not cover</h4>
        <ul className="sm" style={{ paddingLeft: 18 }}>{VENTURE_SENSITIVITY.unsupported.map(item => <li key={item}>{item[0].toUpperCase() + item.slice(1)}</li>)}</ul>
        <p className="xs mu any">Recorded with {VENTURE_SENSITIVITY.version} and {VENTURE_SENSITIVITY.modelVersion} · input <code>{VENTURE_SENSITIVITY.inputSha256}</code></p>
      </section>
      <details className="sm" style={{ overflowWrap: "anywhere" }}>
        <summary>Study and version evidence</summary>
        <p>{evidence.study} · {evidence.experimentVersion} {evidence.experimentStatus} · {evidence.checks} reference checks in {evidence.executions} executions.</p>
        <ul style={{ paddingLeft: 18 }}>
          <li><a href={SOURCE + "/services/quant-engine/declarations/vc-valuation-1.0.0.json"}>Declaration for {evidence.registryVersion}</a> · <code>{evidence.sources.declarationSha256}</code></li>
          <li><a href={SOURCE + "/services/quant-engine/tests/reference_studies/vc-valuation-2026-12-04-observed.json"}>Frozen case outputs</a> · <code>{evidence.sources.observedSha256}</code></li>
          <li><a href={SOURCE + "/evaluation/gfm_protocols/GF-M32.json"}>Registered protocol</a> · <code>{evidence.sources.protocolSha256}</code></li>
        </ul>
      </details>
      <div className="row"><Link className="btn" href="/workspace/models">Check authorized project availability</Link></div>
    </section>
  );
}
