import { ORIGIN_NOT_STATED } from "@/lib/site/model-measure";
import { EXAMPLE_ANCHOR, asSentence, withoutReferences } from "@/lib/site/model-page-parts";
import { fieldUnit } from "@/lib/site/model-page-view";
import { MADE_UP_EXAMPLE, plainText, rowText, sourceOf, type ExampleRow, type FieldSide, type ModelRecord } from "@/lib/site/model-record";
import styles from "./model-page.module.css";
import { PhoneFold } from "./phone-fold";
import { LongValues, Outcome, RecordedValue, SourceLink } from "./pieces";

function Rows({ title, rows, side }: { title: string; rows: readonly ExampleRow[]; side: FieldSide }) {
  return <table className={`${styles.table} ${styles.stack}`}>
    <caption>{title}</caption>
    <thead><tr><th scope="col">Name</th><th scope="col">Value</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>
      <th scope="row">{row.label}</th>
      <td>
        <span className={styles.value}><RecordedValue text={rowText(row)} /></span>
        {row.form !== "rows" && side.state !== "absent" && <span className={styles.unit}>{fieldUnit(row, side)}</span>}
      </td>
    </tr>)}</tbody>
  </table>;
}

/** One recorded calculation with its numbers, from what goes in to what comes out. */
export function WorkedExample({ record }: { record: ModelRecord }) {
  const { example } = record;
  return <>
    <h3 id={EXAMPLE_ANCHOR} tabIndex={-1}>Worked example</h3>
    {example.state === "absent" ? <p>{example.sentence}</p> : <>
      <div className={styles.moreBody}>
        <p>{example.origin.state === "absent" ? example.origin.sentence : example.origin.madeUp ? <Outcome tone="not_run">{MADE_UP_EXAMPLE}</Outcome> : asSentence(ORIGIN_NOT_STATED)}</p>
        {example.version.state === "absent" ? <p>{example.version.sentence}</p> : example.version.note && <p>{example.version.note}</p>}
      </div>
      <PhoneFold label={`Show the example (${example.inputs.length + example.outputs.length} values)`} opener={EXAMPLE_ANCHOR}>
      <LongValues texts={[...example.inputs, ...example.outputs].map(rowText)}>
        <div className={styles.moreBody}>
          <Rows title="What went in" rows={example.inputs} side={record.inputs} />
          <Rows title="What came out" rows={example.outputs} side={record.outputs} />
        </div>
      </LongValues>
      {example.working.length > 0 && <details className={styles.more}>
        <summary>The recorded steps in between ({example.working.length})</summary>
        <ol className={styles.list}>{example.working.map((step, index) => <li key={index}>{plainText(step)}</li>)}</ol>
      </details>}
      {example.origin.state === "recorded" && <details className={styles.more}>
        <summary>These numbers in the words of the record</summary>
        <p>“{withoutReferences(plainText(example.origin))}”</p>
      </details>}
      <p><SourceLink className={styles.alone} href={sourceOf(record, example).href}>Read the file of this example</SourceLink></p>
      </PhoneFold>
    </>}
  </>;
}
