"use client";

// My workspace (#1256): erasing one saved run. The person reads what goes and what stays, ticks and presses. The run is
// called erased only for the record the service returned. Owner's answer 5 of 25 Dec 2026, which counsel has not reviewed.
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ERASE_FACTS, eraseRun, erasureProblem, versionsText, type RunErasure } from "@/lib/m8/personal-erasure";
import { PERSONAL_ROUTE, isPageRefusal, savedAtText, type Fetcher, type Refusal, type RunVersionView } from "@/lib/m8/personal-workspace";
import css from "./personal.module.css";

const [, KEPT, , NOT_REACHED] = ERASE_FACTS;
/** What this run's page has sent and is waiting for. */
export type Busy = "save" | "erase" | null;

export function EraseRun({ asks, versions, busy, setBusy, onErased, onRefusal }: {
  asks: Fetcher; versions: RunVersionView[]; busy: Busy; setBusy: (busy: Busy) => void; onErased: (record: RunErasure) => void; onRefusal: (refusal: Refusal, said: string) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // True once an answer was lost: that try may have erased the run, so from then on nothing here reads "not erased".
  const [unsure, setUnsure] = useState(false);
  const tick = useRef<HTMLInputElement>(null);
  const runId = versions[0].displayId, covered = versionsText(versions);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy("erase");
    setProblem(null);
    const outcome = await eraseRun(versions, confirmed, undefined, asks);
    setBusy(null);
    if (outcome.kind === "ok") return onErased(outcome.data);
    const words = erasureProblem(outcome, runId, unsure);
    if (isPageRefusal(outcome)) return onRefusal(outcome, words);
    if (outcome.kind === "unconfirmed") setUnsure(true);
    setProblem(words);
    if (!confirmed) tick.current?.focus();
  }

  return (
    <section className={css.panel} aria-labelledby="personal-erase" data-testid="personal-erase">
      <h3 id="personal-erase" className={css.h3}>Erase this run</h3>
      <p>Removes the figures of {runId} {covered} from My workspace. This cannot be undone.</p>
      <details className={css.details}>
        <summary>See what is removed, then erase</summary>
        <form className={css.stack} onSubmit={submit} noValidate>
          <dl className={css.facts}>
            {ERASE_FACTS.map((fact) => (
              <div key={fact.label} style={{ display: "contents" }}><dt>{fact.label}</dt><dd>{fact.text}</dd></div>
            ))}
          </dl>
          <label className={css.check}>
            <input ref={tick} type="checkbox" checked={confirmed} onChange={(event) => { setConfirmed(event.target.checked); setProblem(null); }}
              aria-describedby={problem ? "personal-erase-problem" : undefined} />
            <span>Erase the figures of {runId} {covered}. I know that this cannot be undone.</span>
          </label>
          <div className={css.row}>
            <button type="submit" className={`${css.button} ${css.danger}`} aria-disabled={busy !== null}>{busy === "erase" ? "Erasing\u2026" : `Erase ${runId}`}</button>
          </div>
        </form>
      </details>
      {/* Outside the part that closes, so closing it while the service works hides no answer. */}
      {problem && <p id="personal-erase-problem" className={`${css.message} ${css.bad}`} role="alert" data-testid="personal-erase-problem"><b>{unsure ? "Not confirmed." : "Not erased."}</b> {problem}</p>}
    </section>
  );
}

/** Shown in place of the run, from the record the service returned. Nothing here is a figure. */
export function ErasedRun({ record }: { record: RunErasure }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className={`${css.panel} ${css.ok}`} aria-labelledby="personal-erased" data-testid="personal-erased">
      <h2 id="personal-erased" ref={heading} tabIndex={-1} className={css.h2}>{record.displayId} was erased</h2>
      <p>The service removed the six inputs and the result of every version. This cannot be undone.</p>
      <ul>
        {record.versions.map((row) => <li key={row.recordId}>v{row.version}: erased {savedAtText(row.erasedAt)} (the service&rsquo;s time)</li>)}
      </ul>
      <p>{NOT_REACHED.label}: {NOT_REACHED.text}</p>
      <div className={css.row}><Link className={`${css.button} ${css.primary}`} href={PERSONAL_ROUTE}>All saved runs</Link></div>
      <details className={css.details}>
        <summary>What My workspace keeps</summary>
        <div className={css.stack}>
          <p>{KEPT.text}</p>
          <dl className={css.facts}>
            {record.versions.map((row) => (
              <div key={row.recordId} style={{ display: "contents" }}>
                <dt>v{row.version} record</dt><dd className={css.mono}>{row.recordId}</dd>
                <dt>v{row.version} input digest</dt><dd className={css.mono}>{row.inputDigest}</dd>
                <dt>v{row.version} result digest</dt><dd className={css.mono}>{row.resultDigest}</dd>
              </div>
            ))}
          </dl>
        </div>
      </details>
    </section>
  );
}
