"use client";
// The frame around a finished #1513 issue screen: the seven state buttons, the organisation line and the screen itself.
// It holds the screen's logic object and re-renders when its state changes. The layout follows the frame's own width.
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { ScreenLogic } from "@/lib/m8/issue-screens/screen-logic.mjs";
import { STATE_KEYS, STATE_LABELS, type StateKey } from "@/lib/m8/issue-designs";
import css from "./issue-screen.module.css";
import * as st from "./styles";

/** What a screen's renderVals() returns. Each view reads its own names from it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Values = any;

/** One label and its value in a description list. */
export function Fact({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div style={st.factRow}>
      <dt style={st.factLabel}>{label}</dt>
      <dd style={st.factValue}>{children}</dd>
    </div>
  );
}

/** One key figure with its label and note. */
export function Kpi({ label, value, note }: { label: ReactNode; value: ReactNode; note: ReactNode }) {
  return (
    <div style={st.kpi}>
      <div style={st.tinyLabel}>{label}</div>
      <div className={`${css.num} ${css.figure}`} style={st.figure}>{value}</div>
      <div style={st.tinyMutedAny}>{note}</div>
    </div>
  );
}

export function IssueScreen({ issue, screen: Screen, context: Context, view: View, light = false }: {
  issue: number;
  screen: new () => ScreenLogic;
  context: ComponentType<{ v: Values }>;
  view: ComponentType<{ v: Values }>;
  light?: boolean;
}) {
  const [logic] = useState(() => new Screen());
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [announce, setAnnounce] = useState("");
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    logic.onChange = rerender;
    return () => { logic.onChange = null; };
  }, [logic]);
  useLayoutEffect(() => { if (frame.current) logic.setWidth(frame.current.clientWidth); }, [logic]);
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => logic.setWidth(entry.contentRect.width));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [logic]);

  const v: Values = logic.renderVals();
  const state = logic.state.tab as StateKey;

  return (
    <section aria-label={`Screen for issue ${issue}`} className={css.outer} data-testid="issue-screen" data-issue={issue} data-state={state}>
      <div role="group" aria-label="Screen state" className={css.states}>
        {STATE_KEYS.map((k) => (
          <button key={k} type="button" className="btn" aria-pressed={v.sel[k] === "true"} data-state-button={k}
            onClick={() => { v.go[k](); setAnnounce(`Showing the ${STATE_LABELS[k].toLowerCase()} state.`); }}>
            {STATE_LABELS[k]}
          </button>
        ))}
      </div>
      <p className="xs mu" aria-live="polite" data-testid="state-announce">{announce}</p>
      <div ref={frame} className={`${css.frame}${light ? ` ${css.light}` : ""}`} data-testid="issue-frame" data-screen-frame>
        <div className={css.context} data-testid="issue-context"><Context v={v} /></div>
        <View v={v} />
      </div>
    </section>
  );
}
