"use client";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import {
  barShapes, csvFile, drawnNumber, fractionNote, linePoints, listText, orderAxis, orderText, orderUnit, outcomeMeans, periodsOf, rangeOf, readRow, scalesOf, selectRows,
  summarise, tableOf, valueAxis, valueToY, type ChartAxis, type ChartChoice, type ChartSelection, type ChartView,
} from "@/lib/site/model-chart";
import { VALUE_LENGTH, shortValue } from "@/lib/site/model-page-parts";
import styles from "./chart.module.css";
import page from "./model-page.module.css";
import { LongValues, Outcome, RecordedValue, SourceLink } from "./pieces";

/** One view as a browser component gets it: with the finished words that the server has read for it. */
export type ChartEntry = Readonly<{
  view: ChartView;
  /** The outcome of its test in words. */
  outcome: string;
  /** The address of each source file, in the order of `view.sources`. */
  links: readonly string[];
  /** The plain words for the recorded codes in the names of its rows and in its table. */
  words: Readonly<Record<string, string>>;
}>;
type Words = (text: string) => string;
/** Puts the plain words of an entry in place of its recorded codes. */
export function wordsWith(known: ChartEntry["words"]): Words {
  const codes = Object.keys(known).sort((a, b) => b.length - a.length);
  return (text) => known[text] ?? codes.reduce((shown, code) => shown.replaceAll(code, known[code]), text);
}

/** The drawing is made in this box and placed in per cent, so text keeps its size at every width and no script is needed. */
const BOX = { left: 0, top: 0, width: 700, height: 280 };
/** Bars of more rows than this stand upright beside each other. Fewer rows, and rows with a name, are lying bars with their values. */
const MOST_LYING = 12;
/** More marks than this cannot be told apart on a phone. The table is shown there first. */
const MOST_ON_PHONE = 24;
/** The width of one character of the axis, and the least room for the texts of a horizontal axis on a phone and on a wide screen, in pixels. */
const CHARACTER = 7.4;
const ORDER_ROOM = { phone: 150, wide: 380 } as const;
const VALUE_ROOM = { phone: 100, wide: 320 } as const;
const percent = (part: number, whole: number) => `${Number((part / whole * 100).toFixed(3))}%`;

/** Each series keeps its colour, its shape and its dashes, whichever others are chosen. */
const SHAPES = [
  "M6 1a5 5 0 1 0 0 10A5 5 0 0 0 6 1z", "M1.5 1.5h9v9h-9z", "M6 .8l5.4 10H.6z", "M6 .3L11.7 6 6 11.7.3 6z",
  "M6 11.2L.6 1.2h10.8z", "M4.2 1h3.6v3.2H11v3.6H7.8V11H4.2V7.8H1V4.2h3.2z", "M2.8.9L6 4.1 9.2.9l1.9 1.9L7.9 6l3.2 3.2-1.9 1.9L6 7.9l-3.2 3.2L.9 9.2 4.1 6 .9 2.8z",
];
const DASHES = [undefined, "8 4", "2 4", "10 3 2 3", "5 3", "14 4", "3 6"];
const Mark = ({ slot, style }: { slot: number; style?: CSSProperties }) => <svg className={styles.mark} data-slot={slot} style={style} viewBox="0 0 12 12" aria-hidden="true"><path d={SHAPES[slot]} /></svg>;
/** The sign of a series in the key and beside its value. */
const Key = ({ view, slot }: { view: ChartView; slot: number }) => view.form === "bars" ? <span className={styles.swatch} data-slot={slot} aria-hidden="true" />
  : <span className={styles.stroke} data-slot={slot} aria-hidden="true"><svg viewBox="0 0 34 12"><path d="M0 6h34" strokeDasharray={DASHES[slot]} /></svg><Mark slot={slot} /></span>;

