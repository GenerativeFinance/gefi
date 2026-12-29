import { withoutReferences } from "@/lib/site/model-page-parts";
import { entryName, plainText, type ModelRecord, type RecordedText } from "@/lib/site/model-record";
import styles from "./model-page.module.css";

/** Recorded texts, word for word, each behind the name under which its file holds it. */
export function RecordedList({ record, items }: { record: ModelRecord; items: readonly RecordedText[] }) {
  return <ul className={styles.list}>{items.map((item, index) => {
    const name = entryName(record, item);
    return <li key={index}>{name && <b>{name[0].toUpperCase() + name.slice(1)}: </b>}{withoutReferences(plainText(item))}</li>;
  })}</ul>;
}
