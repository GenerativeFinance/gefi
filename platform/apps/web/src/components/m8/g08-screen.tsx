"use client";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  fieldDefaults, fieldErrors, filterRows, firstError, isLocalState, isScreenKey, needsService, resultCount, rowCells, rowId, rowMeta,
  scheduleRuns, screenHref, selectState, SERVICE_REASON, stateParam, utcLabel,
  type Card, type Errors, type Field, type Pair, type Row, type Screen, type ScreenKey, type State, type Table, type Tone, type Values,
} from "@/lib/m8/g08-board";
import { zonedToUtc } from "@/lib/m8/collaboration-drafts";
import { G08Chart } from "./g08-chart";
import styles from "./g08-screen.module.css";

const CHIP: Record<Tone, string> = { ok: "ok", info: "inf", warn: "wa", bad: "bad", wait: "sim", off: "ol" };
const ST: Record<Tone, string> = { ok: "", info: "", wait: "", off: "", warn: " warn", bad: " err" };

type Section = "search" | "toggles" | "states" | "form" | "held" | "cards" | "ledger" | "chart" | "tables" | "links";
const DEFAULT_ORDER: readonly Section[] = ["toggles", "states", "form", "held", "cards", "ledger", "chart", "tables", "links"];
/** Each screen's tab order from the spec's "Keyboard and focus" notes; the tiles always come first. */
const SECTION_ORDER: Record<ScreenKey, readonly Section[]> = {
  reports: DEFAULT_ORDER,
  builder: ["held", "states", "ledger", "tables", "links"],
  saved: ["search", "toggles", "states", "ledger", "links"],
  detail: ["ledger", "tables", "chart", "states", "links"],
  templates: ["states", "cards", "form", "links"],
  audience: ["cards", "states", "ledger", "tables", "links"],
  schedule: ["form", "states", "tables", "links"],
  delivery: ["ledger", "chart", "states", "links"],
  revoke: ["ledger", "form", "states", "links"],
  collab: ["states", "cards", "ledger", "tables", "links"],
  invites: ["form", "states", "ledger", "links"],
  assign: ["form", "states", "ledger", "links"],
  discuss: ["ledger", "form", "states", "links"],
  reentry: ["states", "ledger", "links"],
};

/** Drafts typed on this board, kept in memory for this tab only (never in browser storage). Cleared on reload. */
const drafts = new Map<string, Values>();

/** Where a board's link leads. */
type HrefFor = (screen: ScreenKey, state?: string) => string;

type Props = {
  screenKey: ScreenKey;
  screen: Screen;
  initialState?: string;
  /**
   * Rendered inside another page that owns the h1 (the /reports and /collaboration reuse screens). On /reports the
   * boards are design references beside the reader's own report, so they stay closed until asked for.
   */
  embedded?: { title: string; id: string };
  /** The builder's fields already live in the existing ReportBuilder on /reports; it shows only the commit point. */
  showForm?: boolean;
};

