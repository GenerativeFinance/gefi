"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { demoState, stateOf, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import { developers, projectLabel, searchDevelopers } from "@/lib/m8/marketplace-board";
import {
  BoardActions, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTable, BoardTiles, boardStyles,
} from "./g07-board";

const HERE = "/marketplace/developers";
const LIVE = ["list", "nomatch"];

/**
 * G07-S04 · Developers. Derived only from the owner field of the six demo descriptors; there is
 * no member-profile service, so every developer is a proposed fixture and nothing is ranked.
 */
export function MarketplaceDevelopers({ screen, defs, requested }: { screen: BoardScreen; defs: readonly Definition[]; requested: string }) {
  const all = developers();
  const [query, setQuery] = useState("");
  const [announced, setAnnounced] = useState(`${all.length} of ${all.length} developers`);
  const input = useRef<HTMLInputElement>(null);
  const demo = demoState(screen, requested, LIVE);
  const offline = demo?.key === "offline";
  const results = searchDevelopers(query, all);

  // Announce the count when typing pauses, not on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(`${results.length} of ${all.length} developers`), 500);
    return () => clearTimeout(timer);
  }, [results.length, all.length]);

  const live = results.length === 0 ? stateOf(screen, "nomatch") : stateOf(screen, "list");
  const liveState = results.length === 0
    ? { ...live, title: `No developer matches “${query.trim()}”` }
    : query.trim()
      ? { ...live, title: `${results.length} of ${all.length} developers match “${query.trim()}”` }
      : {
        ...live,
        // Name the developers in the order the table lists them (family name), so the line and the table agree.
        text: live.text.replace(/^[^.]*\./, `${all.map((d) => `${d.name} ${d.models.length}`).join(", ")}.`),
      };
  const hideNames = demo && ["empty", "denied", "unavailable", "offline", "hidden"].includes(demo.key);
  const listed = demo?.key === "hidden" ? all.filter((d) => d.name !== "Priya Nair") : results;
  const count = (ids: readonly string[]) => (ids.length ? `${ids.length} · ${ids.join(", ")}` : "0");

  function clear() {
    setQuery("");
    input.current?.focus();
  }

  return (
    <div className="col">
      <BoardNav current="developers" />
      <BoardHeading screen={screen} ctx={demo?.ctxHere} />
      {demo ? (
        <BoardStateBanner state={demo} demo here={HERE} live={LIVE} />
      ) : (
        <BoardStateBanner
          state={liveState}
          demo={false}
          action={results.length === 0
            ? <button type="button" className="btn p" onClick={clear}>Clear the search</button>
            : <Link className="btn p" href="/marketplace/developers/kenji-mori">Open Kenji Mori’s profile</Link>}
        />
      )}
      {!(demo?.noKv) && <BoardTiles kv={demo?.kv ?? [
        ["Developers listed", String(all.length)],
        ["Demo descriptors they own", `${all.reduce((s, d) => s + d.models.length, 0)} (${[...all].sort((a, b) => b.models.length - a.models.length).map((d) => d.models.length).join(" + ")})`],
        ["With an evaluation record", `${all.reduce((s, d) => s + d.evaluated.length, 0)} of 6`],
        ["Can run here", `${all.reduce((s, d) => s + d.runnable.length, 0)} of 6`],
        ["Identity check", "Not performed · no badge shown"],
        ["Ratings and subscribers", "Not collected"],
      ]} />}
      <div className="card col">
        <label className={boardStyles.field} htmlFor="developer-search">
          {screen.search}
          <input id="developer-search" ref={input} className="btn" type="search" value={query} disabled={offline}
            aria-describedby={offline ? "developers-offline" : undefined} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {offline && <p id="developers-offline" className="xs mu">You are offline</p>}
        <p role="status" aria-live="polite" className="sm" data-testid="developer-count">
          {hideNames ? "Developers: unavailable" : announced}
        </p>
        {!hideNames && listed.length > 0 && (
          <div className="tw" role="region" aria-label={screen.tableLabel} tabIndex={0} data-testid="developer-table">
            <table className={`tbl sm ${boardStyles.wrapTable}`} style={{ minWidth: 900 }}>
              <thead><tr>{screen.cols?.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Action</th></tr></thead>
              <tbody>
                {listed.map((d) => (
                  <tr key={d.slug} data-testid={`developer-${d.slug}`}>
                    <th scope="row">{d.name}</th>
                    <td>{d.projects.map(projectLabel).join(" · ")}</td>
                    <td>{d.tasks.join(" · ")}</td>
                    <td>{d.models.length} · {d.models.map((m) => m.id).join(", ")}</td>
                    <td>{count(d.evaluated)}</td>
                    <td>{count(d.runnable)}</td>
                    <td>Published to the workspace (demo fixture)</td>
                    <td>
                      {d.name === "Kenji Mori" && (
                        <Link className="btn s" href={`/marketplace/developers/${d.slug}`}>Open profile<span className="sr-only"> for {d.name}</span></Link>
                      )}
                      {d.name === "Ana Ribeiro" && (
                        <Link className="btn s" href="/marketplace?model=MDL-0007#marketplace-selection">Open MDL-0007 v1.3<span className="sr-only">, {d.name}</span></Link>
                      )}
                      {d.name === "Priya Nair" && <span className="xs mu">Profile not drawn yet</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {screen.tables?.map((t) => <BoardTable key={t.title} label={t.title} cols={t.cols} rows={t.rows} minW={t.minW} />)}
      <BoardActions actions={screen.actions ?? []} />
      <BoardStateIndex screen={screen} live={LIVE} here={HERE} current={demo?.key ?? liveState.key} />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
