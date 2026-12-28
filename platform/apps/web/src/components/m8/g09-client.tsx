"use client";
import { useEffect, useId, useState, type ReactNode } from "react";
import { readerHasFocus, useCameWithPage } from "./focus-on-mount";
import styles from "./g09-board.module.css";

/** True while the browser reports it is offline; follows the online and offline events. */
export function useBrowserOffline() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return offline;
}

/**
 * True when this document was loaded by a browser reload (the Navigation Timing entry), so tab-memory drafts and
 * read marks from before were really cleared. False on the server, on a first visit and on a typed or linked load.
 */
export function usePageWasReloaded() {
  const [reloaded, setReloaded] = useState(false);
  useEffect(() => {
    const entry = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    setReloaded(entry?.type === "reload");
  }, []);
  return reloaded;
}

/** Shows its children only while the browser reports offline (the real signal, not a demo). */
export function WhenOffline({ children }: { children: ReactNode }) {
  return useBrowserOffline() ? <div role="status">{children}</div> : null;
}

export type ChartSeries = { name: string; values: number[] };

/**
 * A small bar chart with an "Exact values table" toggle carrying the same series. Bars are not focusable; the chart
 * is described by its note, and the table is the recommended reading at narrow widths and high zoom.
 */
export function ExactValuesChart({ title, period, labels, series, format, note, testId }: {
  title: string; period: string; labels: string[]; series: ChartSeries[]; format: (n: number) => string; note: string; testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  return (
    <section className="card col" aria-labelledby={`${id}-t`} data-testid={testId}>
      <h3 className="b sm" id={`${id}-t`}>{title} <span className="mu xs">· {period}</span></h3>
      <div className={styles.chart} role="img" aria-labelledby={`${id}-t`} aria-describedby={`${id}-n`}>
        {labels.map((label, i) => (
          <div className={styles.bar} key={label} aria-hidden="true">
            {series.map((s, k) => (
              <div key={s.name} className="col" style={{ alignItems: "center", gap: 2, width: "100%" }}>
                <span className={styles.barValue}>{format(s.values[i])}</span>
                <span className={`${styles.barFill}${k > 0 ? ` ${styles.muted}` : ""}`} style={{ height: `${Math.round((s.values[i] / max) * 120)}px` }} />
              </div>
            ))}
            <span className={styles.barLabel}>{label}</span>
          </div>
        ))}
      </div>
      {series.length > 1 && <p className="xs mu">Bars, left to right in each group: {series.map((s) => s.name).join(", then ")}.</p>}
      <p className="xs mu" id={`${id}-n`}>{note}</p>
      <button type="button" className="btn s" aria-expanded={open} aria-controls={`${id}-x`} onClick={() => setOpen((v) => !v)} style={{ alignSelf: "flex-start", minHeight: 44 }}>
        Exact values table
      </button>
      <div id={`${id}-x`} hidden={!open}>
        <div className="tw" role="region" tabIndex={0} aria-labelledby={`${id}-c`}>
          <table className="tbl fit">
            <caption id={`${id}-c`} className={styles.caption}>{title} · exact values</caption>
            <thead><tr><th scope="col">Stage</th>{series.map((s) => <th scope="col" key={s.name}>{s.name}</th>)}</tr></thead>
            <tbody>
              {labels.map((label, i) => (
                <tr key={label}><th scope="row">{label}</th>{series.map((s) => <td key={s.name} className="mono">{format(s.values[i])}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/**
 * Moves focus to the page heading when the page opens without a fragment, so keyboard users start at the h1. On a page
 * that was just loaded, a reader who is on a control already stays there.
 */
export function FocusHeadingOnMount({ id }: { id: string }) {
  const cameWithPage = useCameWithPage();
  useEffect(() => {
    if (window.location.hash || (cameWithPage && readerHasFocus())) return;
    document.getElementById(id)?.focus({ preventScroll: true });
  }, [id, cameWithPage]);
  return null;
}
