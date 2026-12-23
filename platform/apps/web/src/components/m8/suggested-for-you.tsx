"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { demoState, stateOf, type BoardChart, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import { CURRENT_PROJECT, RUNNABLE_ONLY, suggest, suggestionReasons, type Preferences, type SuggestionRow } from "@/lib/m8/marketplace-board";
import { marketListing } from "@/lib/m8/marketplace";
import { clearPreferences, useMarketplaceMemory } from "@/lib/m8/marketplace-memory";
import {
  BoardActions, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTiles, ExactValuesChart, boardStyles,
} from "./g07-board";

const HERE = "/marketplace?view=for-you";
const LIVE = ["suggested", "needs", "nomatch", "off"];

function knownText(row: SuggestionRow) {
  const listing = marketListing(row.record.id);
  if (row.record.capability === "local_fixture") return "Can run here as a local sample; demo baseline RUN-2291";
  return `Runtime not connected; ${listing.evaluation ? `demo evaluation record ${listing.evaluation.label.split(" · ")[0]}` : "no evaluation record"}`;
}

const ruleCell = (row: SuggestionRow, index: number) => {
  const check = row.checks[index];
  if (!check.active) return "No rule";
  return check.matched ? "Yes" : `No · ${check.value}`;
};

/**
 * G07-S07 · Suggested for you. The same six descriptors ordered by the user's own preferences
 * (three yes/no rules). Not advice, not a rating; no popularity or price is used.
 */
