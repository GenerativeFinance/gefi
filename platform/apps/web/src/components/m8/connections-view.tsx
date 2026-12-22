"use client";
// G01-S12 "Connections" (#100). No connections read is connected, so the list is the reference example's demo
// records and every other answer is a labelled demo state chosen with ?state=. The browser's offline signal is
// real and always wins. State actions inside the page are one button in a fixed place, so focus stays on it
// while the outcome is announced; the address follows the state for Back and sharing.
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CONNECTIONS_STATES, CONNECTION_COLUMNS, arrivalAnnouncement, connectionCells, connectionRows, connectionSummary,
  connectionTiles, connectionsHref, CONNECTIONS, type ConnectionsStateKey,
} from "@/lib/m8/connections";
import { minuteLabel } from "@/lib/m8/provider-sharing";
import styles from "./connections-view.module.css";

export function ConnectionsView({ initial, datasets }: { initial: ConnectionsStateKey; datasets: ReactNode }) {
  const [shown, setShown] = useState<ConnectionsStateKey>(initial);
  const [online, setOnline] = useState(true);
  const [note, setNote] = useState("");
  const alertHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => { setOnline(false); setNote(""); };
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);

  const key: ConnectionsStateKey = online ? shown : "offline";
  const state = CONNECTIONS_STATES[key];
  // "The connection list is unavailable" is an alert and receives focus on arrival.
  useEffect(() => { if (key === "unavailable") alertHeading.current?.focus(); }, [key]);

  function go(next: ConnectionsStateKey) {
    if (key === "offline" && !navigator.onLine) {
      setOnline(false);
      setNote(`Checked again at ${minuteLabel(new Date().toISOString())}: still offline. Nothing was read.`);
      return;
    }
    setOnline(true);
    setShown(next);
    setNote(next === "list" ? arrivalAnnouncement(connectionSummary(CONNECTIONS)!) + "." : CONNECTIONS_STATES[next].title);
    window.history.replaceState(window.history.state, "", connectionsHref(next));
  }

  const tiles = connectionTiles(key);
  const rows = connectionRows(key);
  const Announce = state.announce;
  const browserOffline = !online;

  return (
    <>
      <p className="sm mu">
        <span className={`chip ${browserOffline ? "wa" : "sim"}`}>{browserOffline ? "Browser offline" : "Demo fixture · illustrative"}</span>{" "}
        <span className={styles.wrap}>{state.context}</span>
      </p>
      <section className={`st${state.tone === "error" ? " err" : state.tone === "warning" ? " warn" : ""}`} aria-labelledby="h-connections-state">
        <div role={Announce} className="col">
          <h2 id="h-connections-state" ref={alertHeading} tabIndex={-1} className="sm b">{state.title}</h2>
          <p className="sm">{state.text}</p>
        </div>
        <p className="sm mu">{state.task}</p>
        <p className="xs mu">
          No connections read is connected to this page. The records are fictional demo records and Retry reads
          nothing. Adding or re-authorising a connection is done by the data custodian; this page has no control for it.
        </p>
      </section>
      {/* Polite outcome of an in-page action (Retry, Demo: show the list). Focus does not move. */}
      <p role="status" className="sm">{note}</p>

      {tiles && (
        <section className="col" aria-labelledby="h-connections-summary">
          <h2 id="h-connections-summary" className="sm b">Summary</h2>
          <div className={styles.tiles}>
            {tiles.map(([label, value]) => (
              <div className="kpi" key={label}>
                <div className="kl">{label}</div>
                <div className="kv">{value}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {rows.length > 0 && (
        <section className="col" aria-labelledby="h-connections-table">
          <h2 id="h-connections-table" className="sm b">Connection records</h2>
          <div className="tw" role="region" tabIndex={0} aria-label="Connections">
            <table className={`tbl sm ${styles.connections}`}>
              <thead>
                <tr>{CONNECTION_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const cells = connectionCells(row);
                  return (
                    <tr key={row.key}>
                      <th scope="row" className="mono">{cells.connection}</th>
                      <td>{cells.where}</td>
                      <td>{cells.dataset}</td>
                      <td><span className={`chip ${row.health === "healthy" ? "ok" : row.health === "expired" ? "wa" : "bad"}`}>{cells.health}</span></td>
                      <td>{cells.lastSuccess}</td>
                      <td>
                        {row.recoveryHref ? (
                          <>Ask the custodian to re-authorise; see the{" "}
                            <Link className={styles.tap} href={row.recoveryHref}>recovery walkthrough</Link></>
                        ) : cells.nextStep}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {datasets}

      <div className="row">
        {"next" in state.cta ? (
          <button className={`btn p ${styles.action}`} type="button" onClick={() => go((state.cta as { next: ConnectionsStateKey }).next)}>
            {state.cta.label}
          </button>
        ) : (
          <Link className={`btn p ${styles.action}`} href={state.cta.href}>{state.cta.label}</Link>
        )}
      </div>
    </>
  );
}
