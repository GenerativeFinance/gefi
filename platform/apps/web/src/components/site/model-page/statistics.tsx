import type { ModelStatistics } from "@/lib/site/model-measure";
import styles from "./model-page.module.css";

/** "Statistics": what the records of the model hold, counted when the page was built. */
export function Statistics({ statistics }: { statistics: ModelStatistics }) {
  const { versions, tests, rows, dates } = statistics;
  return <>
    <p className={styles.small}>Counted from the records of this model. They say how much was written down, not how good the model is.</p>
    <dl className={styles.facts}>{([["Versions", versions], ["Tests", tests], ["Rows for charts and tables", rows], ["Dates", dates]] as const).map(([label, { text, note }]) =>
      <div key={label} className={styles.pair}><dt>{label}</dt><dd>{text}{note && <span className={styles.unit}>{note}</span>}</dd></div>)}</dl>
  </>;
}
