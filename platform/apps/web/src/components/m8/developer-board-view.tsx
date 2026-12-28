"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type MutableRefObject, type Ref } from "react";
import {
  SCREEN_KEYS, SCREEN_NAMES, screenHref, toneChip,
  type BoardCard, type BoardChart, type BoardField, type BoardTable, type BoardScreen, type BoardState,
  type KeptQuery, type Pair, type Row, type RowAction, type ScreenKey,
} from "@/lib/m8/developer-board-types";
import {
  buildExport, coverageSummary, formOutcome, formatInteger, LAST_36_PRESET, presetOf, windowTiles, WINDOW_FIELDS, WINDOW_PRESETS,
  type BacktestWindow, type FieldErrors, type FormValues,
} from "@/lib/m8/developer-work";
import styles from "./developer-board.module.css";

export interface DeveloperBoardViewProps {
  screenKey: ScreenKey;
  screen: Omit<BoardScreen, "kv" | "cards" | "rows" | "chart" | "tables">;
  state: BoardState;
  unknownState: boolean;
  view: { ctx: string; chip: string; identity: string; kv: Pair[]; cards: BoardCard[]; rows: Row[]; chart: BoardChart | null; tables: BoardTable[] };
  keep: KeptQuery;
}

/** Drafts kept in this browser tab while moving between the board's screens. Memory only: never written to storage. */
const DRAFTS = new Map<ScreenKey, FormValues>();

/** Whether a board screen has already been shown in this tab: the first one is a page load, later ones are navigation. */
let boardShown = false;

const FORM_TITLES: Partial<Record<ScreenKey, string>> = {
  overview: "Export data",
  build: "Change and save a draft",
  coverage: "Backtest window",
  submit: "Training parameters",
  approve: "Approval request",
  env: "Impact review (unsubmitted)",
  monitor: "Acknowledge an alert",
  assign: "Assign a follow-up",
};

/** The control that would send to a service. None exists, so each one is shown held with its reason. */
const HELD_SEND: Partial<Record<ScreenKey, [string, string]>> = {
  build: ["Save to the model service", "The model service is not connected, so no version can be stored or read back. Your draft stays in this browser tab."],
  submit: ["Submit training job", "Submitting needs the job service and your builder role in PRJ-011. Neither is connected here, so nothing is queued or sent."],
  approve: ["Send request to the approver", "Sending needs the review service and your builder role. It is not connected, so no approver is told."],
  env: ["Send operation to the deployment service", "No operation reaches a running service from this page. Pausing, rolling back or retiring needs the operator role and a runtime contract."],
  monitor: ["Record acknowledgement", "The alert service is not connected, so an acknowledgement cannot be recorded. Your note stays in this browser tab."],
  assign: ["Create assignment", "The assignments service is not connected, so no task is created and nobody is notified."],
};

const DOCUMENTATION: [string, string, string][] = [
  ["Evaluation", "How to evaluate a financial forecast out of time", "/resources/guides/out-of-time-validation"],
  ["Results", "A practical evidence checklist for model results", "/resources/guides/result-evidence-checklist"],
  ["Calculation", "How the runway calculation works", "/resources/methods/runway-calculation"],
];

const LONG_TEXT = new Set(["nm", "why", "reason", "note", "ask", "fix"]);
const NUMERIC = new Set(["lr", "rounds", "depth", "seed"]);

const draftOrExample = (screenKey: ScreenKey, fields: BoardField[] | undefined): FormValues =>
  DRAFTS.get(screenKey) ?? Object.fromEntries((fields ?? []).map(([id, , , example]) => [id, example]));

function initialValues(screenKey: ScreenKey, fields: BoardField[] | undefined, stateKey: string): FormValues {
  const values = draftOrExample(screenKey, fields);
  // "Preset applied: Last 36 months" shows that preset's months, also in the server-rendered form.
  if (screenKey === "coverage" && stateKey === "preset") return { ...values, wp: LAST_36_PRESET, ...WINDOW_PRESETS[LAST_36_PRESET] };
  return values;
}

/** `values` with the window of `before` in place of the example's months. A window that the person chose since then stays. */
const withOwnWindow = (values: FormValues, before: FormValues | null): FormValues => before && values.wp === LAST_36_PRESET
  ? { ...values, ...Object.fromEntries(["wp", ...WINDOW_FIELDS].map((id) => [id, before[id]])) } : values;

