import type { ModelStatistics } from "@/lib/site/model-measure";
import measureStyles from "./measure.module.css";
import styles from "./model-page.module.css";
import { Outcome } from "./pieces";

/** "Statistics": what the records of the model hold, counted when the page was built. */
export function Statistics({ statistics }: { statistics: ModelStatistics }) {
  const { versions, tests, rows, dates } = statistics;
  return <>
    <p className={styles.small}>Counted from the records of this model. They say how much was written down, not how good the model is.</p>
    <dl className={measureStyles.tiles}>{([["Versions", versions], ["Tests", tests], ["Rows for charts and tables", rows], ["Dates", dates]] as const).map(([label, counted]) =>
      <div key={label}><dt>{label}</dt><dd>
        {counted === tests && tests.count > 0 ? <>{tests.count === 1 ? "1 test" : `${tests.count} tests`}<span className={measureStyles.chips}>{tests.outcomes.map(({ outcome, label: words, count }) =>
          <Outcome key={words} tone={outcome ?? "absent"}>{count} · {words}</Outcome>)}</span></> : counted.text}
        {counted.note && <span className={measureStyles.under}>{counted.note}</span>}
      </dd></div>)}</dl>
  </>;
}
