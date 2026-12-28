"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cashCall } from "@/lib/m8/authorized-cash";
import { datasetResponse, words, type Policy } from "@/lib/m8/dataset-uploads";

/** The dataset's current permission. `undefined` until the owner has answered, `null` when nothing is permitted now. */
export function usePolicy(project: string, datasetId: string) {
  const [read, setRead] = useState<{ datasetId: string; value: Policy | null } | null>(null);
  useEffect(() => {
    let shown = true;
    if (datasetId) void cashCall(`${project}/datasets/${encodeURIComponent(datasetId)}`, datasetResponse).then(result => { if (shown) setRead({ datasetId, value: result.ok && result.data.policy && !result.data.policy.revoked ? result.data.policy : null }); });
    return () => { shown = false; };
  }, [project, datasetId]);
  return read?.datasetId === datasetId ? read.value : undefined;
}
/** The person states the purpose. Only what the provider permits can be chosen. */
export function PurposeFields({ policy }: { policy: Policy }) {
  return <><label className="col sm">What it is for<select className="btn" name="use">{policy.permittedUses.map(u => <option key={u} value={u}>{words(u)}</option>)}</select></label>
    <label className="col sm">What may come out of it<select className="btn" name="output">{policy.permittedOutputs.map(o => <option key={o} value={o}>{words(o)}</option>)}</select></label></>;
}
export function Table({ label, head, rows }: { label: string; head: string[]; rows: ReactNode[][] }) {
  return <div className="tw" style={{ maxWidth: "100%", minWidth: 0 }} tabIndex={0} role="region" aria-label={label}><table className="tbl">
    <thead><tr>{head.map((h, i) => h ? <th key={i} scope="col">{h}</th> : <td key={i} />)}</tr></thead>
    <tbody>{rows.map((cells, i) => <tr key={i}>{cells.map((cell, j) => j ? <td key={j}>{cell}</td> : <th key={j} scope="row">{cell}</th>)}</tr>)}</tbody></table></div>;
}
