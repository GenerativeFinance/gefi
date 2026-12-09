import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { MacroThemeLineage } from "@/components/m8/macro-theme-lineage";
import { ExperimentReceiptReader } from "@/components/m8/experiment-receipt-reader";
import experiment from "../../../../../../../domain/examples/experiment-evidence.v1.json";
import run from "../../../../../../../domain/examples/run-manifest.v1.json";

export const metadata = { title: "Experiment evidence inspection — GeFi" };
const example = {
  manifest: run.manifest,
  plan: experiment.plan,
  result: experiment.result,
  attempt: null,
  receipts: [],
};

export default function ExperimentEvidencePage() {
  return (
    <Shell active="evidence" crumbs={["Evidence", "Experiment receipts"]}>
      <div className="ph">
        <div>
          <h1>Experiment evidence inspection</h1>
          <p>
            Read supplied evidence and see the exact run, measurements,
            thresholds, and limits behind its reported outcome.
          </p>
        </div>
      </div>
      <a className="btn" href="#macro-theme-lineage">Inspect synthetic macro theme sources</a>
      <ExperimentReceiptReader example={example} />
      <MacroThemeLineage />
      <Link className="btn" href="/evidence">
        Back to evidence
      </Link>
    </Shell>
  );
}
