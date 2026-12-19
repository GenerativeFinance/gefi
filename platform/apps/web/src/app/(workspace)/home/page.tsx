import { WorkspaceOverview } from "@/components/m8/workspace-overview";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { Shell } from "@/components/m8/shell";
export const metadata = { title: "Home — GeFi" };

export default function HomePage() {
  return <Shell project="Atlas Runway Plan" active="home" crumbs={["Northwind Analytics", "Home"]}>
    <div className="ph"><div><h1>Home</h1><p>Atlas Runway Plan · PRJ-014 · demo workspace. Open a local sample or check a permitted service project separately.</p></div></div>
    <WorkspaceOverview />
    <DeveloperViewLinks screens={["overview"]} />
  </Shell>;
}
