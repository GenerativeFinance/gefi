"use client";
// G03-S16 "How your data has been used" (#100, #85, #101). No usage-event ledger is connected, so the counts are
// labelled demo records for 2 Dec to 10 Dec 2026, and any other period reads "Unavailable", never 0. Counts and
// "Unavailable" are separate cell kinds in the lib. No money is shown: payments, prices and payouts do not exist.
import Link from "next/link";
import { useState, type ChangeEvent } from "react";
import {
  LATEST_USAGE, NO_TERMS_DATASET, PROVIDER_READ_AT, REVOCATION, USAGE_EARLIEST, dayLabel, minuteLabel, SHARING_CONTEXT, USAGE, USAGE_LINKS, USAGE_PERIOD, USAGE_STATES,
  chartSeries, checkPeriod, periodLabelText, resultFigures, usageCellText, usageRows, usageTotals, zeroUsageRows,
  type PeriodCheck, type Tile, type UsageRow, type UsageStateKey,
} from "@/lib/m8/provider-sharing";
import styles from "./provider-records.module.css";

const USAGE_COLUMNS = ["Grant or request", "Method", "Recipient", "Events in period", "Last event (UTC)", "Results that used it"] as const;
const COUNTED = new Set(["Recorded events", "Permitted uses", "Refused requests", "Grants used"]);
const PERIOD_TEXT = periodLabelText(USAGE_PERIOD.from, USAGE_PERIOD.to);
const OUTSIDE = `Unavailable · the demo usage records cover ${PERIOD_TEXT} only`;

