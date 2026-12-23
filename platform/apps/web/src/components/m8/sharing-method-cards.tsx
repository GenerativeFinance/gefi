"use client";
// G03-S07 "Choose how this dataset may be shared" (#100, #85). No grant service or capability read is connected,
// so eligibility comes from the recorded terms of the demo Billing export and availability from the services this
// build has (none). The example states are chosen on the page or with ?state=; the browser's own offline signal is
// real and always wins. Choosing a method opens the next draft step; it grants nothing.
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  NO_TERMS_DATASET, S07_STATES, S07_STATE_KEYS, SHARING_CONTEXT, SHARING_LINKS, methodCards, minuteLabel, offlineState, type S07StateKey,
} from "@/lib/m8/provider-sharing";
import styles from "./sharing-methods.module.css";

// The card button used last, so a history Back can return focus to it (as the provider profile does).
let lastChosen: string | null = null;
let lastHistoryNavigation = 0;
if (typeof window !== "undefined") window.addEventListener("popstate", () => { lastHistoryNavigation = Date.now(); });

const DATASET_FOR: Partial<Record<S07StateKey, string>> = { norights: NO_TERMS_DATASET.datasetRef, draftonly: "LOCAL-DATA" };
const TAG_CLASS = { ok: "chip ok", bad: "chip bad", off: "chip ol" } as const;

export function SharingMethodCards({ state: requested }: { state: S07StateKey }) {
  const [online, setOnline] = useState(true);
  const [shown, setShown] = useState<S07StateKey>(requested);
  const [note, setNote] = useState("");

  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => { setOnline(false); setNote(""); };
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  // Back from the next step returns focus to the card button that opened it: by #choose-<method>, or by history.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    const target = hash.startsWith("choose-") ? hash : lastChosen && Date.now() - lastHistoryNavigation < 2000 ? lastChosen : null;
    if (target) document.getElementById(target)?.focus();
  }, []);

  // Offline is an overlay on the version on screen: a no-terms version or a draft keeps its own context and reasons.
  const key: S07StateKey = online ? shown : "offline";
  const state = online ? S07_STATES[shown] : offlineState(shown);
  const cards = methodCards(state.ctx);
  const browserOffline = !online;

  function select(next: S07StateKey) {
    // While the browser is offline the example states are disabled, so the URL keeps matching what is shown.
    if (!navigator.onLine) return;
    setNote("");
    setShown(next);
    const url = new URL(window.location.href);
    url.hash = "";
    url.searchParams.set("dataset", DATASET_FOR[next] ?? SHARING_CONTEXT.datasetRef);
    if (next === "eligible" || DATASET_FOR[next]) url.searchParams.delete("state");
    else url.searchParams.set("state", next);
    window.history.replaceState(window.history.state, "", url);
  }
  function retry() {
    const nowOnline = navigator.onLine;
    setOnline(nowOnline);
    if (!nowOnline) return setNote(`Checked again at ${minuteLabel(new Date().toISOString())}: still offline.`);
    setNote("");
    if (shown === "offline") select("eligible");
  }

  return (
    <>
      <p className="sm mu">
        <span className={`chip ${browserOffline ? "wa" : "sim"}`}>{browserOffline ? "Browser offline" : state.chip}</span>{" "}
        <span className={`mono ${styles.wrap}`}>{state.context}</span>
      </p>

      <nav aria-label="Example states" className="col">
        <p className="xs mu">Example states (demo fixture)</p>
        {browserOffline && <p className="sm mu" id="sharing-states-offline">You are offline: example states return when you are back online.</p>}
        <div className={styles.states}>
          {S07_STATE_KEYS.map((k) => (
            <button key={k} type="button" className="btn s" aria-pressed={k === key} disabled={browserOffline}
              aria-describedby={browserOffline ? "sharing-states-offline" : undefined} onClick={() => select(k)}>
              {S07_STATES[k].label}
            </button>
          ))}
        </div>
      </nav>

      <section className="card col" aria-labelledby="h-sharing-state">
        <div role="status" className="col">
          <h2 id="h-sharing-state" className="b">{state.title}</h2>
          <p className="sm">{state.text}</p>
          {note && <p className="sm">{note}</p>}
        </div>
        <p className="sm mu">{state.task}</p>
        <div className="row">
          {"retry" in state.cta
            ? <button className={`btn p ${styles.action}`} type="button" onClick={retry}>{state.cta.label}</button>
            : <Link prefetch={false} className={`btn p ${styles.action}`} href={state.cta.href}>{state.cta.label}</Link>}
        </div>
        <p className="xs mu">
          No grant service, aggregate service or capability read is connected to this page. Eligibility is worked out
          from the recorded terms of a fictional demo dataset; choosing a method starts a draft and grants nothing.
        </p>
      </section>

      <section className="col" aria-labelledby="h-sharing-summary">
        <h2 id="h-sharing-summary" className="sm b">Summary</h2>
        <div className={styles.tiles}>
          {state.tiles.map(([label, value]) => (
            <div className="kpi" key={label}>
              <div className="kl">{label}</div>
              <div className="kv">{value}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="col" aria-labelledby="h-sharing-methods">
        <h2 id="h-sharing-methods" className="sm b">Sharing methods for this version</h2>
        <ol className={styles.cards}>
          {cards.map((card) => (
            <li key={card.key}>
              <article className={`card ${styles.card}`} aria-labelledby={`h-method-${card.key}`}>
                <div className="ch">
                  <h3 id={`h-method-${card.key}`}>{card.title}</h3>
                  <span className={TAG_CLASS[card.tone]}>{card.tag}</span>
                </div>
                <dl className="kvs sm">
                  {card.facts.map(([label, value]) => (
                    <div key={label} style={{ display: "contents" }}>
                      <dt>{label}</dt>
                      <dd className={styles.wrap}>{value}</dd>
                    </div>
                  ))}
                </dl>
                {card.reason && <p className="sm">{card.reason}</p>}
                {card.choose && (
                  <Link prefetch={false} id={card.choose.id} className={`btn p ${styles.action}`} href={card.choose.href}
                    onClick={() => { lastChosen = card.choose!.id; }}>
                    {card.choose.label}
                  </Link>
                )}
              </article>
            </li>
          ))}
        </ol>
      </section>

      <nav className="acts" aria-label="Sharing page actions">
        <Link prefetch={false} className="btn" href={SHARING_LINKS.methods}>Compare what each method needs</Link>
        <Link prefetch={false} className="btn" href={SHARING_LINKS.provider}>Keep unshared and return to your profile</Link>
      </nav>
    </>
  );
}
