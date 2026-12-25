import Form from "next/form";
import Link from "next/link";
import { definitions, families } from "@/lib/m8/catalogue";
import { definitionHref, filterDefinitionsByEvidence, isEvidenceFilter, readCatalogueFilters, workspaceEvidenceOptions } from "@/lib/m8/model-register-filter";
import { registerCoverage, registerRecordFor } from "@/lib/m8/model-register-record";
import { resultsHref, resultsLinkFor } from "@/lib/m8/model-results";
import { RegisterChip } from "./model-register-record";
import { ResultKindLabel } from "./result-kind-label";
import { StatePanel } from "./state-panel";

export function Catalogue({ query, family, evidence }: { query: string; family: string; evidence: string }) {
  const rows = filterDefinitionsByEvidence(query, family, evidence);
  const filters = readCatalogueFilters({ q: query, family, evidence });
  const coverage = registerCoverage();
  const unknownEvidence = evidence !== "" && !isEvidenceFilter(evidence);
  const active = Boolean(query || family || evidence);
  const applied = JSON.stringify([query, family, evidence]);
  return <section className="card col" aria-labelledby="catalogue-heading">
    <h2 id="catalogue-heading">Model specifications</h2>
    <p>Browse research definitions from the repository. The version and capability service is unavailable.</p>
    {/* The fields, not the form, are keyed by the applied filters: they always show what is applied, and the button keeps focus. */}
    <Form action="/models" className="row">
      <label className="col">Search specifications
        <input key={applied} className="btn" name="q" type="search" maxLength={120} defaultValue={query} />
      </label>
      <label className="col">Source category
        <select key={applied} name="family" className="btn" defaultValue={family}>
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
      <button className="btn p">Apply catalogue filters</button>
      {active && rows.length > 0 && <Link className="btn" href="/models">Clear catalogue filters</Link>}
    </Form>
    <p role="status">{rows.length} of {definitions.length} specifications</p>
    <p className="sm">Across all {coverage.total} register rows, {coverage.withDeclaredVersion} models have a declared version, {coverage.withRoutedApiVersion} have a routed API version and {coverage.withOwner} have a monitoring owner. A declared or routed version is a record. It does not mean that you can run the model here.</p>
    {rows.length ? <div className="tw" tabIndex={0} role="region" aria-label="Model specifications table">
      <table className="tbl">
        <caption>Repository definitions by experiment ID and original category</caption>
        <thead><tr><th scope="col">Model definition</th><th scope="col">Source category</th><th scope="col">Recorded evidence</th><th scope="col">Declared versions</th><th scope="col">Run from this page</th><th scope="col">Results link opens</th><th scope="col">Result kind</th></tr></thead>
        <tbody>{rows.map(model => <tr key={model.id}>
          <th scope="row"><Link href={definitionHref(model.slug, filters)}>{model.name}</Link><div className="sm mono">{model.experimentId}</div></th>
          <td>{model.category}</td>
          <RegisterCells slug={model.slug} /><td>Unavailable</td>
          <ResultsCells slug={model.slug} name={model.name} />
        </tr>)}</tbody>
      </table>
    </div> : <StatePanel title="No matching specifications" action={{ href: "/models", label: "Clear catalogue filters" }}>{unknownEvidence && "The evidence filter in this address is not one the register uses, so nothing matches it. "}Search by name, slug or experiment ID, or clear the filters. This is an empty filter result, not a service failure.</StatePanel>}
  </section>;
}

/** #1541: the register's label and declared versions for one row. A routed API version is named only where the register lists one. */
function RegisterCells({ slug }: { slug: string }) {
  const record = registerRecordFor(slug);
  return <>
    <td><RegisterChip chip={record.evidence.headline} />
      {record.stateLabel && <div className="sm">{record.stateLabel}</div>}
      {record.evidence.pairs.length > 0 && <div className="sm">{record.evidence.pairs.length === 1 ? "A registered study disagrees" : `${record.evidence.pairs.length} registered studies disagree`}</div>}</td>
    <td>{!record.loaded ? "Not loaded" : record.versions.length ? `${record.versions.length} declared` : "None declared"}
      {record.routedApiVersions.length > 0 && <div className="sm">Routed API version: <span className="mono">{record.routedApiVersions.join(", ")}</span></div>}</td>
  </>;
}

/** G02-S07: what the results link opens and the label its result carries, known before opening. */
function ResultsCells({ slug, name }: { slug: string; name: string }) {
  const link = resultsLinkFor(slug);
  return <>
    <td><div>{link.opens}</div><Link href={resultsHref(slug)} aria-label={`Open results for ${name}`}>Open results</Link></td>
    <td>{link.kinds.length ? <span className="row">{link.kinds.map((kind, index) => <span key={kind} className="row">{index > 0 && "or "}<ResultKindLabel kind={kind} /></span>)}</span> : "None"}</td>
  </>;
}
