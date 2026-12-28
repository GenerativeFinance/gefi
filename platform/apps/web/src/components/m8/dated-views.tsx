"use client";

import { useEffect, useState, type FormEvent } from "react";
import { cashCall } from "@/lib/m8/authorized-cash";
import { explain, viewResponse, viewsResponse, type Dataset, type DatedView } from "@/lib/m8/dataset-uploads";
import type { z } from "zod";
import { PurposeFields, Table, usePolicy } from "./dataset-parts";
import { StatePanel } from "./state-panel";
import { usePost } from "./use-report-post";

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const list = (text: string) => [...new Set(text.split(/[\s,]+/).filter(Boolean))];
const ROLE: Record<DatedView["files"][number]["role"], string> = { read: "Used", replaced: "Replaced by a corrected file", correction_after_cutoff: "Correction accepted after this moment, not used" };
const REASON: Record<string, string> = { duplicate_delivery: "sent twice", outside_universe: "not one of the chosen entities", period_not_requested: "another day", published_after_cutoff: "published later", retrieved_after_cutoff: "accepted here later", retracted: "taken back", retraction_notice: "takes a row back", superseded: "replaced by a later revision",
  market_closed: "closed that day", available_after_cutoff: "known only later", not_delivered: "no value in any file" };

/** What the accepted files said at one past moment (#1538). A stored view is selected again from the stored files each time it is opened. */
export function DatedViews({ project, datasets }: { project: string; datasets: Dataset[] }) {
  const [views, setViews] = useState<z.infer<typeof viewsResponse>["views"]>([]), [view, setView] = useState<DatedView | null>(null), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? ""), policy = usePolicy(project, datasetId);
  const post = usePost(), base = `${project}/dated-views`;
  useEffect(() => { let shown = true; void cashCall(base, viewsResponse).then(result => { if (shown && result.ok) setViews(result.data.views); }); return () => { shown = false; }; }, [base]);
  if (!datasets.length && !views.length) return null;
  async function open(id: string) {
    setView(null); setError(""); setMessage("");
    const result = await cashCall(`${base}/${id}`, viewResponse);
    if (result.ok) setView(result.data); else setError(result.error);
  }
  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setView(null); setError(""); setMessage("");
    const result = await post(base, viewResponse, { datasetId, use: field(form, "use"), output: field(form, "output"), purpose: field(form, "purpose"), cutoff: `${field(form, "cutoff")}Z`, maxAgeDays: Number(field(form, "age")),
      calendar: { id: "listed-closed-days", closed: list(field(form, "closed")) }, universe: list(field(form, "entities")).map(entityId => ({ entityId, from: "1900-01-01", to: null, toKnownAt: null })), periods: list(field(form, "periods")) });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setView(result.data); setMessage("Stored. It will answer the same as long as its files stay accepted.");
    const listed = await cashCall(base, viewsResponse);
    if (listed.ok) setViews(listed.data.views);
  }
  return <section className="card col" aria-labelledby="dated-views" style={{ minWidth: 0 }}>
    <h2 className="b" id="dated-views">What was known at a past moment</h2>
    <p className="sm mu">Shows only values that were published, and accepted here, before the moment you choose.</p>
    {views.length > 0 && <ul className="sm col" aria-label="Stored views">{views.map(v => <li key={v.id}><button type="button" className="btn s wrap" aria-pressed={view?.id === v.id} onClick={() => void open(v.id)}>{datasets.find(d => d.id === v.datasetId)?.name ?? v.datasetId} · {v.cutoff.replace("T", " ").replace(/\.000Z$/, " UTC")}</button></li>)}</ul>}
    {datasets.length > 0 && <details><summary className="sm b">Ask about a moment</summary><form className="col" onSubmit={event => void record(event)}>
      <label className="col sm">Dataset<select className="btn" value={datasetId} onChange={event => setDatasetId(event.target.value)}>{datasets.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      {policy ? <PurposeFields policy={policy} /> : policy === null && <p className="sm" role="alert">{explain("dated_view_right_missing")}</p>}
      <label className="col sm">Moment, in UTC<input className="btn" type="datetime-local" step={1} name="cutoff" required /></label>
      <label className="col sm">Entities, separated by commas<input className="btn" name="entities" required /></label>
      <label className="col sm">Days (YYYY-MM-DD), separated by commas<input className="btn" name="periods" required /></label>
      <label className="col sm">Closed days, if any<input className="btn" name="closed" /></label>
      <label className="col sm">Oldest value allowed, in days<input className="btn" type="number" name="age" min={0} max={3660} defaultValue={30} required /></label>
      <label className="col sm">Used as<select className="btn" name="purpose"><option value="input">Input of a calculation</option><option value="target">Result to compare with</option></select></label>
      <button className="btn wrap" disabled={busy || !policy}>Store this view</button></form></details>}
    <div role="alert">{error && <StatePanel title="Not done" tone="error" headingLevel={3}>{explain(error)}</StatePanel>}</div>
    <p role="status" className="sm">{message}</p>
    {view && <div className="col" data-testid="dated-view">
      {view.view.selected.length ? <Table label="Known values" head={["Entity", "Day", "Value", "Revision"]} rows={view.view.selected.map(s => [s.entityId, s.period, `${s.value} ${s.unit}`, s.revisionId])} /> : <p className="sm">Nothing was known at this moment.</p>}
      {view.view.missing.length > 0 && <ul className="sm" aria-label="Missing values">{view.view.missing.map(m => <li key={m.entityId + m.period}>{m.entityId}, {m.period}: {REASON[m.reason] ?? m.reason}</li>)}</ul>}
      {view.view.stale.length > 0 && <p className="sm"><b>Too old:</b> {view.view.stale.map(s => `${s.entityId} (${s.latestPeriod ? `last value ${s.latestPeriod}` : "no value"})`).join(", ")}</p>}
      {view.view.excluded.length > 0 && <details><summary className="sm">{view.view.excluded.length} {view.view.excluded.length === 1 ? "row was" : "rows were"} not used</summary><ul className="xs">{view.view.excluded.map(e => <li key={e.deliveryId} style={{ overflowWrap: "anywhere" }}><code>{e.deliveryId}</code>: {REASON[e.reason] ?? e.reason}</li>)}</ul></details>}
      <ul className="xs" aria-label="Files behind this view">{view.files.map(f => <li key={f.uploadId} style={{ overflowWrap: "anywhere" }}><code>{f.uploadId}</code>: {ROLE[f.role]}</li>)}</ul>
      <p className="xs mu" style={{ overflowWrap: "anywhere" }}>View SHA-256 <code>{view.viewSha256}</code></p>
    </div>}
  </section>;
}
