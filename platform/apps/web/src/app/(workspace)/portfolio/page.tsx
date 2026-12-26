import { MarketReplayView } from "@/components/m8/market-replay-view";
import { BoardNav } from "@/components/m8/paper-board-screen";
import { ModuleWorkbench } from "@/components/m8/module-workbench";
import { OnThisPage } from "@/components/m8/on-this-page";
import { PortfolioAllocationTransition } from "@/components/m8/portfolio-allocation-transition";
import { PortfolioSteps } from "@/components/m8/portfolio-steps";
import { Shell } from "@/components/m8/shell";
import { pickState } from "@/lib/m8/paper-portfolio-board";
import { BOARD_NAV, boardScreen } from "@/lib/m8/paper-portfolio-board-data";

export const metadata = { title: "Paper portfolio proposals — GeFi" };
type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function PortfolioPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const screens = { drift: boardScreen("drift"), override: boardScreen("override"), receipt: boardScreen("receipt") };
  // Same rule as stepFromParams() in portfolio-steps.tsx: ?step= names a step; otherwise a step's own parameter opens it.
  const named = one(params.step);
  const step = named === "drift" || named === "override" || named === "receipt" ? named : one(params.receipt) ? "receipt" : one(params.override) ? "override" : "drift";
  return <Shell active="portfolio" crumbs={["Northwind Analytics", "Portfolio"]} mobileActions={[{ label: "View holdings", primary: false, href: "#pf-overview-holdings" }, { label: "Review rebalance", primary: true, href: "#pf-rebalance" }]}>
    <div className="ph"><div><h1 tabIndex={-1}>Paper portfolio proposals</h1><p>Inspect frozen holdings, distinguish strategy and license scope, and review explicitly simulated outcomes. Live accounts, quotes and broker orders are not connected.</p></div></div>
    <BoardNav nav={BOARD_NAV} current="overview" />
    <OnThisPage sections={[
      ["portfolio-scope-heading", "Holdings, strategies, licenses and bots"],
      ["portfolio-holdings-heading", "Holdings and asset exposure"],
      ["pf-title", "Paper rebalance proposal"],
      ["pf-steps", "Drift preview, manual override and review"],
      ["reference-studies-h", "Reference studies, separate from PF-01"],
      ["allocation-heading", "Current weights and proposed targets, recorded example"],
      ["pf-replay-h", "Paper replay reference"],
    ]} />
    <ModuleWorkbench key="portfolio" view="portfolio" portfolioExample={pickState(boardScreen("overview"), params.state)} />
    <PortfolioSteps screens={screens} initial={{ step, drift: pickState(screens.drift, params.drift), override: pickState(screens.override, params.override), receipt: pickState(screens.receipt, params.receipt) }} />
    <section className="refs" aria-labelledby="reference-studies-h">
      <div className="ph"><div><h2 id="reference-studies-h" tabIndex={-1}>Reference studies · separate from paper account PF-01</h2><p>Recorded synthetic examples with their own data. None of these figures belongs to PF-01.</p></div></div>
      <PortfolioAllocationTransition />
      <MarketReplayView params={params} />
    </section>
  </Shell>;
}
