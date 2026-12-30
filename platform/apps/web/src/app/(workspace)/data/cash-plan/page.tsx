import { CashPlan } from "@/components/m8/cash-plan";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Files for a cash model — GeFi" };

export default function CashPlanPage() {
  return <Shell active="data" crumbs={["Data", "Files for a cash model"]} role="Project member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Synthetic files only" },
    { icon: "shield", label: "Review", value: "A second person allows each file" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Files for a cash model</h1>
      <p>Choose which accepted files a cash model may calculate with. A second person decides. Then calculate a scenario.</p></div></div>
    <CashPlan />
  </Shell>;
}
