import Link from "next/link";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { Catalogue } from "@/components/m8/catalogue";
import { Registry } from "@/components/m8/registry";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";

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
    {source === "catalogue" ? <Catalogue query={value("q") ?? ""} family={value("family") ?? ""} />
      : source === "demo" ? <Registry source="demo" query={{ q: value("q"), class: value("class"), project, sort: value("sort") }} />
      : <StatePanel title="Persisted registry unavailable" tone="warning" action={{href:"/workspace/access",label:"Check authorized workspace access"}}>The authenticated model-version and capability service is unavailable.</StatePanel>}
    <DeveloperViewLinks screens={["mine", "version"]} />
  </Shell>;
}
