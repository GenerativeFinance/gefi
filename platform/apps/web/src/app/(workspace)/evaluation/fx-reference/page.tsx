import { Shell } from "@/components/m8/shell";
import { FxCashBridge } from "@/components/m8/fx-cash-bridge";
import archive from "@/lib/m8/fx-cash-bridge-evidence.json";
import { readFxCashArchive } from "@/lib/m8/fx-cash-bridge";

export const metadata = { title: "Recorded FX cash bridge — GeFi" };
export default async function FxReference({ searchParams }: { searchParams: Promise<{ record?: string | string[] }> }) {
  const params = await searchParams;
  return <Shell active="eval" crumbs={["Evaluation", "Recorded FX cash bridge"]} axes={[
    { icon: "db", label: "Data", value: "Public synthetic ledger" }, { icon: "cpu", label: "Compute", value: "Recorded; no new scan" },
    { icon: "shield", label: "Verification", value: "Exact reporting checks" }, { icon: "flag", label: "Environment", value: "Research · simulated" },
  ]}><FxCashBridge read={await readFxCashArchive(archive)} initialId={typeof params.record === "string" ? params.record : undefined} /></Shell>;
}
