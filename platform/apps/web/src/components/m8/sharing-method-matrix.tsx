"use client";
// G03-S08 "What each sharing method needs" (#101, #100, #85). No capability read is connected: the service column
// reflects the services this build has (none), and "Capability unknown" is an example state. Retry contacts no
// service. Nothing on this page can switch a method on.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ESTABLISH_COLUMNS, REQUIREMENT_COLUMNS, S08_STATES, S08_STATE_KEYS, SHARING_LINKS, establishRows, requirementRows,
  type S08StateKey,
} from "@/lib/m8/provider-sharing";
import tableStyles from "./dataset-versions.module.css";
import styles from "./sharing-methods.module.css";

export function SharingMethodMatrix({ state: requested }: { state: S08StateKey }) {
  const [key, setKey] = useState<S08StateKey>(requested);
  const [note, setNote] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (moveFocus.current) heading.current?.focus();
    moveFocus.current = false;
  }, [key]);

  const state = S08_STATES[key];
  const rows = requirementRows(state.capability);

  function select(next: S08StateKey, focus: boolean) {
    setNote("");
    moveFocus.current = focus;
    setKey(next);
    const url = new URL(window.location.href);
    if (next === "matrix") url.searchParams.delete("state");
    else url.searchParams.set("state", next);
    window.history.replaceState(window.history.state, "", url);
  }
  function retry() {
    select("matrix", true);
    setNote("Shown again from the service list recorded with this page; no capability service was contacted.");
  }

  return (
    <>
      <p className="sm mu">
        <span className="chip sim">{state.chip}</span>{" "}
        <span className={`mono ${styles.wrap}`}>{state.context}</span>
      </p>

      <nav aria-label="Example states" className="col">
        <p className="xs mu">Example states (demo fixture)</p>
        <div className={styles.states}>
          {S08_STATE_KEYS.map((k) => (
            <button key={k} type="button" className="btn s" aria-pressed={k === key} onClick={() => select(k, false)}>
              {S08_STATES[k].label}
            </button>
          ))}
        </div>
      </nav>

      <section className="card col" aria-labelledby="h-methods-state">
        <div role="status" className="col">
          <h2 id="h-methods-state" ref={heading} tabIndex={-1} className="b">{state.title}</h2>
          <p className="sm">{state.text}</p>
          {note && <p className="sm">{note}</p>}
        </div>
        <p className="sm mu">{state.task}</p>
        <div className="row">
          {"retry" in state.cta
            ? <button className={`btn p ${styles.action}`} type="button" onClick={retry}>{state.cta.label}</button>
            : <Link prefetch={false} className={`btn p ${styles.action}`} href={state.cta.href}>{state.cta.label}</Link>}
        </div>
        {key === "proof" && (
          <p className="sm">
            A separate recorded proof profile is kept with the evidence pages{" "}
            <span className="chip ol">Recorded fixture</span>{" "}
            <Link prefetch={false} href={SHARING_LINKS.proofProfile}>Open the recorded proof profile</Link>. It is not connected
            to this dataset and is not a step of any sharing method.
          </p>
        )}
        <p className="xs mu">
          No capability read, grant service, aggregate service or query service is connected to this page. The service
          column shows the services this build has, as of the date in the context line.
        </p>
      </section>

      <section className="col" aria-labelledby="h-method-requirements">
        <h2 id="h-method-requirements" className="sm b">Method requirements</h2>
        <div className="tw" role="region" tabIndex={0} aria-label="Method requirements">
          <table className={`tbl sm ${tableStyles.stack} ${styles.matrix}`}>
            <thead>
              <tr>{REQUIREMENT_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Action</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className={styles.wrap}>{row.cells[0]}</th>
                  {row.cells.slice(1).map((cell, i) => (
                    <td key={REQUIREMENT_COLUMNS[i + 1]} data-label={REQUIREMENT_COLUMNS[i + 1]} className={styles.wrap}>{cell}</td>
                  ))}
                  <td data-label="Action">
                    {"href" in row.action
                      ? <Link prefetch={false} className={`btn s ${styles.action}`} href={row.action.href}>{row.action.label}</Link>
                      : <button type="button" className={`btn s ${styles.action}`} onClick={() => select((row.action as { state: S08StateKey }).state, true)}>{row.action.label}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="col" aria-labelledby="h-method-establishes">
        <h2 id="h-method-establishes" className="sm b">What a method establishes, and what it does not</h2>
        <div className="tw" role="region" tabIndex={0} aria-label="What a method establishes, and what it does not">
          <table className={`tbl sm ${tableStyles.stack} ${styles.matrix}`}>
            <thead>
              <tr>{ESTABLISH_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
            </thead>
            <tbody>
              {establishRows().map(([method, yes, no]) => (
                <tr key={method}>
                  <th scope="row" className={styles.wrap}>{method}</th>
                  <td data-label={ESTABLISH_COLUMNS[1]} className={styles.wrap}>{yes}</td>
                  <td data-label={ESTABLISH_COLUMNS[2]} className={styles.wrap}>{no}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <nav className="acts" aria-label="Method requirements actions">
        <Link prefetch={false} className="btn" href={SHARING_LINKS.cards}>Back to the method cards</Link>
      </nav>
    </>
  );
}
