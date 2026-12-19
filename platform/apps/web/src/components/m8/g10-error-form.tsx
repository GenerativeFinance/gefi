"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./g10-reference.module.css";
import {
  errorSummaryHeading, parseInputs, resultSentence, runwayFigures, validateInputs, wholeDollars,
  type FieldError, type G10Field, type RunwayFigures,
} from "@/lib/m8/g10-components";

/** Entries that open each named state. “invalid” keeps the typed 110, as the product does. */
const STARTS: Record<string, Record<string, string>> = {
  invalid: { margin: "110" },
  several: { open: "-5,400,000", growth: "60", margin: "110" },
};

/**
 * G10-S07 (#96, #99): ErrorSummary + status announcement. Calculate validates every field; on errors a summary
 * (role="alert", focusable) lists one link per field in form order and receives focus; each field carries its own
 * correction. Typed entries are never cleared. A valid form is calculated in this browser with MDL-0007 and the
 * result sentence is announced politely; nothing is sent or saved.
 */
export function ErrorSummaryForm({ fields, formHint, submit, start }: { fields: G10Field[]; formHint: string; submit: string; start: string }) {
  const sample = Object.fromEntries(fields.map(([key, , , value]) => [key, value]));
  const [values, setValues] = useState<Record<string, string>>({ ...sample, ...(STARTS[start] ?? {}) });
  const [errors, setErrors] = useState<FieldError[]>(() => STARTS[start] ? validateInputs(fields, { ...sample, ...STARTS[start] }) : []);
  const [result, setResult] = useState<RunwayFigures | null>(() => start === "done" ? runwayFigures(parseInputs(sample)) : null);
  const [status, setStatus] = useState(() => start === "done" ? resultSentence(runwayFigures(parseInputs(sample))) : "");
  const [dirty, setDirty] = useState(start === "unsaved");
  const working = start === "working";
  const summary = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { if (attempt && errors.length) summary.current?.focus(); }, [attempt, errors.length]);
  useEffect(() => {
    if (!dirty && !result) return;
    // Leaving with entries or a result that exist only in this tab: the browser's own confirmation.
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, result]);

  const errorFor = (key: string) => errors.find((e) => e.key === key);
  const calculate = () => {
    if (working) return;
    const found = validateInputs(fields, values);
    setErrors(found);
    setAttempt((n) => n + 1);
    if (found.length) { setStatus(""); return; }
    const figures = runwayFigures(parseInputs(values));
    setResult(figures);
    setStatus(resultSentence(figures));
  };
  const reset = () => { setValues(sample); setErrors([]); setResult(null); setStatus(""); setDirty(false); };

  return <form className={styles.form} noValidate aria-labelledby="g10-form-title" onSubmit={(event) => { event.preventDefault(); calculate(); }} data-g10-form>
    <h2 id="g10-form-title" style={{ fontSize: "16px" }}>Inputs · MDL-0007 v1.3</h2>
    <p className="sm mu">{formHint}</p>
    {errors.length > 0 && <div ref={summary} className={styles.summary} role="alert" tabIndex={-1} aria-labelledby="g10-summary-title" data-g10-summary>
      <h3 id="g10-summary-title" className="b">{errorSummaryHeading(errors.length)}</h3>
      <p className="sm">Your other entries are unchanged and nothing was calculated.</p>
      <ul>{errors.map((error) => <li key={error.key}>
        <a href={`#g10-field-${error.key}`} onClick={(event) => { event.preventDefault(); document.getElementById(`g10-field-${error.key}`)?.focus(); }}>{error.label}: {error.message}</a>
      </li>)}</ul>
    </div>}
    {fields.map(([key, label, hint]) => {
      const error = errorFor(key);
      return <div key={key} className={styles.field}>
        <label htmlFor={`g10-field-${key}`} className="sm b">{label}</label>
        <input id={`g10-field-${key}`} name={key} className={`btn ${styles.target}`} inputMode="decimal" autoComplete="off" value={values[key]}
          readOnly={working} aria-invalid={error ? true : undefined} aria-describedby={`g10-hint-${key}${error ? ` g10-error-${key}` : ""}`}
          onChange={(event) => { setValues({ ...values, [key]: event.target.value }); setDirty(true); }} />
        <span id={`g10-hint-${key}`} className="xs mu">{hint}</span>
        {error && <span id={`g10-error-${key}`} className={styles.fieldError} data-g10-field-error={key}>{error.message}</span>}
      </div>;
    })}
    <div className={`row ${styles.actions}`} style={{ gap: "8px", flexWrap: "wrap" }}>
      <button type="submit" className={`btn p ${styles.target}`} aria-disabled={working || undefined}>{working ? "Calculating…" : submit}</button>
      <button type="button" className={`btn ${styles.target}`} onClick={reset}>Reset to the sample values</button>
    </div>
    {working && <p className="sm mu">Example state: editing is paused while the calculation runs. In this build the calculation runs in this browser and finishes at once, so this state is only shown here.</p>}
    <p className="sm" role="status" aria-live="polite" data-g10-form-status>{status}</p>
    {result && <dl className={styles.tiles} aria-label="Calculated in this tab · not saved" data-g10-form-result>
      <div className={styles.tile}><dt>Runway</dt><dd>{result.runwayText}</dd></div>
      <div className={styles.tile}><dt>First month below zero</dt><dd>{result.firstBelowZero ? `${result.firstBelowZero.label} (${wholeDollars(result.firstBelowZero.cash)})` : "None through Dec 2028"}</dd></div>
      <div className={styles.tile}><dt>Closing cash, Dec 2028</dt><dd>{wholeDollars(result.closing, { plus: true })} USD</dd></div>
      <div className={styles.tile}><dt>Saved</dt><dd>No · held in this tab only</dd></div>
    </dl>}
  </form>;
}
