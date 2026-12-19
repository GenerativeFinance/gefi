"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { RowsTable } from "./g10-parts";
import styles from "./g10-reference.module.css";
import { countLabel, filterRows, rowAction, screenHref, type G10Cell } from "@/lib/m8/g10-components";

/**
 * G10-S01 / S05 / S06 (#96): a list with a local search and one named main action per row. Typing filters live and
 * a polite status says how many match; Escape clears the field and keeps focus in it. Nothing is sent anywhere.
 * `rows` null means the list itself is not shown (empty or could not load); the search text is still kept.
 */
export function SearchTable({ label, search, unit, cols, rows, allRows, initialQuery = "", workingRow, noMatchTitle }: {
  label: string; search: string; unit: string; cols: string[];
  rows: G10Cell[][] | null; allRows: G10Cell[][]; initialQuery?: string; workingRow?: string; noMatchTitle: string;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const [working, setWorking] = useState<string | null>(workingRow ?? null);
  const shown = rows ? filterRows(rows, query) : [];
  const outside = allRows.length - shown.length;
  const status = !rows ? "" : shown.length ? `${countLabel(shown.length, unit)}${query.trim() ? ` match “${query.trim()}”` : ""}`
    : `${noMatchTitle}. ${countLabel(outside, unit)} exist${outside === 1 ? "s" : ""} outside this search. Nothing was removed.`;
  return <section className="col" style={{ gap: "10px" }} aria-label={label}>
    <div className={styles.search}>
      <label htmlFor={`${id}-q`} className="sm b">{search}</label>
      <input ref={field} id={`${id}-q`} type="search" className={`btn ${styles.target}`} value={query} autoComplete="off"
        aria-describedby={`${id}-status`} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); setQuery(""); field.current?.focus(); } }} />
      <p id={`${id}-status`} className="sm mu" role="status" aria-live="polite" data-g10-search-status>{status}</p>
    </div>
    {rows && shown.length > 0 && <RowsTable label={label} cols={cols} rows={shown} actionCell={(row) => {
      const action = rowAction(row)!;
      const name = String(row[0]);
      const accessible = action.act === "Open" ? `Open ${name}` : action.act!;
      const busy = working === name;
      return <Link className={`btn s wrap ${styles.target}`} href={screenHref(action.to, action.st)} aria-label={busy ? `Working… ${accessible}` : accessible}
        aria-disabled={busy || undefined} data-g10-row-action={name}
        onClick={(event) => { if (busy) { event.preventDefault(); return; } setWorking(name); }}>{busy ? "Working…" : action.act}</Link>;
    }} />}
    {rows && !shown.length && <p className="sm" data-g10-nomatch>{noMatchTitle}. <button type="button" className={`btn s ${styles.target}`} onClick={() => { setQuery(""); field.current?.focus(); }}>Clear the search</button></p>}
  </section>;
}
