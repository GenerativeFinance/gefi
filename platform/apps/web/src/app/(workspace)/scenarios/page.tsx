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
    {/* Not prefetched: a prefetch of this dynamic page holds only its loading state, so the click commits that state and
        fetches the page separately; Back before that fetch returns would draw the observed page under this page's URL.
        Unprefetched, the page data is part of the navigation, which Back cancels. */}
    <p><Link className="btn" href="/scenarios/observed" prefetch={false}>Compare recorded cash scenarios</Link></p>
    <FinancialJourney view="scenarios" runId={value("run")} compareId={value("compare")} modelId={value("model")} source={value("source")} />
    <ScenarioStudioReference />
    {/* #1560: a labelled link only. The project funding reference is not part of the Atlas Runway Plan journey above. */}
    <p className="sm" data-testid="project-funding-link">
      <Link className="btn" href="/evaluation/project-finance-reference#project-funding" prefetch={false} style={{ minHeight: 44 }}>Project funding reference: unpaid debt and what each loan can lend</Link>{" "}
      <span className="mu">A separate synthetic reference on the Evaluation pages. It is not part of Atlas Runway Plan.</span>
    </p>
  </Shell>;
}
