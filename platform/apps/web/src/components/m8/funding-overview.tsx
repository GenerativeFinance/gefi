"use client";
import Link from "next/link";
import { fundingOverview, type BoardScreen, type BoardState } from "@/lib/m8/g09-decisions";
import { INSTRUMENT_VIEWS } from "@/lib/m8/funding-programme";
import { BoardStateNotice, BoardTableView, BoardTiles } from "./g09-board";
import { useBrowserOffline } from "./g09-client";
import styles from "./g09-board.module.css";

const CARD_ACTION: Record<string, { label: string; href: string } | { off: string }> = {
  task_bounty: { label: "See bounties", href: "/funding#fp-bl" },
  rd_sponsorship: { label: "Open FND-0003", href: "/funding?instrument=rd_sponsorship#fp-sp" },
  licence_revenue: { off: "Planned. Nothing to open yet." },
  investment: { label: "Read what is needed first", href: "/funding/investment" },
};
// The source status labels read "Demo fixtures"; the board shows them as "Demo data".
const statusLabel = (s: string) => s.replace("Demo fixtures", "Demo data");

/**
 * G09-S01: choose an instrument before asking for money. Tiles are derived from the fixtures; the subject table
 * routes what someone wants funded to an instrument; the word ledger separates draft, pledge, committed, collected,
 * review outcome, award and payment.
 */
export function FundingOverview({ screen, demo }: { screen: BoardScreen; demo: BoardState | null }) {
  const offline = useBrowserOffline();
  const o = fundingOverview();
  const state = demo ?? (offline ? screen.states.find((s) => s.key === "offline")! : screen.states[0]);
  const hideRecords = state.key === "nomember";
  const tiles = state.kv ?? o.tiles;
  const subjectRows = (state.rows ?? screen.rows ?? []).map((row) =>
    row.map((cell) => (typeof cell === "object" && cell && cell.ctx?.includes("paper bot") ? { ...cell, to: "brief-bot" } : cell)),
  );
  return (
    <section className="card col" aria-labelledby="funding-overview-title" data-testid="funding-overview" style={{ gap: 14 }}>
      <h2 className="b" id="funding-overview-title" tabIndex={-1}>Funding &amp; bounties</h2>
      <p className="sm mu">{screen.lede}</p>
      <BoardStateNotice
        state={state}
        demo={!!demo && demo.key !== "demo"}
        alert={state.key === "unavailable"}
        headingLevel={3}
        testId="funding-overview-state"
        href={state.key === "unavailable" ? null : state.key === "demo" || state.key === "empty" || state.key === "offline" ? "/funding#brief-title" : undefined}
      >
        {state.key === "unavailable" && (
          <Link className="btn s wrap" href="/funding" style={{ alignSelf: "flex-start", minHeight: 44 }}>Try again</Link>
        )}
      </BoardStateNotice>
      {!hideRecords && <BoardTiles tiles={tiles} label="Funding at a glance" />}
      <section className="col" aria-labelledby="fo-instruments" style={{ gap: 10 }}>
        <h3 className="b sm" id="fo-instruments">Funding instruments</h3>
        <div className="g4">
          {INSTRUMENT_VIEWS.map((v) => {
            const action = CARD_ACTION[v.key];
            return (
              <article className="kpi col" key={v.key} data-testid={`fo-card-${v.key}`} style={{ gap: 6 }}>
                <h4 className="sm b">{v.label}</h4>
                <span className={`chip ${v.status.startsWith("Planned") ? "ol" : "ok"}`} style={{ alignSelf: "flex-start" }}>{statusLabel(v.status)}</span>
                <dl className="xs" style={{ margin: 0 }}>
                  <dt className="mu">What it pays for</dt><dd style={{ margin: "0 0 4px" }}>{v.pays}</dd>
                  <dt className="mu">What it is not</dt><dd style={{ margin: "0 0 4px" }}>{v.notThis}</dd>
                  <dt className="mu">Not available here</dt><dd style={{ margin: 0 }}>{v.unavailable.join(" · ")}</dd>
                </dl>
                {"off" in action ? <p className="xs mu">{action.off}</p> : (
                  <Link className="btn s wrap" style={{ minHeight: 44, alignSelf: "stretch", justifyContent: "center" }} href={action.href}>{action.label}</Link>
                )}
              </article>
            );
          })}
        </div>
      </section>
      {subjectRows.length > 0 && (
        <BoardTableView
          id="fo-subjects"
          testId="fo-subjects"
          table={{ title: screen.tableLabel ?? "What do you want funded?", cols: screen.cols ?? [], rows: subjectRows }}
        />
      )}
      <BoardTableView id="fo-ledger" testId="fo-ledger" table={(screen.tables ?? [])[0]} />
      <p className={`xs mu ${styles.amount}`}>Demo date: 1 Dec 2026. No money moves here.</p>
    </section>
  );
}