const isLying = ({ form, order, rows }: ChartView) => form === "bars" && (order.kind === "name" || rows.length <= MOST_LYING || rows.some(({ name }) => name !== undefined));
const isCrowded = (view: ChartView) => {
  const drawn = view.series.filter(({ opening }) => opening).length;
  return view.form === "line" ? view.rows.length > MOST_ON_PHONE || drawn > 4 : view.form === "bars" && !isLying(view) && view.rows.length * drawn > MOST_ON_PHONE;
};
const orderTitle = (view: ChartView) => orderUnit(view) === null ? view.order.label : `${view.order.label} (${orderUnit(view)})`;

/** Which texts of the axis of lying bars fit into `room` pixels: an even step that keeps the text at zero and at least one other. When these two are too long for one line, every second one goes `below`. */
function labelled(ticks: ChartAxis["ticks"], room: number): readonly Readonly<{ index: number; below: boolean }>[] {
  const width = Math.max(...ticks.map(({ text }) => text.length)) * CHARACTER;
  const last = ticks.length - 1;
  const zero = ticks.findIndex(({ value }) => value === 0);
  const needed = Math.ceil((width + 8) * last / Math.max(1, room - width));
  const every = Math.min(Math.max(zero, last - zero), needed);
  return ticks.flatMap((_tick, index) => (index - zero) % every === 0 ? [{ index, below: needed > every && (index - zero) % (2 * every) === 0 }] : []);
}
/** A text of a horizontal axis. Its place inside the text is its place on the axis, so the first and the last one stay inside. */
const along = (position: number): CSSProperties => ({ left: percent(position, 1), transform: `translateX(-${percent(position, 1)})` });

/** Points on lines or upright bars, with the values at the left and the order below. */
function Upright({ selection, axis, at }: { selection: ChartSelection; axis: ChartAxis; at: number }) {
  const { view, rows, series } = selection;
  const longest = Math.max(...rows.map((row) => orderText(row).length)) * CHARACTER + 14;
  const order = useMemo(() => orderAxis(selection), [selection]);
  const ticks = useMemo(() => (["phone", "wide"] as const).map((size) => {
    const most = Math.max(2, Math.min(size === "phone" ? 4 : 6, Math.floor((ORDER_ROOM[size] + 14) / longest)));
    return { size, ticks: orderAxis(selection, most).ticks };
  }), [selection, longest]);
  const shapes = useMemo(() => {
    if (view.form === "bars") return barShapes(selection, axis, BOX).map((bar) => {
      const slot = view.series.findIndex(({ id }) => id === bar.series);
      return bar.state === "missing" ? <span key={`${bar.series}-${bar.row}`} className={styles.absent} style={{ left: percent(bar.x + bar.width / 2, BOX.width), top: percent(bar.y, BOX.height) }}>missing</span>
        : <i key={`${bar.series}-${bar.row}`} className={styles.bar} data-slot={slot} data-row={bar.row} data-state={bar.state}
          style={{ left: percent(bar.x, BOX.width), width: percent(bar.width, BOX.width), top: percent(bar.y, BOX.height), height: percent(bar.height, BOX.height) }} />;
    });
    const lines = linePoints(selection, axis, BOX);
    const every = Math.ceil(rows.length / MOST_ON_PHONE);
    const range = rangeOf(view)?.map((place) => lines.find(({ series: id }) => id === view.series[place].id));
    const [lower, upper] = range ?? [];
    return <>
      <svg viewBox={`0 0 ${BOX.width} ${BOX.height}`} preserveAspectRatio="none">
        {lower && upper && lower.runs.map((run, index) => {
          const edge = upper.points.filter(({ row, y }) => y !== null && run.some((point) => point.row === row));
          return <polygon key={index} data-range points={[...run.filter(({ row }) => edge.some((point) => point.row === row)), ...edge.reverse()].map(({ x, y }) => `${x},${y}`).join(" ")} />;
        })}
        {lines.map((line) => {
          const slot = view.series.findIndex(({ id }) => id === line.series);
          return line.runs.map((run, index) => <polyline key={`${line.series}-${index}`} data-slot={slot} strokeDasharray={DASHES[slot]} points={run.map(({ x, y }) => `${x},${y}`).join(" ")} />);
        })}
      </svg>
      {lines.map((line) => {
        const slot = view.series.findIndex(({ id }) => id === line.series);
        return line.points.map(({ row, x, y }) => {
          const alone = line.points[row - 1]?.y == null && line.points[row + 1]?.y == null;
          return y === null || (row % every > 0 && !alone) ? null : <span key={`${line.series}-${row}`} className={styles.point} data-row={row} style={{ left: percent(x, BOX.width), top: percent(y, BOX.height) }}><Mark slot={slot} /></span>;
        });
      })}
      {order.positions.map((x, row) => series.every((place) => rows[row].values[place] === null) && <span key={row} className={styles.absent} data-row={row} style={{ left: percent(x, 1), top: percent(1, 1) }}>missing</span>)}
    </>;
  }, [selection, axis, order, rows, series, view]);
  const gutter = Math.max(...axis.ticks.map(({ text }) => text.length));
  return <div className={styles.upright} style={{ "--gutter": `${gutter}ch` } as CSSProperties} aria-hidden="true">
    <div className={styles.plot} data-plot>
      <i className={styles.cursor} data-row={at} style={{ left: percent(order.positions[at], 1) }} />
      {axis.ticks.map(({ value, text }) => <div key={text} className={styles.across} data-zero={value === 0 || undefined} style={{ top: percent(valueToY(axis, BOX, value), BOX.height) }}><span>{text}</span></div>)}
      {shapes}
      {view.levels.map(({ id, value }) => <div key={id} className={styles.level} data-level={id} style={{ top: percent(valueToY(axis, BOX, drawnNumber(value)), BOX.height) }} />)}
    </div>
    {ticks.map(({ size, ticks: found }) => <div key={size} className={styles.under} data-size={size} data-ticks>
      {found.map(({ row, position, text }) => <span key={row} style={along(position)}>{text}</span>)}
    </div>)}
  </div>;
}

