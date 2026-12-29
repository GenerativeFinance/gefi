import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { ModelClassIndexView } from "@/components/m8/model-class-index";
import { modelClassIndex, retainedStudy } from "@/lib/m8/model-class-index";
import evidence from "@/lib/m8/evaluation-evidence.json";
import { rankingBacktest } from "@/lib/m8/retained-ranking-backtest";

// GF-M67 has its own retained reader page; it is listed only if its protocol identity holds.
const gfm67 = retainedStudy(rankingBacktest, "/evaluation/ranking-backtest");

export const metadata = { title: "Evaluation evidence by model class — GeFi" };

// #103: an entry by model class into the recorded studies. Linked first under the recorded references on /evaluation.
export default function ModelClassesPage() {
  return (
    <Shell project="Atlas Runway Plan" active="eval" crumbs={["Northwind Analytics", "Experiments", "Evaluation", "By model class"]} axes={[
      { icon: "db", label: "Data", value: "Synthetic study populations" },
      { icon: "cpu", label: "Compute", value: "Recorded results; nothing runs" },
      { icon: "shield", label: "Verification", value: "No proof claimed" },
      { icon: "flag", label: "Environment", value: "Checked-in extract" },
    ]}>
      <div className="ph"><div><h1>Evaluation evidence by model class</h1><p>Each model class has its own protocol. Studies are grouped by that protocol and link to their recorded result.</p></div></div>
      <ModelClassIndexView index={modelClassIndex(evidence, gfm67.state === "listed" ? [gfm67.entry] : [])} />
      <p><Link href="/evaluation">Back to evaluation</Link></p>
    </Shell>
  );
}
