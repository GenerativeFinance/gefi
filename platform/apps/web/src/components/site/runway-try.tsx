"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/components/m8/workspace-provider";
import { ASM_0007_V4, periodLabel, type Assumption } from "@/lib/m8/fixtures";
import {
  baselineDraft,
  decimalCommaFix,
  draftText,
  formatAssumptionValue,
  isPercent,
  journeyQuery,
  readingText,
  readRunwayInput,
  reportBundle,
  sourceBoundExplanation,
  summarizeRun,
  type RunSnapshot,
} from "@/lib/m8/model-workspace";
import { RESULT_KINDS } from "@/lib/m8/result-kind";
import { calculateRunwayForm } from "@/lib/site/runway-inputs";
import { handOffRun } from "@/lib/site/runway-handoff";
import {
  changedFrom,
  CURRENT_MODEL_VERSION,
  keepRecord,
  parseKept,
  readKept,
  readStorage,
  recordValues,
  removeKept,
  writeKept,
  type KeptReading,
  type KeptRecord,
} from "@/lib/site/runway-keep";
import {
  BASELINE_CLOSING,
  EDGE_INPUTS,
  THREE_PERCENT_INPUTS,
  changedLine,
  monthsText,
  outcomeSentence,
  rateText,
  recovery,
  runwayReading,
  runwayReadings,
  usdText,
} from "@/lib/site/runway-outcome";
import { ConfirmDialog } from "./confirm-dialog";
import { SiteIcon } from "./icon";
import { useBrowserOffline } from "./use-browser-offline";
import { RunwayCashChart } from "./runway-cash-chart";

/**
 * Public "Change the sample figures" form for the cash-flow & runway model (G02-S03, S04, S05).
 * Reuses the workspace's bounded local calculator (calculateSessionRun): the calculation runs in
 * this tab and nothing is sent. A result survives reload only if the visitor keeps it in this
 * browser; a kept result is recalculated and compared on reload, and an address that names a
 * result that was not kept says so rather than showing another result.
 * Percentage-point text reaches the shared parser unchanged (6 → 0.06 once).
 */
type Field = { id: string; label: string; unit: Assumption["unit"]; hint: string; initial: string };

const FIELDS: Field[] = [
  { id: "A-01", label: "Opening cash (USD)", unit: "USD", hint: "Sample: Dec 31, 2026", initial: "5400000" },
  { id: "A-02", label: "Revenue, first month (USD)", unit: "USD/month", hint: "Sample: Jan 2027", initial: "180000" },
  { id: "A-03", label: "Monthly revenue growth (%)", unit: "%/month", hint: "Sample baseline 6, downside example 2", initial: "2" },
  { id: "A-04", label: "Gross margin (%)", unit: "% of revenue", hint: "Share of revenue kept after direct costs", initial: "72" },
  { id: "A-05", label: "Operating expenses, first month (USD)", unit: "USD/month", hint: "Sample: Jan 2027", initial: "400000" },
  { id: "A-06", label: "Opex growth (% per month)", unit: "%/month", hint: "Sample: 1", initial: "1" },
];

const LOCAL = RESULT_KINDS.browser_local.label;
const ordered = (v: Record<string, string>) => Object.fromEntries(FIELDS.map((f) => [f.id, v[f.id] ?? ""]));
const initialValues = () => ordered(Object.fromEntries(FIELDS.map((f) => [f.id, f.initial])));
const sampleValues = () => ordered(baselineDraft());
const dateText = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "an unknown date" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const firstText = (f: KeptRecord["summary"]["firstNegative"]) => (f ? `${f.label} (${usdText(f.cash)})` : "none");

/** What the address asked for on load (?result=), and what the browser held for it. */
type Requested = { id: string; reading: KeptReading } | null;

