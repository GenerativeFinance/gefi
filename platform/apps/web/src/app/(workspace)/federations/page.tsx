import { DataWorkbench } from "@/components/m8/data-workbench";
import { FederationReadiness } from "@/components/m8/federation-readiness";
import { FederationExample } from "@/components/m8/federation-example";
import { FederationPreflightDisclosure } from "@/components/m8/federation-preflight-disclosure";
import { SharingRoutesView } from "@/components/m8/sharing-routes-view";
import { Shell } from "@/components/m8/shell";
import { SERVICE_STATEMENT } from "@/lib/m8/federation-service-statement";

export const metadata = { title: "Federation readiness — GeFi" };

export default async function FederationRunPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const selected = typeof params.dataset === "string" ? params.dataset : undefined;
  return <Shell project="SME Credit Pilot" active="fed" crumbs={["SME Credit Pilot", "Advanced operations", "FED-03", "FR-118"]} role="Federation operator" axes={[{ icon: "db", label: "Data", value: "Demo metadata" }, { icon: "cpu", label: "Compute", value: "Simulated" }, { icon: "shield", label: "Verification", value: "Not integrated" }, { icon: "flag", label: "Environment", value: "Research" }]}>
    <div className="ph"><div><h1>Federation readiness</h1><p>See why the current metadata is blocked and who can resolve it. No live participant service is connected to this view.</p></div></div>
    <p className="sm" style={{ maxWidth: "72ch" }} data-testid="federation-routes-note">A federated round is one of three ways to share a result between institutions, and the most complex. None of the three has a product flow between institutions. The comparison is further down this page.</p>
    <FederationReadiness selected={selected}/>
    {/* #1578: what the product itself states and enforces. Server-rendered text; this page reads no round and starts nothing. */}
    <section className="card col" aria-labelledby="fed-service-heading" data-testid="federation-service-statement" style={{ gap: 10, minWidth: 0 }}>
      <h2 id="fed-service-heading" className="b">{SERVICE_STATEMENT.heading}</h2>
      <blockquote className="sm" style={{ margin: 0, paddingLeft: 12, borderLeft: "3px solid var(--ln)", maxWidth: "72ch" }} data-testid="federation-privacy-claim">{SERVICE_STATEMENT.claim}</blockquote>
      <p className="xs mu2" style={{ maxWidth: "72ch" }}>{SERVICE_STATEMENT.source}</p>
      <ul className="sm" style={{ maxWidth: "72ch", paddingLeft: 18, listStyle: "disc" }}>
        {SERVICE_STATEMENT.enforced.map((line) => <li key={line}>{line}</li>)}
        <li>{SERVICE_STATEMENT.ownerDecision}</li>
        {SERVICE_STATEMENT.pageLimits.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </section>
    <p className="sm" style={{ maxWidth: "72ch" }} data-testid="federation-routes-pointer">Is one agreed figure from each institution enough? <a href="#sharing-routes" style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }}>Compare the three routes</a></p>
    <FederationExample/>
    <SharingRoutesView/>
    <FederationPreflightDisclosure selected={selected} summary="Inspect the selected dataset version and its separate preflight">
      <DataWorkbench key={selected ?? "default"} view="federations" selected={selected}/>
    </FederationPreflightDisclosure>
  </Shell>;
}