/** The text at the end of a lane. A long decimal is cut, and a long fraction cannot be cut: its digits stand below the drawing and in the table. */
const laneText = (text: string) => text.length <= VALUE_LENGTH ? text : shortValue(text) ?? (text.includes("/") ? "long fraction" : text);

/** Lying bars: one group for each row with its name, and the recorded value at the end of each lane. */
function Lying({ selection, axis, at, words }: { selection: ChartSelection; axis: ChartAxis; at: number; words: Words }) {
  const { view, rows, series } = selection;
  const scroller = useRef<HTMLDivElement>(null);
  const shown = useRef(at);
  const bars = useMemo(() => barShapes(selection, axis, { left: 0, top: 0, width: 100, height: 100 }, "lying"), [selection, axis]);
  // Stepping keeps the row in sight inside the box and never moves the page.
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    const box = scroller.current!;
    const row = box.querySelector<HTMLElement>(`[data-row="${at}"]`)!;
    const head = (box.firstElementChild as HTMLElement).offsetHeight;
    box.scrollTop = Math.min(row.offsetTop - head, Math.max(box.scrollTop, row.offsetTop + row.offsetHeight - box.clientHeight));
  }, [at]);
  const place = (value: number) => percent(value - axis.min, axis.max - axis.min);
  const grid = axis.ticks.map(({ value }) => `linear-gradient(var(--${value === 0 ? "ch-zero" : "ch-grid"}) 0 0) ${place(value)} 0 / ${value === 0 ? 2 : 1}px no-repeat`);
  // The zero line is painted over the others.
  grid.sort((a, b) => Number(b.includes("ch-zero")) - Number(a.includes("ch-zero")));
  const worth = Math.max("missing".length, ...bars.map(({ text }) => Math.min(laneText(text).length, VALUE_LENGTH + 1))) * CHARACTER;
  const texts = { phone: labelled(axis.ticks, VALUE_ROOM.phone), wide: labelled(axis.ticks, VALUE_ROOM.wide) };
  return <div ref={scroller} className={styles.lying} style={{ "--ch-lines": grid.join(", "), "--ch-worth": `${Math.ceil(worth)}px` } as CSSProperties} aria-hidden="true">
    <div className={styles.head}>
      <span className={styles.name}>{orderTitle(view)}</span>
      {(["phone", "wide"] as const).map((size) => <span key={size} className={styles.over} data-size={size} data-two={texts[size].some(({ below }) => below) || undefined} data-ticks>
        {texts[size].map(({ index, below }) => <span key={index} data-below={below || undefined} style={along((axis.ticks[index].value - axis.min) / (axis.max - axis.min))}>{axis.ticks[index].text}</span>)}
      </span>)}
      <span className={styles.worth}>Value</span>
    </div>
    {rows.map((row, index) => <div key={index} className={styles.row} data-row={index} data-on={index === at || undefined}>
      <span className={styles.name}>{words(orderText(row))}</span>
      <span className={styles.lanes}>{bars.slice(index * series.length, (index + 1) * series.length).map((bar, lane) => <span key={bar.series} className={styles.lane}>
        <span className={styles.track} data-track>
          {bar.state !== "missing" && <i className={styles.bar} data-slot={series[lane]} data-state={bar.state} data-lying style={{ left: percent(bar.x, 100), width: percent(bar.width, 100) }} />}
          {view.levels.map(({ id, value }) => <i key={id} className={styles.level} data-level={id} data-lying style={{ left: place(drawnNumber(value)) }} />)}
        </span>
        <span className={styles.worth} data-state={bar.state}>{laneText(bar.text)}</span>
      </span>)}</span>
    </div>)}
  </div>;
}

