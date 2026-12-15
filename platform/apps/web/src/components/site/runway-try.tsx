"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { BASELINE, usd } from "@/lib/m8/fixtures";
import {
  reportBundle,
  sourceBoundExplanation,
  summarizeRun,
  type RunSnapshot,
} from "@/lib/m8/model-workspace";
import { calculateRunwayForm } from "@/lib/site/runway-inputs";
import { SiteIcon } from "./icon";
import { useBrowserOffline } from "./use-browser-offline";

/**
 * Public "Try your own numbers" form for the cash-flow & runway model.
 * Reuses the workspace's bounded local calculator (calculateSessionRun): the
 * calculation runs in this tab, nothing is sent or stored, reload clears it.
 * Percentage-point text reaches the shared parser unchanged (6 → 0.06 once).
 */
type Field = { id: string; label: string; unit: "usd" | "pct"; hint: string; initial: string };

const FIELDS: Field[] = [
  { id: "A-01", label: "Opening cash (USD)", unit: "usd", hint: "Sample: Dec 31, 2026", initial: "5400000" },
  { id: "A-02", label: "Revenue, first month (USD)", unit: "usd", hint: "Sample: Jan 2027", initial: "180000" },
  { id: "A-03", label: "Monthly revenue growth (%)", unit: "pct", hint: "Sample baseline 6, downside example 2", initial: "2" },
  { id: "A-04", label: "Gross margin (%)", unit: "pct", hint: "Share of revenue kept after direct costs", initial: "72" },
  { id: "A-05", label: "Operating expenses, first month (USD)", unit: "usd", hint: "Sample: Jan 2027", initial: "400000" },
  { id: "A-06", label: "Opex growth (% per month)", unit: "pct", hint: "Sample: 1", initial: "1" },
];

const MESSAGE: Record<string, string> = {
  "A-01": "Enter a USD amount from 0 to 1,000,000,000,000, digits only (for example 5400000).",
  "A-02": "Enter a USD amount from 0 to 1,000,000,000,000, digits only.",
  "A-03": "Enter a monthly rate above −100% and at most 100%. For 2% type 2.",
  "A-04": "Enter a margin from 0 to 100. For 72% type 72.",
  "A-05": "Enter a USD amount from 0 to 1,000,000,000,000, digits only.",
  "A-06": "Enter a monthly rate above −100% and at most 100%. For 1% type 1.",
};

const BASE_CLOSING = BASELINE[BASELINE.length - 1].cash;
const money = (n: number) => (n < 0 ? "−$" + usd(-n) : "$" + usd(n));

