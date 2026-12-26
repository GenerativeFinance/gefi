import { FinancialJourney } from "@/components/m8/financial-journey";
import { OnThisPage } from "@/components/m8/on-this-page";
import { RunShell } from "@/components/m8/run-shell";
import { ScenarioStudioReference } from "@/components/m8/scenario-studio-reference";
import Link from "next/link";
export const metadata = { title: "Scenario Studio — GeFi" };

export default async function ScenarioStudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] as string : undefined;
  return <RunShell runId={value("run")} compareId={value("compare")} modelId={value("model")} source={value("source")} project="Atlas Runway Plan" active="scenario" crumbs={["Atlas Runway Plan", "Models", "Scenario Studio"]} mobileActions={[{ label: "Exact reference table", primary: false, href: "#recorded-scenario-table" }, { label: "Configuration request", primary: true, href: "#scenario-generation" }]}>
    <div className="ph"><div><h1>Scenario Studio</h1><p>Compare two runs of the runway model side by side. The reference studies below them are separate: each has its own data and method.</p></div></div>
    <OnThisPage sections={[
      ["compare-runs", "Compare two runs"],
      ["reference-studies-h", "Reference studies, not your run"],
      ["scenario-generation-title", "Configuration request"],
      ["recorded-scenario-title", "Recorded synthetic paths"],
      ["controlled-pair-title", "One changed assumption, recorded example"],
    ]} />
    {/* The list above leads here also when the run or the model in the address cannot be opened. */}
    <section id="compare-runs" tabIndex={-1} aria-label="Compare two runs">
      <FinancialJourney view="scenarios" runId={value("run")} compareId={value("compare")} modelId={value("model")} source={value("source")} />
    </section>
    <section className="refs" aria-labelledby="reference-studies-h">
      <div className="ph"><div><h2 id="reference-studies-h" tabIndex={-1}>Reference studies · not your run · other data, 2025</h2><p>A request form and recorded synthetic examples of a different model. They do not read or change the runs above.</p></div></div>
      {/* Not prefetched: a prefetch of this dynamic page holds only its loading state, so the click commits that state and
          fetches the page separately; Back before that fetch returns would draw the observed page under this page's URL.
          Unprefetched, the page data is part of the navigation, which Back cancels. */}
      <div className="row sm"><Link className="btn" href="/scenarios/observed" prefetch={false}>Compare recorded cash scenarios</Link>
        <span className="mu">Other recorded cases, on a page of their own.</span></div>
      <ScenarioStudioReference />
      {/* #1560: a labelled link only. The project funding reference is not part of the Atlas Runway Plan journey above. */}
      <p className="sm" data-testid="project-funding-link">
        <Link className="btn" href="/evaluation/project-finance-reference#project-funding" prefetch={false} style={{ minHeight: 44 }}>Project funding reference: unpaid debt and what each loan can lend</Link>{" "}
        <span className="mu">A separate synthetic reference on the Evaluation pages. It is not part of Atlas Runway Plan.</span>
      </p>
    </section>
  </RunShell>;
}
