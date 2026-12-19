import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { boardHref, type BoardGate, type BoardRow, type BoardRowAction, type BoardState, type BoardTable } from "@/lib/m8/g09-decisions";
import styles from "./g09-board.module.css";

/* G09 shared pieces: state notices, tiles, tables, held decision panels and demo-state links.
   Server-safe (no hooks), so held pages render without client code. */

const TONE_CHIP: Record<string, string> = { info: "inf", ok: "ok", warn: "wa", wait: "sim", bad: "bad", off: "ol" };
const TONE_CALL: Record<string, string> = { info: "inf", ok: "inf", warn: "wa", wait: "sim", bad: "bad", off: "" };

/** A state's message and next step. `demo` marks a state reached only as a labelled demo (no service exists). */
export function BoardStateNotice({ state, demo = false, headingLevel = 2, testId, alert = false, href, children }: {
  state: BoardState; demo?: boolean; headingLevel?: 2 | 3 | 4 | 5 | 6; testId?: string; alert?: boolean;
  /** Overrides where the call to action goes; null hides it (for actions handled by the page itself). */
  href?: string | null; children?: ReactNode;
}) {
  const Heading = `h${headingLevel}` as const;
  const target = href === undefined ? (state.to ? boardHref(state.to) : null) : href;
  return (
    <section className={`call ${TONE_CALL[state.tone] ?? ""} col ${styles.notice}`} role={alert ? "alert" : undefined}
      aria-label={`State: ${state.label}`} data-testid={testId} data-state={state.key}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <span className={`chip ${TONE_CHIP[state.tone] ?? ""}`}>{state.label}</span>
        {demo && <span className="chip ol">Demo state · no service exists</span>}
        {state.chip && <span className="chip ol">{state.chip}</span>}
      </div>
      <Heading className="sm b">{state.title}</Heading>
      <p className="sm">{state.text}</p>
      {state.task && <p className="xs mu">You can still: {state.task}</p>}
      {children}
      {target && state.cta && <Link className="btn s wrap" href={target}>{state.cta}</Link>}
    </section>
  );
}

export function BoardTiles({ tiles, label }: { tiles: [string, ReactNode][]; label: string }) {
  return (
    <dl className={`g4 ${styles.tiles}`} aria-label={label}>
      {tiles.map(([k, v]) => (
        <div className="kpi" key={k}>
          <dt className="kl">{k}</dt>
          <dd className={`sm b ${styles.tileValue}`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function isAction(cell: BoardRow[number]): cell is BoardRowAction {
  return typeof cell === "object" && cell !== null;
}

/** A fixture table in a focusable named region; below 640 px each row becomes a card with its column names. */
export function BoardTableView({ table, id, testId, actionLabel }: { table: BoardTable; id: string; testId?: string; actionLabel?: (row: string[]) => string }) {
  const hasActions = table.rows.some((r) => r.some(isAction));
  return (
    <div className="tw" role="region" tabIndex={0} aria-labelledby={`${id}-cap`} data-testid={testId}>
      <table className={`tbl fit ${styles.stack}`}>
        <caption id={`${id}-cap`} className={styles.caption}>{table.title}</caption>
        <thead>
          <tr>
            {table.cols.map((c) => <th scope="col" key={c}>{c}</th>)}
            {hasActions && <th scope="col">Action</th>}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => {
            const cells = row.filter((c): c is string => typeof c === "string");
            const action = row.find(isAction);
            return (
              <tr key={i}>
                {cells.map((c, j) =>
                  j === 0 ? <th scope="row" key={j}>{c}</th> : <td key={j} data-label={table.cols[j]}>{c}</td>,
                )}
                {hasActions && (
                  <td data-label="Action">
                    {action ? (
                      <Link className="btn s wrap" href={boardHref(action.to, action.st)} aria-label={actionLabel ? actionLabel(cells) : `${action.act}, ${cells[0]}`}>
                        {action.act}
                      </Link>
                    ) : <span className="xs mu">None</span>}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A held commercial or certification function: the decision, its owner, what is needed first, what holds until
 * then and the options. The action stays in reading order but is aria-disabled with its reason, and does nothing.
 */
export function HeldDecision({ gate, id }: { gate: BoardGate; id: string }) {
  return (
    <section className={`card col ${styles.held}`} role="group" aria-labelledby={`${id}-title`} data-testid="held-decision">
      <p className="xs b" aria-hidden="true">HELD · decision required</p>
      <h2 className="b" id={`${id}-title`}><span className={styles.sr}>Held decision: </span>{gate.title}</h2>
      <p className="sm">{gate.text}</p>
      <dl className="kvs sm">
        <dt>Decision owner</dt><dd>{gate.owner}</dd>
        <dt>Needs first</dt><dd>{gate.needs}</dd>
        <dt>Until decided</dt><dd>{gate.until}</dd>
      </dl>
      <h3 className="sm b" id={`${id}-options`}>Options to decide between</h3>
      <ul className={`sm ${styles.options}`} aria-labelledby={`${id}-options`}>
        {gate.options.map((o) => <li key={o}>{o}</li>)}
      </ul>
      <div className="col" style={{ gap: 4 }}>
        <button type="button" className="btn wrap" aria-disabled="true" aria-describedby={`${id}-reason`} data-testid="held-action">
          {gate.cta}
        </button>
        <p className="xs mu" id={`${id}-reason`}>Unavailable until decided. This button does nothing and sends nothing.</p>
      </div>
    </section>
  );
}

/** Links to every named state of a screen, so states that need a missing service can be inspected as labelled demos. */
export function DemoStateLinks({ title, path, states, current, prefix = "", live = [], hrefs = {} }: {
  title: string; path: string; states: BoardState[]; current: string | null; prefix?: string; live?: string[];
  /** Live states reached by a real URL (for example a lost run) rather than by `?state=`. */
  hrefs?: Record<string, string>;
}) {
  const sep = path.includes("?") ? "&" : "?";
  return (
    <details className={styles.demoStates}>
      <summary className="sm">{title}</summary>
      <p className="xs mu">
        Every state this screen is designed for. States marked “live” follow what you do on the page; the others are
        demo states with fixed fictional records, because the service they need does not exist.
      </p>
      <ul className={`xs ${styles.stateList}`}>
        <li><Link href={path} aria-current={current === null ? "page" : undefined}>Default view</Link></li>
        {states.map((s) => (
          <li key={s.key}>
            <Link href={hrefs[s.key] ?? `${path}${sep}state=${prefix}${s.key}`} aria-current={current === `${prefix}${s.key}` ? "page" : undefined}>
              {s.label}
            </Link>
            {live.includes(s.key) ? <span className="mu"> · live</span> : <span className="mu"> · demo</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The board's page actions, in order. */
export function BoardActions({ actions, label = "Related pages" }: { actions: (string | null)[][]; label?: string }) {
  return (
    <nav aria-label={label} className="acts">
      {actions.map(([text, to, , st]) => (
        <Fragment key={`${text}-${to}`}>
          <Link className="btn wrap" href={boardHref(to ?? "hub", st)}>{text}</Link>
        </Fragment>
      ))}
    </nav>
  );
}
