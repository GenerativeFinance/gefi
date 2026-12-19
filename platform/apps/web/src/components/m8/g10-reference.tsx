import Link from "next/link";
import type { ReactNode } from "react";
import { Shell } from "./shell";
import { StateFocus } from "./g10-state-focus";
import { StatePanel } from "./g10-state-panel";
import styles from "./g10-reference.module.css";
import { CardGrid, Definitions, ExtraTable, RowsTable, Tiles } from "./g10-parts";
import { G10_SCREENS } from "@/lib/m8/g10-reference-data";
import {
  frameOf, isExampleOnly, screenHref, selectState, type G10Frame, type G10Screen, type G10ScreenKey, type G10State,
} from "@/lib/m8/g10-components";

/**
 * G10 (#96) reference page frame: heading, context bar, the selected state, the part itself, the state's next
 * step, the other states (as ?state= links), related parts and definitions. All content is the published G10
 * board data on fictional fixtures; nothing on these pages sends a request.
 */

export type G10Slots = {
  /** Interactive replacements for parts of the default frame. */
  kv?: ReactNode; rows?: ReactNode; cards?: ReactNode; cta?: ReactNode; panel?: ReactNode;
  /** Shown in the context bar after the reference (for example a Copy ID button). */
  contextAction?: ReactNode;
  /** Extra content after the tiles, rows and cards. */
  after?: ReactNode;
  /** Content after the definitions (the existing design-system reference on /design-system). */
  footer?: ReactNode;
};
const pick = (slots: G10Slots, key: "kv" | "rows" | "cards" | "cta" | "panel", fallback: ReactNode) => key in slots ? slots[key] : fallback;

export function g10State(key: G10ScreenKey, requested: string | undefined) {
  const screen = G10_SCREENS[key];
  const { state, known } = selectState(screen, requested);
  return { screen, state, known, frame: frameOf(screen, state) };
}

export function G10Page({ screenKey, requested, active = "", crumbs, slots = {} }: {
  screenKey: G10ScreenKey; requested?: string; active?: string; crumbs?: string[]; slots?: G10Slots;
}) {
  const { screen, state, known, frame } = g10State(screenKey, requested);
  const example = isExampleOnly(screenKey, state.key);
  return <Shell active={active} crumbs={crumbs ?? ["Northwind Analytics", "Design system", screen.h1]} project="Atlas Runway Plan">
    <StateFocus stateKey={state.key} />
    <div className="ph" data-g10-screen={screen.id} data-g10-state={state.key}>
      <div>
        <div className="sec">{screen.id} · {screen.kind}</div>
        <h1 id="g10-heading" tabIndex={-1} style={{ marginTop: "6px" }}>{screen.h1}</h1>
        <p>{screen.lede}</p>
      </div>
      <div className="acts">
        <span className="chip ol">Demo fixture · Northwind Analytics (demo)</span>
        <span className={frame.chip.startsWith("▲") ? "chip bad" : frame.chip.startsWith("△") ? "chip wa" : "chip inf"}>{frame.chip}</span>
      </div>
    </div>

    <section className={styles.context} aria-label="Context">
      <span className="xs mu">{frame.identity ?? "Context"}</span>
      <span className={`${styles.ref} sm mono`} data-g10-context>{frame.ctx}</span>
      {slots.contextAction}
    </section>

    {!known && <p className="sm" role="note">No state called “{requested}” exists for this part, so its first state is shown.</p>}

    {pick(slots, "panel", <StatePanel state={state} example={example} role={screenKey === "outcome" && state.key === "gone" ? "alert" : "status"} />)}

    {pick(slots, "kv", frame.kv && <Tiles label={`${screen.h1}: summary`} kv={frame.kv} />)}
    {pick(slots, "cards", frame.cards && <CardGrid title={screen.cardsTitle ?? "Cards"} cards={frame.cards} />)}
    {pick(slots, "rows", frame.rows && screen.cols && <RowsTable label={screen.tableLabel ?? screen.h1} cols={screen.cols} rows={frame.rows} />)}
    {slots.after}
    {screen.tables?.map((table) => <ExtraTable key={table.title} table={table} />)}

    <section aria-labelledby="g10-next" className="col" style={{ gap: "8px" }}>
      <h2 id="g10-next" className="sm b">Next step</h2>
      {pick(slots, "cta", <StateCta screenKey={screenKey} state={state} />)}
    </section>

    <StatePicker screen={screen} screenKey={screenKey} current={state.key} />

    <nav aria-label="Related parts" className="col" style={{ gap: "6px" }}>
      <h2 className="sm b">Related parts</h2>
      <div className={`row ${styles.actions}`} style={{ flexWrap: "wrap", gap: "8px" }}>
        {screen.actions.map(([label, to]) => <Link key={`${label}-${to}`} className={`btn s ${styles.target}`} href={screenHref(to)}>{label}</Link>)}
      </div>
    </nav>

    {screen.defs && <Definitions defs={screen.defs} />}
    {slots.footer}
    <p className="xs mu">Specification {screen.id}: platform/docs/design/g01-g10/g10-components.md · design issues {screen.issues}. All records are fictional demo fixtures.</p>
  </Shell>;
}

export function StateCta({ screenKey, state }: { screenKey: G10ScreenKey; state: G10State }) {
  if (state.to) return <Link className={`btn p wrap ${styles.target} ${styles.cta}`} href={screenHref(state.to, state.toSt)} data-g10-cta>{state.cta}</Link>;
  if (state.next) return <Link className={`btn p wrap ${styles.target} ${styles.cta}`} href={screenHref(screenKey, state.next)} data-g10-cta>{state.cta}</Link>;
  return <span className="sm mu">{state.cta}</span>;
}

export function StatePicker({ screen, screenKey, current }: { screen: G10Screen; screenKey: G10ScreenKey; current: string }) {
  return <nav aria-label={`States of ${screen.h1}`} className={styles.statePicker}>
    <h2 className="sm b">Every state of this part ({screen.states.length})</h2>
    <ul>
      {screen.states.map((s) => <li key={s.key}>
        <Link href={screenHref(screenKey, s.key)} aria-current={s.key === current ? "page" : undefined} scroll={false}>{s.label}</Link>
      </li>)}
    </ul>
  </nav>;
}

export type { G10Frame };
