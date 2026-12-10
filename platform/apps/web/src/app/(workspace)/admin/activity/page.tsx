import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { AuditActivityReader } from "@/components/m8/audit-activity-reader";

export const metadata = { title: "Organization activity — GeFi" };

// #112 / #83: what GET /v1/audit returns for the signed-in caller. Visibility is decided by the server.
export default function AdminActivityPage() {
  return (
    <Shell active="admin" crumbs={["Northwind Analytics", "Administration", "Activity"]} role="Organization member" axes={[
      { icon: "db", label: "Data", value: "Owner audit feed for your access" },
      { icon: "cpu", label: "Compute", value: "Read only" },
      { icon: "shield", label: "Verification", value: "Server-scoped; not filtered here" },
      { icon: "flag", label: "Environment", value: "Needs the owner API and a credential" },
    ]}>
      <div className="ph"><div><h1>Organization activity</h1><p>Events your current access allows, as the owner API returns them. Nothing is hidden or added in the browser.</p></div></div>
      <AuditActivityReader />
      <p><Link href="/admin">Back to administration</Link></p>
    </Shell>
  );
}
