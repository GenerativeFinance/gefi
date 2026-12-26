import type { ModelPageView } from "@/lib/site/model-page-view";
import { NO_TEST, PASSED_MEANS } from "@/lib/site/model-measure";
import styles from "./model-page.module.css";
import { Outcome } from "./pieces";

const ORDER = ["failed", "inconclusive"];

/** "Tests and studies on record": every test with its outcome and what that says. Failed and inconclusive ones stand first. */
export function Tests({ tests }: { tests: ModelPageView["measured"]["tests"] }) {
  if (tests.length === 0) return <p>{NO_TEST}</p>;
  const place = (outcome: string | null) => { const at = ORDER.indexOf(outcome ?? ""); return at < 0 ? ORDER.length : at; };
  return <>
    {tests.some(({ outcome }) => outcome === "passed") && <p className={styles.small}>{PASSED_MEANS}</p>}
    <table className={`${styles.table} ${styles.stack}`}>
      <caption>{tests.length === 1 ? "One test" : `${tests.length} tests`}. A test that failed or gave no clear answer stands first.</caption>
      <thead><tr><th scope="col">Test</th><th scope="col">Outcome</th><th scope="col">What it says</th></tr></thead>
      <tbody>{[...tests].sort((a, b) => place(a.outcome) - place(b.outcome)).map((test) => <tr key={test.id} data-test={test.id}>
        <th scope="row">{test.name}{test.date && <span className={styles.unit}>Plan registered on {test.date.slice(0, 10)}</span>}</th>
        <td><Outcome tone={test.outcome ?? "absent"}>{test.label}</Outcome></td>
        <td>
          <p>{test.note ?? "The recorded checks agreed."}</p>
          {test.stated && <p className={styles.small}>In the record: “{test.stated.text}”</p>}
        </td>
      </tr>)}</tbody>
    </table>
  </>;
}
