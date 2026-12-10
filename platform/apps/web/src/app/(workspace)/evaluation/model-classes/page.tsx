import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { ModelClassIndexView } from "@/components/m8/model-class-index";
import { modelClassIndex } from "@/lib/m8/model-class-index";
import evidence from "@/lib/m8/evaluation-evidence.json";

export const metadata = { title: "Evaluation evidence by model class — GeFi" };

// #103: an entry by model class into the recorded studies. Not linked from /evaluation until its open PRs converge.
export default function ModelClassesPage() {
  return (
    <Shell project="Atlas Runway Plan" active="eval" crumbs={["Northwind Analytics", "Experiments", "Evaluation", "By model class"]} axes={[
      { icon: "db", label: "Data", value: "Synthetic study populations" },
      { icon: "cpu", label: "Compute", value: "Recorded results; nothing runs" },
      { icon: "shield", label: "Verification", value: "No proof claimed" },
      { icon: "flag", label: "Environment", value: "Checked-in extract" },
    ]}>
      <div className="ph"><div><h1>Evaluation evidence by model class</h1><p>Each model class has its own protocol. Studies are grouped by that protocol and link to their recorded result.</p></div></div>
      <ModelClassIndexView index={modelClassIndex(evidence)} />
      <p><Link href="/evaluation">Back to evaluation</Link></p>
    </Shell>
  );
}
