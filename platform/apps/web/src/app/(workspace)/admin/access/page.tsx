import { AccessControl } from "@/components/m8/access-control";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Access changes and reviews — GeFi" };

export default function AccessControlPage() {
  return <Shell active="access-changes" crumbs={["Administration", "Access changes and reviews"]} role="Owner or administrator" serviceScope axes={[
    { icon: "db", label: "Data", value: "Current members and grants" },
    { icon: "shield", label: "Rule", value: "Shown first, then confirmed and recorded" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Access changes and reviews</h1>
      <p>See what a change of access ends before you make it, approve temporary access as the second person, and review who can reach what.</p></div></div>
    <AccessControl />
  </Shell>;
}
