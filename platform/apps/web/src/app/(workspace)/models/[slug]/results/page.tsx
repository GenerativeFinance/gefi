import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell, type Axis } from "@/components/m8/shell";
import { RenewableResultView } from "@/components/m8/renewable-result-view";
import { FocusHeading } from "@/components/m8/focus-heading";
import { ResultKindLabel } from "@/components/m8/result-kind-label";
import { ResultKindsGuide } from "@/components/m8/result-kinds-guide";
import { StatePanel } from "@/components/m8/state-panel";
import { initialRuns, journeyQuery, signedUsd, summarizeRun } from "@/lib/m8/model-workspace";
import { RUNWAY_METHOD_HREF, WORKED_EXAMPLE } from "@/lib/m8/learning-context";
import { registerRecordFor } from "@/lib/m8/model-register-record";
import { DEFAULT_RUN, SAMPLE_EVALUATION, persistedRunHref, resolveModelResults, type ResultsQuery } from "@/lib/m8/model-results";
import { AUTHORIZED_VS_LOCAL, RESULT_KINDS } from "@/lib/m8/result-kind";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function resolve({ params, searchParams }: Props) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  // A repeated parameter is present but invalid, never absent: "" is not the demo source and fails the run ID rule.
  const value = (key: string) => Array.isArray(query[key]) ? "" : query[key];
  const resultsQuery: ResultsQuery = { source: value("source"), run: value("run") };
  return resolveModelResults(slug, resultsQuery);
}

export async function generateMetadata(props: Props) {
  const result = await resolve(props);
  if (!result) return { title: "Model not found — GeFi" };
  const title = result.view === "recorded" ? "Renewable project results"
    : result.view === "saved_runs_unavailable" ? "Authorized run"
    : `${result.definition.name} results`;
  return { title: `${title} — GeFi` };
}

const demoHref = `/models/builder?${journeyQuery(DEFAULT_RUN)}`;
const axes = (data: string, compute: string): Axis[] => [
  { icon: "db", label: "Data", value: data },
  { icon: "cpu", label: "Compute", value: compute },
  { icon: "flag", label: "Environment", value: "Research" },
];

function NextActions({ links }: { links: { href: string; label: string }[] }) {
  return <nav aria-label="Next actions" className="row">
    {links.map(link => <Link key={link.href + link.label} className="btn" href={link.href}>{link.label}</Link>)}
  </nav>;
}
const REGISTRY = { href: "/models", label: "Back to the registry" };

/** `focus`: opening results moves focus to the h1 (S07/S08); alert views focus their alert heading instead. */
function Heading({ title, lede, label, focus = false }: { title: string; lede: string; label?: ReactNode; focus?: boolean }) {
  const describedBy = label ? "result-kind-label" : undefined;
  return <div className="ph"><div className="col">
    {focus ? <FocusHeading level={1} describedBy={describedBy}>{title}</FocusHeading> : <h1 aria-describedby={describedBy}>{title}</h1>}
    {label && <div>{label}</div>}
    <p>{lede}</p>
  </div></div>;
}

