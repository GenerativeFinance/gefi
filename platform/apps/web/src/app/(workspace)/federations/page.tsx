import { DataWorkbench } from "@/components/m8/data-workbench";
import { FederationReadiness } from "@/components/m8/federation-readiness";
import { FederationExample } from "@/components/m8/federation-example";
import { FederationPreflightDisclosure } from "@/components/m8/federation-preflight-disclosure";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Federation readiness — GeFi" };

export default async function FederationRunPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const selected = typeof params.dataset === "string" ? params.dataset : undefined;
  return <Shell project="SME Credit Pilot" active="fed" crumbs={["SME Credit Pilot", "Advanced operations", "FED-03", "FR-118"]} role="Federation operator" axes={[{ icon: "db", label: "Data", value: "Demo metadata" }, { icon: "cpu", label: "Compute", value: "Simulated" }, { icon: "shield", label: "Verification", value: "Not integrated" }, { icon: "flag", label: "Environment", value: "Research" }]}>
    <div className="ph"><div><h1>Federation readiness</h1><p>See why the current metadata is blocked and who can resolve it. No live participant service is connected to this view.</p></div></div>
    <FederationReadiness selected={selected}/>
    <FederationExample/>
    <FederationPreflightDisclosure selected={selected} summary="Inspect the selected dataset version and its separate preflight">
      <DataWorkbench key={selected ?? "default"} view="federations" selected={selected}/>
    </FederationPreflightDisclosure>
  </Shell>;
}
