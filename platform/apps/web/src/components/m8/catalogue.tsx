import Form from "next/form";
import Link from "next/link";
import { definitions, families } from "@/lib/m8/catalogue";
import {
  definitionHref, filterDefinitionsByEvidence, isAvailabilityFilter, isEvidenceFilter, readCatalogueFilters, workspaceAvailabilityOptions, workspaceEvidenceOptions,
} from "@/lib/m8/model-register-filter";
import { registerCoverage, registerRecordFor } from "@/lib/m8/model-register-record";
import { DEMO_CALCULATOR, MODEL_AVAILABILITY, modelAvailability, resultsHref, resultsLinkFor } from "@/lib/m8/model-results";
import { findEntry } from "@/lib/site/inventory";
import { RegisterChip } from "./model-register-record";
import styles from "./model-tables.module.css";
import { ResultKindLabel } from "./result-kind-label";
import { StatePanel } from "./state-panel";

export function Catalogue({ query, family, evidence, availability }: { query: string; family: string; evidence: string; availability: string }) {
  const rows = filterDefinitionsByEvidence(query, family, evidence, availability);
  const filters = readCatalogueFilters({ q: query, family, evidence, availability });
  const coverage = registerCoverage();
  const options = workspaceAvailabilityOptions();
  const [calculate, recorded, specification] = options;
  const unknownEvidence = evidence !== "" && !isEvidenceFilter(evidence);
  const unknownAvailability = availability !== "" && !isAvailabilityFilter(availability);
  const active = Boolean(query || family || evidence || availability);
  const applied = JSON.stringify([query, family, evidence, availability]);
  return <section className="card col" aria-labelledby="catalogue-heading">
    <h2 id="catalogue-heading">Model specifications</h2>
    <p>Find a model by name, category or what is recorded about it, then open its page. Of all {definitions.length} specifications, {calculate.count} has a demo calculator you can use now, {recorded.count} have recorded results to read and {specification.count} are specifications only. Recorded results use synthetic data and are not runs of yours.</p>
    <p className="sm mu">The version and capability service is unavailable, so no specification can be started from this page.</p>
    {/* The fields, not the form, are keyed by the applied filters: they always show what is applied, and the button keeps focus. */}
    <Form action="/models" className="row" style={{ alignItems: "flex-end" }}>
      <label className="col">Search specifications
        <input key={applied} className="btn" style={{ minHeight: 44 }} name="q" type="search" maxLength={120} defaultValue={query} />
      </label>
      <label className="col">Availability
        <select key={applied} name="availability" className="btn" style={{ minHeight: 44 }} defaultValue={availability}>
          <option value="">All models</option>
          {options.map(option => <option key={option.value} value={option.value}>{option.label} ({option.count})</option>)}
          {unknownAvailability && <option value={availability}>Unknown availability filter</option>}
        </select>
      </label>
      <label className="col">Source category
        <select key={applied} name="family" className="btn" style={{ minHeight: 44 }} defaultValue={family}>
          <option value="">All categories</option>
          {families.map(value => <option key={value}>{value}</option>)}
          {family && !families.includes(family) && <option value={family}>Unknown category</option>}
        </select>
      </label>
      <label className="col">Recorded evidence
        <select key={applied} name="evidence" className="btn" style={{ maxWidth: "100%", minHeight: 44 }} defaultValue={evidence}>
          <option value="">All evidence</option>
          {workspaceEvidenceOptions().map(option => <option key={option.value} value={option.value}>{option.label} ({option.count})</option>)}
          {unknownEvidence && <option value={evidence}>Unknown evidence filter</option>}
        </select>
      </label>
      <button className="btn" style={{ minHeight: 44 }}>Apply catalogue filters</button>
      {active && rows.length > 0 && <Link className="btn" style={{ minHeight: 44 }} href="/models">Clear catalogue filters</Link>}
    </Form>
    <p role="status">{rows.length} of {definitions.length} specifications</p>
    {rows.length ? <div className="tw" tabIndex={0} role="region" aria-label="Model specifications table">
      <table className={`tbl ${styles.names} ${styles.list}`}>
        <caption>Repository definitions by experiment ID and original category</caption>
        <thead><tr><th scope="col">Model definition</th><th scope="col">Source category</th><th scope="col">Recorded evidence</th><th scope="col">Declared versions</th><th scope="col">Run from this page</th><th scope="col">Results link opens</th><th scope="col">Result kind</th></tr></thead>
        <tbody>{rows.map(model => <tr key={model.id}>
          <th scope="row"><Link href={definitionHref(model.slug, filters)}>{model.name}</Link><div className="sm mono">{model.experimentId}</div>
            <PublicEntry slug={model.slug} name={model.name} /></th>
          <td>{model.category}</td>
          <RegisterCells slug={model.slug} />
          <td>{MODEL_AVAILABILITY[modelAvailability(model.slug)]}
            {DEMO_CALCULATOR && modelAvailability(model.slug) === "calculate" && <div><Link className={styles.target} href={DEMO_CALCULATOR.href}>Open the calculator</Link></div>}</td>
          <ResultsCells slug={model.slug} name={model.name} />
        </tr>)}</tbody>
      </table>
    </div> : <StatePanel title="No matching specifications" action={{ href: "/models", label: "Clear catalogue filters" }}>{unknownEvidence && "The evidence filter in this address is not one the register uses, so nothing matches it. "}{unknownAvailability && "The availability filter in this address is not one this list uses, so nothing matches it. "}Search by name, web address or experiment ID, or clear the filters. This is an empty filter result, not a service failure.</StatePanel>}
    <details className="sm">
      <summary style={{ minHeight: 44, paddingBlock: 12 }}>What the evidence register holds across all models</summary>
      <p>Across all {coverage.total} register rows, {coverage.withDeclaredVersion} models have a declared version, {coverage.withRoutedApiVersion} have a routed API version and {coverage.withOwner} have a monitoring owner. A declared or routed version is a record. It does not mean that you can run the model here.</p>
    </details>
  </section>;
}

