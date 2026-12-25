import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { AuditActivityReader } from "@/components/m8/audit-activity-reader";
import { AuditActivityLimits } from "@/components/m8/audit-activity-limits";
import { G06Screen } from "@/components/m8/g06-screen";
import { G06_SCREENS, selectState } from "@/lib/m8/g06-regulator";

export const metadata = { title: "Organization activity — GeFi" };

// #112 / #83: what GET /v1/audit returns for the signed-in caller. Visibility is decided by the server.
export default async function AdminActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const g06State = selectState(G06_SCREENS.activity, (await searchParams).state).key;
  return (
    <Shell active="admin" crumbs={["Northwind Analytics", "Administration", "Activity"]} role="Organization member" axes={[
      { icon: "db", label: "Data", value: "Owner audit feed for your access" },
      { icon: "cpu", label: "Compute", value: "Read only" },
      { icon: "shield", label: "Verification", value: "Server-scoped; not filtered here" },
      { icon: "flag", label: "Environment", value: "Needs the owner API and a credential" },
    ]}>
      <div className="ph"><div><h1>Organization activity</h1><p>Events your current access allows, as the owner API returns them. Nothing is hidden or added in the browser.</p></div></div>
      <AuditActivityReader />
      <AuditActivityLimits />
      <section className="card col" id="g06-review" aria-labelledby="g06-review-h">
        <h2 id="g06-review-h">Reviewer view of activity · G06 design example</h2>
        <p className="sm">The reader above shows what the owner API returns for your access. This section is a fictional demo fixture of the same feed as a reviewer workflow would show it, with a Case column that the API does not provide yet.</p>
        <G06Screen key={g06State} screenKey="activity" initialState={g06State} embedded />
      </section>
      <p><Link href="/admin">Back to administration</Link></p>
    </Shell>
  );
}
