"use client";
import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { FUNDING_PROJECT, formatUsdCents } from "@/lib/m8/funding-brief";
import { EXAMPLE_REQUESTS, boardScreen, myPledges, requestRow, requestsView, type BoardState } from "@/lib/m8/g09-decisions";
import { draftPledges, subscribeDraftPledges } from "@/lib/m8/funding-draft-memory";
import { BoardStateNotice, BoardTableView, BoardTiles } from "./g09-board";
import { useBrowserOffline } from "./g09-client";
import { useWorkspace } from "./workspace-provider";
import styles from "./g09-board.module.css";

const EMPTY: readonly never[] = [];

/** G09-S03: briefs kept in this tab, the signed-in sponsor's pledges, and the request directory that does not exist. */
export function FundingRequests({ demo }: { demo: BoardState | null }) {
  const screen = boardScreen("mine");
  const { moduleDrafts, keepModuleDraft } = useWorkspace();
  const briefs = moduleDrafts.filter((d) => d.kind === "funding" && d.scope === FUNDING_PROJECT);
  const rows = briefs.map((d) => requestRow(d.id, d.payload));
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const view = requestsView(rows, query);
  const offline = useBrowserOffline();
  const pledgeDrafts = useSyncExternalStore(subscribeDraftPledges, draftPledges, () => EMPTY);
  const pledges = myPledges();
  const live: BoardState = screen.states.find((s) => s.key === view.state)!;
  const liveState: BoardState =
    view.state === "local"
      ? { ...live, title: `${rows.length === 1 ? "1 brief" : `${rows.length} briefs`} in this tab. Refreshing clears them.` }
      : view.state === "nomatch"
        ? { ...live, text: `Nothing matches “${query.trim()}”. ${rows.length === 1 ? "1 brief exists" : `${rows.length} briefs exist`} outside this search. This is an empty search, not an empty list.` }
        : live;
  const offlineState = screen.states.find((s) => s.key === "offline")!;
  const shownState = demo ?? (offline ? offlineState : liveState);
  const demoRows = demo?.rows;
  const hasExamples = EXAMPLE_REQUESTS.every((p) => briefs.some((b) => b.payload.deliverable === p.deliverable));

  return (
    <div className="col" style={{ gap: 16 }}>
      <BoardStateNotice
        state={shownState}
        demo={!!demo}
        alert={demo?.key === "refused"}
        testId="requests-state"
        href={shownState.key === "nomatch" || shownState.key === "unavailable" || shownState.key === "refused" || shownState.key === "offline" || shownState.key === "pending" ? null : undefined}
      >
        {shownState.key === "nomatch" && !demo && (
          <button type="button" className="btn s" style={{ alignSelf: "flex-start", minHeight: 44 }} onClick={() => { setQuery(""); search.current?.focus(); }}>
            Show all requests
          </button>
        )}
        {demo && ["unavailable", "refused", "offline", "pending"].includes(demo.key) && (
          <Link className="btn s wrap" href="/funding/requests" style={{ alignSelf: "flex-start", minHeight: 44 }}>
            {demo.key === "pending" ? "Check again" : "Back to your briefs"}
          </Link>
        )}
        {demo?.key === "pending" && <p className="xs mu">Checking again reads nothing: no request directory exists, so no request ID can come back.</p>}
      </BoardStateNotice>

      <BoardTiles
        label="Your requests and pledges at a glance"
        tiles={demo?.kv ?? [
          ["Briefs in this tab", `${rows.length} · not posted`],
          ["Requested in drafts", rows.length ? `${formatUsdCents(view.totalCents)} · a request, not money` : "None"],
          ["Your pledges", `${pledges.length} · ${formatUsdCents(pledges.reduce((s, p) => s + p.amountCents, 0))} · not collected`],
          ["Awards and payments", "None · not available here"],
        ]}
      />

      <section className="card col" aria-labelledby="req-mine">
        <h2 className="b" id="req-mine">My requests</h2>
        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="col" style={{ flex: "1 1 220px" }}>
            <label className="sm b" htmlFor="req-search">Search your requests</label>
            <input
              ref={search} id="req-search" className="btn" type="search" value={query} autoComplete="off"
              aria-describedby="req-count"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setQuery(""); } }}
              style={{ minHeight: 44, textAlign: "left" }}
            />
          </div>
          <p className="sm mu" id="req-count" role="status" data-testid="req-count">{view.count}</p>
        </div>
        {demoRows ? (
          <BoardTableView id="req-demo" testId="req-table" table={{ title: `My requests · ${demo?.label} (demo state)`, cols: screen.cols ?? [], rows: demoRows }} />
        ) : view.shown.length > 0 ? (
          <div className="tw" role="region" tabIndex={0} aria-labelledby="req-cap" data-testid="req-table">
            <table className={`tbl fit ${styles.stack}`}>
              <caption id="req-cap" className={styles.caption}>Briefs kept in this tab · {formatUsdCents(view.totalCents)} requested in drafts, a request and never a balance</caption>
              <thead><tr>{(screen.cols ?? []).map((c) => <th scope="col" key={c}>{c}</th>)}<th scope="col">Action</th></tr></thead>
              <tbody>
                {view.shown.map((r) => (
                  <tr key={r.id} data-testid={`req-${r.id}`}>
                    <th scope="row">{r.title}<div className="xs mu">{r.id}</div></th>
                    <td data-label="Type · subject">{r.type}</td>
                    <td data-label="Requested" className={`mono ${styles.amount}`}>{formatUsdCents(r.cents)}</td>
                    <td data-label="State">{r.state}</td>
                    <td data-label="Seen by">{r.seenBy}</td>
                    <td data-label="Action"><Link className="btn s wrap" href={`/funding?brief=${encodeURIComponent(r.id)}#brief-title`} aria-label={`Open brief, ${r.title}`}>Open brief</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sm mu">{rows.length ? "No request matches this search." : "None yet. A brief appears here once you review and retain it."}</p>
        )}
        <div className="acts">
          <Link className="btn p wrap" href="/funding#brief-title" style={{ minHeight: 44 }}>Prepare a funding brief</Link>
          {!hasExamples && (
            <button
              type="button" className="btn wrap" style={{ minHeight: 44 }}
              onClick={() => EXAMPLE_REQUESTS.forEach((payload) => keepModuleDraft({ kind: "funding", scope: FUNDING_PROJECT, payload }))}
            >
              Keep the three example briefs in this tab (demo)
            </button>
          )}
        </div>
        <p className="xs mu">Example briefs are fictional and are kept like any other brief: in this tab only, not posted, cleared by a refresh.</p>
      </section>

      <section className="card col" aria-labelledby="req-pledges">
        <h2 className="b" id="req-pledges">My pledges</h2>
        <div className="tw" role="region" tabIndex={0} aria-labelledby="req-pl-cap">
          <table className={`tbl fit ${styles.stack}`}>
            <caption id="req-pl-cap" className={styles.caption}>Pledges by Northwind Analytics (demo), the organisation you act for in this demo</caption>
            <thead><tr><th scope="col">Pledge</th><th scope="col">To</th><th scope="col">Amount</th><th scope="col">Agreement</th><th scope="col">Collected</th></tr></thead>
            <tbody>
              {pledges.map((p) => (
                <tr key={p.id} data-testid={`pledge-${p.id}`}>
                  <th scope="row">{p.id} · {p.sponsor}</th>
                  <td data-label="To">FND-0003 Open runway templates</td>
                  <td data-label="Amount" className={`mono ${styles.amount}`}>{formatUsdCents(p.amountCents)}</td>
                  <td data-label="Agreement">{p.agreement === "draft" ? "Draft agreement · counted as committed" : "None · not counted"}</td>
                  <td data-label="Collected">Not available · collection is not connected</td>
                </tr>
              ))}
              {pledgeDrafts.map((p) => (
                <tr key={p.id} data-testid={`pledge-${p.id}`}>
                  <th scope="row">{p.id} · {p.sponsor}</th>
                  <td data-label="To">{p.to}</td>
                  <td data-label="Amount" className={`mono ${styles.amount}`}>{formatUsdCents(p.cents)}</td>
                  <td data-label="Agreement">Draft pledge · kept in this tab · not recorded</td>
                  <td data-label="Collected">Not available · collection is not connected</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card col" aria-labelledby="req-browse">
        <h2 className="b" id="req-browse">Browse requests from others</h2>
        <p className="sm">
          Requests from others are unavailable. There is no request directory to read, so requests from other people
          cannot be listed. This does not mean there are none.
        </p>
        <BoardTableView id="req-browse-t" table={(screen.tables ?? [])[1]} />
      </section>
    </div>
  );
}
