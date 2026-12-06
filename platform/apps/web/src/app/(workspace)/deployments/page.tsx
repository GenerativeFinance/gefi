import { DeploymentPreview } from "@/components/m8/deployment-preview";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Deployment release and recovery — GeFi" };

export default function DeploymentPage() {
  return <Shell project="SME Credit Pilot" active="deploy" crumbs={["SME Credit Pilot", "Operations", "DEP-009"]} role="Model builder" axes={[{ icon: "db", label: "Data", value: "Demo metadata · freshness issue" }, { icon: "cpu", label: "Compute", value: "Simulated service" }, { icon: "shield", label: "Verification", value: "Not integrated" }, { icon: "flag", label: "Environment", value: "Paper" }]}>
    <div className="ph"><div><h1>Deployment release and recovery</h1><p>Inspect the affected result, immutable release limits and next operational decision. Live operations are unavailable.</p></div></div>
    <DeploymentPreview/>
  </Shell>;
}