export function SuggestedForYou({ screen, defs, requested }: { screen: BoardScreen; defs: readonly Definition[]; requested: string }) {
  const memory = useMarketplaceMemory();
  const [confirming, setConfirming] = useState(false);
  const offButton = useRef<HTMLButtonElement>(null);
  const prefs: Preferences | null = memory.preferences;
  const demo = demoState(screen, requested, LIVE);
  const result = prefs ? suggest(prefs) : null;
  const liveKey = !prefs ? (memory.cleared ? "off" : "needs") : result!.suggested.length ? "suggested" : "nomatch";
  const base = stateOf(screen, liveKey);
  const liveState = liveKey === "suggested" ? {
    ...base,
    title: `${result!.suggested.length} of 6 models match at least one of your ${result!.rulesActive} rules`,
    text: `Order: ${result!.suggested.map((r) => r.matched).join(", ")} matched rules; ties are broken by model ID. A suggestion is a sorting of the catalogue by your own choices. It is not advice, not a rating and not a statement that the model performs well.`,
  } : liveKey === "nomatch" ? {
    ...base,
    text: `Your choices: task ${prefs!.task}, business area ${prefs!.domain}, current project ${prefs!.project === "Yes" ? "on" : "off"}, “${prefs!.runtime}”. ${prefs!.runtime === RUNNABLE_ONLY ? `The runtime choice leaves ${result!.leftByRuntime.map((m) => m.id).join(", ")}. ` : ""}This is a real zero for your choices: 0 of 6 suggested. The catalogue still has six models.`,
  } : base;
  const showList = demo ? !demo.noCards : liveKey === "suggested";
  const showRows = demo ? !demo.noRows : !!result && liveKey !== "needs" && liveKey !== "off" && liveKey !== "nomatch";
  const ordered = demo?.key === "failed" || !result ? null : result;

  const chart: BoardChart | null = ordered && ordered.rulesActive > 0 ? {
    title: `Rules matched by each model (out of ${ordered.rulesActive} active rules)`,
    unit: "rules matched", period: "Model", decimals: 0,
    labels: ordered.rows.map((r) => r.record.id),
    series: [{ name: "Rules matched", values: ordered.rows.map((r) => r.matched) }],
    note: `The ${ordered.rows.length} values add up to ${ordered.totalMatched}. A 0 is a real zero: the model matched none of your rules and stays in Browse all.`,
  } : null;

  function turnOff() {
    clearPreferences();
    setConfirming(false);
  }

  return (
    <div className="col">
      <BoardNav current="foryou" />
      <BoardHeading screen={screen} ctx={demo?.ctxHere ?? (prefs
        ? `Preferences “${prefs.name}” · task ${prefs.task} · business area ${prefs.domain} · ${prefs.runtime.toLowerCase()} · current project ${prefs.project === "Yes" ? CURRENT_PROJECT : "off"} · ${result!.rulesActive} rules active · kept in this browser tab`
        : liveState.title)} />
      {demo ? <BoardStateBanner state={demo} demo here={HERE} live={LIVE} /> : (
        <BoardStateBanner state={liveState} demo={false}
          action={liveKey === "suggested"
            ? <Link className="btn p" href={`/marketplace?model=${result!.suggested[0].record.id}#marketplace-selection`}>Open the first suggestion</Link>
            : liveKey === "off" ? <Link className="btn p" href="/marketplace">Browse all models</Link>
              : <Link className="btn p" href="/marketplace/preferences">{liveKey === "needs" ? "Set preferences" : "Change preferences"}</Link>} />
      )}
      <BoardTiles kv={demo?.kv ?? (result ? [
        ["Suggested", `${result.suggested.length} of 6 models`],
        ["Not suggested", `${6 - result.suggested.length} of 6 · still in Browse all`],
        ["Rules active", String(result.rulesActive)],
        ["Rules matched in total", String(result.totalMatched)],
        ["Uses ratings or popularity", "No"],
        ["Trending", "Unavailable"],
      ] : stateOf(screen, liveKey).kv ?? [])} />
      {prefs && (
        <div className={boardStyles.actions}>
          <Link className="btn" href="/marketplace/preferences">Change preferences</Link>
          {!confirming ? (
            <button ref={offButton} type="button" className="btn" onClick={() => setConfirming(true)}>Turn suggestions off</button>
          ) : (
            <div role="group" aria-label="Turn suggestions off?" className={boardStyles.actions}
              onKeyDown={(e) => { if (e.key === "Escape") { setConfirming(false); requestAnimationFrame(() => offButton.current?.focus()); } }}>
              <span className="sm">Turn suggestions off and forget these choices?</span>
              <button type="button" className="btn p" autoFocus onClick={turnOff}>Yes, turn off</button>
              <button type="button" className="btn" onClick={() => { setConfirming(false); requestAnimationFrame(() => offButton.current?.focus()); }}>Cancel</button>
            </div>
          )}
        </div>
      )}
      {showList && ordered && (
        <section aria-labelledby="foryou-cards" className="col" style={{ gap: 10 }}>
          <h2 id="foryou-cards" className="b">{screen.cardsTitle}</h2>
          <ol className="g3" style={{ listStyle: "none", padding: 0, margin: 0 }} data-testid="suggestions">
            {ordered.suggested.map((row) => {
              const reasons = suggestionReasons(row);
              const id = `why-${row.record.id}`;
              return (
                <li key={row.record.id} className="card col" style={{ gap: 8 }}>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    <h3 className="b sm" style={{ margin: 0 }}>{row.record.name} · {row.record.id} v{row.record.version}</h3>
                    <span className="chip inf">{row.matched} of {ordered.rulesActive} rules</span>
                  </div>
                  <dl className="kvs sm" id={id}>
                    <dt>Why it is here</dt><dd>{reasons.why}</dd>
                    {reasons.missed && <><dt>Did not match</dt><dd>{reasons.missed}</dd></>}
                    <dt>What is known</dt><dd>{knownText(row)}</dd>
                    <dt>Not considered</dt><dd>Rating, popularity, price</dd>
                  </dl>
                  <Link className={`btn s ${boardStyles.full}`} aria-describedby={id}
                    href={`/marketplace?model=${row.record.id}#marketplace-selection`}>Open model<span className="sr-only"> {row.record.name} v{row.record.version}</span></Link>
                </li>
              );
            })}
            <li className="card col" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 6 }}><h3 className="b sm" style={{ margin: 0 }}>Trending</h3><span className="chip ol">Unavailable</span></div>
              <p className="xs mu">No usage or popularity counts are collected across workspaces, so there is nothing to rank. Unavailable, not 0.</p>
            </li>
          </ol>
        </section>
      )}
      {(showRows || demo?.key === "failed") && (
        <div className="tw" role="region" aria-label={screen.tableLabel} tabIndex={0} data-testid="rule-table">
          <table className={`tbl sm ${boardStyles.wrapTable}`} style={{ minWidth: 820 }}>
            <thead><tr>
              <th scope="col">Model</th>
              {(["R1", "R2", "R3"] as const).map((r, i) => <th key={r} scope="col">{r} · {prefs ? [`task = ${prefs.task}`, `business area = ${prefs.domain}`, `project = ${CURRENT_PROJECT}`][i] : ["task", "business area", "project"][i]}</th>)}
              <th scope="col">Rules matched</th><th scope="col">Shown as</th>
            </tr></thead>
            <tbody>
              {(demo?.key === "failed" || !ordered ? null : ordered.rows)?.map((row) => {
                const place = ordered!.suggested.indexOf(row);
                return (
                  <tr key={row.record.id}>
                    <th scope="row">{row.record.id} v{row.record.version} · {row.record.name}</th>
                    <td>{ruleCell(row, 0)}</td><td>{ruleCell(row, 1)}</td><td>{ruleCell(row, 2)}</td>
                    <td className="mono">{row.matched}</td>
                    <td>{row.runtimeHidden ? "Hidden by the runtime choice · in Browse all" : place >= 0 ? `Suggestion ${place + 1}` : "Not suggested · in Browse all"}</td>
                  </tr>
                );
              }) ?? (demo?.rows ?? []).map((row) => (
                <tr key={String(row[0])}>{row.map((cell, i) => (i === 0 ? <th key={i} scope="row">{String(cell)}</th> : <td key={i}>{String(cell)}</td>))}</tr>
              ))}
              {ordered && demo?.key !== "failed" && (
                <tr>
                  <th scope="row">Total</th>
                  <td>{ordered.columnSums.R1} Yes</td><td>{ordered.columnSums.R2} Yes</td><td>{ordered.columnSums.R3} Yes</td>
                  <td className="mono">{ordered.totalMatched}</td>
                  <td>{ordered.suggested.length} suggested · {6 - ordered.suggested.length} not</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {chart && !demo?.noChart && demo?.key !== "failed" && <ExactValuesChart chart={chart} testId="rules-chart" />}
      <BoardActions actions={screen.actions ?? []} />
      <BoardStateIndex screen={screen} live={LIVE} here={HERE} current={demo?.key ?? liveKey} />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
