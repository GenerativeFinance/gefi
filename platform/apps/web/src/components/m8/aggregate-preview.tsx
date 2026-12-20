"use client";
// G03-S09 "What the recipient would receive" (#100, #85). No aggregate service is connected: the totals are a
// labelled demo fixture computed in this browser from demo monthly rows, for the provider only. Nothing is
// released. "Service unavailable" shows no totals, and Retry does not pretend a service answered.
import Link from "next/link";
import { useEffect, useState } from "react";
import { ASM_0007_V4, usd } from "@/lib/m8/fixtures";
import {
  MIN_GROUP, S09_STATES, S09_STATE_KEYS, SHARING_CONTEXT, SHARING_LINKS, aggregatePreview, minuteLabel, type S09StateKey,
} from "@/lib/m8/provider-sharing";
import styles from "./sharing-methods.module.css";

const COLUMNS = ["Service month", "Billed revenue (USD)", "Invoices", "Released?"] as const;
const FIRST_MONTH_REVENUE = ASM_0007_V4.find((a) => a.id === "A-02")!;

export function AggregatePreview({ state: requested, focusHeading }: { state: S09StateKey; focusHeading: boolean }) {
  const [key, setKey] = useState<S09StateKey>(requested);
  const [note, setNote] = useState("");
  const [table, setTable] = useState(false);

  useEffect(() => {
    // Bars would be under 44 px wide at 320 px: start with the exact values there; the toggle still offers the chart.
    if (window.matchMedia("(max-width: 359px)").matches) setTable(true);
    // Arriving from a method card or row action: focus starts on this page's heading.
    if (focusHeading) document.getElementById("h-aggregate-preview")?.focus();
  }, [focusHeading]);

  const state = S09_STATES[key];
  const preview = state.months ? aggregatePreview(state.months) : null;
  const data = preview && !preview.empty ? preview : null;

  function select(next: S09StateKey) {
    setNote("");
    setKey(next);
    const url = new URL(window.location.href);
    url.searchParams.delete("from");
    if (next === "preview") url.searchParams.delete("state");
    else url.searchParams.set("state", next);
    window.history.replaceState(window.history.state, "", url);
  }
  function retry() {
    setNote(`Tried again at ${minuteLabel(new Date().toISOString())}. Still not computed: no aggregate service is connected to this page.`);
  }

  const tiles: [string, string][] = data
    ? [
        [`Billed revenue, ${data.releasedPeriod}`, `${usd(data.revenue)} USD`],
        ["Invoices counted", usd(data.invoices)],
        ["Months shown", `${data.shown} of ${data.rows.length}`],
        ["Months withheld", data.withheld ? `${data.withheld} · ${data.withheldMonths.join(", ")}` : "0"],
      ]
    : preview?.empty
      ? [["Billed revenue", "None · no issued invoices"], ["Invoices counted", "0"], ["Months withheld", "0"]]
      : key === "stale"
        ? [["Billed revenue", `— · totals for ${SHARING_CONTEXT.snapshotId} are not carried to the newer version`], ["Invoices counted", "— · preview the current version"]]
        : [["Billed revenue", "— · not computed: the service did not answer"], ["Invoices counted", "— · not computed"]];

  return (
    <>
      <p className="sm mu">
        <span className="chip sim">{state.chip}</span>{" "}
        <span className={`mono ${styles.wrap}`}>{state.context}</span>
      </p>

      <nav aria-label="Example states" className="col">
        <p className="xs mu">Example states (demo fixture)</p>
        <div className={styles.states}>
          {S09_STATE_KEYS.map((k) => (
            <button key={k} type="button" className="btn s" aria-pressed={k === key} onClick={() => select(k)}>
              {S09_STATES[k].label}
            </button>
          ))}
        </div>
      </nav>

      <section className="card col" aria-labelledby="h-aggregate-state">
        <div role="status" className="col">
          <h2 id="h-aggregate-state" className="b">{state.title}</h2>
          <p className="sm">{state.text}</p>
          {note && <p className="sm">{note}</p>}
        </div>
        <p className="sm mu">{state.task}</p>
        <div className="row">
          {"retry" in state.cta ? (
            <button className={`btn p ${styles.action}`} type="button" onClick={retry}>{state.cta.label}</button>
          ) : "state" in state.cta ? (
            <button className={`btn p ${styles.action}`} type="button" onClick={() => select((state.cta as { state: S09StateKey }).state)}>{state.cta.label}</button>
          ) : (
            <Link prefetch={false} className={`btn p ${styles.action}`} href={state.cta.href}>{state.cta.label}</Link>
          )}
        </div>
        <p className="xs mu">
          No aggregate service is connected to this page. The totals are computed in this browser from fictional demo
          rows, for you as provider; nobody has received them.
        </p>
      </section>

      <section className="col" aria-labelledby="h-aggregate-summary">
        <h2 id="h-aggregate-summary" className="sm b">Summary</h2>
        <div className={styles.tiles}>
          {tiles.map(([label, value]) => (
            <div className="kpi" key={label}>
              <div className="kl">{label}</div>
              <div className="kv">{value}</div>
            </div>
          ))}
        </div>
      </section>

      {data && (
        <section className="card col" aria-labelledby="h-aggregate-chart">
          <h2 id="h-aggregate-chart" className="sm b">
            {key === "withheld" ? `Monthly billed revenue, example period ${data.period}` : `Monthly billed revenue from ${SHARING_CONTEXT.snapshotId}`}
          </h2>
          <figure className="col" style={{ margin: 0 }}>
            {table ? (
              <div className="tw" role="region" tabIndex={0} aria-label="Exact values of the chart">
                <table className="tbl fit sm">
                  <thead><tr><th scope="col">Service month</th><th scope="col" className="r">Billed revenue (USD)</th></tr></thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.month}>
                        <th scope="row">{r.month}</th>
                        <td className="r mono">{r.revenue === null ? "Missing · withheld" : usd(r.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <RevenueBars rows={data.rows} label={`Billed revenue of issued invoices in USD by service month, ${data.period}.`} />
            )}
            <figcaption className="xs mu">
              {data.withheld
                ? `${data.shown} months are released and add up to ${usd(data.revenue)} USD. ${data.withheldMonths.join(", ")} has no bar and no value because it is withheld: it holds fewer than ${MIN_GROUP} invoices.`
                : `Billed revenue by month, from ${usd(data.rows[0].revenue ?? 0)} USD in ${data.rows[0].month} to ${usd(data.rows.at(-1)!.revenue ?? 0)} USD in ${data.rows.at(-1)!.month}; the ${data.shown} months add up to ${usd(data.revenue)} USD. No month is withheld.`}
            </figcaption>
          </figure>
          <div>
            <button type="button" className={`btn s ${styles.action}`} aria-pressed={table} onClick={() => setTable((t) => !t)}>
              Exact values table
            </button>
          </div>
        </section>
      )}

      {data && (
        <section className="col" aria-labelledby="h-aggregate-output">
          <h2 id="h-aggregate-output" className="sm b">Exact output the recipient would receive</h2>
          <div className="tw" role="region" tabIndex={0} aria-label="Exact output the recipient would receive">
            <table className="tbl fit sm">
              <thead>
                <tr>{COLUMNS.map((c, i) => <th key={c} scope="col" className={i === 1 || i === 2 ? "r" : undefined}>{c}</th>)}</tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.month}>
                    <th scope="row">{r.month}</th>
                    <td className="r mono">{r.revenue === null ? "Withheld" : usd(r.revenue)}</td>
                    <td className="r mono">{r.invoices === null ? `Fewer than ${MIN_GROUP}` : usd(r.invoices)}</td>
                    <td className={styles.wrap}>{r.label}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">Total</th>
                  <td className="r mono b">{usd(data.revenue)}</td>
                  <td className="r mono b">{usd(data.invoices)}</td>
                  <td>{data.withheld ? `${data.shown} of ${data.rows.length} months` : `${data.shown} months`}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card col" aria-labelledby="h-aggregate-definitions">
        <h2 id="h-aggregate-definitions" className="sm b">What the totals mean</h2>
        <dl className="kvs sm">
          <dt>Billed revenue</dt><dd>Sum of amount over invoices with status &quot;issued&quot;, grouped by service_month; USD, whole dollars.</dd>
          <dt>Invoices</dt><dd>Count of distinct invoice_id with status &quot;issued&quot; in the service month.</dd>
          <dt>Service month</dt><dd>The calendar month the invoice bills for, UTC.</dd>
          <dt>Minimum group rule</dt><dd>A month describing fewer than {MIN_GROUP} invoices is withheld: it is never shown as 0 and is left out of the total.</dd>
          <dt>Released?</dt><dd>Yes when the month has {MIN_GROUP} or more invoices and is part of the output; withheld otherwise. The total row gives the number of released months.</dd>
          <dt>Relation to the runway model</dt>
          <dd className={styles.wrap}>
            None automatic. First-month revenue of {usd(FIRST_MONTH_REVENUE.value)} USD ({FIRST_MONTH_REVENUE.id}) in ASM-0007 v4 is an
            assumption set by the modeller; it is not written by this output.
          </dd>
          <dt>Not included</dt><dd>No invoice rows, no customers, no e-mail addresses.</dd>
        </dl>
      </section>

      <nav className="acts" aria-label="Aggregate preview actions">
        <Link prefetch={false} className="btn" href={`${SHARING_LINKS.cards}#choose-aggregate`}>Back to the method cards</Link>
        <Link prefetch={false} className="btn" href={SHARING_LINKS.schema}>Schema and sensitive fields</Link>
      </nav>
    </>
  );
}

/** Six bars on one scale with the value printed above each; a withheld month has no bar and reads "Withheld". */
function RevenueBars({ rows, label }: { rows: { month: string; revenue: number | null }[]; label: string }) {
  const width = 360;
  const height = 200;
  const top = 26;
  const base = 170;
  const slot = (width - 8) / rows.length;
  const max = Math.max(...rows.map((r) => r.revenue ?? 0));
  const h = (v: number) => (v / max) * (base - top);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={styles.chart} role="img" aria-label={label}>
      <line x1="4" x2={width - 4} y1={base} y2={base} stroke="var(--ln2)" />
      {rows.map((r, i) => {
        const x = 4 + i * slot;
        const [month, year] = r.month.split(" ");
        return (
          <g key={r.month}>
            {r.revenue === null ? (
              <text x={x + slot / 2} y={base - 6} textAnchor="middle" fontSize="14" fill="currentColor">Withheld</text>
            ) : (
              <>
                <rect x={x + slot * 0.18} y={base - h(r.revenue)} width={slot * 0.64} height={h(r.revenue)} fill="var(--prit)" />
                <text x={x + slot / 2} y={base - h(r.revenue) - 6} textAnchor="middle" fontSize="14" fill="currentColor">{usd(r.revenue)}</text>
              </>
            )}
            <text x={x + slot / 2} y={base + 14} textAnchor="middle" fontSize="14" fill="currentColor">{month}</text>
            <text x={x + slot / 2} y={base + 28} textAnchor="middle" fontSize="14" fill="var(--mu)">{year}</text>
          </g>
        );
      })}
    </svg>
  );
}