/** The drawing with the point that is read out below it. Buttons, arrow keys and the pointer go from point to point. */
function Drawing({ selection, words }: { selection: ChartSelection; words: Words }) {
  const { view, rows, series } = selection;
  const [wanted, setAt] = useState(0);
  const [quiet, setQuiet] = useState(false);
  const help = useId();
  const at = Math.min(wanted, rows.length - 1);
  const axis = useMemo(() => valueAxis(selection), [selection]);
  const positions = useMemo(() => orderAxis(selection).positions, [selection]);
  const reading = readRow(selection, at);
  const lying = isLying(view);
  const step = (to: number) => { setQuiet(false); setAt(Math.max(0, Math.min(rows.length - 1, to))); };
  const keys = (event: KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    step(to);
  };
  const point = (event: PointerEvent) => {
    const target = event.target as HTMLElement;
    let found = Number(target.closest<HTMLElement>("[data-row]")?.dataset.row ?? NaN);
    const plot = event.currentTarget.querySelector("[data-plot]")?.getBoundingClientRect();
    if (plot) {
      const place = (event.clientX - plot.left) / plot.width;
      found = positions.reduce((best, position, index) => Math.abs(position - place) < Math.abs(positions[best] - place) ? index : best, 0);
    }
    if (Number.isNaN(found)) return;
    // What a pointer passes over is not read aloud.
    setQuiet(true);
    setAt(found);
  };
  const quantity = series.length === 1 ? `${view.series[series[0]].label} (${view.unit})` : view.unit;
  return <div className={styles.drawing} data-drawing>
    <p className={styles.axis}>Value axis: {quantity}</p>
    <div className={styles.stage} role="group" tabIndex={0} aria-label={`Chart: ${view.title}`} aria-describedby={help} onKeyDown={keys} onPointerMove={point} onPointerDown={point}>
      {lying ? <Lying selection={selection} axis={axis} at={at} words={words} /> : <Upright selection={selection} axis={axis} at={at} />}
    </div>
    {!lying && <p className={`${styles.axis} ${styles.end}`}>{orderTitle(view)}</p>}
    <div className={styles.reader}>
      <div className={styles.steps}>
        <button type="button" aria-disabled={at === 0} onClick={() => step(at - 1)}>Previous</button>
        <button type="button" aria-disabled={at === rows.length - 1} onClick={() => step(at + 1)}>Next</button>
        <span id={help}>Point {at + 1} of {rows.length}<span className={styles.unseen}>. The arrow keys go from point to point.</span></span>
      </div>
      <div aria-live={quiet ? "off" : "polite"} aria-atomic="true" className={styles.reading} data-reading>
        <p><strong>{orderTitle(view)}: {words(reading.order)}</strong>{series.length > 0 && <span className={styles.unit}>Unit: {view.unit}</span>}</p>
        <dl>{reading.values.map(({ id, label, unit, text }, index) => <div key={id} data-value={id}>
          <dt>{index < series.length && <Key view={view} slot={series[index]} />}<span>{label}</span></dt>
          <dd>{words(text)}{index >= series.length && unit !== null && <span className={styles.unit}>{unit}</span>}</dd>
        </div>)}</dl>
      </div>
    </div>
    <p className={page.small}>{lying ? "" : `${orderAxis(selection).toScale ? "" : "The rows are spread evenly. "}`}{axis.scaleText}</p>
    <details className={page.more}>
      <summary>This chart in words</summary>
      <ul className={page.list}>{summarise(selection).map(({ series: id, sentences }) => <li key={id}>{sentences.map(words).join(" ")}</li>)}</ul>
    </details>
  </div>;
}

