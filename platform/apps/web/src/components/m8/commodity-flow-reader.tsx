"use client";

import { useRef, useState, type FormEvent } from "react";
import { inspectCommodityFlow, selectFlowRows, type FlowView } from "@/lib/m8/commodity-flow";

export function CommodityFlowReader({ study, lineage }: { study: unknown; lineage: unknown }) {
  const [view, setView] = useState<FlowView | null>(null);
  const [error, setError] = useState("");
  const [port, setPort] = useState("");
  const [period, setPeriod] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const file = useRef<HTMLInputElement>(null);

  function clear() {
    generation.current++;
    setView(null); setError(""); setBusy(false); setPort(""); setPeriod("");
  }
  function show(raw: unknown) {
    setView(inspectCommodityFlow(raw));
    requestAnimationFrame(() => heading.current?.focus());
  }
  function example(raw: unknown) {
    clear();
    try { show(raw); } catch { setError("The artifact cannot be reconciled. Check its format, units, periods and coverage roster."); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const selected = file.current?.files?.[0];
    clear();
    const current = generation.current;
    if (!selected) return;
    setBusy(true);
    try {
      if (selected.size > 1024 * 1024) throw new Error("oversize");
      const raw = JSON.parse(await selected.text());
      if (generation.current === current) show(raw);
    } catch {
      if (generation.current === current) setError("The artifact cannot be reconciled. Choose a GF-M05-MQ or source-vintage JSON report of at most 1 MiB. Check units, periods and coverage roster.");
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }
  const rows = view ? selectFlowRows(view, port, period) : [];
  return (
    <section id="commodity-flow" className="card col" aria-labelledby="commodity-flow-title">
      <h2 id="commodity-flow-title">Commodity-flow evidence</h2>
      <p>Inspect retained research artifacts by discharge port and ISO week. Observed cargo, estimated missing volume and coverage remain separate. These examples are synthetic; empirical nowcast accuracy and price impact are unmeasured.</p>
      <form className="col" onSubmit={submit} aria-busy={busy}>
        <label className="col">Commodity-flow artifact (JSON, at most 1 MiB)
          <input ref={file} type="file" accept=".json,application/json" required onChange={clear} />
        </label>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn p">Inspect commodity artifact</button>
          <button className="btn" type="button" onClick={() => example(study)}>Open retained #731 synthetic study</button>
          <button className="btn" type="button" onClick={() => example(lineage)}>Open #826 synthetic lineage probes</button>
        </div>
      </form>
      {busy && <p role="status">Reading local artifact…</p>}
      {error && <p role="alert">{error} <button className="btn" onClick={() => file.current?.focus()}>Choose another artifact</button></p>}
      {view && <>
        <h3 ref={heading} tabIndex={-1}>Observed cargo and missing-volume estimates</h3>
        <p role="status">{view.source}. Local artifact inspection; no authorized run, durable admission or current source permission is established.</p>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <label>Discharge port <select value={port} onChange={(e) => setPort(e.target.value)}>
            <option value="">All ports</option>
            {[...new Set(view.rows.map((row) => row.port))].map((value) => <option key={value}>{value}</option>)}
          </select></label>
          <label>Period (ISO week) <input placeholder="All periods, e.g. 2025-W02" value={period} onChange={(e) => setPeriod(e.target.value)} /></label>
          <button className="btn" onClick={() => { setPort(""); setPeriod(""); }}>Reset filters</button>
        </div>
        {rows.length ? <div className="tw" tabIndex={0} role="region" aria-label="Commodity volume by port and period">
          <table className="tbl">
            <caption>Coverage counts measured reports or receiver segments, never estimated cargo. No totals across units or revision cutoffs.</caption>
            <thead><tr>{["Port / period / cutoff", "Observed volume", "Estimated missing volume", "Estimated total volume", "Observed coverage", "Estimate availability"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{rows.map((row) => <tr key={row.id}>
              <th scope="row">{row.port}<br />{row.period}<br />{row.cutoff}<br />{row.id}</th>
              <td>{row.observed === null ? "Withheld" : `${row.observed} ${row.unit}`}</td>
              <td>{row.missing === null ? "Unavailable" : `${row.missing} ${row.unit}`}</td>
              <td>{row.total === null ? "Unavailable" : `${row.total} ${row.unit}`}</td>
              <td>{row.coverage}</td><td>{row.availability}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p role="status">No observation recorded for this port and period. Absence is not zero. Reset the filters to recover.</p>}
        <details><summary>Artifact identity and limits</summary>
          <p className="wrap-json">{view.identity}</p>
          <p>Supplied metadata is inspectable, not independently authenticated. #731 displays the lower empirical median of its retained conditional total draws minus observed cargo; it does not fit or score a new model. #826 is an unmerged, pinned synthetic lineage example and supplies no missing-volume model. Its source-error bounds are not forecast confidence intervals. Price impact remains unavailable.</p>
          <p><a href="https://github.com/GenerativeFinance/gefi/pull/731">Missing-quantity study #731</a>{" · "}<a href="https://github.com/GenerativeFinance/gefi/pull/826">Source-vintage candidate #826</a></p>
        </details>
      </>}
    </section>
  );
}
