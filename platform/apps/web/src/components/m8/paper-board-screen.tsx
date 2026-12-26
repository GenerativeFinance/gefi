"use client";
// G04 · Investor paper portfolio: one renderer for every screen and named state of the board. Each state is a labelled
// demo fixture chosen with a native select (mirrored in ?state=). Held functions render as decision panels whose
// buttons are aria-disabled with a visible reason. Nothing here sends a request, stores data or claims an outcome.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { axisLabels, axisTicks } from "@/lib/m8/chart-axis";
import {
  chartValue, countMessage, filterRows, hrefFor, pickState, resolveState, splitRow, stateTone, validateFields,
  type BoardChart, type BoardRow, type BoardScreen, type BoardTable,
} from "@/lib/m8/paper-portfolio-board";
import { ChartKey, useChartWidth, ValueLines } from "./chart-parts";
import styles from "./paper-board.module.css";

export type BoardNavItem = { key: string; label: string; href: string };
export type FormOutcome = { ok: true; message: string; state?: string } | { ok: false; field?: string; message: string; state?: string };

/** State key kept in React and mirrored into the URL (replaceState), so a link or reload reopens the same example.
 * A link to the same route with another ?state= (client navigation keeps this component mounted) is followed too:
 * the key re-reads the URL whenever its parameter changes. `onUrlState` lets a screen reset its own data with it. */
export function useBoardState(screen: BoardScreen, initial: string, param: string, onUrlState?: (key: string) => void) {
  const urlKey = pickState(screen, useSearchParams().get(param));
  // The URL wins over the server's initial value: a step that mounts later must not reopen an older example.
  const [key, setKey] = useState(urlKey || initial);
  const follow = useRef(onUrlState);
  useEffect(() => { follow.current = onUrlState; });
  const seen = useRef(urlKey);
  useEffect(() => {
    if (seen.current === urlKey) return;
    seen.current = urlKey;
    if (follow.current) follow.current(urlKey); else setKey(urlKey);
  }, [urlKey]);
  const change = useCallback((next: string) => {
    setKey(next);
    const url = new URL(window.location.href);
    if (next === screen.states[0].key) url.searchParams.delete(param); else url.searchParams.set(param, next);
    seen.current = pickState(screen, next);
    window.history.replaceState(window.history.state, "", url);
  }, [screen, param]);
  return [key, change] as const;
}

