import { ControlRegister } from "@/components/m8/control-register";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Control register — GeFi" };

export default function ControlRegisterPage() {
  return <Shell active="governance" crumbs={["Governance", "Control register"]} role="Project member" serviceScope axes={[
    { icon: "db", label: "Data", value: "Made-up obligations of a project" },
    { icon: "shield", label: "Limit", value: "Reviewers' records, not a certification" },
    { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
  ]}>
    <div className="ph"><div><h1>Control register</h1>
      <p>Record which obligations apply, what answers them, the evidence, the tests, and what happens after a test fails.</p></div></div>
    <ControlRegister />
  </Shell>;
}
