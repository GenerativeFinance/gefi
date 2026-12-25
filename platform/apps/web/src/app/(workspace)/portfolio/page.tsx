import { MarketReplayView } from "@/components/m8/market-replay-view";
import { BoardNav } from "@/components/m8/paper-board-screen";
import { ModuleWorkbench } from "@/components/m8/module-workbench";
import { PortfolioSteps } from "@/components/m8/portfolio-steps";
import { Shell } from "@/components/m8/shell";
import { pickState } from "@/lib/m8/paper-portfolio-board";
import { BOARD_NAV, boardScreen } from "@/lib/m8/paper-portfolio-board-data";

export const metadata = { title: "Paper portfolio — GeFi" };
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
    <ModuleWorkbench key="portfolio" view="portfolio" portfolioExample={pickState(boardScreen("overview"), params.state)} />
    <PortfolioSteps screens={screens} initial={{ step, drift: pickState(screens.drift, params.drift), override: pickState(screens.override, params.override), receipt: pickState(screens.receipt, params.receipt) }} />
    <MarketReplayView params={params} />
  </Shell>;
}
