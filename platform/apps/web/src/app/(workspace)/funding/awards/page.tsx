import { AwardAccounts } from "@/components/m8/award-accounts";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Award money and reports — GeFi" };

export default function FundingAwardsPage() {
  return <Shell active="funding" crumbs={["Funding & bounties", "Award money and reports"]} role="Project member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Entries of this project's members" },
    { icon: "shield", label: "Limit", value: "Nothing is paid, sent or added to cash" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Award money and reports</h1>
      <p>Compare what a funder promised with what arrived and what was spent, and prepare a report for a second person to approve.</p></div></div>
    <AwardAccounts />
  </Shell>;
}
