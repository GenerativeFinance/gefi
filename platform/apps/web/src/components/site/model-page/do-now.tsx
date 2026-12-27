import type { ReactNode } from "react";
import type { ChipTone } from "@/lib/site/model-evidence";
import { ACTION_STATES, modelActions, type ModelAction, type ModelPageView } from "@/lib/site/model-page-view";
import { CHART_DOWNLOAD } from "./chart-offers";
import styles from "./model-page.module.css";
import { Outcome, PageLink } from "./pieces";

const LOOK: Readonly<Record<ModelAction["state"], ChipTone>> = { available: "passed", separate: "not_run", not_available: "absent" };

/** "What you can do now": each action with its state and the reason. `run` replaces the reason in the row about running the model. */
export function DoNow({ page, run, children }: { page: ModelPageView; run?: ReactNode; children?: ReactNode }) {
  return <>
    <table className={`${styles.table} ${styles.stack}`}>
      <caption>What works today for {page.record.name}, and why the rest does not</caption>
      <thead><tr><th scope="col">Action</th><th scope="col">State</th><th scope="col">Why</th></tr></thead>
      <tbody>{modelActions(page, CHART_DOWNLOAD).map(({ id, action, state, why, link }) => <tr key={id} data-action={id}>
        <th scope="row">{action}</th>
        <td><Outcome tone={LOOK[state]}>{ACTION_STATES[state]}</Outcome></td>
        <td>
          {id === "run" && run ? run : <p>{why}</p>}
          {link && <PageLink className={styles.alone} href={link.href}>{link.label}</PageLink>}
        </td>
      </tr>)}</tbody>
    </table>
    {children}
  </>;
}
