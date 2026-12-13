"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import data from "@/lib/m8/momentum-exclusions.json";
import { explainMomentumAbsence, momentumRankingLabels, type MomentumAbsenceRecord, type MomentumRanking } from "@/lib/m8/momentum-exclusions";
import styles from "./momentum-exclusions.module.css";

const records = data.records as MomentumAbsenceRecord[];
const report = data.sources.find(source => source.id === "guarded")!;
const failed = data.sources.find(source => source.id === "failed")!;
const kernel = data.sources.find(source => source.id === "kernel")!;
type View = ReturnType<typeof explainMomentumAbsence>;
const statusLabels = { included: "Present in this ranking", recorded_exclusion: "Recorded exclusion", reason_unavailable: "Reason unavailable in this screen", unavailable: "Evidence unavailable" };

export function MomentumExclusions() {
  const [recordId, setRecordId] = useState("attempt-2:p5");
  const [instrument, setInstrument] = useState("DELIST");
  const [ranking, setRanking] = useState<MomentumRanking>("combined");
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null), input = useRef<HTMLInputElement>(null);
  const record = records.find(row => row.id === recordId)!;
  useEffect(() => { if (view) heading.current?.focus(); }, [view]);
  function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!instrument.trim()) { setView(null); setError("Enter an exact instrument ID to inspect this retained result."); input.current?.focus(); return; }
    setError(null);
    setView(explainMomentumAbsence(records, recordId, instrument, ranking));
  }
  return <section id="momentum-exclusions" className={`card col ${styles.reader}`} aria-labelledby="momentum-exclusions-heading" data-testid="momentum-exclusions">
    <h2 id="momentum-exclusions-heading">Why is an instrument missing from a ranked result?</h2>
    <p>Inspect membership and recorded reasons in #796&apos;s retained synthetic screens. Price-only, surprise-only and combined lists have different coverage. These records are separate from an authorized project run; no screen, availability guard or price adjustment runs here.</p>
    <form className={styles.form} onSubmit={inspect} noValidate>
      <label htmlFor="momentum-exclusion-origin">Retained result and cutoff</label>
      <select id="momentum-exclusion-origin" value={recordId} onChange={event => { setView(null); setRecordId(event.target.value); }}>
        {records.map(row => <option key={row.id} value={row.id}>{row.originId} · {row.asOfDate} · attempt {row.attempt}</option>)}
      </select>
      <label htmlFor="momentum-exclusion-ranking">Ranking list</label>
      <select id="momentum-exclusion-ranking" value={ranking} onChange={event => { setView(null); setRanking(event.target.value as MomentumRanking); }}>
        {Object.entries(momentumRankingLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <label htmlFor="momentum-exclusion-instrument">Instrument ID · case-sensitive</label>
      <input ref={input} id="momentum-exclusion-instrument" list="momentum-exclusion-ids" required maxLength={64} value={instrument} aria-invalid={!!error} aria-describedby={`momentum-exclusion-input-help${error ? " momentum-exclusion-input-error" : ""}`} onChange={event => { setView(null); setError(null); setInstrument(event.target.value); }} />
      {error && <p id="momentum-exclusion-input-error" role="alert">{error}</p>}
      <datalist id="momentum-exclusion-ids">{record.inputUniverse.map(row => <option key={row.id} value={row.id} />)}</datalist>
      <p id="momentum-exclusion-input-help" className="sm mu">Examples: DELIST, NEW and DELAY. An ID outside the saved universe returns an unknown reason, not an inferred exclusion.</p>
      <button type="submit" className="btn">Inspect recorded absence</button>
    </form>
    {view && <div className={styles.result} aria-live="polite" data-testid="momentum-exclusion-result">
      <h3 ref={heading} tabIndex={-1}>{statusLabels[view.status]}</h3>
      {view.status === "unavailable" ? <p role="alert">{view.reason}</p> : <>
        <p><b>{view.instrumentId} · {momentumRankingLabels[view.ranking]}</b> · {view.record.originId}, as of <time dateTime={view.record.asOfDate}>{view.record.asOfDate}</time>.</p>
        <p>{view.summary}</p>
        <dl className="kvs">
          {Object.entries(view.membership).map(([key, included]) => <div key={key} className={styles.membership}><dt>{momentumRankingLabels[key as MomentumRanking]}</dt><dd>{included ? "Present" : "Absent"}</dd></div>)}
        </dl>
        {view.explanations.map(reason => <section key={reason.pointer} className={styles.reason}>
          <h4>Recorded reason: <code>{reason.reason}</code></h4>
          <p>{reason.text}</p>
          <p className="xs"><a href={report.url}>Inspect this exact exclusion record</a> · <code>{reason.pointer}</code></p>
        </section>)}
        {view.unknownCodes.length > 0 && <p>Unmapped recorded code(s): {view.unknownCodes.map(row => row.reason).join(", ")}. Their meaning is unavailable; no known reason is substituted.</p>}
        {view.configured && <dl className="kvs">
          <dt>Recorded listed-from date</dt><dd>{view.configured.listedFrom}</dd>
          <dt>Recorded price-window start</dt><dd>{view.record.windowStart}</dd>
          <dt>Recorded delisting date</dt><dd>{view.configured.delistDate ?? "No delisting date supplied in this input; not a current listing check"}</dd>
        </dl>}
        {view.components ? <section className={styles.reason}>
          <h4>Component fields in this saved screen</h4>
          <dl className="kvs"><dt>Price momentum</dt><dd>{view.components.priceMomentumRecorded ? "Recorded" : "Unavailable"}</dd>
            <dt>Earnings surprise</dt><dd>{view.components.earningsSurpriseRecorded ? "Recorded" : "Unavailable"}</dd>
            <dt>Price percentile</dt><dd>{view.components.pricePercentileRecorded ? "Recorded" : "Unavailable"}</dd>
            <dt>Surprise percentile</dt><dd>{view.components.surprisePercentileRecorded ? "Recorded" : "Unavailable"}</dd>
            <dt>Combined percentile</dt><dd>{view.components.combinedPercentileRecorded ? "Recorded" : "Unavailable"}</dd></dl>
          <p className="xs"><a href={report.url}>Inspect the exact component fields</a> · <code>{view.components.pointer}</code>. These availability flags do not establish why an input was missing.</p>
        </section> : <p>No component row is retained for this ID in this screen. No return, score or position is filled with zero.</p>}
        <p className="sm">Absence and missing data do not establish a measured loss, a zero return, a recommendation or a finding that the strategy failed. Strategy performance is unassessed by this explanation.</p>
        <details>
          <summary>Exact selected evidence and reason codes</summary>
          <dl className="kvs xs"><dt>Attempt / origin / cutoff</dt><dd>{view.record.attempt} / {view.record.originId} / {view.record.cutoff}</dd>
            <dt>Model version</dt><dd>{view.record.modelVersion}</dd><dt>Native configuration SHA-256</dt><dd><code>{view.record.configurationSha256}</code></dd>
            <dt>Saved screen</dt><dd><a href={report.url}>Read the guarded attempt and selected screen</a> · <code>{view.record.pointer}</code></dd>
            <dt>Report SHA-256</dt><dd><code>{report.sha256}</code></dd>
            <dt>Native codes for this ID</dt><dd>{view.nativeCodes.length ? view.nativeCodes.map(row => row.reason).join(", ") : "None recorded. A missing code is not a passed eligibility check."}</dd>
            <dt>Input-universe entry</dt><dd>{view.configured ? <><a href={report.url}>Read the exact input identity and dates</a> · <code>{view.configured.pointer}</code></> : "No entry for this ID. The cause is not recorded."}</dd></dl>
        </details>
      </>}
    </div>}
    <details>
      <summary>Study scope and related evidence</summary>
      <p className="sm">Guarded attempt 2 passed mechanics on the same synthetic fixtures; <a href={failed.url}>the original failed attempt 1</a> remains failed. This reader does not replay either attempt, authenticate input provenance or establish a new strategy result.</p>
      <p className="sm"><a href={kernel.url}>Read the native exclusion and partial-ranking rules</a>. <a href="https://github.com/GenerativeFinance/gefi/blob/38bf6d67a5a7cfc2fc8fcaef93519ff026927165/platform/evaluation/GFM68-ADJUSTMENT-READER.md">#927&apos;s adjustment and delisting reader</a> remains separate; corporate-action calculations and replay are unchanged.</p>
      <p className="sm">All dates and identities here are authored synthetic references. Current rights, authenticated source availability, authorized execution, durable result admission and independent empirical validation remain unavailable. Full empirical GF-M68 has not run.</p>
    </details>
  </section>;
}
