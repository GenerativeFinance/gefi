// G04-S01 entry cards: where the paper portfolio's other screens are. Five open a screen; the held card has no button
// and states its reason in plain text. Copy follows the G04 design fixture.
import Link from "next/link";
import { hrefFor } from "@/lib/m8/paper-portfolio-board";
import styles from "./paper-board.module.css";

const CARDS: { title: string; tag: string; tone: string; rows: [string, string][]; act?: string; to?: string; links?: [string, string][]; off?: string }[] = [
  { title: "Watchlist", tag: "This tab only", tone: "inf", rows: [["Holds", "Symbols you want to follow, held or not"], ["Prices", "Frozen close, with missing and stale shown as such"]], act: "Open watchlist", to: "watchlist" },
  { title: "Transactions and orders", tag: "Demo data", tone: "inf", rows: [["Journal", "9 dated entries that reconcile to cash 12,750.00"], ["Orders", "Requested vs filled for every simulated order"]], act: "Open transactions", to: "journal", links: [["Open order history", "orders"]] },
  { title: "Performance and risk", tag: "Demo month-end history", tone: "wa", rows: [["Frozen portfolio", "One valuation at Nov 30, 2026 close"], ["Demo history", "Monthly return vs benchmark, attribution, drawdown"]], act: "Open performance", to: "performance", links: [["Open risk", "risk"], ["Open insights", "insights"]] },
  { title: "Model and strategy allocations", tag: "Advisory sample", tone: "inf", rows: [["STR-04 momentum sleeve", "50% of target weights"], ["Licence", "Separate from capital"]], act: "Open allocations", to: "allocations" },
  { title: "Rebalance", tag: "Paper · simulated", tone: "ok", rows: [["Drift before", "20.16 pp in total"], ["After full proposal", "0.36 pp, fees 14.1055"]], act: "Preview drift", to: "drift" },
  { title: "Live orders, bots, subscriptions", tag: "Held decisions", tone: "ol", rows: [["Bots", "0 executing"], ["Live orders", "Unavailable"]], off: "Not available. The owner decided on 24 December 2026 that GeFi does not execute or route orders. Bots and subscriptions still need an owner decision.", links: [["Why live orders are unavailable", "execution"], ["Bots and automatic rebalancing", "bots"]] },
];

export function PortfolioEntryCards() {
  return <section className="col" aria-labelledby="pf-entry-h">
    <h2 className="b" id="pf-entry-h">More about PF-01</h2>
    <div className={styles.cards}>{CARDS.map(c => <section key={c.title} className="card col">
      <div className="row wrap" style={{ gap: 8 }}><h3 className="sm b">{c.title}</h3><span className={`chip ${c.tone}`}>{c.tag}</span></div>
      <dl>{c.rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {c.off && <p className="xs mu">{c.off}</p>}
      <div className={styles.actions}>
        {c.act && c.to && <Link className="btn s" href={hrefFor(c.to)}>{c.act}</Link>}
        {c.links?.map(([label, to]) => <Link key={to} className="btn s" href={hrefFor(to)}>{label}</Link>)}
      </div>
    </section>)}</div>
  </section>;
}