/** The chosen rows as a table with every recorded text. */
function Rows({ selection, words, name }: { selection: ChartSelection; words: Words; name: string }) {
  const { caption, head, rows } = useMemo(() => tableOf(selection), [selection]);
  return <LongValues texts={rows.flat()}>
    <div className={`${page.scroll} ${styles.box}`} role="region" aria-label={`Table: ${name}`} tabIndex={0}>
      <table className={page.table}>
        <caption>{caption}</caption>
        <thead><tr>{head.map(({ id, label, unit }) => <th key={id} scope="col">{label}{unit !== null && <span className={page.unit}>{unit}</span>}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>
          <th scope="row">{words(row[0])}</th>{row.slice(1).map((text, column) => <td key={column} className={page.value}><RecordedValue text={words(text)} /></td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </LongValues>;
}

const Choice = ({ on, onChoose, children }: { on: boolean; onChoose: () => void; children: ReactNode }) => <button type="button" aria-pressed={on} onClick={onChoose}>{children}</button>;

/**
 * One view of recorded rows: its test with the outcome, the drawing or the table of the chosen rows, what they do not
 * show, and their sources. The controls choose among stored rows only.
 */
export function ChartFigure({ model, entry, anchor, narrow, asked = null, choice, onChoose }: {
  model: string; entry: ChartEntry; anchor: string;
  /** The part is as narrow as on a phone. */
  narrow: boolean;
  /** The drawing or the table, when a request asked for one of them. */
  asked?: "chart" | "table" | null;
  choice: ChartChoice; onChoose: (choice: ChartChoice) => void;
}) {
  const { view, outcome, links, words: known } = entry;
  const { test, data, levels, lists, order, unit } = view;
  // Until a visitor chooses, the width decides. Before scripts run, the style sheet decides by the same width.
  const [show, setShow] = useState<"chart" | "table" | null>(asked);
  const crowded = isCrowded(view);
  const drawn = view.form !== "table";
  const table = !drawn || (show === null ? crowded && narrow : show === "table");
  const selection = useMemo(() => selectRows(view, choice), [view, choice]);
  const words = useMemo(() => wordsWith(known), [known]);
  const periods = periodsOf(view);
  const range = rangeOf(view);
  const several = view.series.length > 1;
  const notes = [order.repeats, view.missing, fractionNote(view)].filter((note) => note !== null);
  const save = () => {
    const address = URL.createObjectURL(new Blob([csvFile(selection)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = address;
    link.download = `${model.toLowerCase()}-${view.id}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(address), 1000);
  };
  return <section aria-labelledby={anchor} className={styles.figure} data-view={view.id} data-form={view.form} data-show={show ?? (drawn ? "auto" : "table")} data-crowded={crowded || undefined}>
    <h3 id={anchor} tabIndex={-1}>{view.title}</h3>
    <p>{view.shows}</p>
    <p><Outcome tone={test.outcome ?? "absent"}>{outcome}</Outcome> {test.name} · {data.label}</p>
    {drawn && <>
      <div className={styles.controls}>
        <div role="group" aria-label="Show the rows as"><Choice on={!table} onChoose={() => setShow("chart")}>Chart</Choice><Choice on={table} onChoose={() => setShow("table")}>Table</Choice></div>
        {!table && scalesOf(view).length > 1 && <div role="group" aria-label="Value axis">
          <Choice on={choice.scale === "zero"} onChoose={() => onChoose({ ...choice, scale: "zero" })}>From zero</Choice>
          <Choice on={choice.scale === "fit"} onChoose={() => onChoose({ ...choice, scale: "fit" })}>Fitted axis</Choice>
        </div>}
        {periods.length > 1 && <div className={styles.period}><label htmlFor={`${anchor}-rows`}>Rows</label><select id={`${anchor}-rows`} value={choice.period} onChange={({ target }) => onChoose({ ...choice, period: target.value })}>
          {periods.map(({ id, label }) => <option key={id} value={id}>{words(label)}</option>)}
        </select></div>}
      </div>
      {several && <fieldset className={styles.series}>
        <legend>Shown here</legend>
        {view.series.map(({ id, label }, slot) => <label key={id}>
          <input type="checkbox" checked={choice.series.includes(id)} onChange={({ target }) => onChoose({ ...choice, series: target.checked ? [...choice.series, id] : choice.series.filter((other) => other !== id) })} />
          <Key view={view} slot={slot} /><span>{label}</span>
        </label>)}
      </fieldset>}
      {(levels.length > 0 || range?.every((place) => selection.series.includes(place))) && <ul className={styles.keys}>
        {levels.map(({ id, label, value, unit: counted }) => <li key={id}><i className={styles.level} data-key aria-hidden="true" /><span>{label}: {value} {counted}</span></li>)}
        {range?.every((place) => selection.series.includes(place)) && <li><i className={styles.shade} aria-hidden="true" /><span>Between the lower and the upper end of the range</span></li>}
      </ul>}
    </>}
    {drawn && <div className={styles.chart} data-chart>
      {selection.series.length > 0 ? <Drawing selection={selection} words={words} /> : <p role="status">Nothing is chosen. Tick at least one name under “Shown here”.</p>}
    </div>}
    <div className={styles.rows} data-rows>
      <Rows selection={selection} words={words} name={view.title} />
    </div>
    {notes.map((note) => <p key={note} className={page.small}>{note}</p>)}
    <p className={styles.save}><button type="button" onClick={save}>Download these rows (CSV)</button></p>
    <p><strong>What it does not show.</strong> {view.doesNotShow}</p>
    <p><strong>What the outcome means.</strong> {outcomeMeans(view)}</p>
    <dl className={page.facts}>
      {unit === null && <><dt>Unit</dt><dd>Each column of the table names its unit.</dd></>}
      <dt>Rows</dt><dd>{[...new Set(lists.map(listText))].join(" ")}</dd>
      <dt>Source</dt>
      <dd>{links.map((href, index) => <span key={href}>{index > 0 && ", "}<SourceLink className={links.length === 1 ? page.alone : undefined} href={href}>{links.length === 1 ? "Read the file" : `Read file ${index + 1}`}</SourceLink></span>)}</dd>
    </dl>
  </section>;
}
