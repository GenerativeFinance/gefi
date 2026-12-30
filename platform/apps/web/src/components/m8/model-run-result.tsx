"use client";

import { resultSeries, rowField, type FieldUnit, type ResultTable } from "@gefi/schemas/domain/model-contract";
import { useId, useState } from "react";
import { humanize, inputChanges } from "@/lib/m8/model-run-form";
import { factDifferences, moneyOfRun, readable, reasonText, resultFacts, tableCsv, tableRows, unitName, type Money, type ShownRun } from "@/lib/m8/model-run";
import { firstField, mainFields, mainResults, mainText, orderedTables, type RunSummary } from "@/lib/m8/model-run-summary";
import { runCautions } from "@/lib/m8/run-cautions";
import { MAX_LINES, ModelRunChart, type ChartLine } from "./model-run-chart";

export const runButton = "min-h-11 rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-60";
export const runSelect = "min-h-11 w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 sm:max-w-md";
const cell = "border-b border-slate-800 px-2 py-1 text-left align-top";
const ROWS = 100;

/** A path of field names in words: "projection.points[]" reads "Projection / Points". */
export const placeText = (path: string) => path.split(".").map(part => /^\d+$/.test(part) ? `${Number(part) + 1}` : humanize(part.replace("[]", ""))).join(" / ");
/** A part named by position, as the drawn series name it: "periods[0]/facilities[1]" reads "Periods 1 / Facilities 2". */
const partText = (group: string) => group.split("/").map(part => part.replace(/^(.*)\[(\d+)\]$/, (_, name: string, index: string) => `${humanize(name)} ${Number(index) + 1}`)).join(" / ");
export const shortId = (id: string) => id.slice(0, 8);
export const runTitle = (run: Pick<ShownRun, "runId" | "createdAt">) => `Run ${shortId(run.runId)} · ${run.createdAt.slice(0, 16).replace("T", " ")} UTC`;

