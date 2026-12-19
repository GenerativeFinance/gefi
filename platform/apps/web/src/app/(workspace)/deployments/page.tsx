import { DeploymentPreview } from "@/components/m8/deployment-preview";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { deploymentState, type ContextQuery } from "@/lib/m8/operation-context";
import { StatePanel } from "@/components/m8/state-panel";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Deployment release and recovery — GeFi" };

export default async function DeploymentPage({ searchParams }: { searchParams: Promise<ContextQuery> }) {
  const selected = deploymentState((await searchParams).state);
  return <Shell project="SME Credit Pilot" active="deploy" crumbs={["SME Credit Pilot", "Operations", "DEP-009"]} role="Model builder" axes={[{ icon: "db", label: "Data", value: "Demo metadata · freshness issue" }, { icon: "cpu", label: "Compute", value: "Simulated service" }, { icon: "shield", label: "Verification", value: "Not integrated" }, { icon: "flag", label: "Environment", value: "Paper" }]}>
    <div className="ph"><div><h1>Deployment release and recovery</h1><p>Inspect the affected result, immutable release limits and next operational decision. Live operations are unavailable.</p></div></div>
    <>{selected ? <DeploymentPreview key={selected} initialState={selected}/> : <StatePanel title="Deployment example unavailable" tone="warning" action={{href:"/deployments",label:"Choose the starting example"}}>The requested state is unknown or repeated. No different deployment was substituted.</StatePanel>}</>
    <DeveloperViewLinks screens={["release", "env", "live", "monitor"]} />
  </Shell>;
}