export function DatasetUsage({ state: key }: { state: UsageStateKey }) {
  const state = USAGE[key];
  const [from, setFrom] = useState<string>(USAGE_PERIOD.from);
  const [to, setTo] = useState<string>(USAGE_PERIOD.to);
  const [period, setPeriod] = useState<PeriodCheck>(checkPeriod(USAGE_PERIOD.from, USAGE_PERIOD.to));
  const [status, setStatus] = useState("");
  const [exact, setExact] = useState(false);

  const rows: UsageRow[] | null = state.rows === "recorded" ? usageRows() : state.rows === "zero" ? zeroUsageRows() : null;
  const hasPeriod = state.rows === "recorded";
  const covered = !hasPeriod || period.kind !== "uncovered";
  const shownRows = covered ? rows : null;
  const tiles: Tile[] = covered ? state.tiles : state.tiles.map((t) => (COUNTED.has(t.label) ? { ...t, value: OUTSIDE } : t));
  const chartTitle = state.rows === "zero" ? "Recorded events by grant, example period" : `Recorded events by grant or request, ${PERIOD_TEXT}`;

  function onPeriod(field: "from" | "to") {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextFrom = field === "from" ? event.target.value : from;
      const nextTo = field === "to" ? event.target.value : to;
      if (field === "from") setFrom(nextFrom);
      else setTo(nextTo);
      const check = checkPeriod(nextFrom, nextTo);
      setPeriod(check);
      if (check.kind === "error") return setStatus(check.message);
      const days = `${check.days} ${check.days === 1 ? "day" : "days"}`;
      if (check.kind === "uncovered") return setStatus(`${periodLabelText(check.from, check.to)}, ${days}: ${OUTSIDE}.`);
      const t = usageTotals(usageRows());
      setStatus(`${PERIOD_TEXT}, ${days}: ${t.recorded} recorded events, ${t.permitted} permitted uses, ${t.refused} refused requests.`);
    };
  }

  return (
    <>
      <p className="sm mu">
        <span className="chip sim">Demo usage · no usage ledger connected</span>{" "}
        <span className={`mono ${styles.wrap}`}>{state.context}</span>
      </p>

      <nav aria-label="Usage examples" className="col">
        <p className="xs mu">Example states (demo records)</p>
        <ul className={styles.examples}>
          {USAGE_STATES.map((k) => (
            <li key={k}>
              <Link
                prefetch={false} className="btn s" aria-current={k === key ? "page" : undefined}
                href={k === "notshared" ? `/data/usage?dataset=${encodeURIComponent(NO_TERMS_DATASET.datasetRef)}` : USAGE_LINKS.example(k)}
              >
                {USAGE[k].label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section className={`card col${state.tone === "warning" ? " st warn" : ""}`} aria-labelledby="h-usage-state">
        <h2 id="h-usage-state" className="b">{state.title}</h2>
        <p className="sm">{state.text}</p>
        <p className="sm mu">{state.task}</p>
        {state.cta && <div className="row"><Link prefetch={false} className={`btn p ${styles.action}`} href={state.cta.href}>{state.cta.label}</Link></div>}
      </section>

      <section className="col" aria-labelledby="h-usage-summary">
        <h2 id="h-usage-summary" className="sm b">Summary</h2>
        <div className={styles.tiles}>
          {tiles.map((t) => <div className="kpi" key={t.label}><div className="kl">{t.label}</div><div className="kv">{t.value}</div></div>)}
        </div>
      </section>

      {hasPeriod && (
        <section className="col" aria-labelledby="h-usage-period">
          <h2 id="h-usage-period" className="sm b">Period</h2>
          <div className={styles.period}>
            {(["from", "to"] as const).map((field) => {
              const error = period.kind === "error" && period.field === field ? period.message : "";
              return (
                <label key={field}>
                  {field === "from" ? "From (UTC, YYYY-MM-DD)" : "To (UTC, YYYY-MM-DD)"}
                  <input
                    type="text" inputMode="numeric" autoComplete="off" spellCheck={false} value={field === "from" ? from : to}
                    onChange={onPeriod(field)} aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `usage-${field}-error` : "usage-period-help"}
                  />
                  {error && <span id={`usage-${field}-error`} className={styles.error}>{error}</span>}
                </label>
              );
            })}
          </div>
          <p id="usage-period-help" className="xs mu">Both dates are included. The dataset became available on {dayLabel(USAGE_EARLIEST)}.</p>
          <p role="status" aria-live="polite" className="sm">{status}</p>
        </section>
      )}

      {hasPeriod && !covered && (
        <section className="st warn" aria-labelledby="h-usage-outside">
          <h2 id="h-usage-outside" className="sm b">No usage can be shown for this period</h2>
          <p className="sm">{OUTSIDE}. No count is known for the chosen dates, so nothing reads 0.</p>
        </section>
      )}

      {shownRows && <UsageChart
          rows={shownRows} title={chartTitle} exact={exact} onToggle={() => setExact((v) => !v)}
          provisional={key === "stale" ? `Counts so far, read ${minuteLabel(PROVIDER_READ_AT)} (UTC); the period is not final.` : null}
        />}

      {shownRows && (
        <div className="col">
          <h2 id="h-usage-table" className="sm b">Usage by grant</h2>
          <div className="tw" role="region" tabIndex={0} aria-label="Usage by grant">
            <table className={`tbl fit sm ${styles.stack}`}>
              <thead><tr>{USAGE_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
              <tbody>
                {shownRows.map((r) => (
                  <tr key={`${r.id}-${r.method}`}>
                    <th scope="row" className={styles.ref}>{r.id}</th>
                    <td data-label={USAGE_COLUMNS[1]}>{r.method}</td>
                    <td data-label={USAGE_COLUMNS[2]} className={styles.wrap}>{r.recipient}</td>
                    <td data-label={USAGE_COLUMNS[3]} className={r.cell.kind === "count" ? "mono" : undefined}>
                      {usageCellText(r.cell)}{key === "stale" && r.cell.kind === "count" ? " so far" : ""}
                    </td>
                    <td data-label={USAGE_COLUMNS[4]}>{r.lastEvent}</td>
                    <td data-label={USAGE_COLUMNS[5]}>{r.results}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="xs mu">0 means the records hold no event for that grant in the period. “Unavailable” means no service exists for the method, so no count is known. “Not permitted” means the recorded terms do not allow the method.</p>
        </div>
      )}

      {key === "statement" && shownRows && (
        <div className="col">
          <h2 id="h-usage-statement" className="sm b">Statement lines, {PERIOD_TEXT}</h2>
          <div className="tw" role="region" tabIndex={0} aria-label="Statement lines">
            <table className={`tbl fit sm ${styles.stack}`}>
              <thead><tr><th scope="col">Grant</th><th scope="col">Permitted uses</th><th scope="col">Rate</th><th scope="col">Accrued (USD)</th><th scope="col">Paid (USD)</th></tr></thead>
              <tbody>
                {shownRows.filter((r) => r.kind === "grant").map((r) => (
                  <tr key={r.id}>
                    <th scope="row" className={styles.ref}>{r.id}</th>
                    <td data-label="Permitted uses" className="mono">{usageCellText(r.cell)}</td>
                    <td data-label="Rate">Unavailable</td>
                    <td data-label="Accrued (USD)">Unavailable</td>
                    <td data-label="Paid (USD)">Unavailable</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="xs mu">No agreement or approved price exists for this version and payments are not implemented, so no amount is shown. Open period · not final.</p>
        </div>
      )}

      {state.cards && covered && <ResultCards review={state.cards === "review"} rows={usageRows()} />}

      <p className="xs mu">
        No usage ledger is connected to this page, so live usage is unavailable for every dataset. The counts above are
        demo records for {PERIOD_TEXT}; earnings are not shown because payments are not implemented.
      </p>

      <nav className="acts" aria-label="Usage actions">
        <Link prefetch={false} className={`btn ${styles.action}`} href={USAGE_LINKS.provider}>Back to your provider profile</Link>
        <Link prefetch={false} className={`btn ${styles.action}`} href={USAGE_LINKS.readback}>Exact version and readback</Link>
        <Link prefetch={false} className={`btn ${styles.action}`} href={USAGE_LINKS.marketData}>Licensed market data (held)</Link>
      </nav>
    </>
  );
}

/** Horizontal bars per grant or request, value at the end of each; refused requests are hatched and named in text. */
function UsageChart({ rows, title, exact, onToggle, provisional }: {
  rows: readonly UsageRow[]; title: string; exact: boolean; onToggle: () => void; provisional: string | null;
}) {
  const s = chartSeries(rows);
  // In an open period every count is provisional and says so next to the number.
  const soFar = provisional ? " so far" : "";
  const left = 4;
  // The bars leave room for the value labels inside the 360-wide view box, also at their larger size on a phone.
  const barW = provisional ? 170 : 235;
  const rowH = 64;
  const top = 4;
  const height = top + s.labels.length * rowH;
  const max = Math.max(1, ...s.permitted, ...s.refused);
  const w = (v: number) => (v / max) * barW;
  return (
    <section className="card col" aria-labelledby="h-usage-chart">
      <h2 id="h-usage-chart" className="sm b">{title}</h2>
      <figure className="col" style={{ margin: 0 }}>
        <div className={styles.chartBox}>
          <svg viewBox={`0 0 360 ${height}`} className={styles.chart} role="img" aria-labelledby="h-usage-chart">
            <defs>
              <pattern id="usage-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill="var(--s2)" />
                <line x1="0" y1="0" x2="0" y2="6" stroke="var(--wa)" strokeWidth="3" />
              </pattern>
            </defs>
            {s.labels.map((label, i) => {
              const y = top + i * rowH;
              return (
                <g key={label}>
                  <text x={left} y={y + 13} fontSize="13" fill="currentColor">{label}</text>
                  <rect x={left} y={y + 19} width={w(s.permitted[i])} height="16" fill="var(--prit)" />
                  <text x={left + w(s.permitted[i]) + 6} y={y + 32} fontSize="13" fill="currentColor">{s.permitted[i]} permitted{soFar}</text>
                  <rect x={left} y={y + 39} width={w(s.refused[i])} height="16" fill="url(#usage-hatch)" stroke={s.refused[i] ? "var(--wa)" : "none"} />
                  <text x={left + w(s.refused[i]) + 6} y={y + 52} fontSize="13" fill="currentColor">{s.refused[i]} refused{soFar}</text>
                </g>
              );
            })}
          </svg>
        </div>
        <figcaption className="xs mu">
          <span className={styles.barKey}>Solid bars are permitted uses; hatched bars are refused requests, and each bar is followed by its count. </span>
          A refused request gave 0 uses. Query-only and proof-based sharing are not charted: no grant can exist for them,
          and the usage table reads them “Unavailable”.{provisional ? ` ${provisional}` : ""}
        </figcaption>
        <div id="usage-exact" className={styles.exact} data-open={exact}>
          <div className="tw" role="region" tabIndex={0} aria-label="Exact values of the chart">
            <table className="tbl fit sm">
              {provisional && <caption className="xs mu">{provisional}</caption>}
              <thead><tr><th scope="col">Grant or request</th><th scope="col" className="r">Permitted uses</th><th scope="col" className="r">Refused requests</th></tr></thead>
              <tbody>
                {s.labels.map((label, i) => (
                  <tr key={label}><th scope="row">{label}</th><td className="r mono">{s.permitted[i]}{soFar}</td><td className="r mono">{s.refused[i]}{soFar}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </figure>
      <div className={styles.toggle}>
        <button type="button" className={`btn s ${styles.action}`} aria-expanded={exact} aria-controls="usage-exact" onClick={onToggle}>
          Exact values table
        </button>
      </div>
    </section>
  );
}

function ResultCards({ review, rows }: { review: boolean; rows: readonly UsageRow[] }) {
  const { bound, local } = resultFigures();
  const via = (id: string) => rows.find((r) => r.results.split(", ").includes(id))?.id ?? "— · no grant recorded";
  return (
    <section className="col" aria-labelledby="h-usage-results">
      <h2 id="h-usage-results" className="sm b">Results that used {SHARING_CONTEXT.snapshotId}</h2>
      <ul className={styles.cards}>
        {bound.map((f) => (
          <li key={f.id} className="card col">
            <div className="row" style={{ flexWrap: "wrap", gap: "8px" }}>
              <h3>{f.id} {f.label}</h3>
              <span className={`chip ${review ? "wa" : "ok"}`}>{review ? `Needs review · ${REVOCATION.grantId} revoked` : "Authorized run · binding recorded"}</span>
            </div>
            <dl className="kvs sm">
              <dt>Model and assumptions</dt><dd>MDL-0007 v1.3 · ASM-0007 v4 · {f.growth} growth</dd>
              <dt>What it took from this dataset</dt><dd>Read by {via(f.id)} on {dayLabel(LATEST_USAGE.at)}{review ? ", before the revocation" : ""}</dd>
              <dt>Result</dt><dd className="mono">{f.closingLabel} {f.closing} · runway {f.runway}{review ? " · binding kept" : ""}</dd>
            </dl>
          </li>
        ))}
        <li className="card col">
          <div className="row" style={{ flexWrap: "wrap", gap: "8px" }}>
            <h3>{local.id} {local.label}</h3>
            <span className="chip inf">{review ? "Browser-local · not affected" : "Browser-local · creates no usage record"}</span>
          </div>
          <dl className="kvs sm">
            <dt>Model and assumptions</dt><dd>MDL-0007 v1.3 · {local.growth} growth</dd>
            <dt>What it took from this dataset</dt><dd>Nothing: typed inputs in the browser</dd>
            <dt>Result</dt><dd className="mono">{local.closingLabel} {local.closing} · runway {local.runway}</dd>
          </dl>
        </li>
      </ul>
    </section>
  );
}
