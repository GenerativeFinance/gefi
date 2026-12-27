import { AuditExports } from "@/components/m8/audit-exports";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Audit exports — GeFi" };

export default function AuditExportsPage() {
  return <Shell active="audit-exports" crumbs={["Administration", "Activity", "Audit exports"]} role="Organization member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Audit events, without their content" },
    { icon: "shield", label: "Access", value: "Time-limited, and every use recorded" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Audit exports</h1>
      <p>Let someone take a fixed copy of the audit history for a limited time, and check a copy without trusting the service.</p></div></div>
    <AuditExports />
  </Shell>;
}
