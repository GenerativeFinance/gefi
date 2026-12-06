import { ModuleWorkbench } from "@/components/m8/module-workbench";
import { Shell } from "@/components/m8/shell";

export const metadata = { title: "Paper portfolio — GeFi" };
export default function PortfolioPage() {
  return <Shell active="portfolio" crumbs={["Northwind Analytics", "Portfolio"]} mobileActions={[{ label: "View holdings", primary: false, href: "#pf-overview-holdings" }, { label: "Review rebalance", primary: true, href: "#pf-rebalance" }]}>
    <div className="ph"><div><h1>Paper portfolio proposals</h1><p>Inspect frozen holdings, distinguish strategy and license scope, and review explicitly simulated outcomes. Live accounts, quotes and broker orders are not connected.</p></div></div>
    <ModuleWorkbench key="portfolio" view="portfolio" />
  </Shell>;
}
