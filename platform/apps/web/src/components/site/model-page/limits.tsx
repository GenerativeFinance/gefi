import { LIMITS_NOTE, RESULT_LIMITS_NOTE, type ModelRecord } from "@/lib/site/model-record";
import styles from "./model-page.module.css";
import { RecordedList } from "./recorded-list";

/** "Limits": word for word from the files of the model. */
export function Limits({ record }: { record: ModelRecord }) {
  const { limits, resultLimits } = record;
  return <>
    {limits.state === "absent" ? <p>{limits.sentence}</p> : <><p className={styles.small}>{LIMITS_NOTE}</p><RecordedList record={record} items={limits.items} /></>}
    {resultLimits.length > 0 && <><p className={styles.small}>{RESULT_LIMITS_NOTE}</p><RecordedList record={record} items={resultLimits} /></>}
  </>;
}