export function G08Screen({ screenKey, screen, initialState, embedded, showForm = true }: Props) {
  const uid = useId();
  const [stateKey, setStateKey] = useState(() => selectState(screen, initialState).key);
  const state = selectState(screen, stateKey);
  const [announce, setAnnounce] = useState("");
  const [alert, setAlert] = useState("");
  const titleRef = useRef<HTMLHeadingElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const fields = screen.fields ?? [];
  const [values, setValues] = useState<Values>(() => drafts.get(screenKey) ?? fieldDefaults(fields));
  const [reviewed, setReviewed] = useState<Values | null>(null);
  const [query, setQuery] = useState("");
  const base = embedded ? 3 : 2;
  const H = `h${base}` as "h2" | "h3";
  const H2 = `h${base + 1}` as "h3" | "h4";
  const local = isLocalState(screenKey, state.key);
  const reference = !!embedded && (screenKey === "reports" || screenKey === "builder");
  const titleOf = useCallback((s: State) => reference ? `Example · ${s.title}` : s.title, [reference]);
  // On /reports itself a full address would drop the selected run, so links to the working page stay on this page.
  const hrefFor: HrefFor = (to, st) => reference && !st && to === "builder" ? "#report-builder"
    : reference && !st && to === "reports" ? "#local-report-h" : screenHref(to, st);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const boardId = embedded?.id;
  // A link to the board opens it, also when the reader is already on the page.
  useEffect(() => {
    const open = () => { if (disclosure.current && window.location.hash === `#${boardId}`) disclosure.current.open = true; };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [boardId]);

  const go = useCallback((key: string, how: "tab" | "action" | "event" = "action") => {
    const next = selectState(screen, key);
    setStateKey(next.key);
    const url = new URL(window.location.href);
    url.searchParams.set(stateParam(screenKey), next.key);
    // The address names the version or delivery the state describes, so a reload shows the same thing.
    if (screenKey === "detail") url.searchParams.set("version", next.key === "superseded" ? "1" : "2");
    if (screenKey === "revoke") url.pathname = url.pathname.replace(/DLV-\d+(?=\/revoke$)/, next.key === "already" ? "DLV-0102" : "DLV-0104");
    window.history.replaceState(window.history.state, "", url);
    if (next.tone === "bad" && how !== "tab") { setAlert(titleOf(next)); setAnnounce(""); } else { setAnnounce(titleOf(next)); setAlert(""); }
    if (how === "action") requestAnimationFrame(() => titleRef.current?.focus());
  }, [screen, screenKey, titleOf]);

  // The browser's own offline signal moves the screen to its offline state; coming back never claims anything.
  // A design reference describes a fixture, not this page, so it does not follow the signal.
  useEffect(() => {
    if (reference || !screen.states.some(s => s.key === "offline")) return;
    const off = () => go("offline", "event");
    window.addEventListener("offline", off);
    return () => window.removeEventListener("offline", off);
  }, [go, reference, screen.states]);

  useEffect(() => { drafts.set(screenKey, values); }, [screenKey, values]);

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const keys = screen.states.length;
    const to = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % keys : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index - 1 + keys) % keys : event.key === "Home" ? 0 : event.key === "End" ? keys - 1 : -1;
    if (to < 0) return;
    event.preventDefault();
    tabRefs.current[to]?.focus();
    go(screen.states[to].key, "tab");
  };

  const kv = state.noKv ? null : (state.kv ?? screen.kv ?? null);
  const rows = state.noRows ? null : (state.rows ?? screen.rows ?? null);
  const cards = state.noCards ? null : (state.cards ?? screen.cards ?? null);
  const chart = state.noChart || state.noRows ? null : (state.chart ?? screen.chart ?? null);
  // Access states withhold the page's content and its onward actions; an empty list does not.
  const withheld = !!(state.noKv && (state.noCards || (state.noRows && (state.tone === "bad" || state.tone === "warn"))));
  const hideExtras = !!(state.noRows || state.identity);
  const ctx = state.ctxHere ?? state.ctx ?? screen.ctx;
  const toggles = (screen.actions ?? []).filter(a => a[1] === screenKey && a[3]);
  const links = (screen.actions ?? []).filter(a => !(a[1] === screenKey && a[3]));
  const formHidden = ["already", "done", "refused", "denied", "revoked", "blocked"].includes(state.key) || withheld;

  const ledgerRows = rows && screen.cols ? rows : null;
  const shownRows = useMemo(() => ledgerRows ? filterRows(ledgerRows, query) : [], [ledgerRows, query]);
  const searchBox = ledgerRows && screen.search ? <LedgerSearch label={screen.search} query={query} setQuery={setQuery}
    count={resultCount(shownRows.length, ledgerRows.length, screen.unit ?? "rows", query)} /> : null;
  // Sections follow each screen's specified tab order (platform/docs/design/g01-g10/g08-reports.md, "Keyboard and focus").
  const sections: Record<Section, ReactNode> = {
    search: screenKey === "saved" ? searchBox : null,
    toggles: toggles.length > 0 ? <div className={styles.actions}>{toggles.map(([label, , , target]) => {
      const pressed = state.key === target || (target === "risk" && ["risk", "riskempty"].includes(state.key));
      return <button key={label} type="button" className={`btn ${styles.toggle}`} aria-pressed={pressed} onClick={() => go(pressed ? screen.states[0].key : target!)}>{pressed ? "✓ " : ""}{label}</button>;
    })}</div> : null,
    states: <section className="card col" aria-labelledby={`${uid}-states`}>
      <H id={`${uid}-states`} className="b">{embedded ? `${screen.h1} · states` : "State"}</H>
      <p className="xs mu">Choose a state to read it. States marked “Demo example” show what the page will say once a service answers; no service is connected in this build, so none of them is a real answer.</p>
      <div role="tablist" aria-label={`States of ${screen.h1}`} className={styles.tabs}>
        {screen.states.map((s, i) => <button key={s.key} ref={el => { tabRefs.current[i] = el; }} id={`${uid}-tab-${s.key}`} role="tab" type="button"
          aria-selected={s.key === state.key} aria-controls={`${uid}-panel`} tabIndex={s.key === state.key ? 0 : -1}
          className={`btn s ${styles.tab}`} onClick={() => go(s.key, "tab")} onKeyDown={e => onTabKey(e, i)}>{s.label}</button>)}
      </div>
      <div id={`${uid}-panel`} role="tabpanel" aria-labelledby={`${uid}-tab-${state.key}`} className={`st${ST[state.tone]} ${styles.panel}`}>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          <span className={`chip ${CHIP[state.tone]}`}>{state.label}</span>
          <span className={`chip ${local ? "ok" : "ol"}`}>{local ? "In this tab · no service needed" : "Demo example · no service connected"}</span>
        </div>
        <H2 ref={titleRef} tabIndex={-1} className={`b ${styles.title}`}>{titleOf(state)}</H2>
        <p className="sm">{state.text}</p>
        {state.task && <p className="sm mu">Next: {state.task}</p>}
        <StateAction screenKey={screenKey} state={state} go={go} uid={uid} hrefFor={hrefFor}
          formId={showForm && fields.length > 0 && !formHidden && state.next === screen.savedState ? `${uid}-form` : undefined} />
      </div>
      <div role="status" aria-live="polite" className="sr-only" style={srOnly}>{announce}</div>
      <div role="alert" className="sr-only" style={srOnly}>{alert}</div>
    </section>,
    form: showForm && fields.length > 0 && !formHidden ? <BoardForm screenKey={screenKey} screen={screen} values={values} setValues={setValues}
      reviewed={reviewed} setReviewed={setReviewed} go={go} level={base} stateKey={state.key} formId={`${uid}-form`} /> : null,
    held: !showForm && screen.submit ? <HeldCommit label={screen.submit} reason={SERVICE_REASON[screenKey]} hint={screen.formHint} level={base} /> : null,
    cards: !cards ? null : screenKey === "audience" ? <AudienceChoice cards={cards} level={base} /> : <section className="col" aria-labelledby={`${uid}-cards`}>
      <H id={`${uid}-cards`} className="b">{screen.cardsTitle ?? "Options"}</H>
      <div className={styles.cards}>{cards.map(card => <BoardCard key={card.title} card={card} level={base + 1} hrefFor={hrefFor} />)}</div>
    </section>,
    ledger: ledgerRows ? <Ledger screenKey={screenKey} screen={screen} rows={ledgerRows} shown={shownRows} go={go} level={base} search={screenKey === "saved" ? null : searchBox} />
      : screen.cols ? <p className="sm mu">{withheld ? "Ledger withheld in this state: no names, titles or counts are shown." : "No rows are shown in this state; the message above says why."}</p> : null,
    chart: chart ? <G08Chart chart={chart} level={base as 2 | 3} /> : null,
    tables: hideExtras ? null : (screen.tables ?? []).map((table, i) => screenKey === "schedule" && i === 0
      ? <ScheduleRuns key={table.title} values={values} fields={fields.filter(f => f[0] !== "chan")} level={base} />
      : <ExtraTable key={table.title} table={table} level={base} />),
    links: !withheld && links.length > 0 ? <nav aria-label={`${screen.h1}: related pages`} className={styles.actions}>
      {links.map(([label, to, , st]) => isScreenKey(to) ? <Link key={label} className="btn" href={hrefFor(to, st)}>{label}</Link> : null)}
    </nav> : null,
  };

  const board = <div className={`col ${styles.board}`} id={reference ? undefined : boardId} aria-labelledby={embedded ? `${uid}-embedded` : undefined} role={embedded ? "region" : undefined}>
    {embedded ? <h2 id={`${uid}-embedded`} className="b">{embedded.title}</h2> : <div className="ph"><div>
      <h1 id="page-title" tabIndex={-1}>{screen.h1}</h1><p>{screen.lede}</p></div></div>}
    {reference ? <p className="sm mu">Design reference · fictional {screenKey === "reports" ? "RUN-2292" : "RUN-2291 and RUN-2292"} example. These figures do not change with the run selected on this page.{" "}
      <Link href="#local-report-h">Go to the report for the selected run</Link></p>
      : embedded && <p className="sm mu">{screen.lede}</p>}

    <div className="call inf col" style={{ display: "flex", alignItems: "flex-start" }}>
      {state.identity && <p className="sm b">{state.identity}</p>}
      {ctx && <p className="sm">{ctx}</p>}
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {(state.chip ?? screen.chip) && <span className="chip sim">{state.chip ?? screen.chip}</span>}
        <span className="chip ol">Fictional demo fixture · {screen.id}</span>
      </div>
    </div>

    {kv && <ul className={styles.tiles} aria-label={`${screen.h1}: figures`} style={{ listStyle: "none", padding: 0, margin: 0 }}>
      {kvOverride(screenKey, state.key, kv, values).map(([label, value]) => <li className="kpi" key={label}><div className="kl">{label}</div><div className={`kv ${styles.tileValue}`}>{value}</div></li>)}
    </ul>}

    {SECTION_ORDER[screenKey].map(part => <Fragment key={part}>{sections[part]}</Fragment>)}

    {screen.defs && <details className="card col"><summary>Definitions and units · {screen.id}</summary>
      <div className="tw" role="region" tabIndex={0} aria-label={`${screen.h1}: definitions`}>
        <table className={`tbl fit ${styles.stack}`}><thead><tr><th scope="col">Term</th><th scope="col">Definition</th><th scope="col">Unit · source</th></tr></thead>
          <tbody>{screen.defs.map(([term, def, unit]) => <tr key={term}><td data-label="Term" className="b">{term}</td><td data-label="Definition" className={`sm ${styles.cell}`}>{def}</td><td data-label="Unit · source" className="xs mu">{unit}</td></tr>)}</tbody>
        </table></div></details>}
    <p className="xs mu">All names, IDs and figures on this page are fictional demo fixtures (Northwind Analytics (demo), Atlas Runway Plan). Nothing here sends, grants, publishes, saves to a service or deletes anything. Design {screen.id} · issues {screen.issues}.</p>
  </div>;
  return reference ? <details ref={disclosure} id={boardId} className={`card col ${styles.reference}`} open={!!initialState}>
    <summary>Design reference · {embedded.title} · fictional example</summary>{board}</details> : board;
}