export function saveFile(name: string, type: string, content: BlobPart) {
  const url = URL.createObjectURL(new Blob([content], { type })), link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** How a unit is drawn: amounts in whole currency and rates in percent when that is known, as in the table beside the chart. */
function scaleOf(unit: FieldUnit, money: Money): { divide: number; text: string } {
  if (unit === "currency_minor") return money ? { divide: 10 ** money.minorDigits, text: money.currency } : { divide: 1, text: "minor units" };
  return unit === "ppm" ? { divide: 10_000, text: "%" } : { divide: 1, text: unit === "basis_points" ? "basis points" : "" };
}

function linesOf(table: ResultTable, field: string, run: ShownRun, label: (group: string) => string, only: string | null): ChartLine[] {
  const money = moneyOfRun(run);
  return resultSeries(table, run.output).filter(series => series.field === field && (only === null || series.group === only)).map(series => {
    const { divide } = scaleOf(series.unit, money);
    return { name: label(series.group), points: series.points.filter(point => point.x !== null).map(point => ({ x: String(point.x),
      plot: point.plot === null ? null : point.plot / divide, text: readable(unitName({ name: field, unit: series.unit }), point.exact, money) })) };
  });
}

function TableView({ table, run, other, first }: { table: ResultTable; run: ShownRun; other: ShownRun | null; first: string | null }) {
  const id = useId(), money = moneyOfRun(run), rows = tableRows(table, run.output), parents = rows.some(row => row.group);
  const [all, setAll] = useState(false), [chosen, setChosen] = useState(""), [group, setGroup] = useState("");
  if (!rows.length) return <p className="text-sm">{placeText(table.path)}: this run has no rows.</p>;
  const series = resultSeries(table, run.output).filter(item => new Set(item.points.filter(point => point.plot !== null && point.x !== null).map(point => point.x)).size > 1);
  const fields = [...new Set(series.map(item => item.field))];
  const field = fields.includes(chosen) ? chosen : firstField(series, first);
  const groups = [...new Set(series.filter(item => item.field === field).map(item => item.group))];
  // The two runs of a comparison share one group, so a line's colour always means the run there.
  const single = groups.length > MAX_LINES || other !== null && groups.length > 1, only = single ? groups.includes(group) ? group : groups[0]! : null;
  const unit = table.fields.find(item => item.name === field)?.unit ?? null, scale = scaleOf(unit, money);
  const comparable = other !== null && JSON.stringify(moneyOfRun(other)) === JSON.stringify(money);
  const lines = field === undefined ? [] : [...linesOf(table, field, run, name => other ? runTitle(run) : name ? partText(name) : placeText(field), only),
    ...(comparable ? linesOf(table, field, other!, () => `Compared with ${runTitle(other!)}`, only) : [])];
  const nested = [...new Set(rows.flatMap(({ row }) => Object.keys(row).filter(name => typeof row[name] === "object" && row[name] !== null && !table.fields.some(item => item.name === name || item.name.startsWith(`${name}.`)))))];
  const open = rows.filter(({ row }) => table.axis && row[table.axis.field] === null).length;
  return <section className="min-w-0 space-y-3 border-t border-slate-700 pt-3" aria-labelledby={`${id}-heading`}>
    <h5 id={`${id}-heading`} className="font-semibold">{placeText(table.path)}</h5>
    {field !== undefined && <>
      <div className="flex min-w-0 flex-wrap gap-3">
        <label className="min-w-0 text-sm">Value to draw
          <select className={runSelect} value={field} onChange={event => setChosen(event.currentTarget.value)}>{fields.map(name => <option key={name} value={name}>{placeText(name)}</option>)}</select></label>
        {single && <label className="min-w-0 text-sm">Part to draw
          <select className={runSelect} value={only!} onChange={event => setGroup(event.currentTarget.value)}>{groups.map(name => <option key={name} value={name}>{partText(name)}</option>)}</select></label>}
      </div>
      <ModelRunChart title={`${placeText(field)} by ${humanize(table.axis!.field).toLowerCase()}`} unit={scale.text} lines={lines} payments={field === "amountMinor" && table.axis!.kind === "date"} />
      {open > 0 && <p className="text-xs text-slate-400">{open} open-ended row{open === 1 ? " has" : "s have"} no place on this axis and {open === 1 ? "is" : "are"} only in the table.</p>}
      {other && !comparable && <p className="text-xs text-slate-400">The compared run is in another currency, so it is not drawn here.</p>}
    </>}
    <div className="max-h-96 overflow-auto" role="region" tabIndex={0} aria-label={`${placeText(table.path)}, exact values`}>
      <table className="w-full border-collapse text-sm">
        <caption className="pb-1 text-left text-xs text-slate-400">Exact values of the open run · {rows.length} row{rows.length === 1 ? "" : "s"}</caption>
        <thead><tr>{parents && <th scope="col" className={cell}>Part</th>}{table.fields.map(item => <th scope="col" key={item.name} className={cell}>{placeText(item.name)}</th>)}</tr></thead>
        <tbody>{(all ? rows : rows.slice(0, ROWS)).map(({ group: part, row }, index) => <tr key={index}>
          {parents && <td className={cell}>{part}</td>}
          {table.fields.map(item => <td key={item.name} className={`${cell} whitespace-nowrap tabular-nums`}>{readable(unitName(item), rowField(row, item.name), money)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {nested.length > 0 && <p className="text-xs text-slate-400">Each row also holds: {nested.map(name => humanize(name).toLowerCase()).join(", ")}. Lists have their own table here, and the stored result (JSON) has everything.</p>}
    <div className="flex flex-wrap gap-2">
      {rows.length > ROWS && !all && <button type="button" className={runButton} onClick={() => setAll(true)}>Show all {rows.length} rows</button>}
      <button type="button" className={runButton} onClick={() => saveFile(`gefi-${shortId(run.runId)}-${table.path.replace(/[^A-Za-z0-9]+/g, "-").replace(/-$/, "")}.csv`, "text/csv", tableCsv(table, run.output))}>
        Save this table (CSV)</button>
    </div>
  </section>;
}

export function ModelRunResult({ experimentId, run, other, tables, summary }: { experimentId: string; run: ShownRun; other: ShownRun | null; tables: ResultTable[]; summary: RunSummary | null }) {
  if (!run.output) return null;
  const money = moneyOfRun(run), facts = resultFacts(run.output), main = mainResults(summary, run.output), shown = orderedTables(summary, tables, run.output);
  const cautions = runCautions(experimentId, run.output);
  return <div className="min-w-0 space-y-4">
    {cautions.length > 0 && <section className="min-w-0 rounded-md border border-amber-400 p-3" aria-labelledby="model-run-cautions">
      <h5 id="model-run-cautions" className="font-semibold">Before you use this result</h5>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" data-testid="model-run-cautions">{cautions.map(text => <li key={text} className="break-words">{text}</li>)}</ul>
    </section>}
    {main.length > 0 && <section className="min-w-0 space-y-3" aria-labelledby="model-run-main">
      <h5 id="model-run-main" className="font-semibold">Main results</h5>
      <dl className="grid min-w-0 gap-3 sm:grid-cols-2" data-testid="model-run-main">
        {main.map(item => <div key={item.path} className="flex min-w-0 flex-col-reverse justify-end rounded-md border border-slate-700 p-3"><dt className="text-sm text-slate-300">{item.label}</dt>
          <dd className="break-words text-lg font-semibold tabular-nums">{mainText(item, money)}</dd></div>)}
      </dl>
    </section>}
    {summary && <p className="break-words text-sm">{summary.method.does}</p>}
    {facts.length > 0 && <details open={!main.length && !tables.some(table => mainFields(summary, table).length)} className="min-w-0"><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">All single values ({facts.length})</summary>
      <dl className="grid min-w-0 gap-x-6 gap-y-2 text-sm sm:grid-cols-2" data-testid="model-run-facts">
        {facts.map(fact => <div key={fact.path} className="min-w-0 border-b border-slate-800 pb-1"><dt className="text-slate-400">{placeText(fact.path)}</dt>
          <dd className="break-words tabular-nums">{readable(fact.name, fact.value, money)}</dd></div>)}
      </dl></details>}
    {shown.map(table => <TableView key={`${run.runId}:${table.path}`} table={table} run={run} other={other?.output ? other : null} first={mainFields(summary, table)[0] ?? null} />)}
  </div>;
}

export function ModelRunComparison({ run, other }: { run: ShownRun; other: ShownRun }) {
  const changes = run.input && other.input ? inputChanges(other.input, run.input) : null;
  const differences = run.output && other.output ? factDifferences(other.output, run.output) : null;
  const [money, before] = [moneyOfRun(run), moneyOfRun(other)], sameMoney = JSON.stringify(money) === JSON.stringify(before);
  const outcome = (item: ShownRun) => item.status === "passed" ? "passed" : `${item.status}${item.reason ? ` (${reasonText(item.reason)})` : ""}`;
  return <section className="min-w-0 space-y-3 rounded-md border border-slate-700 p-3" aria-labelledby="model-run-comparison" data-testid="model-run-comparison">
    <h4 id="model-run-comparison" className="font-semibold">What changed</h4>
    <p className="break-words text-sm">{runTitle(other)}: {outcome(other)}. {runTitle(run)}: {outcome(run)}.</p>
    {changes === null ? <p className="text-sm">One of the runs used a project dataset and kept only its fingerprint, so the inputs cannot be compared here.</p>
      : changes.length === 0 ? <p className="text-sm">Both runs used the same inputs.</p>
        : <ComparisonTable caption={`Inputs that differ (${changes.length})`} head={["Input", "Compared run", "Open run"]} rows={changes.map(item => { const name = item.path.split(".").filter(part => !/^\d+$/.test(part)).at(-1) ?? "";
          return [placeText(item.path), item.before === undefined ? "Not there" : readable(name, item.before, before), item.after === undefined ? "Not there" : readable(name, item.after, money)]; })} />}
    {differences === null ? <p className="text-sm">One of the runs has no result, so there are no figures to compare.</p>
      : differences.length === 0 ? <p className="text-sm">No single figure differs. Rows can still differ; the charts below draw both runs.</p>
        : <ComparisonTable caption={`Figures that differ (${differences.length})`} head={["Figure", "Compared run", "Open run", "Change"]}
          rows={differences.map(item => [placeText(item.path), readable(item.name, item.before, before), readable(item.name, item.after, money),
            item.change === null || !sameMoney ? "—" : `${item.change.startsWith("-") ? "" : "+"}${readable(item.name, item.change, money)}`])} />}
  </section>;
}

export function ComparisonTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  const [all, setAll] = useState(false);
  return <div className="space-y-2"><div className="max-h-96 overflow-auto" role="region" tabIndex={0} aria-label={caption}>
    <table className="w-full border-collapse text-sm"><caption className="pb-1 text-left text-xs text-slate-400">{caption}</caption>
      <thead><tr>{head.map(name => <th key={name} scope="col" className={cell}>{name}</th>)}</tr></thead>
      <tbody>{(all ? rows : rows.slice(0, ROWS)).map((row, index) => <tr key={index}>{row.map((text, column) => column === 0
        ? <th key={column} scope="row" className={`${cell} font-normal`}>{text}</th> : <td key={column} className={`${cell} min-w-28 [overflow-wrap:anywhere] tabular-nums`}>{text}</td>)}</tr>)}</tbody>
    </table></div>
    {rows.length > ROWS && !all && <button type="button" className={runButton} onClick={() => setAll(true)}>Show all {rows.length}</button>}
  </div>;
}