export default async function ModelResults(props: Props) {
  const result = await resolve(props);
  if (!result) notFound();
  const { definition } = result;
  const crumbs = ["Models", definition.name, "Results"];

  if (result.view === "recorded") return <Shell active="registry" project="All demo projects" crumbs={["Models", "Renewable Project Modeler", "Recorded results"]}
    axes={[{ icon: "db", label: "Data", value: "Public synthetic fixtures" }, { icon: "cpu", label: "Compute", value: "Recorded outputs" }, { icon: "flag", label: "Environment", value: "Research" }]}>
    <div className="ph"><div><h1>Renewable project results</h1><p>Review modeled energy, signed electricity cash and financing limits against their exact recorded case.</p></div></div>
    <Suspense fallback={<p role="status">Loading and checking the selected public evidence…</p>}><RenewableResultView /></Suspense>
  </Shell>;

  if (result.view === "specification") {
    const back = { href: `/models/${definition.slug}`, label: "Back to the definition" };
    const { reference } = result;
    const kind = RESULT_KINDS.research_specification;
    const studies = registerRecordFor(definition.slug).evidence.items.length;
    return <Shell active="registry" crumbs={crumbs}
      axes={axes(reference ? kind.label : kind.chipText, "None")}>
      {/* The chip text ends in “no result”, so a definition with recorded results carries the label name only. */}
      <Heading focus title={`${definition.name} results`} label={reference
        ? <span id="result-kind-label" className="chip ol" data-result-kind={kind.kind}>{kind.label}</span>
        : <ResultKindLabel kind="research_specification" id="result-kind-label" />}
        lede="What this results page can show for a research definition." />
      {reference ? <StatePanel title={reference.opens} action={reference}>
        {definition.name} ({definition.experimentId}) is a research definition. This site shows recorded results for it, made with synthetic data. They are not a run of yours, so this page has no run results, no run history and no chart of its own.
      </StatePanel> : <StatePanel title="No results for a research specification" action={{ href: demoHref, label: "Open the runway result" }}>
        {definition.name} ({definition.experimentId}) is a research definition. {studies
          ? <>This page has no run and no run history to open for it. This is not zero and not an error. Rows recorded in tests stand on the page of the model. The evidence register lists {studies === 1 ? "one experiment or study" : `${studies} experiments and studies`} for it, each with its own outcome.</>
          : <>No run and no run history is recorded for it. This is “none exist”, not zero and not an error. Recorded rows, if there are any, stand on the page of the model.</>}
      </StatePanel>}
      <NextActions links={reference ? [back, { href: demoHref, label: "Open the runway result" }, REGISTRY]
        : [...studies ? [{ href: `${back.href}#register-heading`, label: "Read its experiments and studies" }] : [], back, REGISTRY]} />
      <ResultKindsGuide />
    </Shell>;
  }

  if (result.view === "sample") return <Shell active="registry" crumbs={crumbs} axes={axes("Synthetic calibration sample", "Recorded sample")}>
    <Heading focus title={`${definition.name} results`} label={<ResultKindLabel kind="demo_fixture" id="result-kind-label" />}
      lede="This model has a published sample evaluation, not a working model." />
    <StatePanel title="A sample evaluation, not your results" action={{ href: SAMPLE_EVALUATION.href, label: "Open the sample evaluation" }}>
      {definition.name} has one published sample, {SAMPLE_EVALUATION.id}, on synthetic calibration data. It is shown read-only with its own period and metric definitions. No borrower data is requested and no run can be started.
    </StatePanel>
    <NextActions links={[REGISTRY]} />
    <ResultKindsGuide />
  </Shell>;

  if (result.view === "calculator") {
    const fixture = initialRuns().find(run => run.id === result.run);
    const summary = fixture && summarizeRun(fixture);
    return <Shell active="registry" project="Atlas Runway Plan" crumbs={crumbs} axes={axes(RESULT_KINDS[result.kind].chipText, "Local calculation")}>
      <Heading focus title={`${definition.name} results`} label={<ResultKindLabel kind={result.kind} id="result-kind-label" />}
        lede={`This address opens the ${WORKED_EXAMPLE.modelId} v${WORKED_EXAMPLE.modelVersion} demo calculator. It is not the ${definition.experimentId} model, and no mapping between them is verified.`} />
      <section className="card col" aria-labelledby="calculator-heading">
        <h2 id="calculator-heading">Cash-flow & runway results open on the selected run</h2>
        <p>Its results are the selected run of MDL-0007 v1.3: outcome, period, units, changed inputs, baseline, chart and table. You choose to open it; this page does not redirect on its own.</p>
        <dl className="kvs">
          <dt>Selected run</dt><dd><code>{result.run}</code>{fixture ? ` · ${fixture.scenario}` : ""}</dd>
          <dt>Result kind</dt><dd>{RESULT_KINDS[result.kind].label}</dd>
          {summary ? <>
            <dt>Closing cash, Dec 2028</dt><dd>{signedUsd(summary.closing)} USD</dd>
            <dt>Runway</dt><dd>{summary.runway} months</dd>
          </> : <>
            <dt>Figures</dt><dd>— Calculated in a browser tab; only that tab can show them, if the run is still kept there.</dd>
          </>}
        </dl>
        <Link className="btn p" href={result.href}>Open the selected result</Link>
        <Link className="btn" href={RUNWAY_METHOD_HREF}>Read how {WORKED_EXAMPLE.modelId} v{WORKED_EXAMPLE.modelVersion} is calculated</Link>
      </section>
      <NextActions links={[REGISTRY]} />
      <ResultKindsGuide />
    </Shell>;
  }

  if (result.view === "run_unresolved") return <Shell active="registry" project="Atlas Runway Plan" crumbs={crumbs} axes={axes("Run not resolved", "None")}>
    <Heading title={`${definition.name} results`} lede="The address names a run this page cannot open." />
    <section className="card col" role="alert" aria-labelledby="unresolved-heading">
      <FocusHeading id="unresolved-heading">Run not resolved</FocusHeading>
      <p>{result.run ? <>This view cannot open or authorize <code>{result.run}</code>.</> : "The address does not name a valid run ID, so this view cannot open or authorize it."} Nothing else is shown in its place.</p>
      <Link className="btn" href={persistedRunHref(result.run ?? undefined)}>Check saved runs</Link>
    </section>
    <NextActions links={[{ href: demoHref, label: "Open the demo result" }, REGISTRY]} />
    <ResultKindsGuide />
  </Shell>;

  // G02-S16: this page has no project, so it cannot look a run up; no figures sit under an authorized label.
  return <Shell active="registry" project="Atlas Runway Plan" crumbs={["Models", definition.name, "Authorized run"]} axes={axes("No saved run opened", "None")}>
    <Heading title="Authorized run" lede="A saved run opens with the same result after reload or on another device, for people who have access to the project." />
    <section className="card col" role="alert" aria-labelledby="saved-runs-heading">
      <FocusHeading id="saved-runs-heading">This page cannot open saved runs</FocusHeading>
      <p>A saved run is found inside its project, and this address names no project. Nothing was put in its place. {result.run
        ? <>No values are shown for <code>{result.run}</code>.</>
        : result.runSupplied ? "The address does not name a valid run ID. No values are shown." : "No values are shown."}</p>
      <dl className="kvs">
        <dt>Saved runs</dt><dd>Cannot be opened on this page</dd>
        <dt>Values shown</dt><dd>None. Nothing was put in their place</dd>
        <dt>What works on this page</dt><dd>Demo and browser-local results</dd>
      </dl>
      <Link className="btn p" href={demoHref}>Open the demo result</Link>
      <p className="sm mu">The demo result is <code>{DEFAULT_RUN}</code>, labelled {RESULT_KINDS.demo_fixture.label}.</p>
      <Link className="btn" href="/reviews/cash">Open authorized cash runs</Link>
      <p className="sm mu">That page reads exact cash runs stored for a project. You need access to the project. They are a different calculation from the {WORKED_EXAMPLE.modelId} demo.{result.run ? " We have not checked whether the run you asked for is there." : ""}</p>
    </section>
    <section className="card col" aria-labelledby="authorized-difference">
      <h2 id="authorized-difference">How an authorized run differs from a browser-local run</h2>
      <div className="tw" tabIndex={0} role="region" aria-label="Behaviour table: browser-local run and authorized run">
        <table className="tbl">
          <caption>What an authorized run is meant to do. This page cannot open one</caption>
          <thead><tr><th scope="col">Behaviour</th><th scope="col">Browser-local run</th><th scope="col">Authorized run</th></tr></thead>
          <tbody>{AUTHORIZED_VS_LOCAL.map(([behaviour, local, authorized]) => <tr key={behaviour}>
            <th scope="row">{behaviour}</th><td>{local}</td><td>{authorized}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    <NextActions links={[{ href: "/models", label: "Open the registry" }]} />
    <ResultKindsGuide />
  </Shell>;
}
