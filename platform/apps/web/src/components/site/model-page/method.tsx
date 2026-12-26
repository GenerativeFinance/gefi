import type { ReactNode } from "react";
import { INTENDED, type ModelPageView } from "@/lib/site/model-page-view";
import styles from "./model-page.module.css";
import { PhoneFold } from "./phone-fold";
import { RecordedList } from "./recorded-list";

/** "How it works": three plain sentences first, then what the model was designed for unless the first screen says it, then the recorded rules word for word. */
export function Method({ page, summary, children }: {
  page: ModelPageView;
  /** Replaces the written summary, where a page has its own text for it. */
  summary?: ReactNode;
  children?: ReactNode;
}) {
  const { record } = page, { method } = record;
  const more = [["Rounding", record.rounding], ["Missing values", record.missingValues], ["Dates and periods", record.period], ["Units", record.units]] as const;
  return <>
    {method.state === "absent" ? <p>{method.sentence}</p> : <ol className={styles.list}><li>{method.give}</li><li>{method.does}</li><li>{method.get}</li></ol>}
    {page.summary && (!page.summaryFirst || summary) && <>
      <h3 id={page.summaryFirst ? undefined : "what"}>What it is designed to do</h3>
      {summary ?? <><p>{page.summary}</p><p className={styles.small}>{INTENDED}</p></>}
      {page.summaryNote && <p data-summary-note><b>{page.summaryNote}</b></p>}
    </>}
    {method.state !== "absent" && <>
      <h3>The rules on record</h3>
      <p className={styles.small}>Copied from the files of the model, word for word. They are exact and use technical words.</p>
      <PhoneFold label={`Show the rules (${method.rules.length})`}><RecordedList record={record} items={method.rules} /></PhoneFold>
    </>}
    <details className={styles.more}>
      <summary>Rounding, missing values, dates and units on record</summary>
      <div className={styles.moreBody}>{more.map(([title, part]) => <div key={title}>
        <h3>{title}</h3>
        {part.state === "absent" ? <p>{part.sentence}</p> : <RecordedList record={record} items={part.items} />}
      </div>)}</div>
    </details>
    {children}
  </>;
}
