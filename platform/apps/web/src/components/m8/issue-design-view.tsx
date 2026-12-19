"use client";
// #1513: one issue's design as a working screen. The state buttons switch between the primary decision and the
// next-step, empty, loading, denied, stale and recovery states named in the issue. Held actions are not controls:
// they are focusable, announce why they are held and do nothing. No action here sends or stores anything.
import { useId, useRef, useState } from "react";
import {
  KIND_LABEL, STATE_KEYS, STATE_LABELS, TAG_LABEL, primaryActionIndex, type IssueDesign, type StateKey,
} from "@/lib/m8/issue-designs";
import styles from "./issue-design-view.module.css";

const STATE_ROLE: Record<Exclude<StateKey, "primary">, "status" | "alert"> = {
  next: "status", empty: "status", loading: "status", stale: "status", denied: "alert", recovery: "alert",
};

export function IssueDesignView({ design }: { design: IssueDesign }) {
  const [state, setState] = useState<StateKey>("primary");
  const [announce, setAnnounce] = useState("");
  const stateHeading = useRef<HTMLHeadingElement>(null);
  const uid = useId();
  const primary = primaryActionIndex(design);
  const { table } = design;

  function show(next: StateKey) {
    setState(next);
    setAnnounce(`Showing the ${STATE_LABELS[next].toLowerCase()} state.`);
    if (next !== "primary") requestAnimationFrame(() => stateHeading.current?.focus());
  }

  const other = state === "primary" ? null : design.states[state];
  const hasAction = other && !["—", "-", ""].includes(other.action.trim());

  return (
    <section className={`card ${styles.screen}`} aria-labelledby={`${uid}-h`} data-testid="issue-design" data-issue={design.n} data-state={state}>
      <div className={styles.bar}>
        <div role="group" aria-label="Screen state" className={styles.states}>
          {STATE_KEYS.map((k) => (
            <button key={k} type="button" className="btn s" aria-pressed={state === k} data-state-button={k} onClick={() => show(k)}>
              {STATE_LABELS[k]}
            </button>
          ))}
        </div>
        <p className="xs mu" aria-live="polite" data-testid="state-announce">{announce}</p>
      </div>

      <div className={styles.head}>
        <span className="xs mono mu">{design.route}</span>
        <h2 id={`${uid}-h`} className={styles.h}>{design.heading}</h2>
        <p className="mu">{design.lede}</p>
      </div>

      <div className="g4" data-testid="issue-kpis">
        {design.kpis.map((k, ki) => (
          <div key={ki} className={styles.kpi}>
            <span className="xs mu">{k.label}</span>
            <span className={`mono ${styles.kv}`}>{k.value}</span>
            <span className="xs mu">{k.note}</span>
          </div>
        ))}
      </div>

      {state === "primary" ? (
        <div className={styles.body} data-testid="primary-state">
          <div className={`tw ${styles.wideTable}`} role="region" tabIndex={0} aria-labelledby={`${uid}-cap`}>
            <table className="tbl">
              <caption id={`${uid}-cap`} className={styles.caption}>{table.caption}</caption>
              <thead><tr>{table.cols.map((c, i) => <th key={i} scope="col" style={{ width: `${table.widths[i]}%` }}>{c}</th>)}</tr></thead>
              <tbody>
                {table.rows.map((r, ri) => (
                  <tr key={ri}>
                    <th scope="row">{r[0]}</th>
                    {r.slice(1).map((c, i) => <td key={i} className="mono sm">{c}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.cards} data-testid="row-cards">
            <h3 className="sm b">{table.caption}</h3>
            <ul>
              {table.rows.map((r, ri) => (
                <li key={ri}>
                  <span className="sm b">{r[0]}</span>
                  <dl>
                    {table.cols.slice(1).map((c, i) => (
                      <div key={i}><dt className="xs mu">{c}</dt><dd className="mono sm">{r[i + 1]}</dd></div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </div>
          <p className="xs mu">Text equivalent: {table.textEquivalent}</p>

          <div className="g3">
            {design.panels.map((p, pi) => (
              <section key={pi} className={styles.panel} aria-label={p.title}>
                <div className="ch"><h3>{p.title}</h3><span className={`chip ${TAG_LABEL[p.tag].tone}`}>{TAG_LABEL[p.tag].label}</span></div>
                <p className="sm mu">{p.body}</p>
              </section>
            ))}
          </div>

          <div className={styles.actions}>
            {design.actions.map((a, i) => {
              const noteId = `${uid}-a${i}`;
              return (
                <div key={i} className={styles.action}>
                  {a.kind === "held" ? (
                    <button type="button" className="btn wrap" aria-disabled="true" aria-describedby={noteId} data-held="true">⊘ {a.label}</button>
                  ) : (
                    <button type="button" className={`btn wrap${i === primary ? " p" : ""}`} aria-describedby={noteId}
                      onClick={i === primary ? () => show("next") : undefined}>{a.label}</button>
                  )}
                  <p id={noteId} className="xs mu"><span className={`chip ${KIND_LABEL[a.kind].tone}`}>{KIND_LABEL[a.kind].label}</span> {a.note}</p>
                </div>
              );
            })}
          </div>
        </div>
      ) : other && (
        <div role={STATE_ROLE[state as Exclude<StateKey, "primary">]} className={styles.stateCard} data-testid={`state-${state}`}>
          <h3 ref={stateHeading} tabIndex={-1} className={styles.stateHead}>{other.head}</h3>
          <p className="mu">{other.body}</p>
          {state === "loading" && <div aria-hidden="true" className={styles.skeleton}><span /><span /><span /></div>}
          {hasAction && <div><button type="button" className="btn p" onClick={() => show("primary")}>{other.action}</button></div>}
          <p className="xs mu">Design reference with fictional records: this state does not show that anything happened.</p>
        </div>
      )}
    </section>
  );
}
