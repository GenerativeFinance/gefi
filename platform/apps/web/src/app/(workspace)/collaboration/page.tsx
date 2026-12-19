import { ModuleWorkbench } from "@/components/m8/module-workbench";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { Shell } from "@/components/m8/shell";
export const metadata = { title: "Project collaboration — GeFi" };

export default function CollaborationPage() {
  return <Shell project="Atlas Runway Plan" active="collab" crumbs={["Northwind Analytics", "Projects", "Collaboration"]}>
    <div className="ph"><div><h1>Projects and source-linked collaboration</h1><p>Inspect fictional project scope and prepare unsubmitted drafts. Current service identity and grants are checked separately.</p></div></div>
    <ModuleWorkbench key="collaboration" view="collaboration" />
    <DeveloperViewLinks screens={["assign"]} />
  </Shell>;
}
