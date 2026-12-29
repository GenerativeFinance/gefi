import { InstitutionalReports } from "@/components/m8/institutional-reports";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Board, committee and risk reports — GeFi" };

export default function InstitutionalReportsPage() {
  return <Shell active="institutional-reports" crumbs={["Reports", "Board, committee and risk reports"]} role="Project member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Approved cash runs" },
    { icon: "shield", label: "Review", value: "At least two people" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Board, committee and risk reports</h1>
      <p>Build a report from one approved cash run, have it reviewed, and give each named reader only the figures approved for them.</p></div></div>
    <InstitutionalReports />
  </Shell>;
}
