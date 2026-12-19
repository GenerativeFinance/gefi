import { ModuleWorkbench } from "@/components/m8/module-workbench";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { Shell } from "@/components/m8/shell";
import { G08Screen } from "@/components/m8/g08-screen";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Project collaboration — GeFi" };

// G08-S10 (platform/docs/design/g01-g10/g08-reports.md) adds the project board above the existing workbench.
export default async function CollaborationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="collab" crumbs={["Northwind Analytics", "Projects", "Collaboration"]}>
    <div className="ph"><div><h1>Projects and source-linked collaboration</h1><p>Inspect fictional project scope and prepare unsubmitted drafts. Current service identity and grants are checked separately.</p></div></div>
    <G08Screen screenKey="collab" screen={g08Screen("collab")} initialState={typeof state === "string" ? state : undefined} embedded={{ title: "PRJ-014 · project board", id: "project-board" }} />
    <ModuleWorkbench key="collaboration" view="collaboration" />
    <DeveloperViewLinks screens={["assign"]} />
  </Shell>;
}