export function RunwayTry() {
  const router = useRouter();
  const workspace = useWorkspace();
  const [values, setValues] = useState<Record<string, string>>(initialValues);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [run, setRun] = useState<RunSnapshot | null>(null);
  const [ranWith, setRanWith] = useState<string>("");
  const [status, setStatus] = useState("");
  const [net, setNet] = useState("");
  const [online, setOnline] = useState(true);
  const [kept, setKept] = useState<KeptRecord | null>(null);
  const [blocked, setBlocked] = useState(false);
  // Counts refused keep / remove attempts so each activation re-announces its alert.
  const [blockedTick, setBlockedTick] = useState(0);
  const [removeFailed, setRemoveFailed] = useState(0);
  const [requested, setRequested] = useState<Requested>(null);
  const [restoredFrom, setRestoredFrom] = useState<KeptRecord | null>(null);
  const [dialog, setDialog] = useState<null | "remove" | "carry">(null);
  const seq = useRef(0);
  const form = useRef<HTMLFormElement>(null);
  const offline = useBrowserOffline();
  const returnFocus = useRef<HTMLElement | null>(null);
  const focusQueue = useRef<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const focus = (id: string) => {
    focusQueue.current = id;
    setFocusTick((t) => t + 1);
  };
  useEffect(() => {
    if (focusQueue.current) document.getElementById(focusQueue.current)?.focus();
    focusQueue.current = null;
  }, [focusTick]);

  const signature = JSON.stringify(values);
  const stale = run !== null && ranWith !== signature;
  const keptCurrent = Boolean(run && kept && kept.resultId === run.id);

  // S05: on load, read ?result= and the one kept record. Never substitute another result.
  useEffect(() => {
    const text = readStorage(storage());
    const record = parseKept(text);
    setKept(record);
    const id = new URLSearchParams(window.location.search).get("result");
    if (!id) return;
    const reading = readKept(text, id);
    setRequested({ id, reading });
    if (reading.kind === "restored") {
      const restored = ordered(recordValues(reading.record));
      setValues(restored);
      setRun(reading.run);
      setRanWith(JSON.stringify(restored));
      setRestoredFrom(reading.record);
      setStatus("Restored the result you kept in this browser");
    }
  }, []);

  // S03.offline: the calculation needs no connection; say so once, disable nothing.
  useEffect(() => {
    const down = () => {
      setOnline(false);
      setNet("You are offline. The calculator still works.");
    };
    const up = () => {
      setOnline(true);
      setNet("Back online.");
    };
    if (!navigator.onLine) down();
    window.addEventListener("offline", down);
    window.addEventListener("online", up);
    return () => {
      window.removeEventListener("offline", down);
      window.removeEventListener("online", up);
    };
  }, []);

  // S03.stale: announce "Out of date" once when the form stops matching the result.
  const wasStale = useRef(false);
  useEffect(() => {
    if (stale && !wasStale.current) setStatus("Out of date");
    wasStale.current = stale;
  }, [stale]);

  function runWith(input: Record<string, string>) {
    const result = calculateRunwayForm(input, ++seq.current);
    if (!result.ok) {
      setErrors(result.errors);
      setFormError(result.errors._form ?? null);
      setStatus("");
      const first = FIELDS.find(({ id }) => result.errors[id]);
      focus(first ? `try-${first.id}` : "try-errors");
      return;
    }
    setErrors({});
    setFormError(null);
    setRun(result.run);
    setRanWith(JSON.stringify(input));
    setRequested(null);
    setRestoredFrom(null);
    setBlocked(false);
    setStatus("Calculated in this tab · not saved");
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("result", result.run.id);
      window.history.replaceState(null, "", url.toString());
    } catch {
      // The address is a convenience; the result on screen does not depend on it.
    }
    focus("try-result-h");
  }

  function changeValue(id: string, text: string) {
    setValues((v) => ({ ...v, [id]: text }));
    setErrors((previous) => {
      if (!previous[id]) return previous;
      const remaining = { ...previous };
      delete remaining[id];
      return remaining;
    });
  }

  function calculate(e: React.FormEvent) {
    e.preventDefault();
    runWith(values);
  }

  function load(next: Record<string, string>, message: string, target = "try-calc") {
    setValues(ordered(next));
    setErrors({});
    setFormError(null);
    setStatus(message);
    focus(target);
  }

  function reset() {
    load(sampleValues(), "Inputs reset to the sample baseline. Select Calculate to run it.", "try-A-01");
  }

  function calculateSample() {
    const sample = sampleValues();
    setValues(sample);
    runWith(sample);
  }

  function download() {
    if (!run || stale) return;
    const blob = new Blob([JSON.stringify(reportBundle(run), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${run.id}-runway-result.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`Prepared ${run.id}-runway-result.json on your computer.`);
  }

  function keep() {
    if (!run || stale) return;
    if (keptCurrent) {
      setStatus("Already kept in this browser. Use Remove from this browser to delete it.");
      return;
    }
    const record = keepRecord(run, new Date().toISOString());
    if (!writeKept(storage(), record)) {
      setBlocked(true);
      setBlockedTick((t) => t + 1);
      return;
    }
    setBlocked(false);
    setRemoveFailed(0);
    setKept(record);
    setStatus("Kept in this browser. Remove at any time.");
  }

  function openDialog(which: "remove" | "carry", event: React.MouseEvent<HTMLButtonElement>) {
    returnFocus.current = event.currentTarget;
    setDialog(which);
  }
  function closeDialog() {
    setDialog(null);
    const target = returnFocus.current;
    window.setTimeout(() => target?.focus(), 0);
  }
  function confirmRemove() {
    if (!removeKept(storage())) {
      closeDialog();
      setStatus("");
      setRemoveFailed((n) => n + 1);
      return;
    }
    setRemoveFailed(0);
    setKept(null);
    setRestoredFrom(null);
    // The Remove button has just unmounted, so focus moves to the Kept row, which stays.
    setDialog(null);
    focus("try-kept-row");
    setStatus("Removed from this browser.");
  }
  function confirmCarry() {
    if (!run) return;
    // Same-browser hand-over only: the workspace recalculates from these inputs; nothing is sent.
    const existing = workspace.runs.find((r) => r.signature === run.signature);
    workspace.setDraft(Object.fromEntries(run.assumptions.map((a) => [a.id, draftText(a)])));
    if (!existing) workspace.addRun(run);
    setDialog(null);
    router.push(`/models/builder?${journeyQuery(existing?.id ?? run.id, "RUN-2291")}`);
  }

  const summary = run ? summarizeRun(run) : null;
  const explanation = run ? sourceBoundExplanation(run) : null;
  const rec = run ? recovery(run.periods) : null;
  const recovers = Boolean(rec?.firstNegative && rec.backAboveZero);
  const errorList = FIELDS.filter((f) => errors[f.id]);
  const lostId = !run && requested && (requested.reading.kind === "missing" || requested.reading.kind === "unreadable") ? requested.id : null;
  const mismatch = !run && requested?.reading.kind === "mismatch" ? requested.reading : null;
  const earlier = !run && requested?.reading.kind === "version" ? requested.reading.record : null;

  return (
    <div className="wrap split">
      <div className="a">
        <h2 id="tryh" className="h2">Change the sample figures</h2>
        <p className="mu" style={{ marginTop: 6 }}>
          Change any input and select Calculate. Your result is compared with the sample baseline.
        </p>
        <p id="try-net" role="status" aria-live="polite" className="sr-only">{net}</p>
        {!online && (
          <div className="prov inf" style={{ marginTop: 12 }} data-testid="try-offline">
            <SiteIcon name="info" />
            <span><b>You are offline. The calculator still works.</b> The calculation runs in this tab and needs no connection. Calculate, the chart, the exact-values table and the download all work. Links to other pages need a connection.</span>
          </div>
        )}
        <form ref={form} className="card" style={{ marginTop: 20 }} noValidate onSubmit={calculate} aria-describedby="try-status">
          {(errorList.length > 0 || formError) && (
            <div id="try-errors" role="alert" tabIndex={-1} aria-labelledby="try-errors-h" className="prov err" style={{ display: "block", marginBottom: 16 }}>
              <h3 id="try-errors-h" className="b">Nothing was calculated.</h3>
              {errorList.length > 0 && (
                <>
                  <p style={{ marginTop: 4 }}>{errorList.length} {errorList.length === 1 ? "input needs" : "inputs need"} attention. Nothing is calculated from a partly valid form.</p>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
                    {errorList.map((f) => (
                      <li key={f.id}>
                        <a href={`#try-${f.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`try-${f.id}`)?.focus(); }}>
                          {f.label}: {errors[f.id]}
                        </a>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {formError && <p style={{ marginTop: 4 }}>{formError}</p>}
              {run && <p style={{ marginTop: 4 }}>Your last result is marked out of date.</p>}
            </div>
          )}
          <p className="prov" style={{ marginBottom: 12 }}>
            <SiteIcon name="info" />
            <span>Figures you type stay in this browser unless you save them to My workspace, a private space for one person, where this site offers it. It takes synthetic data only, so do not enter real company figures if you plan to save.</span>
          </p>
          <p className="sm mu" id="try-number-format" style={{ marginBottom: 12 }}>
            Use a period for decimals, whatever your browser language. For USD, type 5400000 or 5,400,000.
            For rates, type 2.5 for 2.5%. Commas are only for grouping USD.
          </p>
          <div className="g2" style={{ gap: 16, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))" }}>
            {FIELDS.map((f) => {
              const reading = readRunwayInput(f, values[f.id]);
              // Said in place while typing, without an alert. After Calculate the field error says the same thing.
              const notRead = !reading.ok && Boolean(values[f.id]?.trim()) && !errors[f.id];
              const fix = decimalCommaFix(f, values[f.id]);
              return (
                <div key={f.id} className={`fld${errors[f.id] ? " bad" : ""}`}>
                  <label id={`try-${f.id}-l`} htmlFor={`try-${f.id}`}>{f.label}</label>
                  <input
                    id={`try-${f.id}`}
                    inputMode="decimal"
                    value={values[f.id]}
                    onChange={(e) => changeValue(f.id, e.target.value)}
                    aria-invalid={errors[f.id] ? true : undefined}
                    aria-describedby={`try-${f.id}-h${reading.ok ? ` try-${f.id}-reading` : notRead ? ` try-${f.id}-unread` : ""} try-number-format`}
                  />
                  <span id={`try-${f.id}-h`} className={errors[f.id] ? "errt" : "hint"}>{errors[f.id] ?? f.hint}</span>
                  {reading.ok && (
                    <span id={`try-${f.id}-reading`} className="hint">
                      {readingText({ unit: f.unit, value: reading.value })}{isPercent(f.unit) ? ` (${reading.value} in the calculation)` : ""}.
                    </span>
                  )}
                  {notRead && !reading.ok && (
                    <span id={`try-${f.id}-unread`} className="errt" data-testid={`unread-${f.id}`}>Not read. {reading.message}</span>
                  )}
                  {fix && (
                    <button type="button" className="btn" style={{ alignSelf: "flex-start" }} aria-describedby={`try-${f.id}-l`}
                      onClick={() => { changeValue(f.id, fix); focus(`try-${f.id}`); }}>
                      Use {fix}%
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="row" style={{ marginTop: 18 }}>
            <button id="try-calc" className="btn p" type="submit">Calculate</button>
            <button className="btn" type="button" onClick={reset}>Reset to sample</button>
          </div>
          <p id="try-status" role="status" aria-live="polite" className="sm b" style={{ marginTop: 12, minHeight: 24 }}>{status}</p>
          {offline && (
            <p className="prov inf" data-testid="try-offline" style={{ marginTop: 8 }}>
              <SiteIcon name="info" />
              <span><b>The calculation still works offline.</b> This calculation runs in your browser and needs no service. Links to other pages need a connection.</span>
            </p>
          )}
        </form>
        <div className="card" style={{ marginTop: 16, padding: 18 }}>
          <h3 className="b sm">How runway is counted</h3>
          <p className="sm mu" style={{ marginTop: 4 }}>
            Runway counts full months before the first month-end below zero. The same rule gives 0 months when cash runs out at once and later recovers, and “24+” when cash never goes below zero inside the period.
          </p>
          <button type="button" className="btn sm" style={{ marginTop: 10 }}
            onClick={() => load({ ...sampleValues(), ...EDGE_INPUTS }, "Loaded the edge inputs: opening cash 100000 and growth 20, with the other inputs reset to the sample. Select Calculate to run them.")}>
            Try the edge inputs
          </button>
        </div>
      </div>
      <div className="b stack" style={{ minWidth: 0 }}>
        {lostId && (
          <section className="card" role="alert" aria-labelledby="try-lost-h" data-testid="try-lost">
            <h3 id="try-lost-h" className="b idw">Run {lostId} is not available in this session</h3>
            <p className="sm" style={{ marginTop: 6 }}>
              The address still names the result, but nothing was kept. A result that is not kept or downloaded disappears on refresh. The requested result was not replaced with another one.
              {requested?.reading.kind === "unreadable" ? " The record kept in this browser could not be read, so nothing was restored from it." : ""}
            </p>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn p" onClick={() => focus("try-A-01")}>Recalculate</button>
            </div>
            <p className="sm mu" style={{ marginTop: 12 }}>Or, as a separate choice, calculate the sample baseline (6% growth). It is not the result the address names.</p>
            <button type="button" className="btn" style={{ marginTop: 6 }} onClick={calculateSample}>Calculate the sample baseline</button>
          </section>
        )}
        {mismatch && (
          <section className="card" role="alert" aria-labelledby="try-mismatch-h" data-testid="try-mismatch">
            <h3 id="try-mismatch-h" className="b">Not reproduced: the kept result does not match its own inputs</h3>
            <p className="sm" style={{ marginTop: 6 }}>
              Result <span className="mono idw">{mismatch.record.resultId}</span> was recalculated from its kept inputs and does not match the kept summary. No headline result is shown. This can happen if the kept record was edited or damaged.
            </p>
            <ul className="sm" style={{ margin: "8px 0 0", paddingLeft: 20 }}>
              {mismatch.differences.map((d) => (
                <li key={d.field}><b>{d.field}</b><br />kept {d.kept}<br />recalculated {d.recalculated}</li>
              ))}
            </ul>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn p" onClick={() => runWith(ordered(recordValues(mismatch.record)))}>Recalculate</button>
              <Link className="btn" href="/reports#reopen-h">Reopen a downloaded file</Link>
            </div>
          </section>
        )}
        {earlier && (
          <section className="card" role="alert" aria-labelledby="try-version-h" data-testid="try-version">
            <h3 id="try-version-h" className="b">This result was calculated with an earlier model version</h3>
            <p className="sm" style={{ marginTop: 6 }}>
              The kept record says {earlier.modelId} v{earlier.modelVersion}; this page runs {earlier.modelId} v{CURRENT_MODEL_VERSION}. The kept result is shown read-only with its own version and is not recalculated under the current one.
            </p>
            <dl className="xs" style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: "4px 12px", marginTop: 8 }}>
              <dt className="b">Result ID</dt><dd className="mono idw" style={{ margin: 0 }}>{earlier.resultId}</dd>
              <dt className="b">Model</dt><dd style={{ margin: 0 }}>{earlier.modelId} v{earlier.modelVersion} (as kept)</dd>
              <dt className="b">Runway</dt><dd style={{ margin: 0 }}>{earlier.summary.runway} months (as kept)</dd>
              <dt className="b">First month below zero</dt><dd style={{ margin: 0 }}>{firstText(earlier.summary.firstNegative)} (as kept)</dd>
              <dt className="b">Closing cash</dt><dd style={{ margin: 0 }}>{usdText(earlier.summary.closing)} (as kept)</dd>
            </dl>
            <button type="button" className="btn p" style={{ marginTop: 12 }} onClick={() => runWith(ordered(recordValues(earlier)))}>Recalculate</button>
          </section>
        )}
        <div className="card dark" style={{ background: "#0B0E1A" }} data-testid="try-result">
          <div className="row" style={{ gap: 8, justifyContent: "space-between" }}>
            <h3 id="try-result-h" tabIndex={-1} className="xs" style={{ color: "#A3AAC2", fontWeight: 500 }}>Your result · calculated in this tab</h3>
            {run && <span className="st out" data-result-kind="browser_local">{LOCAL}</span>}
          </div>
          {run && summary && explanation && rec ? (
            <>
              {stale && (
                <div className="prov wa" style={{ marginTop: 8, background: "#3A2A10", color: "#FDE7C3" }} data-testid="try-stale">
                  <SiteIcon name="warn" />
                  <span>
                    {keptCurrent && kept ? (
                      <><b>Out of date: the form no longer matches the kept result.</b> {changedFrom(kept, values)} The kept result still shows its own inputs and values. It is replaced only when you calculate and choose to keep the new result.</>
                    ) : (
                      <><b>Out of date.</b> You changed an input after calculating. Select Calculate to update.</>
                    )}
                    <br />
                    <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => form.current?.requestSubmit()}>Recalculate</button>
                  </span>
                </div>
              )}
              {restoredFrom && !stale && (
                <div className="prov" style={{ marginTop: 8 }} data-testid="try-restored">
                  <SiteIcon name="check" />
                  <span>
                    <b>Restored after reload: the same result.</b> Result <span className="mono idw">{restoredFrom.resultId}</span> was kept in this browser on {dateText(restoredFrom.keptAt)} and recalculated just now. Runway {runwayReading(restoredFrom.summary.runway)}, first below zero {firstText(restoredFrom.summary.firstNegative)}, closing cash {usdText(restoredFrom.summary.closing)}: all three match the kept summary.
                  </span>
                </div>
              )}
              <div style={{ opacity: stale ? 0.6 : 1 }}>
                {recovers && rec.firstNegative && rec.backAboveZero ? (
                  <>
                    <p className="b" style={{ fontSize: 22, marginTop: 8 }} data-testid="try-outcome">
                      Runway {monthsText(rec.runway ?? 0)} · cash recovers from {rec.backAboveZero.label}
                    </p>
                    <p className="sm" style={{ marginTop: 6 }}>
                      Cash is below zero at the end of {rec.firstNegative.label} ({usdText(rec.firstNegative.cash)})
                      {rec.backAboveZero.month - rec.firstNegative.month > 1 ? ` and stays below through ${periodLabel(rec.backAboveZero.month - 1)}` : ""}.
                      {" "}It is back above zero from {rec.backAboveZero.label} ({usdText(rec.backAboveZero.cash)}) and closes {periodLabel(run.periods.length)} at {usdText(rec.closing)}.
                      {" "}Runway is still {monthsText(rec.runway ?? 0)}, because it counts full months before the first shortfall.
                      {rec.monthsBelowZero > rec.backAboveZero.month - rec.firstNegative.month ? " Cash goes below zero again later; every month is in the exact-values table." : ""}
                    </p>
                    <ul className="rtiles" aria-label="Outcome, in reading order">
                      <li><span className="l">Result</span><span className="v">{monthsText(rec.runway ?? 0)} runway</span></li>
                      <li><span className="l">First month below zero</span><span className="v">{rec.firstNegative.label} · {usdText(rec.firstNegative.cash)}</span></li>
                      <li><span className="l">Lowest point</span><span className="v">{rec.lowest.label} · {usdText(rec.lowest.cash)}</span>{rec.netTurnsPositive && <span className="s">Net cash flow turns positive in {rec.netTurnsPositive.label} ({usdText(rec.netTurnsPositive.netCashFlow)})</span>}</li>
                      <li><span className="l">Back above zero</span><span className="v">{rec.backAboveZero.label} · {usdText(rec.backAboveZero.cash)}</span><span className="s">Informational; does not change runway</span></li>
                      <li><span className="l">Closing cash, {periodLabel(run.periods.length)}</span><span className="v">{usdText(rec.closing)}</span></li>
                      <li className="rtile-mean"><span className="l">What this means</span><span className="v sm">Funding needed to stay at or above zero: {usdText(rec.fundingNeeded ?? 0).replace(/^\+/, "")}, across the {rec.monthsBelowZero} month-ends below zero between {rec.belowFrom} and {rec.belowTo}</span></li>
                    </ul>
                  </>
                ) : (
                  <>
                    <p className="sm" style={{ marginTop: 8 }} data-testid="try-outcome">{outcomeSentence(run)}</p>
                    <p className="mono" style={{ fontSize: 34, fontWeight: 600, marginTop: 6 }}>
                      {runwayReading(summary.runway)}
                    </p>
                    <p className="sm" style={{ color: "#A3AAC2" }}>runway at {rateText(explanation.growth)} monthly growth</p>
                  </>
                )}
                <div className="arow" style={{ borderColor: "#181D33", marginTop: 10 }}>
                  <span className="sm">Cash, Dec 2028</span><span className="num sm">{usdText(summary.closing)}</span>
                </div>
                <div className="arow" style={{ borderColor: "#181D33" }}>
                  <span className="sm">Difference from baseline</span><span className="num sm">{usdText(summary.closing - BASELINE_CLOSING)}</span>
                </div>
                <div style={{ borderBottom: "1px solid #181D33", padding: "10px 0" }}>
                  <p className="sm">What you changed</p>
                  <p className="sm idw" style={{ color: "#A3AAC2" }} data-testid="try-changed">{changedLine(run)}</p>
                </div>
                {summary.reconciled && (
                  <p className="sm" style={{ marginTop: 10 }}>Closing cash reconciles to opening cash plus every month’s net cash flow.</p>
                )}
              </div>
              <details className="dis" style={{ marginTop: 10 }}>
                <summary>Advanced details</summary>
                <dl className="xs mono" style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: "4px 12px", paddingBottom: 10 }}>
                  <dt>Result ID</dt><dd className="idw" style={{ margin: 0 }} data-testid="try-result-id">{run.id}</dd>
                  <dt>Model</dt><dd style={{ margin: 0 }}>{run.modelId} v{run.modelVersion}</dd>
                  <dt>Assumptions</dt><dd className="idw" style={{ margin: 0 }}>{run.assumptionVersion}</dd>
                </dl>
                <p className="xs" style={{ paddingBottom: 10 }}>An identifier made in this browser for this calculation. It is not a server record and does not identify you.</p>
              </details>
            </>
          ) : (
            <p className="sm" style={{ marginTop: 6 }}>
              No result yet. Select Calculate to run the model on the inputs shown. Until then there is no number, chart or download. Nothing has been calculated; this is not a result of zero.
            </p>
          )}
        </div>
        {run && !stale && (
          <div className="card" style={{ padding: 18 }} data-testid="local-run">
            <p className="b sm">In this tab · unsaved</p>
            <p className="xs mu" style={{ marginTop: 6 }}>
              Run <span className="mono" style={{ overflowWrap: "anywhere" }}>{run.id}</span> was calculated here from the inputs you typed. It was not sent anywhere. Keeping work in an account needs access.
            </p>
            <p className="xs mu" style={{ marginTop: 6 }} data-testid="save-copy-note">
              Save to My workspace would copy the six inputs and the name of this example (example-runway-1) to My workspace, which only you can open. This result is not copied: the workspace service calculates its own. Nothing is copied until you confirm on the next page. If this deployment does not offer saving, that page says so and nothing is copied. Synthetic data only. Do not enter real company figures.
            </p>
            <Link className="sm b" href="/workspace/personal?step=save" onClick={() => { handOffRun(run); }} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, marginTop: 4, marginRight: 16 }}>
              Save to My workspace <SiteIcon name="arrow" size={14} />
            </Link>
            <Link className="sm b" href="/contact?topic=access" style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, marginTop: 4 }}>
              I want to keep work like this <SiteIcon name="arrow" size={14} />
            </Link>
          </div>
        )}
        {run && <RunwayCashChart periods={run.periods} title="Month-end cash · your result and the sample baseline" />}
        {run && rec && recovers && (
          <section className="card" aria-labelledby="try-count-h" data-testid="try-readings">
            <h3 id="try-count-h" className="b">Why the two readings differ</h3>
            <p className="sm mu" style={{ marginTop: 4 }}>
              Runway counts full months before the first month-end below zero. “24+” is not “24”: it means the horizon ended first.
            </p>
            <div className="tw" role="region" tabIndex={0} aria-label="Why the two readings differ, scrolls sideways" style={{ marginTop: 10 }}>
              <table className="tbl" style={{ minWidth: 420 }}>
                <thead><tr><th scope="col">Result</th><th scope="col" className="r">Runway (months)</th><th scope="col">First month below zero</th></tr></thead>
                <tbody>
                  {runwayReadings(run).map((r) => (
                    <tr key={r.key}><th scope="row" style={{ fontWeight: 500 }}>{r.label}</th><td className="r num">{r.runway}</td><td>{r.firstNegative}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn" onClick={() => focus("try-A-01")}>Back to the calculator</button>
              <button type="button" className="btn" onClick={() => load({ ...sampleValues(), ...THREE_PERCENT_INPUTS }, "Loaded the sample inputs with 3% growth. Select Calculate to run them.")}>Open the 3% result</button>
              <Link className="btn" href={`/scenarios?${journeyQuery("RUN-2292", "RUN-2291")}`}>Compare the demo runs</Link>
            </div>
          </section>
        )}
        {run && !stale && !keptCurrent && !blocked && (
          <div className="prov" data-testid="try-notkept">
            <SiteIcon name="info" />
            <span>
              <b>This result is not kept.</b> Nothing is kept after reload. If you reload or close this tab now, the result is gone and the page will say so rather than show another result.
              {kept ? ` Keeping it replaces the result kept on ${dateText(kept.keptAt)}.` : ""}
            </span>
          </div>
        )}
        {blocked && (
          <div key={blockedTick} className="prov err" role="alert" data-testid="try-blocked">
            <SiteIcon name="warn" />
            <span>
              <b>This browser will not let the page keep a result.</b> Private windows and some settings block storage. The result on screen is unaffected. Nothing was kept. To keep a copy on your device, use Download result (JSON).
            </span>
          </div>
        )}
        {removeFailed > 0 && kept && (
          <div key={removeFailed} className="prov err" role="alert" data-testid="try-remove-failed">
            <SiteIcon name="warn" />
            <span>
              <b>This browser did not let the page remove the kept result.</b> It is still kept and will be restored after reload. Private windows and some settings block storage changes.
            </span>
          </div>
        )}
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" type="button" onClick={download} disabled={!run || stale}>
            <SiteIcon name="dl" />Download result (JSON)
          </button>
          {run && (
            <button className="btn" type="button" aria-pressed={keptCurrent} onClick={keep} disabled={stale}>
              Keep in this browser
            </button>
          )}
          {run && !stale && (
            <button className="btn" type="button" onClick={(e) => openDialog("carry", e)}>Open in the demo workspace</button>
          )}
        </div>
        {(!run || stale) && <p className="xs mu">Download and keep are available after a current calculation.</p>}
        <div className="card" style={{ padding: 18 }}>
          <p className="b sm row" style={{ gap: 8 }}><SiteIcon name="lock" size={14} />Your data here</p>
          <dl className="xs" style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: "4px 12px", marginTop: 8 }}>
            <dt className="b">Used</dt><dd style={{ margin: 0 }} className="mu">The six inputs on this page</dd>
            <dt className="b">Processed</dt><dd style={{ margin: 0 }} className="mu">In this browser tab</dd>
            <dt className="b">Who sees it</dt><dd style={{ margin: 0 }} className="mu">Only you, unless you share the download</dd>
            <dt className="b">Training</dt><dd style={{ margin: 0 }} className="mu">Not sent, so not used</dd>
            <dt className="b">Kept</dt>
            <dd id="try-kept-row" tabIndex={-1} style={{ margin: 0 }} className="mu" data-testid="try-kept-row">
              {kept ? (
                <>
                  {keptCurrent ? "This result" : <>Result <span className="mono idw">{kept.resultId}</span></>}, in this browser, since {dateText(kept.keptAt)}.{" "}
                  <button type="button" className="btn sm" style={{ marginTop: 4 }} onClick={(e) => openDialog("remove", e)}>Remove from this browser</button>
                </>
              ) : "Nothing after reload"}
            </dd>
            <dt className="b">Download holds</dt><dd style={{ margin: 0 }} className="mu">Inputs, 24 monthly rows, summary, explanation</dd>
          </dl>
          <Link className="xs" href="/privacy" style={{ display: "inline-flex", alignItems: "center", minHeight: 24, marginTop: 8 }}>Privacy overview</Link>
        </div>
      </div>
      <ConfirmDialog open={dialog === "remove"} title="Remove from this browser?" confirmLabel="Remove from this browser" onConfirm={confirmRemove} onCancel={closeDialog}>
        <p>This deletes the kept result{kept ? <> <span className="mono idw">{kept.resultId}</span></> : ""} from this browser. A result on screen stays until you reload. Nothing else is affected.</p>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === "carry"} title="Open this result in the demo workspace?" confirmLabel="Confirm and open in the demo workspace" onConfirm={confirmCarry} onCancel={closeDialog}>
        {run && (
          <>
            <p>This carries the six inputs, {run.modelId} v{run.modelVersion} and the result ID <span className="mono idw">{run.id}</span> into the demo workspace in this browser. Nothing is sent to a server and nobody else can see it. It stays a {LOCAL.toLowerCase()} result.</p>
            <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>
              {run.assumptions.map((a) => (
                <li key={a.id}>{ASM_0007_V4.find((b) => b.id === a.id)?.name}: {formatAssumptionValue(a)}</li>
              ))}
            </ul>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
