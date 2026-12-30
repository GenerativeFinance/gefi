import { Shell } from "@/components/m8/shell";
import { SponsoredWork } from "@/components/m8/sponsored-work";

export const metadata = { title: "Sponsorships and bounties — GeFi" };

export default function SponsoredWorkPage() {
  return <Shell active="funding" crumbs={["Funding & bounties", "Sponsorships and bounties"]} role="Project member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Entries of the people an offer names" },
    { icon: "shield", label: "Limit", value: "Nothing is paid, and accepted work approves no model" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Sponsorships and bounties</h1>
      <p>Offer research or a task to people you invite, have the work reviewed by someone independent, and keep disputes and documents about money in one place.</p></div></div>
    <SponsoredWork />
  </Shell>;
}
