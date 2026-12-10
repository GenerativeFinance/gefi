"use client";

import { useState } from "react";
import evidence from "@/lib/m8/macro-theme-lineage.json";
import styles from "./macro-theme-lineage.module.css";

const caseLabels: Record<string, string> = {
  base: "January v1 · original sources",
  revised: "February v2 · new period and definition",
  unresolved: "January · unresolved constituent",
};
const themeLabel = (theme: string) => theme === "growth" ? "Growth" : theme === "inflation" ? "Inflation" : theme;
const show = (value: string | null) => value === null ? "Unavailable" : value;

export function MacroThemeLineage() {
  const [selected, setSelected] = useState("base");
  const record = evidence.cases.find(row => row.id === selected) ?? evidence.cases[0];
  const sourceHref = record.source.url;
  return <section id="macro-theme-lineage" className={`card col ${styles.reader}`} aria-labelledby="macro-theme-heading" data-testid="macro-theme-lineage">
    <h2 id="macro-theme-heading">Macro theme exposure · recorded sources and calculations</h2>
    <p>These are synthetic reference records from <a href="https://github.com/GenerativeFinance/gefi/pull/915">the recorded readback work in #915</a>, using the merged numerical kernel in #389. They are separate from files inspected above and from any authorized project run. The full GF-M55 evaluation has not run.</p>
    <div className={styles.picker}>
      <label htmlFor="macro-theme-case">Retained reference case</label>
      <select id="macro-theme-case" value={record.id} onChange={event => setSelected(event.target.value)}>
        {evidence.cases.map(row => <option key={row.id} value={row.id}>{caseLabels[row.id]}</option>)}
      </select>
    </div>
    <div key={record.id} className={styles.record}>
      <p role="status" data-testid="macro-theme-selection"><b>{caseLabels[record.id]}</b> · signal <time dateTime={record.signalOn}>{record.signalOn}</time> · trade <time dateTime={record.tradeOn}>{record.tradeOn}</time> · definition {record.definitionVersion}. Recorded readback outcome: {record.outcome}; this is numerical conformance, not predictive quality or release approval.</p>
      <p className="sm mu">Exposure units are capital fraction × declared theme loading, not cash, probability, a theme score or return attribution. Every row below retains its exact recorded fraction. The position calculation uses all the listed release inputs, so an exposure is not attributed to a single same-name release.</p>
      {record.themes.map(row => <details key={row.theme} className={styles.theme} data-testid={`macro-theme-${row.theme}`}>
        <summary>
          <strong>{themeLabel(row.theme)}</strong>
          <span className="num">{show(row.full)}</span>
          <span className="sm">Sources and calculation</span>
        </summary>
        <div className={styles.detail}>
          <p><b>Full lookthrough exposure:</b> {show(row.full)}. <b>Known partial:</b> {row.knownPartial}. {row.full === null && <>Unresolved active gross capital is {record.unresolvedActiveGross}; it is not set to zero or redistributed.</>}</p>
          <h3 className="b">Release inputs used by the recorded position calculation</h3>
          <p className="sm mu">Dates and values are caller-declared synthetic fields. The latest recorded vintage is the one identified in this saved signal, not a current provider release. Economic release units and vendor lineage are not established by these labels.</p>
          <ul className={styles.sourceList}>
            {record.sources.map(source => <li key={source.series}>
              <h4>{source.series} · reference period {source.period} · declared theme {source.declaredTheme}</h4>
              <dl className={`kvs ${styles.values}`}>
                <dt>First publication used</dt><dd><time dateTime={source.firstPublishedOn}>{source.firstPublishedOn}</time> · value {source.first.value}</dd>
                <dt>Recorded vintage at signal</dt><dd><time dateTime={source.latestVintageOn}>{source.latestVintageOn}</time> · value {source.vintage.value}</dd>
                <dt>Consensus snapshot</dt><dd><time dateTime={source.consensus.snapshotOn}>{source.consensus.snapshotOn}</time> · value {source.consensus.value}</dd>
                <dt>Recorded standardized surprise</dt><dd>{source.standardisedSurprise}</dd>
                <dt>Declared scale</dt><dd>{source.declaredScale}</dd>
              </dl>
              <p className="xs"><a href={sourceHref}>Inspect {source.series} source fields in this retained record</a> · <code>{source.first.pointer}</code></p>
              {source.otherSuppliedVintages.length > 0 && <details data-testid={`macro-revision-${row.theme}-${source.series}`}>
                <summary className="sm">Other supplied vintage · retained separately</summary>
                <ul>{source.otherSuppliedVintages.map(vintage => <li key={vintage.publishedOn}>
                  Value {vintage.value} · published <time dateTime={vintage.publishedOn}>{vintage.publishedOn}</time> · {vintage.relationToSignal === "after_recorded_signal_date" ? "after this recorded signal date; not used in its exposure" : "separate supplied vintage; not identified as used by this saved signal"}. The saved first-release value {source.first.value} and exposure above are unchanged. <a href={sourceHref}>Inspect the supplied revision</a> · <code>{vintage.pointer}</code>.
                </li>)}</ul>
              </details>}
            </li>)}
          </ul>
          <h3 className="b">Recorded constituent calculation</h3>
          <p className="sm">{evidence.formula}. These are existing #915 outputs; this page does not recalculate them. Supplied issuer, country and loading definitions are synthetic, not reviewed market classifications.</p>
          <p className={`sm mu ${styles.scrollHint}`}>Scroll the calculation table horizontally to inspect every column; keyboard users can focus it and use the arrow keys.</p>
          <div className={`tw ${styles.table}`} role="region" aria-label={`${themeLabel(row.theme)} constituent calculation`} tabIndex={0}>
            <table className="tbl">
              <caption>{themeLabel(row.theme)} · contributions in capital fraction × theme loading</caption>
              <thead><tr><th scope="col">Constituent / asset</th><th scope="col">Position</th><th scope="col">Weight</th><th scope="col">Loading</th><th scope="col">Contribution</th></tr></thead>
              <tbody>{row.contributions.map(item => <tr key={item.id}>
                <th scope="row">{item.id} / {item.assetId}</th><td className="num">{item.position}</td><td className="num">{item.weight}</td><td className="num">{show(item.loading)}</td><td className="num">{show(item.contribution)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className="sm">Native aggregate asset-map exposure: {row.nativeAssetMap}. It remains separate from constituent resolution and cannot fill an unavailable full total.</p>
          <p className="xs"><a href={sourceHref}>Inspect {themeLabel(row.theme)} exposure and calculation in the retained record</a> · <code>{row.pointer}</code>; constituent rows at <code>/readback/projection/constituents</code>. Native used inputs are inside JSON-decoded <code>artifactContent.output.nativeOutput.events[0].inputsUsed</code>.</p>
        </div>
      </details>)}
      <details className={styles.unsupported} data-testid="macro-theme-unsupported">
        <summary>Provider publication time and source documents</summary>
        <p role="status">Unavailable in this date-only fixture. No exact UTC publication time, provider identity, vendor vintage ID, source-document URL or current-use permission is recorded. A date is not an intraday receipt timestamp. An authorized dated source binding is required before those details can be shown.</p>
      </details>
      <details className={styles.identity}>
        <summary>Exact result, definition and source identities</summary>
        <dl className={`kvs ${styles.values}`}>
          <dt>Model</dt><dd>{record.modelVersion}</dd>
          <dt>Result / attempt</dt><dd>{record.resultId} / {record.attemptId}</dd>
          <dt>Run / receipt</dt><dd>{record.runId} / {record.receiptId}</dd>
          <dt>Manifest</dt><dd><code>{record.manifestId}</code></dd>
          <dt>Definition / effective dates</dt><dd>{record.definitionId} / {record.definitionVersion} · {record.effectiveFrom} through {record.effectiveThrough}</dd>
          <dt>Definition digest</dt><dd><code>{record.definitionSha256}</code></dd>
          <dt>Native configuration digest</dt><dd><code>{record.configurationSha256}</code></dd>
          <dt>Shared configuration digest</dt><dd><code>{record.sharedConfigurationDigest}</code></dd>
          <dt>Recorded artifact digest</dt><dd><code>{record.artifactSha256}</code></dd>
          <dt>Archived record digest</dt><dd><code>{record.source.sha256}</code></dd>
        </dl>
        <p><a href={sourceHref}>Read the exact archived {record.id} record</a> at #915 revision <code>{record.source.revision}</code>.</p>
        <p><a href={`https://github.com/GenerativeFinance/gefi/blob/${evidence.kernel.revision}/${evidence.kernel.path}`}>Read the unchanged {evidence.kernel.version} calculation</a> · SHA-256 <code>{evidence.kernel.sha256}</code>.</p>
      </details>
    </div>
    <p className="sm mu">Changing the reference case only changes this local archived view. No source selection, replay, admission, new model execution or permission check occurs. The later definition does not relabel the original result. Permitted empirical data, reviewed mappings and authorized durable integration remain separate gates.</p>
  </section>;
}
