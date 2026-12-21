"use client";
// G03-S01 "Your provider profile" (#100). No enrolment read, provider dataset read, grant contract or usage
// ledger is connected, so the profile is a labelled demo fixture chosen by ?state=<key>. The browser's own
// offline signal is real and always wins. Local drafts are the LOCAL-DATA drafts held in this tab.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "./workspace-provider";
import {
  PROVIDER_COLUMNS, PROVIDER_LINKS, PROVIDER_PAGE_ACTIONS, PROVIDER_STATES, providerOverview, providerRows, providerTiles,
  type ProviderStateKey,
} from "@/lib/m8/provider-profile";
import { minuteLabel } from "@/lib/m8/provider-sharing";
import tableStyles from "./dataset-versions.module.css";
import styles from "./provider-profile.module.css";

// The row action used last in this document, so Back can return focus to it (as dataset-version-overview keeps
// the version it last showed). Only a history navigation restores it. Links here are not prefetched: several
// lead to pages of the sharing and usage journey, and a prefetch is a request the reader did not ask for.
let lastRowAction: string | null = null;
let lastHistoryNavigation = 0;
if (typeof window !== "undefined") window.addEventListener("popstate", () => { lastHistoryNavigation = Date.now(); });

export function ProviderProfile({ state: requested }: { state: ProviderStateKey }) {
  const { datasets } = useWorkspace();
  const [online, setOnline] = useState(true);
  // After "Retry" while still offline, or "Try again" with no service, say so instead of changing state.
  const [shown, setShown] = useState<ProviderStateKey>(requested);
  const [note, setNote] = useState("");
  // Counts presses of the state action, so a repeat press with an identical note still re-renders, moves focus
  // and is announced again (the note is remounted under a new key).
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);

  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => { setOnline(false); setNote(""); };
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  useEffect(() => {
    if (!lastRowAction || Date.now() - lastHistoryNavigation > 2000) return;
    document.getElementById(lastRowAction)?.focus();
  }, []);
  const key: ProviderStateKey = online ? shown : "offline";
  useEffect(() => {
    if (moveFocus.current) heading.current?.focus();
    moveFocus.current = false;
  }, [key, note, attempt]);

  function retry() {
    const nowOnline = navigator.onLine;
    setOnline(nowOnline);
    moveFocus.current = true;
    setAttempt((n) => n + 1);
    const at = minuteLabel(new Date().toISOString());
    if (!nowOnline) return setNote(`Checked again at ${at}: still offline.`);
    if (key === "unavailable") return setNote(`Tried again at ${at}. The profile still could not be read: no enrolment service answers this page.`);
    // Back online, or a previewed offline state: show the profile the address asked for.
    setNote("");
    setShown(requested === "offline" ? "enrolled" : requested);
  }

  const state = PROVIDER_STATES[key];
  const tiles = providerTiles(key, datasets.length);
  const rows = providerRows(key, datasets);
  const overview = providerOverview(key);
  const browserOffline = !online;
  const chip = browserOffline ? "Browser offline" : "Demo fixture · no enrolment service";
  const Summary = state.announce === "alert" ? "alert" : "status";

  return (
    <>
      <p className="sm mu">
        <span className={`chip ${browserOffline ? "wa" : "sim"}`}>{chip}</span>{" "}
        <span className={styles.wrap}>{state.context}</span>
      </p>
      <section className="card col" aria-labelledby="h-provider-state">
        <div role={Summary} className="col">
          <h2 id="h-provider-state" ref={heading} tabIndex={-1} className="b">{state.title}</h2>
          <p className="sm">{state.text}</p>
          {note && <p className="sm" key={attempt}>{note}</p>}
        </div>
        <p className="sm mu">{state.task}</p>
        <div className="row">
          {"retry" in state.cta
            ? <button className={`btn p ${styles.action}`} type="button" onClick={retry}>{state.cta.label}</button>
            : <Link prefetch={false} className={`btn p ${styles.action}`} href={state.cta.href}>{state.cta.label}</Link>}
        </div>
        <p className="xs mu">
          No enrolment read and no provider dataset read is connected to this page. The provider, its registered
          datasets, grants and usage shown here are fictional demo records; nothing here is verified. Local drafts
          are the ones kept in this browser tab.
        </p>
      </section>

      <section className="col" aria-labelledby="h-provider-summary">
        <h2 id="h-provider-summary" className="sm b">Summary</h2>
        <div className={styles.tiles}>
          {tiles.map(([label, value]) => (
            <div className="kpi" key={label}>
              <div className="kl">{label}</div>
              <div className="kv">{value}</div>
            </div>
          ))}
        </div>
      </section>

      {rows && (
        <section className="col" aria-labelledby="h-provider-datasets">
          <h2 id="h-provider-datasets" className="sm b">Your datasets</h2>
          <div className="tw" role="region" tabIndex={0} aria-label="Datasets you provide">
            {key === "empty" && (
              <p className="sm" style={{ padding: "10px 12px" }}>
                No registered datasets. Local drafts in this tab are listed below and are not counted.
              </p>
            )}
            {rows.length === 0 ? (
              <p className="sm mu" style={{ padding: "10px 12px" }}>
                {key === "empty" ? "No local draft in this tab either." : "No local draft in this tab."}
              </p>
            ) : (
              <table className={`tbl sm ${tableStyles.stack}`}>
                <thead>
                  <tr>{PROVIDER_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Action</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const id = `provider-row-${row.key}`;
                    return (
                      <tr key={row.key}>
                        {row.cells.map((cell, i) => (
                          <td key={PROVIDER_COLUMNS[i]} data-label={PROVIDER_COLUMNS[i]} className={styles.wrap}>
                            {i === 0 ? <b>{cell}</b> : cell}
                          </td>
                        ))}
                        <td data-label="Action">
                          <Link prefetch={false} id={id} className={`btn s ${styles.action}`} href={row.action.href}
                            aria-label={`${row.action.label} for ${row.name}`}
                            onClick={() => { lastRowAction = id; }}>
                            {row.action.label}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {overview && (
        <section className="card col" aria-labelledby="h-provider-overview">
          <div className="ch">
            <h2 id="h-provider-overview" className="sm b">Overview for this provider</h2>
            <span className="chip sim">Demo data</span>
          </div>
          <dl className="kvs sm">
            {overview.map(([label, value]) => (
              <div key={label} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd className={styles.wrap}>{value}</dd>
              </div>
            ))}
          </dl>
          {state.overview === "full" && (
            <p><Link prefetch={false} className="btn s" href={PROVIDER_LINKS.usage}>Open usage for this period</Link></p>
          )}
        </section>
      )}

      <nav className="acts" aria-label="Provider page actions">
        {PROVIDER_PAGE_ACTIONS.map((a) => <Link prefetch={false} key={a.label} className="btn" href={a.href}>{a.label}</Link>)}
      </nav>
    </>
  );
}
