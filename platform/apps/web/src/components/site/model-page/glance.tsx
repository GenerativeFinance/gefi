import { asSentence, partAnchor, partTitle, type ModelPartId } from "@/lib/site/model-page-parts";
import type { ModelPageView } from "@/lib/site/model-page-view";
import { measureGlance } from "@/lib/site/model-measure";
import styles from "./model-page.module.css";
import { PageLink } from "./pieces";

/** "At a glance": what is on record today in five rows, each with a link to the part that explains it. */
export function Glance({ page }: { page: ModelPageView }) {
  const { outputs, measured } = page;
  const rows: readonly (readonly [string, string, ModelPartId])[] = [
    ["What it outputs", outputs.fields.length > 0 ? outputs.fields.map(({ label }) => asSentence(label)).join(" ") : outputs.note!, "outputs"],
    ["Data accuracy", measureGlance(measured.accuracy), "measured"],
    ["Portfolio possibilities", measureGlance(measured.portfolio), "measured"],
    ["Speed", measureGlance(measured.speed), "measured"],
    ["Contributors and ratings", measured.people.sentences.join(" "), "people"],
  ];
  return <>
    <p className={styles.small}>Each part is shown only as far as it was measured. “Not measured” is a fact about this model, not a gap in the page.</p>
    <table className={`${styles.table} ${styles.stack}`}>
      <caption>What is on record today</caption>
      <thead><tr><th scope="col">Part</th><th scope="col">Today</th><th scope="col">Explained in</th></tr></thead>
      <tbody>{rows.map(([label, today, part]) => <tr key={label}>
        <th scope="row">{label}</th><td>{today}</td>
        <td><PageLink className={styles.alone} href={`#${partAnchor(part)}`}>{partTitle(part)}</PageLink></td>
      </tr>)}</tbody>
    </table>
  </>;
}