export function PaperBoardScreen({
  screen, screenKey, stateKey, onStateChange, level = 1, nav, rows: rowsOverride, kv: kvOverride, initialQuery = "",
  tableSlot, formSlot, afterStatus, afterCards, onSubmit, hideStatePicker = false, statusOverride, focusHeadingOnMount = false,
}: {
  screen: BoardScreen; screenKey: string; stateKey: string; onStateChange: (key: string) => void;
  /** 1: the page's h1. 2: a section inside a page (h2 and below). */
  level?: 1 | 2; nav?: BoardNavItem[];
  /** Rows computed from the logic, replacing the fixture rows for this state. */
  rows?: BoardRow[] | null; kv?: [string, string][] | null; initialQuery?: string;
  tableSlot?: ReactNode; formSlot?: ReactNode; afterStatus?: ReactNode;
  /** A section of the page that follows the screen's own figures and cards. */
  afterCards?: ReactNode;
  onSubmit?: (values: Record<string, string>) => FormOutcome; hideStatePicker?: boolean;
  /** A result calculated in this tab replaces the example's title and text. */
  statusOverride?: { title: string; text: string } | null;
  /** Arriving from a row link: focus the heading once. */
  focusHeadingOnMount?: boolean;
}) {
  const id = useId();
  const resolved = resolveState(screen, stateKey);
  const { state } = resolved;
  const rows = rowsOverride !== undefined ? rowsOverride : resolved.rows;
  const kv = kvOverride !== undefined ? kvOverride : resolved.kv;
  const [query, setQuery] = useState(initialQuery);
  const [announce, setAnnounce] = useState("");
  const [alertText, setAlertText] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const statusRef = useRef<HTMLHeadingElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [focusStatus, setFocusStatus] = useState(false);
  useEffect(() => { if (focusStatus) { statusRef.current?.focus(); setFocusStatus(false); } }, [focusStatus]);
  useEffect(() => { if (focusHeadingOnMount) headingRef.current?.focus(); }, [focusHeadingOnMount]);

  const H = level === 1 ? "h2" : "h3";
  const tone = stateTone(state.tone);
  function choose(next: string, viaButton = false) {
    onStateChange(next);
    const st = screen.states.find(s => s.key === next)!;
    const bad = stateTone(st.tone) === "bad" && /denied|offline|disconnected/.test(next);
    setAlertText(bad ? st.title : "");
    setAnnounce(bad ? "" : `Showing ${st.label}: ${st.title}`);
    if (viaButton) setFocusStatus(true);
  }
  const visible = rows ? filterRows(rows, query) : null;
  const tableLabel = screen.tableLabel ?? "Records";
  const searchCount = rows && screen.search ? countMessage(visible!.length, rows.length, screen.unit, query) : "";

  return <div className={styles.board} data-board={screenKey} data-state={state.key}>
    {level === 1
      ? <div className="ph"><div><h1 ref={headingRef} tabIndex={-1} id={`${id}-h`}>{screen.h1}</h1><p>{screen.lede}</p></div></div>
      : <div className="col"><h2 className="b" ref={headingRef} tabIndex={-1} id={`${id}-h`}>{screen.h1}</h2><p className="sm mu">{screen.lede}</p></div>}

    <p className={styles.bar}><span className="chip ol">Demo fixtures · fictional records</span><b>Context:</b> <span>{resolved.ctx}</span> <span className={`chip ${resolved.chip.startsWith("▲") ? "bad" : resolved.chip.startsWith("△") ? "inf" : "ol"}`}>{resolved.chip}</span></p>

    {nav && <nav className={styles.nav} aria-label="Paper portfolio sections"><ul>{nav.map(n =>
      <li key={n.key}><Link href={n.href} aria-current={n.key === screenKey ? "page" : undefined}>{n.label}</Link></li>)}</ul></nav>}

    {!hideStatePicker && <div className={styles.picker}>
      <label>Show a labelled example state
        <select className="btn" value={state.key} onChange={e => choose(e.target.value)} aria-describedby={`${id}-pick`}>
          {screen.states.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </label>
      <p id={`${id}-pick`} className="xs mu">Examples are demo fixtures chosen here, not answers from a service.</p>
    </div>}
    <p className={styles.sr} role="status" aria-live="polite">{announce}</p>
    <p className={styles.sr} role="alert">{alertText}</p>

    <section className={`${styles.status} ${styles[tone]}`} aria-labelledby={`${id}-st`} data-testid="board-status">
      <p className="xs mu"><span className={`chip ${tone === "ok" ? "ok" : tone === "bad" ? "bad" : tone === "warn" ? "wa" : tone === "wait" ? "sim" : "inf"}`}>{state.label}</span></p>
      <H id={`${id}-st`} ref={statusRef} tabIndex={-1}>{statusOverride?.title ?? state.title}</H>
      <p>{statusOverride?.text ?? state.text}</p>
      {state.task && <p className="mu">What you can do: {state.task}</p>}
      {state.cta && <div className={styles.actions}>
        {state.to ? <Link className="btn p" href={hrefFor(state.to, state.toSt, state.ctx)}>{state.cta}</Link>
          : state.next ? <button type="button" className="btn p" onClick={() => choose(state.next!, true)}>{state.cta}</button> : null}
      </div>}
    </section>
    {afterStatus}

    {kv && <dl className={styles.kv} aria-label={`${screen.h1}: summary`}>{kv.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}

    {resolved.chart && <ChartWithTable chart={resolved.chart} H={H} />}

    {formSlot !== undefined ? formSlot : (screen.fields && <BoardForm screen={screen} H={H} onSubmit={onSubmit} onSaved={next => choose(next)} />)}

    {tableSlot !== undefined ? tableSlot : (rows && screen.cols && <section className="col" aria-labelledby={`${id}-tbl`}>
      <H className="sr-only" id={`${id}-tbl`}>{tableLabel}</H>
      {screen.search && <div className={styles.search}>
        <label>{screen.search}<input ref={searchRef} className="btn" type="search" value={query}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setQuery(""); }} /></label>
        <button type="button" className="btn s" onClick={() => { setQuery(""); searchRef.current?.focus(); }}>Clear filter</button>
        <p className="sm mu" role="status" aria-live="polite">{searchCount}</p>
      </div>}
      <BoardTableView cols={screen.cols} rows={visible ?? []} label={tableLabel} minW={screen.minW} />
      {visible && visible.length === 0 && <p className="sm">Nothing matches “{query}”. The figures above are for every row, not for this search.</p>}
    </section>)}

    {resolved.cards && <section className="col" aria-labelledby={`${id}-cards`}>
      <H className="b" id={`${id}-cards`}>{screen.cardsTitle ?? "Details"}</H>
      <div className={styles.cards}>{resolved.cards.map(c => <section key={c.title} className="card col">
        <div className="row wrap" style={{ gap: 8 }}><HSub level={H} className="sm b">{c.title}</HSub>{c.tag && <span className={`chip ${c.tone === "ok" ? "ok" : c.tone === "bad" ? "bad" : c.tone === "warn" ? "wa" : "ol"}`}>{c.tag}</span>}</div>
        {c.rows && <dl>{c.rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        {c.act && c.to && <Link className="btn s" href={hrefFor(c.to, c.st)}>{c.act}</Link>}
        {c.off && <p className="xs mu">{c.off}</p>}
      </section>)}</div>
    </section>}

    {afterCards}

    {screen.tables?.map(t => <ExtraTable key={t.title} table={t} H={H} />)}

    {screen.gate && <HeldDecision gate={screen.gate} H={H} />}

    {screen.actions && <nav className={styles.actions} aria-label={`${screen.h1}: next steps`}>
      {screen.actions.map(([label, to, ctx, st]) => <Link key={label} className="btn s" href={hrefFor(to, st, ctx)}>{label}</Link>)}
    </nav>}
  </div>;
}

function HSub({ level, className, children }: { level: "h2" | "h3"; className?: string; children: ReactNode }) {
  const Tag = level === "h2" ? "h3" : "h4";
  return <Tag className={className}>{children}</Tag>;
}

export function BoardTableView({ cols, rows, label, minW, caption }: { cols: string[]; rows: BoardRow[]; label: string; minW?: string; caption?: string }) {
  // minW "0" is a table of few columns: its header wraps, so a phone shows the values without scrolling to them.
  return <div className="tw" role="region" aria-label={label} tabIndex={0}>
    <table className={minW === "0" ? "tbl fit" : "tbl"} style={{ minWidth: minW ?? 640 }}>
      <caption className="sr-only">{caption ?? label}</caption>
      <thead><tr>{cols.map(c => <th key={c} scope="col">{c}</th>)}{rows.some(r => splitRow(r).meta.act) && <th scope="col">Open</th>}</tr></thead>
      <tbody>{rows.map((r, i) => {
        const { head, cells, meta } = splitRow(r);
        const name = head.split(" · ")[0];
        return <tr key={`${head}-${i}`}><th scope="row" style={{ whiteSpace: head.includes(" ") ? "normal" : "nowrap", minWidth: minW === "0" ? 0 : 120 }}>{head}</th>{cells.map((c, k) => <td key={k} className="num">{c}</td>)}
          {rows.some(x => splitRow(x).meta.act) && <td>{meta.act && meta.to ? <Link className={`btn s ${styles.rowAct}`} style={{ whiteSpace: name.includes(" ") ? "normal" : "nowrap" }} href={hrefFor(meta.to, meta.st, meta.ctx)}>{meta.act} for {name}</Link> : null}</td>}
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function ExtraTable({ table, H }: { table: BoardTable; H: "h2" | "h3" }) {
  const id = useId();
  return <section className="col" aria-labelledby={id}>
    <H className="b" id={id}>{table.title}</H>
    <BoardTableView cols={table.cols} rows={table.rows} label={`${table.title}, scroll horizontally`} minW={table.minW} />
  </section>;
}

function ChartWithTable({ chart, H }: { chart: BoardChart; H: "h2" | "h3" }) {
  const id = useId();
  const [table, setTable] = useState(false);
  // At 320 px the design replaces the chart with its exact-values table by default; a button still shows the chart.
  useEffect(() => { if (window.matchMedia("(max-width: 320px)").matches) setTable(true); }, []);
  const all = chart.series.flatMap(s => s.values);
  const ticks = axisTicks(all.filter((v): v is number => v !== null));
  const T = 10, B = 200, L = Math.ceil(14 + 7.3 * Math.max(...axisLabels(ticks, chart.suffix).map(t => t.length)));
  // Labels too close to stand side by side take two lines in turn, so a phone shows every bar without scrolling.
  const wide = 4 + 3.6 * Math.max(...chart.labels.slice(1).map((label, i) => label.length + chart.labels[i].length));
  const [region, W] = useChartWidth(L + 6 + Math.max(wide / 2, 6 + 8 * chart.series.length) * chart.labels.length);
  const band = (W - L - 6) / chart.labels.length, barW = Math.min(24, (band - 6) / chart.series.length);
  const second = band < wide ? 16 : 0;
  const y = (v: number) => B - (v - ticks[0]) / (ticks.at(-1)! - ticks[0] || 1) * (B - T);
  // Each series has its own fill as well as its own colour: solid, hatched, open.
  const marks = [{ fill: "var(--prit)" }, { fill: `url(#${id}-hatch)`, stroke: "var(--inf)" }, { fill: "none", stroke: "var(--sim)", strokeWidth: 2 }];
  const outline = { stroke: "currentColor", strokeWidth: 2 };
  const marked = chart.mark === undefined ? null : chart.series[0].values[chart.mark];
  const alt = `${chart.title}. ${chart.series.map(s => `${s.name}: ${s.values.map((v, i) => `${chart.labels[i]} ${chartValue(chart, v)}`).join(", ")}`).join(". ")}. The exact values table carries every figure.`;
  return <section className="card col" aria-labelledby={id}>
    <div className="row"><H className="b" id={id}>{chart.title}</H><span className="sp" />
      <button type="button" className="btn s" aria-expanded={table} aria-controls={`${id}-t`} onClick={() => setTable(t => !t)}>{table ? "Show the chart" : "Exact values table"}</button></div>
    <p className="sm mu">Unit: {chart.unit} · {chart.period} · Source: PF-01 demo fixtures</p>
    <div ref={region} className="tw" role="region" tabIndex={0} aria-label={`${chart.title}, chart`} hidden={table} style={{ maxWidth: 860 }}>
      <svg viewBox={`0 0 ${W} ${226 + second}`} width={W} height={226 + second} style={{ display: "block" }} role="img" aria-label={alt}>
        <defs><pattern id={`${id}-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="var(--inf)" /></pattern></defs>
        <ValueLines ticks={ticks} unit={chart.suffix} y={y} left={L} right={W - 6} />
        {chart.labels.map((label, i) => <g key={label}>
          {chart.series.map((s, k) => {
            const v = s.values[i], x = L + (i + 0.5) * band + (k - chart.series.length / 2) * barW;
            if (v === null) return <text key={k} x={x + barW / 2} y={y(0) - 4} fontSize="12" textAnchor="middle" fill="currentColor">?</text>;
            return <rect key={k} x={x + 1} width={barW - 2} y={Math.min(y(v), y(0))} height={Math.max(1, Math.abs(y(v) - y(0)))}
              {...marks[k % 3]} {...(i === chart.mark && k === 0 && outline)} />;
          })}
          <text x={L + (i + 0.5) * band} y={218 + (i % 2) * second} fontSize="12" textAnchor="middle" fill="currentColor">{label}</text>
        </g>)}
      </svg>
    </div>
    {!table && <ChartKey items={[
      ...chart.series.map((s, k) => ({ id: s.name, mark: <rect x="6" y="1" width="12" height="10" {...marks[k % 3]} />, text: s.name })),
      ...(marked === null ? [] : [{ id: "outlined", mark: <rect x="6" y="1" width="12" height="10" {...marks[0]} {...outline} />, text: `Outlined: ${chart.labels[chart.mark!]}, ${chartValue(chart, marked)}` }]),
      ...(all.includes(null) ? [{ id: "missing", mark: <text x="12" y="11" fontSize="12" textAnchor="middle" fill="currentColor">?</text>, text: "Missing value, never zero" }] : []),
    ]} />}
    <div id={`${id}-t`} hidden={!table}>
      <BoardTableView cols={[chart.period ?? "Period", ...chart.series.map(s => `${s.name}${chart.unit ? ` (${chart.unit})` : ""}`)]}
        rows={chart.labels.map((l, i) => [l, ...chart.series.map(s => chartValue(chart, s.values[i]))])} label={`${chart.title}, exact values`} minW="0" />
    </div>
    {chart.note && <p className="sm">{chart.note}</p>}
  </section>;
}

function HeldDecision({ gate, H }: { gate: NonNullable<BoardScreen["gate"]>; H: "h2" | "h3" }) {
  const id = useId();
  return <section className={styles.gate} aria-labelledby={id} data-testid="held-decision">
    <p className="xs"><span className="chip ol">Held · decision panel</span></p>
    <H className="b" id={id}>Held decision: {gate.title}</H>
    <p className="sm">{gate.text}</p>
    <dl><dt>Decision owner</dt><dd>{gate.owner}</dd><dt>Needs first</dt><dd>{gate.needs}</dd><dt>Until decided</dt><dd>{gate.until}</dd></dl>
    {gate.options && <><p className="sm b">Options under decision (none is chosen)</p><ul className="sm">{gate.options.map(o => <li key={o}>{o}</li>)}</ul></>}
    <div className={styles.actions}>
      <button type="button" className="btn" aria-disabled="true" aria-describedby={`${id}-why`} onClick={e => e.preventDefault()}>{gate.cta}</button>
    </div>
    <p id={`${id}-why`} className="sm">Not available: “{gate.cta}” waits for the owner decision above. Nothing is created, funded, sent, published or saved, and no request is made.</p>
  </section>;
}

function BoardForm({ screen, H, onSubmit, onSaved }: { screen: BoardScreen; H: "h2" | "h3"; onSubmit?: (v: Record<string, string>) => FormOutcome; onSaved: (state: string) => void }) {
  const id = useId();
  const fields = screen.fields!;
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f[0], f[3]])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "ok" | "bad" | "hint"; text: string }>({ tone: "hint", text: screen.formHint ?? "" });
  const refs = useRef<Record<string, HTMLInputElement | HTMLSelectElement | null>>({});
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A screen with its own calculation validates in that calculation (named messages such as "101 basis points is
    // above the 100 basis-point maximum"); otherwise the design's field rules apply.
    const invalid = onSubmit ? [] : validateFields(fields, values);
    if (invalid.length) {
      setErrors(Object.fromEntries(invalid.map(e => [e.id, e.message])));
      setMessage({ tone: "bad", text: "Fix the highlighted fields. Nothing was saved." });
      refs.current[invalid[0].id]?.focus();
      return;
    }
    const outcome = onSubmit?.(values);
    if (outcome && !outcome.ok) {
      setErrors(outcome.field ? { [outcome.field]: outcome.message } : {});
      setMessage({ tone: "bad", text: outcome.message });
      if (outcome.field) refs.current[outcome.field]?.focus();
      if (outcome.state) onSaved(outcome.state);
      return;
    }
    setErrors({});
    setMessage({ tone: "ok", text: outcome?.message ?? screen.saved ?? "Kept in this browser tab only." });
    const next = outcome?.state ?? screen.savedState;
    if (next) onSaved(next);
  }
  return <section className="card col" aria-labelledby={id}>
    <H className="b" id={id}>{screen.submit}</H>
    <form className={styles.form} noValidate onSubmit={submit}>
      {fields.map(([fid, label, hint, , , options]) => {
        const err = errors[fid];
        const common = { id: `${id}-${fid}`, className: "btn", "aria-invalid": !!err, "aria-describedby": `${id}-${fid}-h`,
          onChange: (e: { target: { value: string } }) => { setValues(v => ({ ...v, [fid]: e.target.value })); setErrors(x => { const n = { ...x }; delete n[fid]; return n; }); } };
        return <div key={fid} className="col">
          <label htmlFor={`${id}-${fid}`}>{label}</label>
          {options ? <select {...common} ref={el => { refs.current[fid] = el; }} value={values[fid]}>{options.map(o => <option key={o} value={o}>{o}</option>)}</select>
            : <input {...common} ref={el => { refs.current[fid] = el; }} value={values[fid]} />}
          <p id={`${id}-${fid}-h`} className={`xs ${err ? styles.err : "mu"}`}>{err ?? hint}</p>
        </div>;
      })}
      <div className={styles.actions}><button type="submit" className="btn p">{screen.submit}</button></div>
      <p role="status" aria-live="polite" className={`sm ${message.tone === "bad" ? styles.err : ""}`}>{message.text}</p>
    </form>
  </section>;
}

/** Plain board page: one screen, its labelled states and links. */
export function PaperBoardPage({ screen, screenKey, initialState, param = "state", nav, rowsByState, initialQuery, level = 1 }: {
  screen: BoardScreen; screenKey: string; initialState: string; param?: string; nav?: BoardNavItem[];
  rowsByState?: Record<string, BoardRow[]>; initialQuery?: string; level?: 1 | 2;
}) {
  const [key, setKey] = useBoardState(screen, initialState, param);
  return <PaperBoardScreen screen={screen} screenKey={screenKey} stateKey={key} onStateChange={setKey} nav={nav} level={level}
    rows={rowsByState?.[key]} initialQuery={initialQuery} focusHeadingOnMount={!!initialQuery} />;
}

/** Portfolio section links, as on every board page. */
export function BoardNav({ nav, current }: { nav: BoardNavItem[]; current: string }) {
  return <nav className={styles.nav} aria-label="Paper portfolio sections"><ul>{nav.map(n =>
    <li key={n.key}><Link href={n.href} aria-current={n.key === current ? "page" : undefined}>{n.label}</Link></li>)}</ul></nav>;
}
