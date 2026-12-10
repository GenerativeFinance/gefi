"use client";

import { closingTail, type TailPath } from "@/lib/m8/scenario-tail";
import { scenarioMoney } from "@/lib/m8/scenario-reference";
import type { PairOutput } from "@/lib/m8/scenario-controlled-comparison";

type TailRun = { label: string; output: PairOutput };

/** Element id of the exact paired-path table that "Inspect path N" hands focus to. */
export const EXACT_PATHS_ID = "exact-paired-paths";

/**
 * #99 tail of each recorded 40-path population at the horizon end: lowest and highest paths,
 * outcomes beyond nearest-rank p5/p95 and the zero-cash count, with the full sorted table.
 */
export function ScenarioTailView({ runs, onInspect }: { runs: readonly TailRun[]; onInspect: (path: string) => void }) {
  function inspect(path: number) {
    onInspect(String(path));
    requestAnimationFrame(() => document.getElementById(EXACT_PATHS_ID)?.focus());
  }
  const tails = runs.map(run => ({ run, tail: closingTail(run.output) }));
  const mark = (item: TailPath, tail: ReturnType<typeof closingTail>) =>
    item.closingMinor < tail.p5 ? "below p5" : item.closingMinor > tail.p95 ? "above p95" : "within p5–p95";
  return <section className="col" aria-labelledby="scenario-tail-title" data-testid="scenario-tail">
    <h3 className="b" id="scenario-tail-title">Tails · June 2025 closing cash across every recorded path</h3>
    <p className="sm">Each condition&apos;s 40 recorded paths, sorted by closing cash. These are exact recorded values, not resampled or extrapolated. The invented history is deliberately regular, so a narrow spread is a property of this fixture, not evidence of low risk.</p>
    <ul className="col sm" aria-label="Tail summary">
      {tails.map(({ run, tail }) => <li key={run.label}>
        <b>{run.label}:</b> lowest {scenarioMoney(tail.sorted[0].closingMinor)} (path {tail.sorted[0].path}) to highest {scenarioMoney(tail.sorted[tail.paths - 1].closingMinor)} (path {tail.sorted[tail.paths - 1].path}), a range of {scenarioMoney(tail.range)}.
        {" "}{tail.atOrBelowZero} of {tail.paths} paths at or below zero cash.
        {" "}{tail.beyondP5.length ? `Below p5: path ${tail.beyondP5.map(item => item.path).join(", ")}.` : "No path below p5."}
        {" "}{tail.beyondP95.length ? `Above p95: path ${tail.beyondP95.map(item => item.path).join(", ")}.` : "No path above p95."}
      </li>)}
    </ul>
    {tails.map(({ run, tail }) => <div key={run.label} className="tw" role="region" tabIndex={0} aria-label={`${run.label} tail paths`} style={{ minWidth: 0, width: "100%", maxWidth: "100%" }}>
      <table className="tbl sm">
        <caption>{run.label} · 3 lowest, 3 highest</caption>
        <thead><tr><th scope="col">Rank</th><th scope="col" className="r">Path</th><th scope="col" className="r">Closing cash</th><th scope="col">Position</th><th scope="col">Inspect</th></tr></thead>
        <tbody>
          {[...tail.lowest.map((item, i) => ({ item, rank: i + 1 })), ...tail.highest.map((item, i) => ({ item, rank: tail.paths - i }))].map(({ item, rank }) =>
            <tr key={`${rank}-${item.path}`}>
              <th scope="row">{rank} of {tail.paths}</th>
              <td className="num r">{item.path}</td>
              <td className="num r">{scenarioMoney(item.closingMinor)}</td>
              <td>{mark(item, tail)}</td>
              <td><button className="btn s" type="button" onClick={() => inspect(item.path)}>Inspect path {item.path}</button></td>
            </tr>)}
        </tbody>
      </table>
    </div>)}
    <details>
      <summary>All 40 sorted closing values for each condition</summary>
      <div className="tw" role="region" tabIndex={0} aria-label="Sorted closing cash, every recorded path" style={{ minWidth: 0, width: "100%", maxWidth: "100%" }}>
        <table className="tbl sm">
          <caption>Rank 1 is lowest</caption>
          <thead><tr><th scope="col">Rank</th>{tails.map(({ run }) => <th key={run.label} scope="col">{run.label} · path, cash</th>)}</tr></thead>
          <tbody>{tails[0].tail.sorted.map((_, i) => <tr key={i}>
            <th scope="row">{i + 1}</th>
            {tails.map(({ run, tail }) => <td key={run.label}>path {tail.sorted[i].path} · {scenarioMoney(tail.sorted[i].closingMinor)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </section>;
}
