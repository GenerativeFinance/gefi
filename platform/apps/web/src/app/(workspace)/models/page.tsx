import Link from "next/link";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { Catalogue } from "@/components/m8/catalogue";
import { Registry } from "@/components/m8/registry";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import { definitions } from "@/lib/m8/catalogue";
import { persistedRunHref } from "@/lib/m8/model-results";
import { MODELS } from "@/lib/m8/model-workspace";

export const metadata = { title: "Model registry — GeFi" };

export default async function RegistryPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] : undefined;
  const project = value("project");
  const source = value("source") ?? (project || value("class") ? "demo" : "catalogue");
  return <Shell project={project === "PRJ-014" ? "Atlas Runway Plan" : project === "PRJ-011" ? "SME Credit Pilot" : project === "PRJ-016" ? "Synthetic Ledger Study" : "All demo projects"} active="registry" crumbs={["Models", "Registry"]}>
    <div className="ph"><h1>Model registry</h1></div>
    <nav className="row" aria-label="Registry source">
      <Link className="btn" href="/models" aria-current={source === "catalogue" ? "page" : undefined}>Repository catalogue</Link>
      <Link className="btn" href="/models?source=demo" aria-current={source === "demo" ? "page" : undefined}>Demo workspace</Link>
      <Link className="btn" href="/models?source=persisted" aria-current={source === "persisted" ? "page" : undefined}>Tenant workspace</Link>
    </nav>
    {source === "catalogue" ? <Catalogue query={value("q") ?? ""} family={value("family") ?? ""} evidence={value("evidence") ?? ""} />
      : source === "demo" ? <>
        <RegistrySummary />
        <Registry source="demo" query={{ q: value("q"), class: value("class"), project, sort: value("sort") }} />
      </>
      : <><div role="status"><StatePanel title="Persisted registry unavailable" tone="warning" action={{ href: persistedRunHref(), label: "Check saved runs" }}>This page cannot read saved models, versions or capabilities. The list is empty because nothing was read, not because you have no models. No demo model is shown in its place.</StatePanel></div>
        <p className="sm">Models saved in a project are on the authorized models page. You need to sign in and have access to the project.</p>
        <div><Link className="btn" style={{ minHeight: 44 }} href="/workspace/models">Open authorized models</Link></div></>}
    <DeveloperViewLinks screens={["mine", "version"]} />
  </Shell>;
}

/** What can be opened from each source; counts come from the catalogue and the demo model list. */
function RegistrySummary() {
  const calculable = MODELS.filter(model => model.capability === "local_fixture");
  return <section className="card col" aria-labelledby="registry-summary">
    <h2 id="registry-summary">What you can open</h2>
    <dl className="kvs">
      <dt>You can calculate with</dt>
      <dd>{calculable.length ? calculable.map(model => `${model.id} v${model.version} ${model.name}`).join(", ") + " (demo, local calculation)" : "— No demo model can be calculated in this workspace"}</dd>
      <dt>Research definitions</dt>
      <dd>{definitions.length} repository definitions, the same as the public catalogue; choose Repository catalogue to browse them</dd>
      <dt>Saved models</dt>
      <dd>None shown. This page does not read saved models, so this is not a count of zero. <Link href="/workspace/models">Authorized models</Link> lists them for people with access to the project.</dd>
    </dl>
  </section>;
}
