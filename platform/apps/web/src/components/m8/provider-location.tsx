"use client";
// G03-S03 "Where does the data stay?" (#100). The location choices and the provider's connection list sit above
// the synthetic recovery fixture (#1119). No connector is contacted: CN-12 is a demo record with its recorded
// check time, "Check CN-12 again" starts a demo check that reads nothing, and "Show the result" re-shows the
// recorded result. The browser's own offline signal is real and always wins.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  PROVIDER_COLUMNS, PROVIDER_STATES, locationCards, providerConnectionRows,
  type CredentialState, type ProviderView,
} from "@/lib/m8/connector-recovery";
import { minuteLabel } from "@/lib/m8/provider-sharing";
import { ConnectorRecoveryFixture } from "./connector-recovery-fixture";
import tableStyles from "./dataset-versions.module.css";
import styles from "./provider-location.module.css";

export function ProviderLocation({ initial }: { initial: ProviderView }) {
  const [view, setView] = useState<ProviderView>(initial);
  const [online, setOnline] = useState(true);
  const [note, setNote] = useState("");
  const [credential, setCredential] = useState<{ key: string; state: CredentialState } | null>(null);
  const [request, setRequest] = useState<{ key: string; seq: number } | null>(null);
  // The recovery outcomes hide the location choices, so an outcome is not read under a choice of location.
  const [recovering, setRecovering] = useState(false);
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

  const key: ProviderView = online ? view : "nocheck";
  useEffect(() => {
    if (moveFocus.current) heading.current?.focus();
    moveFocus.current = false;
  }, [key, note, recovering]);

  const onCredentialChange = useCallback((k: string, state: CredentialState) => setCredential({ key: k, state }), []);

  function change(next: ProviderView | "retry") {
    moveFocus.current = true;
    if (next === "retry") {
      const nowOnline = navigator.onLine;
      setOnline(nowOnline);
      if (!nowOnline) return setNote(`Tried again at ${minuteLabel(new Date().toISOString())}: still offline, so nothing was checked.`);
      setNote("");
      return setView("checking");
    }
    setNote(next === "healthy" && view === "checking" ? "This is the recorded result of the last check; no connector was contacted." : "");
    setView(next);
  }

  const state = PROVIDER_STATES[key];
  const cards = locationCards(key);
  const rows = providerConnectionRows(key, credential);
  const showCards = !recovering;

  return (
    <>
      <p className="sm mu">
        <span className={`chip ${online ? "sim" : "wa"}`}>{online ? "Demo connection · no connector is contacted" : "Browser offline"}</span>{" "}
        <span className={styles.wrap}>{state.context}</span>
      </p>
      <ol className="steps" style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label="Registration steps">
        <li className="stp on" aria-current="step"><b>1</b>Location</li>
        <li className="stp"><b>2</b>Schema</li>
        <li className="stp"><b>3</b>Rights</li>
        <li className="stp"><b>4</b>Approval</li>
      </ol>

      {showCards && (
        <section className={`st${state.tone === "warning" ? " warn" : ""}`} aria-labelledby="h-provider-location-state">
          <div role="status" className="col">
            <h2 id="h-provider-location-state" ref={heading} tabIndex={-1} className="sm b">{state.title}</h2>
            <p className="sm">{state.text}</p>
            {note && <p className="sm">{note}</p>}
          </div>
          <p className="sm mu">{state.task}</p>
          {"href" in state.cta ? (
            <Link className={`btn p ${styles.action}`} href={state.cta.href}>{state.cta.label}</Link>
          ) : (
            <button className={`btn p ${styles.action}`} type="button" onClick={() => change((state.cta as { next: ProviderView | "retry" }).next)}>
              {state.cta.label}
            </button>
          )}
        </section>
      )}

      {showCards && (
        <section className="col" aria-labelledby="h-location-cards">
          <h2 id="h-location-cards" className="b">Where the records stay</h2>
          <div className={`g3 ${styles.cards}`}>
            {cards.map((card) => (
              <section key={card.title} className="card col" aria-labelledby={`h-card-${card.title.replace(/\W+/g, "-")}`}>
                <div className="row">
                  <h3 id={`h-card-${card.title.replace(/\W+/g, "-")}`} className="sm b">{card.title}</h3>
                  <span className={`chip ${card.tone === "ok" ? "ok" : card.tone === "info" ? "sim" : card.tone === "wait" ? "inf" : ""}`}>{card.tag}</span>
                </div>
                <dl className={`kvs xs ${styles.list}`}>
                  {card.rows.map(([label, value]) => (
                    <div key={label} className={styles.pair}><dt>{label}</dt><dd>{value}</dd></div>
                  ))}
                </dl>
                {card.action ? (
                  <Link className={`btn ${styles.action}`} href={card.action.href}>{card.action.label}</Link>
                ) : (
                  <p className="xs mu">{card.off}</p>
                )}
                {card.note ? <p className="xs mu">{card.note}</p> : null}
              </section>
            ))}
          </div>
        </section>
      )}

      <section className="col">
        <h2 id="h-provider-connections" className="b">Connections for this provider</h2>
        {rows.length === 0 ? (
          <p className="sm">No connection is set up for this provider, so there is nothing to check.</p>
        ) : (
          <div className="tw" role="region" tabIndex={0} aria-label="Connections for this provider">
            <table className={`tbl sm ${tableStyles.stack} ${styles.table}`}>
              <thead>
                <tr>{PROVIDER_COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Action</th></tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.connection}</th>
                    <td data-label="Serves">{row.serves}</td>
                    <td data-label="Reachable">{row.reachable}</td>
                    <td data-label="Credential">{row.credential}</td>
                    <td data-label="Last check">{row.lastCheck}</td>
                    <td data-label="What it blocks">{row.blocks}</td>
                    <td data-label="Action">
                      {row.action?.kind === "check" && (
                        <button className={`btn s ${styles.action}`} type="button" onClick={() => { setRecovering(false); change("checking"); }}>
                          {row.action.label}
                        </button>
                      )}
                      {row.action?.kind === "recover" && (
                        <button className={`btn s ${styles.action}`} type="button" onClick={() => {
                          const target = (row.action as { target: string }).target;
                          setRecovering(true);
                          setRequest((r) => ({ key: target, seq: (r?.seq ?? 0) + 1 }));
                        }}>
                          {row.action.label}
                        </button>
                      )}
                      {!row.action && (key === "checking" ? "None until the check answers" : "None while offline")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {recovering && (
          <button className={`btn ${styles.action}`} type="button" onClick={() => { moveFocus.current = true; setRecovering(false); }}>
            Show the location choices again
          </button>
        )}
      </section>

      <ConnectorRecoveryFixture request={request} onCredentialChange={onCredentialChange} />
    </>
  );
}
