import { Fragment } from "react";
import Link from "next/link";
import { journeyQuery } from "@/lib/m8/model-workspace";
import { persistedRunHref, resultsHref } from "@/lib/m8/model-results";
import { RESULT_KINDS, RESULT_KIND_ORDER, type ResultKind } from "@/lib/m8/result-kind";
import { ResultKindLabel } from "./result-kind-label";

const demo = journeyQuery("RUN-2291");
/** One example per label; the authorized example shows that saved runs are not connected. */
const EXAMPLES: Record<ResultKind, { href: string; label: string }> = {
  historical_study: { href: "/models/fund-cash-flow-modeler", label: "See a specification page" },
  research_specification: { href: resultsHref("fund-cash-flow-modeler"), label: "See what its results page shows" },
  demo_fixture: { href: `/scenarios?${demo}`, label: "Open the demo comparison" },
  browser_local: { href: `/models/builder?${demo}`, label: "Calculate in the builder" },
  authorized_run: { href: persistedRunHref("RUN-2301"), label: "Check saved runs" },
};

/** G02-S06: the five result labels, their rule and their behaviour, disclosed on demand on result routes. */
export function ResultKindsGuide() {
  return <details className="card col" id="result-kinds">
    <summary className="b">What kind of result is this? The five result labels</summary>
    <div className="col">
      <p>Every result in GeFi carries one of five labels, in words, next to its title and in the context bar. The label says where the numbers came from, who can see them and whether they survive a reload. Colour is never the only signal.</p>
      <p>When two results are compared, each keeps its own label; a comparison of a browser-local run with a demo fixture is itself browser-local, and so is an authorized run compared with a browser-local run. A result with no known source shows no numbers and is never shown under a guessed label.</p>
      <div className="g3">{RESULT_KIND_ORDER.map(kind => {
        const info = RESULT_KINDS[kind];
        const example = EXAMPLES[kind];
        return <article key={kind} className="card col" aria-labelledby={`kind-${kind}`}>
          <h3 id={`kind-${kind}`}>{info.label}</h3>
          <div className="row"><ResultKindLabel kind={kind} /><span className="chip ol">{info.tag}</span></div>
          <dl className="kvs">{info.rows.map(([term, value]) => <Fragment key={term}><dt>{term}</dt><dd>{value}</dd></Fragment>)}</dl>
          <Link className="btn wrap" href={example.href} aria-label={`${example.label}, ${info.label}`}>{example.label}</Link>
        </article>;
      })}</div>
      <div className="tw" tabIndex={0} role="region" aria-label="Label behaviour across the journey">
        <table className="tbl">
          <caption>Label behaviour across the journey</caption>
          <thead><tr><th scope="col">Label</th><th scope="col">Chip text</th><th scope="col">Privacy scope</th><th scope="col">Survives reload</th><th scope="col">Review and report allowed</th><th scope="col">Export</th></tr></thead>
          <tbody>{RESULT_KIND_ORDER.map(kind => {
            const info = RESULT_KINDS[kind];
            return <tr key={kind}><th scope="row">{info.label}</th><td>{info.chipText}</td><td>{info.privacyScope}</td><td>{info.survivesReload}</td><td>{info.reviewAllowed}</td><td>{info.export}</td></tr>;
          })}</tbody>
        </table>
      </div>
    </div>
  </details>;
}
