import Form from "next/form";
import Link from "next/link";
import { definitions, families, filterDefinitions } from "@/lib/m8/catalogue";
import { resultsHref, resultsLinkFor } from "@/lib/m8/model-results";
import { ResultKindLabel } from "./result-kind-label";
import { StatePanel } from "./state-panel";

export function Catalogue({ query, family }: { query: string; family: string }) {
  const rows = filterDefinitions(query, family);
  return <section className="card col" aria-labelledby="catalogue-heading">
    <h2 id="catalogue-heading">Model specifications</h2>
    <p>Browse research definitions from the repository. The version and capability service is unavailable.</p>
    <Form key={JSON.stringify([query, family])} action="/models" className="row">
      <label className="col">Search specifications
        <input className="btn" name="q" type="search" maxLength={120} defaultValue={query} />
      </label>
      <label className="col">Source category
        <select name="family" className="btn" defaultValue={family}>
          <option value="">All categories</option>
          {families.map(value => <option key={value}>{value}</option>)}
          {family && !families.includes(family) && <option value={family}>Unknown category</option>}
        </select>
      </label>
      <button className="btn p">Apply catalogue filters</button>
      {(query || family) && rows.length > 0 && <Link className="btn" href="/models">Clear catalogue filters</Link>}
    </Form>
    <p role="status">{rows.length} of {definitions.length} specifications</p>
    {rows.length ? <div className="tw" tabIndex={0} role="region" aria-label="Model specifications table">
      <table className="tbl">
        <caption>Repository definitions by experiment ID and original category</caption>
        <thead><tr><th scope="col">Model definition</th><th scope="col">Source category</th><th scope="col">Version availability</th><th scope="col">Results link opens</th><th scope="col">Result kind</th></tr></thead>
        <tbody>{rows.map(model => <tr key={model.id}>
          <th scope="row"><Link href={`/models/${model.slug}`}>{model.name}</Link><div className="sm mono">{model.experimentId}</div></th>
          <td>{model.category}</td><td>Unavailable</td>
          <ResultsCells slug={model.slug} name={model.name} />
        </tr>)}</tbody>
      </table>
    </div> : <StatePanel title="No matching specifications" action={{ href: "/models", label: "Clear catalogue filters" }}>Search by name, slug or experiment ID, or clear the filters. This is an empty filter result, not a service failure.</StatePanel>}
  </section>;
}

/** G02-S07: what the results link opens and the label its result carries, known before opening. */
function ResultsCells({ slug, name }: { slug: string; name: string }) {
  const link = resultsLinkFor(slug);
  return <>
    <td><div>{link.opens}</div><Link href={resultsHref(slug)} aria-label={`Open results for ${name}`}>Open results</Link></td>
    <td>{link.kinds.length ? <span className="row">{link.kinds.map((kind, index) => <span key={kind} className="row">{index > 0 && "or "}<ResultKindLabel kind={kind} /></span>)}</span> : "None"}</td>
  </>;
}
