"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { button, link, panel, ProblemNote, Scroll, type Address, type Load } from "./project-backtests";
import { APPROVAL_LABEL, compareRuns, describe, lostAccess, money, range, type Compared } from "@/lib/m8/project-backtests";

const side = (signal: number | null | undefined) => signal == null ? "had no signal" : signal > 0 ? "was long" : signal < 0 ? "was short" : "was flat";

export function BacktestComparison({ project, runs, href, onLost, onCompare }: {
  project: string; runs: string[]; href: (next: Address & { slot?: string }) => string; onLost: () => void; onCompare: (keys: string[]) => void;
}) {
  const [answer, setAnswer] = useState<{ of: string; load: Load<Compared> }>();
  const [tries, setTries] = useState(0);
  const wanted = runs.join(","), ready = runs.length >= 2 && runs.length % 2 === 0;
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    compareRuns(project, wanted.split(","), controller.signal).then(load => { if (lostAccess(load)) onLost(); else setAnswer({ of: wanted, load }); }, () => {});
    return () => controller.abort();
  }, [project, wanted, ready, tries, onLost]);
  const load = answer?.of === wanted ? answer.load : null, data = load?.kind === "ok" ? load.data : null, comparison = data?.comparison;
  const name = (key: string | null, undecided: string | null) => key === null ? undecided ? "Not enough data to say" : "Too close to call" : describe(comparison!.builds[comparison!.feeds.some(row => row.runs[1] === key) ? 1 : 0]!);
  /** Which strategy and feed a run is, once the comparison says so. */
  const about = (key: string) => { const row = comparison?.feeds.find(feed => feed.runs.includes(key)); return row ? `${describe(comparison!.builds[row.runs.indexOf(key)]!)} on ${row.feed.id}` : key; };
  const old = data?.runs.filter(row => row.approvalNow !== "approved") ?? [];

  return <section className={panel} aria-labelledby="backtest-comparison">
    <h2 id="backtest-comparison" className="text-xl font-semibold">Comparison</h2>
    <ul className="space-y-1 text-sm" aria-label="Runs in this comparison">{runs.map(key => <li key={key} className="flex flex-wrap items-center gap-3">
      <Link className={link} scroll={false} href={href({ run: key })}>{about(key)}</Link>
      <button type="button" className={button} aria-label={`Remove ${about(key)}`} onClick={() => onCompare(runs.filter(other => other !== key))}>Remove</button></li>)}</ul>
    {!ready && <p role="status">Add one more run. Compare two strategies on the same price feed, on up to four feeds.</p>}
    {ready && !load && <p role="status">Comparing saved runs…</p>}
    {ready && load && load.kind !== "ok" && <ProblemNote problem={load} retry={() => { setAnswer(undefined); setTries(n => n + 1); }} />}
    {data && comparison && <div className="space-y-4" data-testid="backtest-compared">
      {old.length > 0 && <p>Approval has changed for {old.map(row => `${about(row.key)} (${APPROVAL_LABEL[row.approvalNow].toLowerCase()})`).join(", ")}. The saved results are still shown.</p>}
      {comparison.directionChanges && <p><strong>The order reverses between feeds.</strong> Neither strategy is better overall.</p>}
      <p className="text-sm">{comparison.pooledReason}</p>
      <Scroll label="Results by feed"><table className="w-full text-left text-sm"><caption className="mb-2 text-left font-semibold">Net result by feed</caption>
        <thead><tr><th scope="col" className="py-1 pr-4">Feed</th>{comparison.builds.map((build, i) => <th key={i} scope="col" className="pr-4">{describe(build)}</th>)}
          <th scope="col" className="pr-4">Second less first</th><th scope="col" className="pr-4">Mean difference by date</th><th scope="col">Ahead</th></tr></thead>
        <tbody>{comparison.feeds.map((row, i) => <tr key={row.feed.id + row.feed.vintage} className="border-t border-slate-800">
          <th scope="row" className="py-1 pr-4"><a className={link} href={`#feed-${i}`}>{row.feed.id}</a> <span className="text-slate-400">{row.feed.vintage}</span></th>
          {row.net.map((net, i) => <td key={i} className="whitespace-nowrap pr-4">{money(net, comparison.currency)}</td>)}
          <td className="whitespace-nowrap pr-4">{money(row.difference, comparison.currency)}</td><td className="pr-4">{range(row.meanDifferenceInterval, comparison.currency)}</td><td>{name(row.leader, row.undecided)}</td></tr>)}</tbody></table></Scroll>
      {comparison.feeds.map((row, i) => <section key={row.feed.id + row.feed.vintage} id={`feed-${i}`} tabIndex={-1} aria-label={`Largest differences on ${row.feed.id}`} className="scroll-mt-24 space-y-2 focus:outline focus:outline-2 focus:outline-cyan-300">
        <h3 className="font-semibold">Largest differences on {row.feed.id}</h3>
        <p className="text-sm">{row.matchedSlots} decisions matched on {row.matchedDates} dates. {row.leftOut.length ? `Left out: ${row.leftOut.join(", ")}.` : "None were left out."}
          {row.leftOut.length > 0 && " The difference and the strategy ahead cover matched decisions only, while the net results cover each whole run, so the two can disagree."}{row.undecided && ` ${row.undecided}.`}</p>
        {row.largest.length === 0 ? <p className="text-sm">Both strategies did the same.</p> : <ul className="space-y-1 text-sm">{row.largest.map(item => <li key={item.slot}>
          {item.slot}: {money(item.difference, comparison.currency)} · {row.runs.map((key, i) => <span key={key}>{i > 0 && " · "}<Link className={link} scroll={false} href={href({ run: key, slot: item.slot })}>
            {describe(comparison.builds[i]!)} {side(item.signals[i])}</Link></span>)}</li>)}</ul>}
      </section>)}
    </div>}
  </section>;
}
