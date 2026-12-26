import Link from "next/link";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { Catalogue } from "@/components/m8/catalogue";
import { Registry } from "@/components/m8/registry";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import { definitions, findDefinition } from "@/lib/m8/catalogue";
import { CALCULATOR_SLUG, DEMO_CALCULATOR, MODEL_AVAILABILITY, SAMPLE_SLUG, persistedRunHref, resultsHref } from "@/lib/m8/model-results";
import { findEntry } from "@/lib/site/inventory";

export const metadata = { title: "Model registry — GeFi" };

const SOURCES = [
  { id: "catalogue", href: "/models", label: "Repository catalogue" },
  { id: "demo", href: "/models?source=demo", label: "Demo workspace" },
  { id: "persisted", href: "/models?source=persisted", label: "Tenant workspace" },
];

export default async function RegistryPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] : undefined;
  const project = value("project");
  const source = value("source") ?? (project || value("class") ? "demo" : "catalogue");
  return <Shell project={project === "PRJ-014" ? "Atlas Runway Plan" : project === "PRJ-011" ? "SME Credit Pilot" : project === "PRJ-016" ? "Synthetic Ledger Study" : "All demo projects"} active="registry" crumbs={["Models", "Registry"]}>
    <div className="ph"><h1>Model registry</h1></div>
    <nav className="otabs" aria-label="Registry source">
      {SOURCES.map(tab => <Link key={tab.id} href={tab.href} style={{ minHeight: 44 }} className={source === tab.id ? "on" : undefined} aria-current={source === tab.id ? "page" : undefined}>{tab.label}</Link>)}
    </nav>
    {source === "catalogue" ? <>
        <RegistrySummary />
        <Catalogue query={value("q") ?? ""} family={value("family") ?? ""} evidence={value("evidence") ?? ""} availability={value("availability") ?? ""} />
      </>
      : source === "demo" ? <>
        <RegistrySummary definitionsElsewhere />
        <Registry source="demo" query={{ q: value("q"), class: value("class"), project, sort: value("sort") }} />
      </>
      : <><div role="status"><StatePanel title="Persisted registry unavailable" tone="warning" action={{ href: persistedRunHref(), label: "Check saved runs" }}>This page cannot read saved models, versions or capabilities. The list is empty because nothing was read, not because you have no models. No demo model is shown in its place.</StatePanel></div>
        <p className="sm">Models saved in a project are on the authorized models page. You need to sign in and have access to the project.</p>
        <div><Link className="btn" style={{ minHeight: 44 }} href="/workspace/models">Open authorized models</Link></div></>}
    <DeveloperViewLinks screens={["mine", "version"]} />
  </Shell>;
}

/** What a visitor can open, the calculator first. Names and questions come from the public list, IDs from the demo list and the catalogue. */
function RegistrySummary({ definitionsElsewhere = false }: { definitionsElsewhere?: boolean }) {
  const runway = findEntry(CALCULATOR_SLUG), reference = findDefinition(CALCULATOR_SLUG), sample = findEntry(SAMPLE_SLUG);
  return <section className="card col" aria-labelledby="registry-summary">
    <h2 id="registry-summary">What you can open</h2>
    {DEMO_CALCULATOR && runway && reference ? <>
      <div className="row"><h3 className="b">{runway.name}</h3><span className="chip ok" style={{ fontSize: 12 }}>{MODEL_AVAILABILITY.calculate}</span></div>
      <p>{runway.question}</p>
      <p className="sm mu">Demo, local calculation with the demo calculator {DEMO_CALCULATOR.id} v{DEMO_CALCULATOR.version}. Research reference: {reference.name} ({reference.experimentId}). The evidence recorded for the reference does not cover the calculator.</p>
      <Link className="btn p" style={{ minHeight: 44, alignSelf: "flex-start" }} href={DEMO_CALCULATOR.href}>Open the calculator</Link>
    </> : <p>No demo model can be calculated in this workspace.</p>}
    <dl className="kvs">
      {sample && <><dt>Sample to read</dt>
        <dd>{sample.name}. {sample.question} One published sample on synthetic data; no run can be started.
          <div><Link style={{ display: "inline-flex", alignItems: "center", minHeight: 44, textDecoration: "underline" }} href={resultsHref(SAMPLE_SLUG)}>Read the {sample.name} sample</Link></div></dd></>}
      {definitionsElsewhere && <><dt>Research definitions</dt>
        <dd>{definitions.length} repository definitions, the same as the public catalogue; choose Repository catalogue to browse them</dd></>}
      <dt>Saved models</dt>
      <dd>None shown. This page does not read saved models, so this is not a count of zero. <Link style={{ textDecoration: "underline" }} href="/workspace/models">Authorized models</Link> lists them for people with access to the project.</dd>
    </dl>
  </section>;
}
