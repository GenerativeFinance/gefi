import { fieldUnit } from "@/lib/site/model-page-view";
import { plainText, typeWords, type FieldSide, type ModelRecord } from "@/lib/site/model-record";
import styles from "./model-page.module.css";
import { RecordedList } from "./recorded-list";

/** The main fields of one side with the way each is counted, then the recorded words of their units and the names at the top level of the record. */
export function Fields({ side, title }: { side: FieldSide; title: string }) {
  if (side.state === "absent") return <p>{side.sentence}</p>;
  /** The recorded words of each unit, once, with the fields that have it. */
  const units = new Map<string, string[]>();
  for (const { label, unit } of side.main) if (unit) units.set(plainText(unit), [...units.get(plainText(unit)) ?? [], label]);
  return <>
    {side.sentence && <p>{side.sentence}</p>}
    <table className={`${styles.table} ${styles.stack}`}>
      <caption>{title}, the most important first</caption>
      <thead><tr><th scope="col">Name</th><th scope="col">How it is counted</th></tr></thead>
      <tbody>{side.main.map((field) => <tr key={field.path}><th scope="row">{field.label}</th><td>{fieldUnit(field, side)}</td></tr>)}</tbody>
    </table>
    <details className={styles.more}>
      <summary>Names at the top level of the record ({side.all.length + side.housekeeping.length}){units.size > 0 && ", and the units in its own words"}</summary>
      <div className={styles.moreBody}>
        {units.size > 0 && <dl className={styles.facts}>{[...units].map(([text, labels]) =>
          <div key={text} className={styles.pair}><dt>{labels.join(", ")}</dt><dd>“{text}”</dd></div>)}</dl>}
        <ul className={styles.list}>{side.all.map(({ name, types, optional }) => <li key={name}><code className={styles.code}>{name}</code>: {typeWords(types)}{optional && ", can be left out"}</li>)}</ul>
        {side.housekeeping.length > 0 && <p className={styles.small}>{side.housekeeping.length === 1 ? "One more name identifies" : "These names identify"} a calculation or {side.housekeeping.length === 1 ? "repeats" : "repeat"} its state: <span className={styles.code}>{side.housekeeping.join(", ")}</span>.</p>}
      </div>
    </details>
  </>;
}

/** What the calculation checks before it gives a result, or refuses. */
export function Checks({ record }: { record: ModelRecord }) {
  const { checks } = record;
  return <>
    <h3>Checks on the inputs</h3>
    {checks.state === "absent" ? <p>{checks.sentence}</p> : <details className={styles.more}>
      <summary>Show the checks, word for word ({checks.items.length})</summary>
      <div className={styles.moreBody}>
        <p className={styles.small}>Copied from the files of the model. They are exact and use technical words.</p>
        <RecordedList record={record} items={checks.items} />
      </div>
    </details>}
  </>;
}
