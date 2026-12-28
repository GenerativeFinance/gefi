"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { scaled, unscaled } from "@/lib/m8/round-pack-inputs";
import { sameModel } from "@/lib/m8/round-pack-identity";
import { calculate, cellOf, gridOf, openStoredRun, printMoney, refusalOf, type StoredRun, type Workbench } from "@/lib/m8/round-pack-results";
import { checkGrid, gridCellInput, NOT_RUN, vcVersionId, type GridSpec, type RoundStep } from "@/lib/m8/venture-round-pack";
import { recordHref } from "../run-record/run-record-view";
import { Field, tall } from "./fields";

type VcRun = StoredRun<typeof vcVersionId>;

/** Pre-money by exit multiple and number of future rounds. Every value is its own stored run; nothing is estimated between them. */
export function RangeTable({ projectId, bench, base, saved, onRuns }: { projectId: string; bench: Workbench | null; base: VcRun; saved: string[]; onRuns: (ids: string[]) => void }) {
  const [runs, setRuns] = useState<VcRun[]>([]);
  const [multiples, setMultiples] = useState(["", ""]);
  const [further, setFurther] = useState({ date: "", dilution: "" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const keys = useRef(new Map<string, string>()), running = useRef<AbortController | null>(null);
  // Cells still running belong to these valuation inputs and this model; their answers are not added to a later range.
  useEffect(() => () => { running.current?.abort(); }, []);

  // A reopened pack reads exactly the runs its link names. One that cannot be read leaves its cell "Not run" and is named.
  useEffect(() => {
    const request = new AbortController();
    (async () => {
      const found: VcRun[] = [], lost: string[] = [], foreign: string[] = [];
      for (const id of saved) { const opened = await openStoredRun(projectId, id, vcVersionId, request.signal); if (!opened.ok) lost.push(id); else if (sameModel(opened.run.model, base.model)) found.push(opened.run); else foreign.push(id); }
      if (request.signal.aborted || saved.length === 0) return;
      const grid = gridOf(base.input, found.map((run) => run.input)), last = grid.roundSchedule.at(-1);
      setRuns(found);
      setMultiples([0, 1].map((index) => { const value = grid.exitMultiplePpm.filter((entry) => entry !== base.input.exitMultiplePpm)[index]; return value ? unscaled(value, 6) : ""; }));
      if (last && grid.roundSchedule.length > (base.input.dilutionRounds as RoundStep[]).length) setFurther({ date: last.date, dilution: unscaled(last.dilutionPpm, 4) });
      setMessage([lost.length && `${lost.length} saved cell(s) could not be read: ${lost.join(", ")}.`,
        foreign.length && `${foreign.length} saved cell(s) are left out, because they are stored on another model or version: ${foreign.join(", ")}.`].filter(Boolean).join(" "));
    })();
    return () => request.abort();
    // The link is read once; later runs are added below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const grid: GridSpec = useMemo(() => {
    const schedule = base.input.dilutionRounds as RoundStep[], dilution = scaled(further.dilution, 4);
    const extra = further.date && dilution !== null && +dilution >= 0 && +dilution <= 1_000_000 ? [{ date: further.date, dilutionPpm: Number(dilution) }] : [];
    const steps = [...schedule, ...extra];
    const values = multiples.map((text) => Number(scaled(text, 6) ?? 0)).filter((value) => value > 0 && value <= 1_000_000_000);
    return { exitMultiplePpm: [...new Set([...values, base.input.exitMultiplePpm as number])].sort((a, b) => a - b),
      roundCounts: Array.from({ length: steps.length + 1 }, (_, count) => count), roundSchedule: steps };
  }, [base, multiples, further]);

  const cells = useMemo(() => {
    const placed = new Map<string, VcRun>();
    for (const run of [...runs, base]) { const at = cellOf(base.input, grid, run.input); if (at) placed.set(`${at.exitMultiplePpm}:${at.roundCount}`, run); }
    return checkGrid(grid, grid.exitMultiplePpm.flatMap((exitMultiplePpm) => grid.roundCounts.map((roundCount) => {
      const run = placed.get(`${exitMultiplePpm}:${roundCount}`);
      return { exitMultiplePpm, roundCount, run: run ? { runId: run.runId, stored: run } : null };
    })));
  }, [grid, runs, base]);
  const cell = (exitMultiplePpm: number, roundCount: number) =>
    (cells.find((entry) => entry.exitMultiplePpm === exitMultiplePpm && entry.roundCount === roundCount)!.run as { stored: VcRun } | null)?.stored ?? null;
  const open = cells.filter((entry) => entry.run === null);

  async function runCells(wanted: { exitMultiplePpm: number; roundCount: number }[]) {
    if (!bench) return;
    const request = new AbortController();
    running.current = request;
    setBusy(true);
    const added: VcRun[] = [];
    let text = "";
    for (const [index, { exitMultiplePpm, roundCount }] of wanted.entries()) {
      setMessage(`Running cell ${index + 1} of ${wanted.length}…`);
      const answer = await calculate(bench, vcVersionId, gridCellInput(base.input, grid, exitMultiplePpm, roundCount), keys.current, request.signal);
      if (request.signal.aborted) return;
      if (!answer.ok) { text = `Stopped at ${unscaled(exitMultiplePpm, 6)}×, ${roundCount} future round(s): no usable answer${"code" in answer.state ? ` (${answer.state.code})` : ""}. Run it again; the same request cannot make a second run.`; break; }
      added.push(answer.run);
      setRuns((now) => [...now, answer.run]);
    }
    setBusy(false);
    setMessage(text || `${added.length} cell(s) run.`);
    onRuns([...runs, ...added].map((run) => run.runId));
  }

  return (
    <section className="col" aria-labelledby="range-h" data-testid="range">
      <h2 id="range-h" className="h3s">How pre-money changes</h2>
      <p>Implied pre-money by exit multiple and number of future rounds. Every other input stays as in the valuation above.</p>
      {bench && <div className="g4">
        <Field id="range-1" label="Exit multiple to compare" unit="×" value={multiples[0]!} onChange={(value) => setMultiples([value, multiples[1]!])} errors={[]} />
        <Field id="range-2" label="Another exit multiple" unit="×" value={multiples[1]!} onChange={(value) => setMultiples([multiples[0]!, value])} errors={[]} />
        <Field id="range-date" label="One more round to test, date" type="date" value={further.date} onChange={(date) => setFurther({ ...further, date })} errors={[]} />
        <Field id="range-dilution" label="One more round to test, dilution" unit="%" value={further.dilution} onChange={(dilution) => setFurther({ ...further, dilution })} errors={[]} />
      </div>}
      <div className="card" role="region" aria-labelledby="range-h" tabIndex={0} style={{ overflowX: "auto", padding: 0 }}>
        <table className="tbl" style={{ width: "100%" }}>
          <thead><tr><th scope="col" style={first}>Exit multiple</th>{grid.roundCounts.map((count) => <th key={count} scope="col">{count} future round{count === 1 ? "" : "s"}</th>)}</tr></thead>
          <tbody>{grid.exitMultiplePpm.map((multiple) => <tr key={multiple}><th scope="row" style={first}>{unscaled(multiple, 6)}×</th>
            {grid.roundCounts.map((count) => {
              const run = cell(multiple, count), refusal = run && refusalOf(run), isBase = run?.runId === base.runId;
              return <td key={count} data-cell={`${unscaled(multiple, 6)}x${count}`} style={{ minWidth: 150, ...(isBase ? { outline: "2px solid #B3AAFF", outlineOffset: -2 } : {}) }}>
                {!run ? <>{NOT_RUN}{bench && <><br /><button type="button" className="btn" disabled={busy} onClick={() => runCells([{ exitMultiplePpm: multiple, roundCount: count }])}
                  aria-label={`Run this cell: ${unscaled(multiple, 6)} times, ${count} future rounds`}>Run this cell</button></>}</>
                  : <><span className="b">{refusal ? refusal.rule : printMoney(run.output!.impliedPreMoneyMinor!)}</span>{isBase && " (base case)"}<br /><Link className="xs" href={recordHref(projectId, run.runId)} aria-label={`Run record of ${unscaled(multiple, 6)} times, ${count} future rounds`}>Run record</Link></>}
              </td>;
            })}</tr>)}</tbody>
        </table>
      </div>
      {bench && open.length > 1 && <div><button type="button" className="btn" style={tall} disabled={busy} onClick={() => runCells(open)}>Run the {open.length} cells not run</button></div>}
      <p role="status" data-testid="range-status">{message}</p>
    </section>
  );
}
const first = { position: "sticky" as const, left: 0, background: "var(--s1)", minWidth: 90, textAlign: "left" as const };
