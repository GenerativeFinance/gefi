import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { MacroThemeLineage } from "@/components/m8/macro-theme-lineage";
import { ExperimentHistoryView } from "@/components/m8/experiment-history";
import { ExperimentReceiptReader } from "@/components/m8/experiment-receipt-reader";
import { CommodityFlowReader } from "@/components/m8/commodity-flow-reader";
import commodityStudy from "@/lib/m8/fixtures/gfm05-missing-quantity-final.json";
import commodityLineage from "@/lib/m8/fixtures/gfm05-source-vintage.json";
import experiment from "../../../../../../../domain/examples/experiment-evidence.v1.json";
import termExamples from "@/lib/m8/fixtures/convertible-retained-examples-v1.json";
import run from "../../../../../../../domain/examples/run-manifest.v1.json";
import fixtures from "@/lib/m8/hft-performance-fixtures.json";

export const metadata = { title: "Experiment evidence inspection — GeFi" };
const example = {
  manifest: run.manifest,
  plan: experiment.plan,
  result: experiment.result,
  attempt: null,
  receipts: [],
};

type Query = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);

export default async function ExperimentEvidencePage({ searchParams }: { searchParams: Promise<Query> }) {
  const { project, result } = await searchParams;
  // With a link to a stored result this is a service page. Without one it reads example files on the reader's device.
  const stored = project !== undefined || result !== undefined;
  return (
    <Shell active="evidence" crumbs={["Evidence", "Experiment receipts"]} role={stored ? "Project member" : undefined} serviceScope={stored} axes={stored ? [
      { icon: "db", label: "Data", value: "Stored results of a project, and example files below" },
      { icon: "cpu", label: "Compute", value: "Read only · nothing is run" },
      { icon: "shield", label: "Verification", value: "Recorded outcomes, not an approval" },
      { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
    ] : undefined}>
      <div className="ph">
        <div>
          <h1>Experiment evidence inspection</h1>
          <p>
            Read supplied evidence and see the exact run, measurements,
            thresholds, and limits behind its reported outcome.
          </p>
        </div>
      </div>
      {stored && <ExperimentHistoryView projectId={one(project)} resultId={one(result)} />}
      <a className="btn" href="#macro-theme-lineage">Inspect synthetic macro theme sources</a>
      <ExperimentReceiptReader example={example} fixtures={fixtures} termExamples={termExamples.outputs.map(item => ({ id: item.id, bundle: item.bundle }))} />
      <MacroThemeLineage />
      <CommodityFlowReader study={commodityStudy} lineage={commodityLineage} />
      <p><Link className="btn" href="/evidence/execution">Inspect retained paper execution quantities</Link></p>
      <Link className="btn" href="/evidence">
        Back to evidence
      </Link>
    </Shell>
  );
}