/** What the public list says about a definition: its name where it differs, the demo calculator a visitor can open for it, and the question it answers where one is recorded. */
function PublicEntry({ slug, name }: { slug: string; name: string }) {
  const entry = findEntry(slug);
  if (!entry) return null;
  return <>
    {entry.name !== name && <div className={`sm ${styles.name}`}>Public name: {entry.name}{DEMO_CALCULATOR && modelAvailability(slug) === "calculate" && ` · demo calculator ${DEMO_CALCULATOR.id} v${DEMO_CALCULATOR.version}`}</div>}
    {entry.question && <div className={`sm ${styles.name}`}>Answers: {entry.question}</div>}
  </>;
}

/** #1541: the register's label and declared versions for one row. A routed API version is named only where the register lists one. */
function RegisterCells({ slug }: { slug: string }) {
  const record = registerRecordFor(slug);
  return <>
    <td className={styles.evidence}><RegisterChip chip={record.evidence.headline} />
      {record.stateLabel && <div className="sm">{record.stateLabel}</div>}
      {record.evidence.pairs.length > 0 && <div className="sm">{record.evidence.pairs.length === 1 ? "A registered study disagrees" : `${record.evidence.pairs.length} registered studies disagree`}</div>}</td>
    <td>{!record.loaded ? "Versions not loaded" : record.versions.length ? `${record.versions.length} declared version${record.versions.length === 1 ? "" : "s"}` : "No declared version"}
      {record.routedApiVersions.length > 0 && <div className="sm">Routed API version: <span className="mono">{record.routedApiVersions.join(", ")}</span></div>}</td>
  </>;
}

/** G02-S07: what the results link opens and the label its result carries, known before opening. */
function ResultsCells({ slug, name }: { slug: string; name: string }) {
  const link = resultsLinkFor(slug);
  return <>
    <td className={styles.results}><div>{link.opens}</div><Link href={resultsHref(slug)} aria-label={`Open results for ${name}`}>Open results</Link></td>
    <td className={link.kinds.length ? undefined : styles.none}>{link.kinds.length ? <span className="row">{link.kinds.map((kind, index) => <span key={kind} className="row">{index > 0 && "or "}<ResultKindLabel kind={kind} /></span>)}</span> : "No run"}</td>
  </>;
}