const srOnly = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" } as const;

/** Only the local draft follows the form; service-record states (pending, active, paused, …) keep their own figures. */
function kvOverride(screenKey: ScreenKey, stateKey: string, kv: readonly Pair[], values: Values): readonly Pair[] {
  if (screenKey !== "schedule" || stateKey !== "draft" || !values.cad) return kv;
  const runs = scheduleRuns({ cadence: values.cad, time: values.time, timezone: values.tz, end: values.end }, "2026-12-10", 1);
  return kv.map(([label, value]) => label === "Cadence" ? [label, values.cad] : label === "Local time" ? [label, `${values.time} ${values.tz}`]
    : label === "First run if activated" ? [label, runs[0]?.utc ?? "\u2014 · no run date in range"] : [label, value]);
}

function StateAction({ screenKey, state, go, uid, hrefFor, formId }: { screenKey: ScreenKey; state: State; go: (key: string) => void; uid: string; hrefFor: HrefFor; formId?: string }) {
  const [note, setNote] = useState("");
  if (!state.cta) return null;
  if (state.to && isScreenKey(state.to)) return <Link className="btn p" href={hrefFor(state.to, state.toSt)}>{state.cta}</Link>;
  if (needsService(state.cta)) return <>
    <button type="button" className="btn p" aria-disabled="true" aria-describedby={`${uid}-held`} onClick={e => e.preventDefault()}>{state.cta}</button>
    <p id={`${uid}-held`} className={styles.reason}>Held · {SERVICE_REASON[screenKey]}</p>
  </>;
  if (/^I am back online/.test(state.cta)) return <>
    <button type="button" className="btn p" onClick={() => navigator.onLine ? (state.next && go(state.next)) : setNote("Still offline: this browser reports no connection. Nothing was sent or queued.")}>{state.cta}</button>
    {note && <p className={styles.reason} role="status">{note}</p>}
  </>;
  if (state.cta === "Download preview (JSON)") return <>
    <button type="button" className="btn p" onClick={() => { downloadAdoptionPreview(); setNote("File written to this device. Not sent."); if (state.next) go(state.next); }}>{state.cta}</button>
    {note && <p className={styles.reason} role="status">{note}</p>}
  </>;
  // A step that the form performs (review, keep) goes through the form, so its checks always run.
  if (formId) return <button type="submit" form={formId} className="btn p">{state.cta}</button>;
  return state.next ? <button type="button" className="btn p" onClick={() => go(state.next!)}>{state.cta}</button> : null;
}

