import { FinancialJourney } from "@/components/m8/financial-journey";
import { ScenarioStudioReference } from "@/components/m8/scenario-studio-reference";
import { Shell } from "@/components/m8/shell";
import Link from "next/link";
export const metadata = { title: "Scenario Studio — GeFi" };

export default async function ScenarioStudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] as string : undefined;
  return <Shell project="Atlas Runway Plan" active="scenario" crumbs={["Atlas Runway Plan", "Models", "Scenario Studio"]} mobileActions={[{ label: "Exact reference table", primary: false, href: "#recorded-scenario-table" }, { label: "Configuration request", primary: true, href: "#scenario-generation" }]}>
    <div className="ph"><div><h1>Scenario Studio</h1><p>Compare exact deterministic runs, prepare an unsubmitted conditional-generation request and inspect a recorded synthetic reference. Each retains its own inputs, method and source identity.</p></div></div>
    <p><Link className="btn" href="/scenarios/observed">Compare recorded cash scenarios</Link></p>
    <FinancialJourney view="scenarios" runId={value("run")} compareId={value("compare")} modelId={value("model")} source={value("source")} />
    <ScenarioStudioReference />
  </Shell>;
}