export function RunwayTry() {
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(FIELDS.map((f) => [f.id, f.initial])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [run, setRun] = useState<RunSnapshot | null>(null);
  const [ranWith, setRanWith] = useState<string>("");
  const [status, setStatus] = useState("");
  const seq = useRef(0);
  const form = useRef<HTMLFormElement>(null);
  const offline = useBrowserOffline();

  const signature = JSON.stringify(values);
  const stale = run !== null && ranWith !== signature;

  function calculate(e: React.FormEvent) {
    e.preventDefault();
    const result = calculateRunwayForm(values, ++seq.current);
    const fieldErrors = !result.ok
      ? Object.fromEntries(Object.keys(result.errors).filter((k) => k !== "_form").map((k) => [k, MESSAGE[k] ?? result.errors[k]]))
      : {};
    if (!result.ok) {
      setErrors(fieldErrors);
      const formError = result.errors._form;
      const n = Object.keys(fieldErrors).length;
      setStatus(formError ?? `${n} ${n === 1 ? "input needs" : "inputs need"} attention. Nothing was calculated.`);
      const first = FIELDS.find((f) => fieldErrors[f.id]);
      if (first) form.current?.querySelector<HTMLInputElement>(`#try-${first.id}`)?.focus();
      return;
    }
    setErrors({});
    setRun(result.run);
    setRanWith(signature);
    setStatus("Calculated in this tab · not saved");
  }

  function reset() {
    setValues(Object.fromEntries(FIELDS.map((f) => [f.id, f.id === "A-03" ? "6" : f.initial])));
    setErrors({});
    setStatus("Inputs reset to the sample baseline. Select Calculate to run it.");
  }

  function download() {
    if (!run) return;
    const blob = new Blob([JSON.stringify(reportBundle(run), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${run.id}-runway-result.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`Prepared ${run.id}-runway-result.json on your computer.`);
  }

  const summary = run ? summarizeRun(run) : null;
  const explanation = run ? sourceBoundExplanation(run) : null;
  const growthPct = explanation ? Math.round(explanation.growth * 1000) / 10 : 0;

  return (
    <div className="wrap split">
      <div className="a">
        <h2 id="tryh" className="h2">Try your own numbers</h2>
        <p className="mu" style={{ marginTop: 6 }}>
          Change any input and select Calculate. Your result is compared with the sample baseline.
        </p>
        <form ref={form} className="card" style={{ marginTop: 20 }} noValidate onSubmit={calculate} aria-describedby="try-status">
          <div className="g2" style={{ gap: 16, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))" }}>
            {FIELDS.map((f) => (
              <div key={f.id} className={`fld${errors[f.id] ? " bad" : ""}`}>
                <label htmlFor={`try-${f.id}`}>{f.label}</label>
                <input
                  id={`try-${f.id}`}
                  inputMode="decimal"
                  value={values[f.id]}
                  onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
                  aria-invalid={errors[f.id] ? true : undefined}
                  aria-describedby={`try-${f.id}-h`}
                />
                <span id={`try-${f.id}-h`} className={errors[f.id] ? "errt" : "hint"}>{errors[f.id] ?? f.hint}</span>
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 18 }}>
            <button className="btn p" type="submit">Calculate</button>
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
      </div>
      <div className="b stack">
        <div className="card dark" style={{ background: "#0B0E1A" }}>
          <p className="xs" style={{ color: "#A3AAC2" }}>Your result · calculated in this tab</p>
          {summary && explanation ? (
            <>
              {stale && (
                <div className="prov wa" style={{ marginTop: 8, background: "#3A2A10", color: "#FDE7C3" }}>
                  <SiteIcon name="warn" />
                  <span><b>Out of date.</b> You changed an input after calculating. Select Calculate to update.</span>
                </div>
              )}
              <p className="mono" style={{ fontSize: 34, fontWeight: 600, marginTop: 6, opacity: stale ? 0.6 : 1 }}>
                {summary.runway === "24+" ? "24+ months" : `${summary.runway} months`}
              </p>
              <p className="sm" style={{ color: "#A3AAC2" }}>runway at {growthPct}% monthly growth</p>
              <div className="arow" style={{ borderColor: "#181D33", marginTop: 10 }}>
                <span className="sm">Cash, Dec 2028</span><span className="num sm">{money(summary.closing)}</span>
              </div>
              <div className="arow" style={{ borderColor: "#181D33" }}>
                <span className="sm">vs sample baseline</span><span className="num sm">{money(summary.closing - BASE_CLOSING)}</span>
              </div>
              <p className="sm" style={{ marginTop: 10 }}>
                {summary.firstNegative
                  ? `With revenue growth at ${growthPct}% a month, cash first falls below zero in ${summary.firstNegative.label} (${money(summary.firstNegative.cash)}).`
                  : `With revenue growth at ${growthPct}% a month, cash stays at or above zero through Dec 2028.`}
                {summary.reconciled ? " Closing cash reconciles to opening cash plus every month’s net cash flow." : ""}
              </p>
            </>
          ) : (
            <p className="sm" style={{ marginTop: 6 }}>No result yet. Select Calculate to run the model on the inputs shown.</p>
          )}
        </div>
        {run && !stale && (
          <div className="card" style={{ padding: 18 }} data-testid="local-run">
            <p className="b sm">This result exists only in this tab</p>
            <p className="xs mu" style={{ marginTop: 6 }}>
              Run <span className="mono" style={{ overflowWrap: "anywhere" }}>{run.id}</span> was calculated here from the inputs you typed. It was not sent anywhere and it disappears on reload. Keeping work needs access.
            </p>
            <Link className="sm b" href="/contact?topic=access" style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, marginTop: 4 }}>
              I want to keep work like this <SiteIcon name="arrow" size={14} />
            </Link>
          </div>
        )}
        <button className="btn" type="button" onClick={download} disabled={!run || stale}>
          <SiteIcon name="dl" />Download result (JSON)
        </button>
        {(!run || stale) && <p className="xs mu">Download is available after a current calculation.</p>}
        <div className="card" style={{ padding: 18 }}>
          <p className="b sm row" style={{ gap: 8 }}><SiteIcon name="lock" size={14} />Your data here</p>
          <dl className="xs" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 12px", marginTop: 8 }}>
            <dt className="b">Used</dt><dd style={{ margin: 0 }} className="mu">The six inputs on this page</dd>
            <dt className="b">Processed</dt><dd style={{ margin: 0 }} className="mu">In this browser tab</dd>
            <dt className="b">Who sees it</dt><dd style={{ margin: 0 }} className="mu">Only you, unless you share the download</dd>
            <dt className="b">Training</dt><dd style={{ margin: 0 }} className="mu">Not sent, so not used</dd>
            <dt className="b">Kept</dt><dd style={{ margin: 0 }} className="mu">Nothing after reload</dd>
            <dt className="b">Download holds</dt><dd style={{ margin: 0 }} className="mu">Inputs, 24 monthly rows, summary, explanation</dd>
          </dl>
          <Link className="xs" href="/privacy" style={{ display: "inline-flex", alignItems: "center", minHeight: 24, marginTop: 8 }}>Privacy overview</Link>
        </div>
      </div>
    </div>
  );
}
