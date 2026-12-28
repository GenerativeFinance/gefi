import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { AuditActivityReader } from "@/components/m8/audit-activity-reader";
import { AuditActivityLimits } from "@/components/m8/audit-activity-limits";
import { AgentReceiptsReader } from "@/components/m8/agent-receipts-reader";
import { G06Screen } from "@/components/m8/g06-screen";
import { G06_SCREENS, selectState } from "@/lib/m8/g06-regulator";

export const metadata = { title: "Organization activity — GeFi" };

// #112 / #83: what GET /v1/audit returns for the signed-in caller. Visibility is decided by the server.
export default async function AdminActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const g06State = selectState(G06_SCREENS.activity, (await searchParams).state).key;
  return (
    <Shell active="admin" crumbs={["Northwind Analytics", "Administration", "Activity"]} role="Organization member" axes={[
      { icon: "db", label: "Data", value: "Events your access allows" },
      { icon: "cpu", label: "Compute", value: "Read only" },
      { icon: "shield", label: "Verification", value: "Chosen by the service; not filtered here" },
      { icon: "flag", label: "Environment", value: "Needs a connected service and a sign-in" },
    ]}>
      <div className="ph"><div><h1>Organization activity</h1><p>Events your current access allows, as the service returns them. Nothing is hidden or added in the browser.</p></div></div>
      <AuditActivityReader />
      <AuditActivityLimits />
      <AgentReceiptsReader />
      <section className="card col" id="g06-review" aria-labelledby="g06-review-h">
        <h2 id="g06-review-h">Reviewer view of activity · design example</h2>
        <p className="sm">The list above shows what the service returns for your access. This section is a fictional demo fixture of the same list as a reviewer would see it, with a Case column that the service does not provide yet.</p>
        <G06Screen key={g06State} screenKey="activity" initialState={g06State} embedded />
      </section>
      <p><Link href="/admin">Back to administration</Link></p>
    </Shell>
  );
}
