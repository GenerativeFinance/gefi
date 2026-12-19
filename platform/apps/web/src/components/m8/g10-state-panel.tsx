import type { ReactNode, RefObject } from "react";
import styles from "./g10-reference.module.css";
import type { G10State } from "@/lib/m8/g10-components";

/**
 * G10 (#96): one named state of a part, in words: label, title, what happened, what you can do. Tone is shown by
 * the edge and always repeated in the words; a state that assumes a missing service says it is an example.
 */
export function StatePanel({ state, example, children, headingRef, role = "status" }: {
  state: G10State; example: boolean; children?: ReactNode; headingRef?: RefObject<HTMLHeadingElement | null>; role?: "status" | "alert";
}) {
  return <section className={styles.panel} data-tone={state.tone} aria-labelledby="g10-state-title" data-g10-panel={state.key} role={role}>
    <span className="xs mu">State: {state.label}</span>
    <h2 id="g10-state-title" ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{state.title}</h2>
    <p className="sm">{state.text}</p>
    {state.task && <p className="sm mu">You can: {state.task}</p>}
    {example && <p className="xs" data-g10-example><span className="chip wa">Example only</span> This state assumes a service GeFi does not have yet. It has not been seen working.</p>}
    {children}
  </section>;
}