export function DeveloperBoardView({ screenKey, screen, state, unknownState, view, keep }: DeveloperBoardViewProps) {
  const router = useRouter();
  const [values, setValues] = useState<FormValues>(() => initialValues(screenKey, screen.fields, state.key));
  /** The form as it was before the "Preset applied" example filled in its own months. Null when nothing was replaced. */
  const beforePreset = useRef(screenKey === "coverage" && state.key === "preset" ? draftOrExample(screenKey, screen.fields) : null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [savedFor, setSavedFor] = useState<string | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const [checkedTiles, setCheckedTiles] = useState<[string, string][] | null>(null);
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const errorSummary = useRef<HTMLDivElement>(null);
  const firstField = useRef<HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const journey = useRef<HTMLDetailsElement>(null);
  const uid = useId();
  const fieldId = (id: string) => `${uid}-f-${id}`;
  const href = (to: ScreenKey, st?: string) => screenHref(to, st, keep);

  const latest = useRef(values);
  useEffect(() => { latest.current = values; DRAFTS.set(screenKey, withOwnWindow(values, beforePreset.current)); }, [screenKey, values]);
  useEffect(() => {
    // Moving to another board screen puts focus on its heading (a first page load leaves focus where the browser puts it).
    const navigated = boardShown;
    boardShown = true;
    if (navigated && !(screenKey === "overview" && state.key === "export")) document.getElementById("board-heading")?.focus();
    // Only when the screen changes; state examples within a screen keep focus on the control that chose them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenKey]);
  useEffect(() => {
    // Wide screens show the journey open; at 390 and 320 it stays one line so the screen's own content comes first.
    if (journey.current && window.matchMedia("(min-width: 900px)").matches) journey.current.open = true;
  }, []);
  useEffect(() => {
    // "Choose what to export" moves focus to the Projects select.
    if (screenKey === "overview" && state.key === "export") firstField.current?.focus();
  }, [screenKey, state.key]);
  useEffect(() => { if (Object.keys(errors).length) errorSummary.current?.focus(); }, [errors]);
  useEffect(() => {
    // "Preset applied: Last 36 months" shows that preset's months in the form, not the previous window.
    // Looking at the example must not cost the person their window: it returns when they leave, unless they chose another there.
    if (screenKey !== "coverage") return;
    const now = latest.current;
    if (state.key === "preset") {
      if (now.wp !== LAST_36_PRESET) {
        beforePreset.current = now;
        setValues({ ...now, wp: LAST_36_PRESET, ...WINDOW_PRESETS[LAST_36_PRESET] });
      }
    } else if (beforePreset.current) {
      setValues(withOwnWindow(now, beforePreset.current));
      beforePreset.current = null;
    }
  }, [screenKey, state.key]);

  const setValue = (id: string, value: string) => {
    setCheckedTiles(null);
    setValues((current) => {
      const next = { ...current, [id]: value };
      if (screenKey === "coverage") {
        if (id === "wp" && WINDOW_PRESETS[value]) Object.assign(next, WINDOW_PRESETS[value]);
        else if ((WINDOW_FIELDS as readonly string[]).includes(id)) next.wp = presetOf(next as never);
      }
      return next;
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!screen.fields || !screen.savedState) return;
    const outcome = formOutcome(screenKey, screen.fields, values, screen.savedState);
    if (outcome.values) setValues(outcome.values);
    if (outcome.kind === "errors") {
      setErrors(outcome.errors);
      setSavedFor(null);
      if (outcome.state) router.replace(href(screenKey, outcome.state), { scroll: false });
      return;
    }
    setErrors({});
    if (screenKey === "coverage") {
      // The window tiles follow the window that was checked, not the recorded example's 42 months.
      setCheckedTiles(windowTiles(Object.fromEntries(WINDOW_FIELDS.map((field) => [field, values[field] ?? ""])) as BacktestWindow));
    }
    if (screenKey === "overview") {
      const file = buildExport({ projects: values.xp, versions: values.xv, format: values.xf }, state.key === "offline");
      const url = URL.createObjectURL(new Blob([file.content], { type: file.mime }));
      const link = document.createElement("a");
      link.href = url;
      link.download = file.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExported(file.fileName);
    }
    setSavedFor(outcome.saved ? outcome.state : null);
    router.replace(href(screenKey, outcome.state), { scroll: false });
  };

  const showForm = !!screen.fields && !(screenKey === "overview" && !["export", "exported", "offline"].includes(state.key));
  const readOnly = ["denied", "expired", "signedout"].includes(state.key);
  const words = applied.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = screen.search && words.length
    ? view.rows.filter((row) => {
      const text = row.map((cell) => (typeof cell === "string" ? cell : `${cell.act} ${cell.alias ?? ""}`)).join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    })
    : view.rows;
  const statusId = `${uid}-status`;
  const tiles = checkedTiles && savedFor === state.key
    ? view.kv.map(([label, value]) => [label, checkedTiles.find(([checked]) => checked === label)?.[1] ?? value] as Pair)
    : view.kv;
  const nextLabel = state.next ? screen.states.find((s) => s.key === state.next)?.label : undefined;

  return (
    <>
      <div className="ph">
        <div>
          <p className="sec">{screen.id} · Developer work</p>
          <h1 id="board-heading" tabIndex={-1}>{screen.h1}</h1>
          <p>{screen.lede}</p>
        </div>
      </div>

      <section className="card col" aria-label="Context">
        <p className="sm">{view.ctx}</p>
        <div className="row">
          <span className="chip sim">Demo fixture</span>
          <span className="chip ol">{view.chip}</span>
          <span className="xs mu">{view.identity}</span>
        </div>
      </section>

      <details ref={journey} className="card">
        <summary className="sm b">Developer journey · step {SCREEN_KEYS.indexOf(screenKey) + 1} of {SCREEN_KEYS.length}: {SCREEN_NAMES[screenKey]}</summary>
      <nav aria-label="Developer journey" style={{ marginTop: 10 }}>
        <ol className={styles.journey}>
          {SCREEN_KEYS.map((key, index) => (
            <li key={key}>
              <Link href={href(key)} aria-current={key === screenKey ? "page" : undefined}>{index + 1} {SCREEN_NAMES[key]}</Link>
            </li>
          ))}
        </ol>
      </nav>
      </details>

      <div className="call sim sm" role="note">
        <span>
          Demo states: each state of this screen is a recorded example, chosen below or with <span className="mono">?state=</span>.
          No service is contacted from this page and nothing is sent. Drafts stay in this browser tab only.
        </span>
      </div>

      <nav aria-label="Demo states for this screen" className={styles.states}>
        {screen.states.map((s) => (
          <Link key={s.key} className="btn s" href={href(screenKey, s.key)} aria-current={s.key === state.key ? "true" : undefined} scroll={false}>
            {s.label}
          </Link>
        ))}
      </nav>

      {unknownState && (
        <p className="call wa sm" role="note">That state is not one of this screen&apos;s examples, so the first example is shown. No other record was substituted.</p>
      )}

      <section className={`st${state.tone === "bad" ? " err" : state.tone === "warn" ? " warn" : ""}`} aria-labelledby={statusId} aria-live="polite">
        <div className="row">
          <span className={`chip ${toneChip(state.tone)}`}>{state.label}</span>
          {state.ctx && <span className="xs mu">{state.ctx}</span>}
        </div>
        <h2 id={statusId} className="sm b">{state.title}</h2>
        <p className="sm">{state.text}</p>
        <p className="sm mu">What you can do: {state.task}</p>
        {state.cta && (state.to || state.next) && (
          <div className={`${styles.actions} ${styles.held}`}>
            <Link className="btn p s" href={state.to ? href(state.to, state.toSt) : href(screenKey, state.next)} scroll={!state.next}
              aria-describedby={state.next ? `${statusId}-next` : undefined}>
              {state.cta}
            </Link>
            {state.next && <span id={`${statusId}-next`} className="xs mu">Shows the recorded example &ldquo;{nextLabel}&rdquo;. Nothing is sent.</span>}
          </div>
        )}
      </section>

      {tiles.length > 0 && (
        <section aria-label="Summary" className="g4">
          {tiles.map(([label, value]) => (
            <div key={label} className={`kpi ${styles.tile}`}>
              <span className="kl">{label}</span>
              <p className="sm b">{value}</p>
            </div>
          ))}
        </section>
      )}

      {screen.gate && <GatePanel gate={screen.gate} />}

      {view.cards.length > 0 && (
        <section className="col" aria-labelledby={`${uid}-cards`}>
          <h2 id={`${uid}-cards`} className="sec">{screen.cardsTitle ?? "Where to go next"}</h2>
          <div className="g3">
            {view.cards.map((card) => <BoardCardView key={card.title} card={card} href={href} />)}
          </div>
        </section>
      )}

      {screen.search && (
        <form className="card row" role="search" aria-label="Filter models" onSubmit={(event) => { event.preventDefault(); setApplied(query); }}>
          <label className="col sm" htmlFor={`${uid}-search`}>{screen.search}
            <input ref={searchBox} id={`${uid}-search`} className="btn" type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <button className="btn s" type="submit">Apply filters</button>
          <button className="btn s" type="button" onClick={() => { setQuery(""); setApplied(""); searchBox.current?.focus(); }}>Reset filters</button>
          <p className="sm" role="status">
            {view.rows.length === 0 ? "No rows in this state" : rows.length === 0 ? "No matching demo models" : `${rows.length} of ${view.rows.length} demo ${screen.unit ?? "rows"} · across the selected project scope`}
          </p>
        </form>
      )}

      {screen.cols && rows.length > 0 && (
        <BoardTableView title={screen.tableLabel ?? screen.h1} minW={screen.minW} cols={screen.cols} rows={rows} href={href} />
      )}

      {view.chart && <ChartView chart={view.chart} screenKey={screenKey} />}

      {view.tables.map((table) => (
        <BoardTableView key={table.title} title={table.title} minW={table.minW} cols={table.cols} rows={table.rows} href={href} />
      ))}

      {showForm && screen.fields && (
        <section className="card col" aria-labelledby={`${uid}-form`}>
          <h2 id={`${uid}-form`} className="sm b">{FORM_TITLES[screenKey] ?? "Form"}</h2>
          {screen.formHint && <p className="sm mu">{screen.formHint}</p>}
          {Object.keys(errors).length > 0 && (
            <div ref={errorSummary} className={styles.errors} tabIndex={-1} role="alert" aria-labelledby={`${uid}-errors`}>
              <h3 id={`${uid}-errors`} className="sm b">There is a problem</h3>
              <ul>
                {Object.entries(errors).map(([id, message]) => (
                  <li key={id} className="sm">
                    <a href={`#${fieldId(id)}`} onClick={(event) => { event.preventDefault(); document.getElementById(fieldId(id))?.focus(); }}>
                      {screen.fields?.find(([fid]) => fid === id)?.[1]}: {message}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <form className={styles.form} onSubmit={submit} noValidate>
            <fieldset disabled={readOnly} className="col" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              {readOnly && <legend className="sm mu">Read only in this state. Nothing can be saved or sent.</legend>}
              {screen.fields.map((field, index) => (
                <FieldView key={field[0]} field={field} id={fieldId(field[0])} value={values[field[0]] ?? ""} error={errors[field[0]]}
                  onChange={setValue} fieldRef={index === 0 ? firstField : undefined} />
              ))}
              {screenKey === "overview" && <p className="sm b">No receipt: GeFi keeps no record of a local export, and nobody else is told.</p>}
              <div className={`row ${styles.actions}`}>
                <button className="btn p" type="submit">{screen.submit}</button>
              </div>
            </fieldset>
          </form>
          {savedFor !== null && savedFor === state.key && screen.saved && (
            <p className="call sm" role="status">
              {screen.saved}{exported ? ` File: ${exported}.` : ""}
            </p>
          )}
          {HELD_SEND[screenKey] && <HeldControl label={HELD_SEND[screenKey]![0]} reason={HELD_SEND[screenKey]![1]} />}
        </section>
      )}

      <details className="card">
        <summary className="sm b">Definitions used on this screen ({screen.defs.length})</summary>
        <div className="tw" role="region" aria-label="Definitions; scroll horizontally for all columns" tabIndex={0}>
          <table className="tbl fit">
            <caption className={styles.srOnly}>Definitions used on this screen</caption>
            <thead><tr><th scope="col">Term</th><th scope="col">Definition</th><th scope="col">Unit / example</th></tr></thead>
            <tbody>
              {screen.defs.map(([term, definition, unit]) => (
                <tr key={term}><th scope="row" className={styles.cell}>{term}</th><td className={styles.cell}>{definition}</td><td className={styles.cell}>{unit}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <nav aria-label="Other screens" className={`row ${styles.actions}`}>
        {screen.actions.map(([label, to, ctx, st]) => (
          <Link key={label} className="btn s" href={href(to, st)} title={ctx}>{label}</Link>
        ))}
      </nav>
    </>
  );
}

function HeldControl({ label, reason }: { label: string; reason: string }) {
  const id = useId();
  return (
    <div className={styles.held}>
      <button type="button" className="btn" aria-disabled="true" aria-describedby={id} onClick={(event) => event.preventDefault()}>{label}</button>
      <span id={id} className="xs mu">Unavailable: {reason}</span>
    </div>
  );
}

function GatePanel({ gate }: { gate: NonNullable<BoardScreen["gate"]> }) {
  const id = useId();
  return (
    <section className="card col" aria-labelledby={`${id}-gate`}>
      <div className="row"><span className="chip wa">Held · decision panel</span></div>
      <h2 id={`${id}-gate`} className="sm b">{gate.title}</h2>
      <p className="sm">{gate.text}</p>
      <dl className={styles.pairs}>
        <dt>Who decides</dt><dd>{gate.owner}</dd>
        <dt>What it needs</dt><dd>{gate.needs}</dd>
        <dt>Until then</dt><dd>{gate.until}</dd>
      </dl>
      <h3 className="sm b">Options for the owners</h3>
      <ul className="sm">{gate.options.map((option) => <li key={option}>{option}</li>)}</ul>
      <HeldControl label={gate.cta} reason="no production runtime, operator role or complete release exists. Nothing is started, stopped or configured, and no request is sent." />
    </section>
  );
}

function BoardCardView({ card, href }: { card: BoardCard; href: (to: ScreenKey, st?: string) => string }) {
  const docs = card.title === "Documentation";
  return (
    <article className="card col">
      <div className="ch"><h3>{card.title}</h3><span className={`chip ${toneChip(card.tone)}`}>{card.tag}</span></div>
      {docs ? (
        <ul className="col sm">
          {DOCUMENTATION.map(([label, title, link]) => (
            <li key={link}>{label}: <Link href={link}>{title}<span className={styles.srOnly}> (opens in Resources)</span></Link></li>
          ))}
        </ul>
      ) : (
        <dl className={styles.pairs}>
          {card.rows.map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
      {card.off && <p className="xs mu">{card.off}</p>}
      {card.act && card.to && <Link className="btn s wrap" href={href(card.to, card.st)} title={card.ctx}>{card.act}</Link>}
    </article>
  );
}

function BoardTableView({ title, minW, cols, rows, href }: { title: string; minW?: string; cols: string[]; rows: (string | RowAction)[][]; href: (to: ScreenKey, st?: string) => string }) {
  const hasAction = rows.some((row) => row.some((cell) => typeof cell !== "string"));
  return (
    <div className="tw" role="region" aria-label={`${title}; scroll horizontally for all columns`} tabIndex={0}>
      <table className="tbl" style={{ minWidth: minW }}>
        <caption className="sm b" style={{ textAlign: "left", padding: "10px 12px" }}>{title}</caption>
        <thead>
          <tr>{cols.map((col) => <th key={col} scope="col">{col}</th>)}{hasAction && <th scope="col">Action</th>}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const cells = row.filter((cell): cell is string => typeof cell === "string");
            const action = row.find((cell): cell is RowAction => typeof cell !== "string");
            return (
              <tr key={`${cells[0]}-${index}`}>
                {cells.map((cell, cellIndex) => cellIndex === 0
                  ? <th key={cellIndex} scope="row" className={styles.cell}>{cell}</th>
                  : <td key={cellIndex} className={styles.cell}>{cell}</td>)}
                {hasAction && <td>{action ? <Link className="btn s wrap" href={href(action.to, action.st)} title={action.ctx}>{action.act}</Link> : <span className="xs mu">None</span>}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function chartSummary(chart: BoardChart, screenKey: ScreenKey): string | null {
  const values = chart.series[0]?.values ?? [];
  if (screenKey === "coverage") {
    const summary = coverageSummary(chart.labels, values);
    return `Covered months: ${summary.covered} of ${summary.requested} (${summary.coveredShare})`
      + `${summary.missing.length ? ` · missing: ${summary.missing.join(", ")}` : ""}`
      + ` · ${formatInteger(summary.totalRows)} rows · ${summary.meanPerCoveredMonth} per covered month.`;
  }
  if (screenKey === "queue") {
    const recorded = values.filter((value): value is number => value !== null);
    const running = values.length - recorded.length;
    return `Recorded time in finished stages: ${recorded.reduce((sum, value) => sum + value, 0)} s${running ? ` · ${running} stage still running, no duration yet` : ""}.`;
  }
  return null;
}

function ChartView({ chart, screenKey }: { chart: BoardChart; screenKey: ScreenKey }) {
  const [showTable, setShowTable] = useState(false);
  const id = useId();
  useEffect(() => {
    // At 320 px the exact table is shown by default; the toggle offers the chart.
    if (window.matchMedia("(max-width: 360px)").matches) setShowTable(true);
  }, []);
  const values = chart.series[0]?.values ?? [];
  const max = Math.max(1, ...values.map((value) => value ?? 0));
  const width = 640, height = 200, top = 16, bottom = 36, gap = 6;
  const bar = (width - gap * (values.length + 1)) / values.length;
  const summary = chartSummary(chart, screenKey);
  return (
    <section className="card col" aria-labelledby={`${id}-chart`}>
      <h2 id={`${id}-chart`} className="sm b">{chart.title}</h2>
      {!showTable && (
        // The drawing never shrinks below its own width, so its labels stay readable; a narrow screen scrolls it.
        <div className="tw" role="region" aria-label={`${chart.title}: chart`} tabIndex={0}>
          <svg className={styles.chart} style={{ minWidth: width }} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${chart.title}. ${chart.note ?? ""}`}>
            {values.map((value, index) => {
              const x = gap + index * (bar + gap);
              const h = value === null ? 0 : ((height - top - bottom) * value) / max;
              const y = height - bottom - h;
              const first = index === 0, last = index === values.length - 1;
              return (
                <g key={chart.labels[index]}>
                  {value === null
                    ? <text x={x + bar / 2} y={height - bottom - 6} textAnchor="middle">?</text>
                    : <rect x={x} y={y} width={bar} height={Math.max(h, value === 0 ? 1 : 0)} rx={2} fill="var(--pri)" />}
                  {(first || last || values.length <= 6) && (
                    <text x={x + bar / 2} y={height - 18} textAnchor="middle">{chart.labels[index].replace(/ \(attempt (\d)\)/, " a$1")}</text>
                  )}
                </g>
              );
            })}
            <line x1={0} x2={width} y1={height - bottom} y2={height - bottom} stroke="var(--ln2)" />
          </svg>
        </div>
      )}
      {chart.note && <p className="sm mu">{chart.note}</p>}
      {summary && <p className="sm">{summary}</p>}
      <button type="button" className="btn s" aria-expanded={showTable} aria-controls={`${id}-table`} onClick={() => setShowTable((shown) => !shown)}>
        {showTable ? "Show the chart" : "Exact values table"}
      </button>
      <div id={`${id}-table`} hidden={!showTable}>
        <div className="tw" role="region" aria-label={`${chart.title}: exact values`} tabIndex={0}>
          <table className="tbl fit">
            <caption className={styles.srOnly}>{chart.title}: exact values in {chart.unit}</caption>
            <thead><tr><th scope="col">{chart.period}</th>{chart.series.map((series) => <th key={series.name} scope="col">{series.name} ({chart.unit})</th>)}</tr></thead>
            <tbody>
              {chart.labels.map((label, index) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {chart.series.map((series) => {
                    const value = series.values[index];
                    return <td key={series.name}>{value === null ? (screenKey === "queue" ? "Still running · no value yet" : "Missing · no file received") : formatInteger(value)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function FieldView({ field, id, value, error, onChange, fieldRef }: {
  field: BoardField; id: string; value: string; error?: string;
  onChange: (id: string, value: string) => void;
  fieldRef?: MutableRefObject<HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement | null>;
}) {
  const [key, label, hint, , , options] = field;
  const hintId = `${id}-hint`, errorId = `${id}-error`;
  const common = {
    id, name: key, value, className: "btn",
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${errorId} ${hintId}` : hintId,
  } as const;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className="b">{label}</label>
      {options
        ? <select {...common} ref={fieldRef as Ref<HTMLSelectElement>} onChange={(event) => onChange(key, event.target.value)}>
          {(options.includes(value) ? options : [...options, value]).map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
        : LONG_TEXT.has(key)
          ? <textarea {...common} ref={fieldRef as Ref<HTMLTextAreaElement>} onChange={(event) => onChange(key, event.target.value)} />
          : <input {...common} ref={fieldRef as Ref<HTMLInputElement>} type="text" inputMode={NUMERIC.has(key) ? (key === "lr" ? "decimal" : "numeric") : undefined}
            onChange={(event) => onChange(key, event.target.value)} />}
      {error && <span id={errorId} className="xs bad-t">{error}</span>}
      <span id={hintId} className="xs mu">{hint}</span>
    </div>
  );
}
