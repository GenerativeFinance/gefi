"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  G07_NAV, g07Href, type BoardCard, type BoardChart, type BoardGate, type BoardRow, type BoardScreen, type BoardState,
  type Definition, type Pair, type RowAction,
} from "@/lib/m8/g07-board";
import { readerHasFocus, useCameWithPage } from "./focus-on-mount";
import styles from "./g07-board.module.css";

/**
 * Shared building blocks for board G07 (marketplace and provider value). Copy comes from the
 * published spec; whatever a page computes is passed in and replaces the spec's example.
 */

const TONE_CHIP: Record<string, string> = { ok: "ok", warn: "wa", bad: "bad", info: "inf", wait: "sim", off: "ol" };
const TONE_BOX: Record<string, string> = { ok: styles.ok, warn: styles.warn, bad: styles.bad };

export function BoardNav({ current }: { current: string }) {
  return (
    <nav aria-label="Marketplace and provider value" className={styles.nav}>
      {G07_NAV.map(([key, label]) => (
        <Link key={key} className="btn s" href={g07Href(key)} aria-current={key === current ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}

/** Page heading. Focus lands on it after navigation, as every G07 screen specifies. */
export function BoardHeading({ screen, ctx, chips, children }: {
  screen: BoardScreen; ctx?: string; chips?: ReactNode; children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const cameWithPage = useCameWithPage();
  useEffect(() => { if (!cameWithPage || !readerHasFocus()) heading.current?.focus({ preventScroll: true }); }, [cameWithPage]);
  return (
    <div className="ph">
      <div className="col" style={{ gap: 6, minWidth: 0 }}>
        <h1 ref={heading} tabIndex={-1}>{screen.h1}</h1>
        <p>{screen.lede}</p>
        <p className={styles.ctx} data-testid="board-context">{ctx ?? screen.ctx}</p>
        <div className={styles.chips}>
          <span className="chip sim">{screen.chip.replace(/^[△▲○■]\s*/, "")}</span>
          <span className="chip ol">{screen.id}</span>
          {chips}
        </div>
        {children}
      </div>
    </div>
  );
}

export function BoardTiles({ kv, label = "Summary" }: { kv: readonly Pair[]; label?: string }) {
  return (
    <dl className={styles.tiles} aria-label={label} data-testid="board-tiles">
      {kv.map(([k, v]) => (
        <div key={k} className={styles.tile}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

/** The state line of a screen. Demo states say that no service was contacted. */
export function BoardStateBanner({ state, demo, action, here, live, id, level = 2 }: {
  state: BoardState;
  demo: boolean;
  /** Replaces the spec's primary action, when the page performs it itself. */
  action?: ReactNode;
  /** This screen's address without a state, for "next" actions. */
  here?: string;
  live?: readonly string[];
  id?: string;
  level?: 2 | 3;
}) {
  const Title = `h${level}` as const;
  const alert = state.tone === "bad" || (demo && state.tone === "warn");
  const nextHref = state.next && here
    ? (live?.includes(state.next) ? here : `${here}${here.includes("?") ? "&" : "?"}state=${state.next}`)
    : null;
  const primary = action ?? (state.to
    ? <Link className="btn p" href={g07Href(state.to, state.toSt)}>{state.cta}</Link>
    : nextHref ? <Link className="btn p" href={nextHref}>{state.cta}</Link> : null);
  return (
    <section
      id={id}
      className={`${styles.banner} ${TONE_BOX[state.tone] ?? ""}`}
      aria-labelledby={`${id ?? "board-state"}-title`}
      data-testid="board-state"
      data-state={state.key}
      data-demo={demo}
    >
      <div className={styles.chips}>
        <span className={`chip ${TONE_CHIP[state.tone] ?? ""}`}>{state.label}</span>
        {demo && <span className="chip sim">Demo state · {(state.chip ?? "spec fixture").replace(/^[△▲○■]\s*/, "")} · no service was contacted</span>}
        {!demo && state.chip && <span className="chip ol">{state.chip.replace(/^[△▲○■]\s*/, "")}</span>}
      </div>
      <div role={alert ? "alert" : "status"} className="col" style={{ gap: 6 }}>
        <Title id={`${id ?? "board-state"}-title`} className="b">{state.title}</Title>
        <p className="sm">{state.text}</p>
      </div>
      <p className="xs mu">What you can do: {state.task}</p>
      {primary && <div className={styles.actions}>{primary}</div>}
    </section>
  );
}

/** Lists every state of the screen: produced here, or shown as a labelled demo state. */
export function BoardStateIndex({ screen, live, here, current, explanations = false }: {
  screen: BoardScreen; live: readonly string[]; here: string; current: string;
  /** Held screens: every state is an explanation, opened by its own link. */
  explanations?: boolean;
}) {
  const join = here.includes("?") ? "&" : "?";
  return (
    <details className={`card ${styles.index}`} data-testid="board-state-index">
      <summary>All {screen.states.length} states of this screen ({screen.id})</summary>
      <p className="xs mu">
        “Produced here” states come from what you do on this page. Demo states need a service that does not exist yet;
        they open with the spec’s wording and a “Demo state” label, and nothing is sent.
      </p>
      <ul>
        {screen.states.map((s) => (
          <li key={s.key}>
            <b>{s.label}</b> · {s.key === current ? "shown now" : explanations
              ? <Link href={`${here}${join}state=${s.key}`}>Show “{s.label}”</Link>
              : live.includes(s.key)
              ? "produced here"
              : <Link href={`${here}${join}state=${s.key}`}>Show demo state “{s.label}”</Link>}
          </li>
        ))}
      </ul>
    </details>
  );
}

function isAction(cell: string | RowAction): cell is RowAction {
  return typeof cell === "object" && cell !== null;
}

export function BoardTable({ label, cols, rows, minW, testId, wrap = true }: {
  label: string; cols: readonly string[]; rows: readonly BoardRow[]; minW?: string; testId?: string; wrap?: boolean;
}) {
  const hasActions = rows.some((row) => row.some(isAction));
  return (
    <div className="tw" role="region" aria-label={label} tabIndex={0} data-testid={testId}>
      <table className={`tbl sm ${wrap ? styles.wrapTable : ""}`} style={{ minWidth: minW ?? undefined }}>
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr>
            {cols.map((c) => <th key={c} scope="col">{c}</th>)}
            {hasActions && <th scope="col">Action</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const action = row.find(isAction);
            const cells = row.filter((cell): cell is string => !isAction(cell));
            return (
              <tr key={`${cells[0]}-${index}`}>
                {cells.map((cell, i) => (i === 0 ? <th key={i} scope="row">{cell}</th> : <td key={i}>{cell}</td>))}
                {hasActions && (
                  <td>{action && (
                    <Link className="btn s" href={action.href ?? g07Href(action.to, action.st)} aria-label={`${action.act}, ${cells[0]}`}>{action.act}</Link>
                  )}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function BoardCards({ title, cards, headingLevel = 2 }: { title?: string; cards: readonly BoardCard[]; headingLevel?: 2 | 3 }) {
  const H = `h${headingLevel}` as const;
  const Inner = `h${headingLevel + 1}` as "h3" | "h4";
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className="col" style={{ gap: 10 }}>
      {title && <H id={id} className="b">{title}</H>}
      <div className="g3">
        {cards.map((card) => (
          <article key={card.title} className="card col" style={{ gap: 8 }}>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              <Inner className="b sm" style={{ margin: 0 }}>{card.title}</Inner>
              {card.tag && <span className={`chip ${TONE_CHIP[card.tone ?? ""] ?? ""}`}>{card.tag}</span>}
            </div>
            {card.rows && (
              <dl className="kvs sm">
                {card.rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
            )}
            {card.off && <p className="xs mu">{card.off}</p>}
            {card.act && card.to && (
              <Link className="btn s" href={g07Href(card.to, card.st)} aria-label={`${card.act}: ${card.title}`}>{card.act}</Link>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

const fmt = (value: number | null, decimals: number) => (value === null ? "— missing" : value.toFixed(decimals));

/** Bars on one scale with an "Exact values table" view carrying the same series. */
export function ExactValuesChart({ chart, testId }: { chart: BoardChart; testId?: string }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const id = useId();
  const max = Math.max(1, ...chart.series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const two = chart.series.length > 1;
  return (
    <section className="card col" aria-labelledby={id} data-testid={testId} data-view={view}>
      <h2 id={id} className="b sm">{chart.title}</h2>
      <div role="group" aria-label={`View of ${chart.title}`} className={styles.actions}>
        <button type="button" className="btn s" aria-pressed={view === "chart"} onClick={() => setView("chart")}>Chart</button>
        <button type="button" className="btn s" aria-pressed={view === "table"} onClick={() => setView("table")}>Exact values table</button>
      </div>
      {view === "chart" ? (
        <div className={styles.chart} role="img" aria-label={`${chart.title}. ${chart.note ?? ""}`}>
          {two && (
            <p className={styles.legend} aria-hidden="true">
              {chart.series.map((s, i) => <span key={s.name}><span className={`${styles.swatch} ${i ? styles.swatch2 : ""}`} />{s.name}</span>)}
            </p>
          )}
          {chart.labels.map((label, li) => (
            <div key={label} className={styles.barRow} aria-hidden="true">
              <span>{label}</span>
              <span className={styles.bars}>
                {chart.series.map((s, si) => {
                  const value = s.values[li];
                  return (
                    <span key={s.name} className={styles.bar}>
                      {value !== null && <span className={`${styles.fill} ${si ? styles.fill2 : ""}`} style={{ width: `${Math.max(2, (value / max) * 70)}%` }} />}
                      <span className="mono">{fmt(value, chart.decimals)}</span>
                    </span>
                  );
                })}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="tw" role="region" aria-label={`Exact values: ${chart.title}`} tabIndex={0}>
          <table className="tbl fit sm">
            <thead>
              <tr>
                <th scope="col">{chart.period}</th>
                {chart.series.map((s) => <th key={s.name} scope="col">{s.name} ({chart.unit})</th>)}
                {two && <th scope="col">Total</th>}
              </tr>
            </thead>
            <tbody>
              {chart.labels.map((label, li) => {
                const values = chart.series.map((s) => s.values[li]);
                const total = values.some((v) => v === null) ? null : values.reduce<number>((a, b) => a + (b ?? 0), 0);
                return (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {values.map((v, i) => <td key={i} className="mono">{fmt(v, chart.decimals)}</td>)}
                    {two && <td className="mono">{fmt(total, chart.decimals)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {chart.note && <p className="xs mu">{chart.note}</p>}
    </section>
  );
}

export function BoardActions({ actions, label = "Next steps", hrefs = {} }: {
  actions: ReadonlyArray<readonly string[]>; label?: string;
  /** Screen key → address, for a page that keeps its own period or selection on the way out. */
  hrefs?: Readonly<Record<string, string>>;
}) {
  return (
    <nav aria-label={label} className={styles.actions}>
      {actions.map(([text, to, , st]) => <Link key={text} className="btn" href={hrefs[to] ?? g07Href(to, st)}>{text}</Link>)}
    </nav>
  );
}

export function BoardDefinitions({ defs }: { defs: readonly Definition[] }) {
  return (
    <details className="card">
      <summary className="sm">Definitions used on this page ({defs.length})</summary>
      <div className="tw" role="region" aria-label="Definitions" tabIndex={0} style={{ marginTop: 8 }}>
        <table className={`tbl sm ${styles.wrapTable}`} style={{ minWidth: 640 }}>
          <thead><tr><th scope="col">Term</th><th scope="col">Definition</th><th scope="col">Unit / source</th></tr></thead>
          <tbody>{defs.map(([term, def, unit]) => <tr key={term}><th scope="row">{term}</th><td>{def}</td><td>{unit}</td></tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

/** A held commercial function: the decision, its owner and prerequisites, and an inert action. */
export function HeldPanel({ gate, reason }: { gate: BoardGate; reason: string }) {
  const id = useId();
  return (
    <section className={styles.held} role="group" aria-label="Held decision" data-testid="held-panel">
      <div className={styles.chips}><span className="chip wa">HELD · owner decision</span></div>
      <h2 className="b">{gate.title}</h2>
      <p className="sm">{gate.text}</p>
      <dl className="kvs sm">
        <dt>Decided by</dt><dd>{gate.owner}</dd>
        <dt>Needs</dt><dd>{gate.needs}</dd>
        <dt>Until then</dt><dd>{gate.until}</dd>
      </dl>
      <div>
        <h3 className="sec">Options for the owner</h3>
        <ol>{gate.options.map((option) => <li key={option} className="sm">{option}</li>)}</ol>
      </div>
      <button type="button" className={`btn ${styles.full}`} aria-disabled="true" aria-describedby={id} data-testid="held-action"
        onClick={(event) => event.preventDefault()}>
        {gate.cta}
      </button>
      <p id={id} className="xs mu">{reason}</p>
    </section>
  );
}

export function FieldErrors({ errors, labels, refProp }: {
  errors: ReadonlyArray<{ field: string; message: string }>;
  labels: Record<string, string>;
  refProp: React.RefObject<HTMLDivElement | null>;
}) {
  if (!errors.length) return null;
  return (
    <div ref={refProp} tabIndex={-1} className={styles.errors} role="alert" data-testid="error-summary">
      <h2 className="b sm">There {errors.length === 1 ? "is a problem" : `are ${errors.length} problems`} with this form</h2>
      <ul>{errors.map((e) => <li key={e.field}><a href={`#${e.field}`}>{labels[e.field]}: {e.message}</a></li>)}</ul>
    </div>
  );
}

export { styles as boardStyles };
