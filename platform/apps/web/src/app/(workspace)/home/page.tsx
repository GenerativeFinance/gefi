import { WorkspaceOverview } from "@/components/m8/workspace-overview";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { Shell } from "@/components/m8/shell";
export const metadata = { title: "Home — GeFi" };

export default function HomePage() {
  return <Shell project="Atlas Runway Plan" active="home" crumbs={["Northwind Analytics", "Home"]}>
    <div className="ph"><div><h1>Home</h1><p>Run the sample model, continue a run, or build a report from one. This is a demo workspace: its records are fictional.</p></div></div>
    <WorkspaceOverview />
    <DeveloperViewLinks screens={["overview"]} />
  </Shell>;
}
