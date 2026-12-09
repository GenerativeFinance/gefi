"use client";

import { useRef, useState } from "react";
import { defaultFactorPolicy, factorConfigurationGuidance, factorPolicySources, missingChoices, normalizationChoices, timingChoices } from "@/lib/m8/factor-configuration-policy";
import styles from "./factor-configuration-policy.module.css";

export function FactorConfigurationPolicy() {
  const [selection, setSelection] = useState({ ...defaultFactorPolicy });
  const normalization = useRef<HTMLSelectElement>(null);
  const guidance = factorConfigurationGuidance(selection);
  return <section id="factor-configuration-policy" className={`card col ${styles.reader}`} aria-labelledby="factor-policy-heading" data-testid="factor-policy">
    <h2 id="factor-policy-heading">Read the factor policy before choosing settings</h2>
    <p>The accepted numerical implementation is <code>multifactor-ranking-1.0.0</code>. Scores are dimensionless weighted z-score sums, not return probabilities. An executable project version and approved production weighting/source policy remain unavailable.</p>
    <div className={styles.guidance}>
      <section id="factor-normalization-policy" aria-labelledby="factor-normalization-heading">
        <h3 id="factor-normalization-heading">Normalization changes what a score means</h3>
        <p>Version 1.0.0 uses type-7 quantile clipping followed by population z-scores, globally or within supplied sectors. A constant population receives z-score 0. Changing the universe or group can change every score; within-sector standardization does not guarantee sector-neutral portfolio exposure.</p>
        <a href={factorPolicySources[0].url}>{factorPolicySources[0].label}</a>
      </section>
      <section id="factor-missing-policy" aria-labelledby="factor-missing-heading">
        <h3 id="factor-missing-heading">Missing is different from an observed zero</h3>
        <p>Choose available-weight renormalization or complete-factor security exclusion. Both require minimum coverage and positive available weight. Normalization is fitted on available observations before coverage exclusions; excluding a security does not refit those populations. Future and stale observations are omitted, not filled with zero.</p>
        <p className="sm"><a href={factorPolicySources[0].url}>Read current missing-factor implementation · 1.0.0</a> · <a href={factorPolicySources[3].url}>{factorPolicySources[3].label}</a></p>
      </section>
      <section id="factor-rebalance-policy" aria-labelledby="factor-rebalance-heading">
        <h3 id="factor-rebalance-heading">Rebalance dates are offline cutoffs</h3>
        <p>Publication dates on or before the as-of date are eligible, subject to staleness; these are calendar-day fields, not authenticated timestamps. Rebalance dates must increase and each forward-return window starts strictly later. Overlapping windows are flagged by the harness, not corrected.</p>
        <p className="sm mu">#801&apos;s synthetic study supplies monthly cutoffs on day 4, outcomes on days 5–25, a 55-day observation-age limit and at least 2 of 3 factors. These are study settings, not a live schedule or universal defaults. No business-day adjustment, receipt-clock qualification or order execution is established.</p>
        <a href={factorPolicySources[1].url}>{factorPolicySources[1].label}</a>
      </section>
    </div>
    <fieldset className={styles.preview}>
      <legend>Explore policy explanations · local preview only</legend>
      <p id="factor-preview-scope" className="sm">Choices below only change help text. They do not save a configuration, calculate ranks, change retained evidence or run a model.</p>
      <label htmlFor="factor-normalization">Normalization</label>
      <select ref={normalization} id="factor-normalization" value={selection.normalization} aria-describedby="factor-preview-scope" onChange={event => setSelection({ ...selection, normalization: event.target.value })}>
        {normalizationChoices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      <a className="sm" href="#factor-normalization-policy">Normalization help</a>
      <label htmlFor="factor-missing">Missing-factor policy</label>
      <select id="factor-missing" value={selection.missing} onChange={event => setSelection({ ...selection, missing: event.target.value })}>
        {missingChoices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      <a className="sm" href="#factor-missing-policy">Missing-factor help</a>
      <label htmlFor="factor-timing">Rebalance timing</label>
      <select id="factor-timing" value={selection.timing} onChange={event => setSelection({ ...selection, timing: event.target.value })}>
        {timingChoices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      <a className="sm" href="#factor-rebalance-policy">Rebalance timing help</a>
    </fieldset>
    <div className={styles.result} role="status" aria-live="polite" data-testid="factor-policy-status">
      <h3>{guidance.status === "unsupported_combination" ? "Unsupported combination for this profile" : "Supported numerical options · execution unavailable"}</h3>
      {guidance.reasons.length > 0 && <ul>{guidance.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
      {guidance.explanations.length > 0 && <ul>{guidance.explanations.map(explanation => <li key={explanation}>{explanation}</li>)}</ul>}
      <p>{guidance.evidenceNote}</p>
    </div>
    <div className="row">
      <button type="button" className="btn" onClick={() => { setSelection({ ...defaultFactorPolicy }); normalization.current?.focus(); }}>Reset explanation choices</button>
      <button type="button" className="btn" disabled aria-describedby="factor-execution-gap">Save or run · unavailable</button>
    </div>
    <p id="factor-execution-gap" className="sm mu">Model declaration/activation, authorized point-in-time inputs, reviewed policy and durable run/artifact admission must be supplied before configuration can be saved or executed. A caller-declared weight approver is not authorization. Producer 1.0.0 has no separate semantic weighting-policy version; an exact configuration digest does not supply that approval.</p>
    <details>
      <summary>Exact policy and evidence sources</summary>
      <ul className={styles.sourceList}>{factorPolicySources.map(source => <li key={source.id}><a href={source.url}>{source.label}</a><br />SHA-256 <code>{source.sha256}</code></li>)}</ul>
      <p className="sm">#801&apos;s development remains inconclusive and its final passed only on its registered synthetic panel. <a href="https://github.com/GenerativeFinance/gefi/pull/926">#926&apos;s contribution readback</a> remains separate; this view does not recompute contributions or walk-forward results. The full empirical GF-M67 evaluation has not run.</p>
    </details>
  </section>;
}