/** The provider adoption preview is a local file: it names its source and period first and records delivered: false. */
function downloadAdoptionPreview() {
  const file = {
    format: "gefi.provider-adoption-preview.v1",
    source: { provider: "PRV-0007 Northwind Finance Operations (demo)", dataset: "DS-0131 Billing export", snapshot: "SNP-0031" },
    period: { from: "2026-12-02", to: "2026-12-10", timezone: "UTC", bothDaysIncluded: true },
    asRead: "2026-12-10T13:40:00Z",
    measures: {
      permittedUses: { total: 20, byGrant: { "GRT-0044": 14, "GRT-0045": 6, "GRT-0046": 0 }, definition: "Reads or output requests made under an active grant in the period. Refused requests are not uses." },
      grantsUsed: { used: 2, active: 3 },
      refusedRequests: { count: 2, ids: ["REQ-0051", "REQ-0052"] },
      coverage: { monthsPresent: 6, monthsInPeriod: 6 },
      earnings: "Unavailable · payments not implemented",
    },
    labels: ["demo fixture data", "local file only", "not a saved report version"],
    delivered: false,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = "provider_adoption-DS-0131-SNP-0031-2026-12-02_2026-12-10-preview.json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function HeldCommit({ label, reason, hint, level }: { label: string; reason: string; hint?: string; level: number }) {
  const id = useId();
  const H = `h${level}` as "h2" | "h3";
  return <section className="card col" aria-labelledby={`${id}-h`}>
    <H id={`${id}-h`} className="b">{label}</H>
    {hint && <p className="sm">{hint}</p>}
    <button type="button" className="btn p" aria-disabled="true" aria-describedby={`${id}-r`} onClick={e => e.preventDefault()}>{label}</button>
    <p id={`${id}-r`} className={styles.reason}>Held · {reason} The local builder above still generates, downloads and prints a preview.</p>
  </section>;
}

function BoardCard({ card, level, hrefFor }: { card: Card; level: number; hrefFor: HrefFor }) {
  const H = `h${Math.min(level, 4)}` as "h3" | "h4";
  return <article className={`card col ${card.off ? "mu" : ""}`}>
    <H className="b sm">{card.title}</H>
    {card.tag && <span className={`chip ${CHIP[card.tone ?? "info"]}`}>{card.tag}</span>}
    {card.rows && <dl className="kvs sm">{card.rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    {card.off && <p className="xs">{card.off}</p>}
    {card.act && card.title.startsWith("Reopen") ? <a className="btn s" href="#report-reopen" aria-label={`${card.act}: ${card.title}`}>{card.act}</a>
      : card.act && card.to && isScreenKey(card.to) && <Link className="btn s" href={hrefFor(card.to, card.st)} aria-label={`${card.act}: ${card.title}`}>{card.act}</Link>}
  </article>;
}

/** Audience choice: a radio group that only updates the preview. Public link is listed and cannot be chosen. */
function AudienceChoice({ cards, level }: { cards: readonly Card[]; level: number }) {
  const [choice, setChoice] = useState("Named recipients");
  const id = useId();
  const H = `h${level}` as "h2" | "h3";
  const summary = choice === "Named recipients" ? "Preview: 3 of 4 named people can open now; Leila Haddad cannot (membership expired 9 Dec 2026 23:59 UTC)."
    : choice === "Workspace" ? "Preview: the 4 current members of PRJ-014 with report access (Ana Ribeiro, Priya Nair, Tomás Weber, Kenji Mori). A per-person preview for this choice is not drawn in the design."
      : "Preview: only the author, Priya Nair.";
  return <section className="col" aria-labelledby={`${id}-h`}>
    <H id={`${id}-h`} className="b">Audience</H>
    <fieldset className={styles.cards} style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="sm mu">Choose who could open RPT-0021 v2. Choosing does not submit anything.</legend>
      {cards.map(card => <label key={card.title} className={`card col ${card.off ? "mu" : ""}`}>
        <span className="row"><input type="radio" name={`${id}-aud`} value={card.title} checked={choice === card.title} disabled={!!card.off}
          onChange={() => setChoice(card.title)} aria-describedby={card.off ? `${id}-${card.title.length}` : undefined} /> <b className="sm">{card.title}</b></span>
        {card.tag && <span className={`chip ${CHIP[card.tone ?? "info"]}`}>{card.tag}</span>}
        {card.rows && <dl className="kvs sm">{card.rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        {card.off && <span id={`${id}-${card.title.length}`} className="xs">{card.off}</span>}
      </label>)}
    </fieldset>
    <p role="status" className="sm">{summary}</p>
  </section>;
}

function cellWithAction(screenKey: ScreenKey, row: Row, cell: string, go: (key: string) => void): ReactNode {
  const meta = rowMeta(row);
  if (!meta?.act || !meta.to || !isScreenKey(meta.to)) return cell;
  const id = rowId(row);
  const name = meta.act.includes(id) ? meta.act : `${meta.act} ${id}`;
  const control = meta.to === screenKey && meta.st
    ? <button type="button" className="btn s" aria-label={name} onClick={() => go(meta.st!)}>{meta.act}</button>
    : <Link className="btn s" href={screenHref(meta.to, meta.st)} aria-label={name}>{meta.act}</Link>;
  // The cell's own wording (for example "Not downloadable yet") stays; the control is added beside it.
  return cell === meta.act || cell.startsWith(meta.act) ? control : <span className="col" style={{ gap: 4, alignItems: "flex-start" }}><span>{cell}</span>{control}</span>;
}

function LedgerSearch({ label, query, setQuery, count }: { label: string; query: string; setQuery: (q: string) => void; count: string }) {
  return <div className={styles.search}>
    <label className={styles.field}>{label}<input type="search" value={query} onChange={e => setQuery(e.target.value)}
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); setQuery(""); } }} /></label>
    <button type="button" className="btn" onClick={() => setQuery("")} disabled={!query}>Clear filter</button>
    <p role="status" className="sm">{count}</p>
  </div>;
}

function Ledger({ screenKey, screen, rows, shown, go, level, search }: {
  screenKey: ScreenKey; screen: Screen; rows: readonly Row[]; shown: readonly Row[]; go: (key: string) => void; level: number; search: ReactNode;
}) {
  const id = useId();
  const H = `h${level}` as "h2" | "h3";
  const cols = screen.cols!;
  const label = screen.tableLabel ?? screen.h1;
  return <div className="col">
    <H id={`${id}-h`} className="b">{label}</H>
    {search}
    <div className="tw" role="region" tabIndex={0} aria-label={label}>
      <table className={`tbl ${styles.stack}`} style={{ minWidth: screen.minW }}>
        <thead><tr>{cols.map(c => <th scope="col" key={c}>{c}</th>)}</tr></thead>
        <tbody>{shown.map(row => {
          const cells = rowCells(row);
          return <tr key={cells.join("|")}>{cells.map((cell, i) => <td key={i} data-label={cols[i]} className={`sm ${styles.cell}`}>
            {i === cells.length - 1 && cols[i] === "Next action" ? cellWithAction(screenKey, row, cell, go) : cell}</td>)}</tr>;
        })}</tbody>
      </table>
    </div>
    {screenKey !== "saved" && screenKey !== "delivery" && rows.some(r => rowMeta(r)?.act && cols.at(-1) !== "Next action") && <div className={styles.actions}>
      {rows.filter(r => rowMeta(r)?.act).map(r => <span key={rowId(r)}>{cellWithAction(screenKey, r, rowMeta(r)!.act!, go)}</span>)}
    </div>}
  </div>;
}

function ExtraTable({ table, level }: { table: Table; level: number }) {
  const id = useId();
  const H = `h${level}` as "h2" | "h3";
  return <div className="col">
    <H id={`${id}-h`} className="b">{table.title}</H>
    <div className="tw" role="region" tabIndex={0} aria-label={table.title}>
      <table className={`tbl ${styles.stack}`} style={{ minWidth: table.minW }}>
        <thead><tr>{table.cols.map(c => <th scope="col" key={c}>{c}</th>)}</tr></thead>
        <tbody>{table.rows.map(row => { const cells = rowCells(row); return <tr key={cells.join("|")}>{cells.map((c, i) => <td key={i} data-label={table.cols[i]} className={`sm ${styles.cell}`}>{c || "\u2014"}</td>)}</tr>; })}</tbody>
      </table>
    </div>
  </div>;
}

/** The "Next runs" ledger, computed in this tab from the schedule fields (local time and UTC side by side). */
function ScheduleRuns({ values, fields, level }: { values: Values; fields: readonly Field[]; level: number }) {
  const id = useId();
  const H = `h${level}` as "h2" | "h3";
  const valid = Object.keys(fieldErrors("schedule", fields, values)).length === 0;
  const runs = valid ? scheduleRuns({ cadence: values.cad, time: values.time, timezone: values.tz, end: values.end }, "2026-12-10") : [];
  const title = `Next runs · ${values.cad.toLowerCase()}, ${values.time} ${values.tz}`;
  return <div className="col">
    <H id={`${id}-h`} className="b">{title}</H>
    <p className="sm mu">Calculated in this tab from the fields above, after 10 Dec 2026. {valid ? `${runs.length} planned run${runs.length === 1 ? "" : "s"}${values.end ? ` to ${values.end}` : " (no end date: the first runs are listed)"}. These are a preview: no run is planned until a scheduler confirms the schedule.` : "Fix the fields above to see run times."}</p>
    {valid && <div className="tw" role="region" tabIndex={0} aria-label={title}>
      <table className={`tbl ${styles.stack}`} style={{ minWidth: 560 }}>
        <thead><tr><th scope="col">Run</th><th scope="col">Local date and time</th><th scope="col">UTC</th><th scope="col">Offset</th></tr></thead>
        <tbody>{runs.slice(0, 12).map(r => <tr key={r.date}><td data-label="Run">{r.n}</td><td data-label="Local date and time">{r.local}</td><td data-label="UTC" className="mono">{r.utc}</td><td data-label="Offset">{r.offset}</td></tr>)}</tbody>
      </table></div>}
  </div>;
}

const LONG = new Set(["purpose", "comment", "rem", "msg", "reason"]);

function BoardForm({ screenKey, screen, values, setValues, reviewed, setReviewed, go, level, stateKey, formId }: {
  screenKey: ScreenKey; screen: Screen; values: Values; setValues: (v: Values) => void; reviewed: Values | null; setReviewed: (v: Values | null) => void;
  go: (key: string) => void; level: number; stateKey: string; formId: string;
}) {
  const id = useId();
  const fields = screen.fields!;
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState("");
  const summaryRef = useRef<HTMLDivElement>(null);
  const H = `h${level}` as "h2" | "h3";
  const submit = screen.submit!;
  const held = needsService(submit);
  const reason = SERVICE_REASON[screenKey];

  const update = (field: string, value: string) => {
    const next = { ...values, [field]: value };
    setValues(next);
    // A reviewed invitation whose recipient changes is no longer the reviewed draft.
    if (screenKey === "invites" && reviewed && field === "email" && value.trim() !== reviewed.email && ["review", "kept"].includes(stateKey)) go("changed");
  };

  const check = () => {
    const found = fieldErrors(screenKey, fields, values);
    setErrors(found);
    const first = firstError(fields, found);
    if (first) {
      setStatus("");
      if (screenKey === "assign" && Object.keys(found).length === 1 && found.rem) go("fielderror");
      requestAnimationFrame(() => summaryRef.current?.focus());
      return false;
    }
    return true;
  };

  const onSubmit = () => {
    if (!check()) return;
    if (held) { setStatus(`Checked in this tab. Not requested: ${reason}`); return; }
    setReviewed({ ...values });
    setStatus(screen.saved ?? "Kept in this tab.");
    if (screen.savedState) go(screen.savedState);
  };

  const utc = screenKey === "invites" ? zonedToUtc(values.date, values.time, values.tz) : null;

  return <section className="card col" aria-labelledby={`${id}-h`}>
    <H id={`${id}-h`} className="b">{screenKey === "discuss" ? "Write a message" : screenKey === "revoke" ? "Request the revocation" : `${submit.replace(/ draft$/, "")} · form`}</H>
    {Object.keys(errors).length > 0 && <div ref={summaryRef} tabIndex={-1} role="alert" className="call bad col" style={{ display: "flex" }}>
      <p className="sm b">{Object.keys(errors).length === 1 ? "1 thing to fix" : `${Object.keys(errors).length} things to fix`}</p>
      <ul className="sm">{fields.filter(f => errors[f[0]]).map(f => <li key={f[0]}><a href={`#${id}-${f[0]}`} onClick={e => { e.preventDefault(); document.getElementById(`${id}-${f[0]}`)?.focus(); }}>{f[1]}: {errors[f[0]]}</a></li>)}</ul>
    </div>}
    <form id={formId} noValidate className={styles.form} onSubmit={e => { e.preventDefault(); onSubmit(); }}>
      {fields.map(([field, label, hint, , , options]) => {
        const err = errors[field];
        const describedBy = `${id}-${field}-hint${err ? ` ${id}-${field}-err` : ""}`;
        const common = { id: `${id}-${field}`, value: values[field] ?? "", "aria-invalid": err ? true : undefined, "aria-describedby": describedBy };
        return <div key={field} className={`${styles.field} ${LONG.has(field) ? styles.wide : ""}`}>
          <label htmlFor={`${id}-${field}`} className="sm b">{label}</label>
          {options ? <select {...common} onChange={e => update(field, e.target.value)}>{options.map(o => <option key={o} value={o}>{o}</option>)}</select>
            : LONG.has(field) ? <textarea {...common} onChange={e => update(field, e.target.value)} onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && screenKey === "discuss") { e.preventDefault(); onSubmit(); } }} />
              : <input {...common} type="text" autoComplete="off" onChange={e => update(field, e.target.value)} />}
          <span id={`${id}-${field}-hint`} className="xs mu">{field === "msg" ? `${hint} Enter adds a line; Ctrl+Enter or the button checks it.` : hint}</span>
          {err && <span id={`${id}-${field}-err`} className={styles.error}>{err}</span>}
        </div>;
      })}
      <div className={`${styles.wide} col`}>
        {screen.formHint && <p className="sm mu">{screen.formHint}</p>}
        {utc && <p className="sm">Expires {values.date} {values.time} {values.tz} = {utcLabel(utc)}.</p>}
        <div className={styles.actions}>
          <button type="submit" className="btn p" aria-disabled={held ? "true" : undefined} aria-describedby={held ? `${id}-held` : undefined}>{submit}</button>
        </div>
        {held && <p id={`${id}-held`} className={styles.reason}>Held · {reason} Pressing it only checks the fields in this tab.</p>}
        <p role="status" className="sm">{status}</p>
      </div>
    </form>
    {reviewed && !held && <div className={styles.draft}>
      <p className="sm b">Your draft in this tab · not sent</p>
      <dl className="kvs sm">{fields.map(([field, label]) => <div key={field} style={{ display: "contents" }}><dt>{label}</dt><dd>{reviewed[field] || "\u2014 · left empty"}</dd></div>)}</dl>
      <p className="xs mu">Kept in this tab&apos;s memory only; a reload clears it. The state message above describes the board&apos;s example draft.</p>
    </div>}
  </section>;
}
