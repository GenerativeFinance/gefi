import { FundingRecords } from "@/components/m8/funding-records";
import { Shell } from "@/components/m8/shell";
import Link from "next/link";

export const metadata = { title: "Funding needs and applications — GeFi" };

export default function FundingApplicationsPage() {
  return <Shell active="funding-applications" crumbs={["Funding & bounties", "Needs and applications"]} role="Project member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Approved cash results of a project" },
    { icon: "shield", label: "Limit", value: "Nothing is sent, paid or promised" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Funding needs and applications</h1>
      <p>See how much a project needs and by when, prepare an application for a second person to approve, and record what the funder answered.</p></div><div className="acts"><Link className="btn" href="/funding/awards" prefetch={false}>Award money and reports</Link><Link className="btn" href="/funding/sponsored" prefetch={false}>Sponsorships and bounties</Link></div></div>
    <FundingRecords />
  </Shell>;
}
