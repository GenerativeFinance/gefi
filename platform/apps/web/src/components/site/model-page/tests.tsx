import type { ModelPageView } from "@/lib/site/model-page-view";
import { NO_TEST } from "@/lib/site/model-measure";
import { withoutReferences } from "@/lib/site/model-page-parts";
import styles from "./model-page.module.css";
import { Outcome } from "./pieces";

type RecordedTests = ModelPageView["measured"]["tests"];
const ORDER = ["failed", "inconclusive"];
/** The passed tests without a sentence of their own that stand in the open table when there are more of them. */
const FIRST_PASSED = 2;

function TestTable({ tests, caption }: { tests: RecordedTests; caption: string }) {
  return <table className={`${styles.table} ${styles.stack}`}>
    <caption>{caption}</caption>
    <thead><tr><th scope="col">Test</th><th scope="col">Outcome</th><th scope="col">What it says</th></tr></thead>
    <tbody>{tests.map((test) => <tr key={test.id} data-test={test.id}>
      <th scope="row">{test.name}{test.date && <span className={styles.unit}>Plan registered on {test.date.slice(0, 10)}</span>}</th>
      <td><Outcome tone={test.outcome ?? "absent"}>{test.label}</Outcome></td>
      <td>
        <p>{test.note ?? "The recorded checks agreed."}</p>
        {test.stated && <p className={styles.small}>In the record: “{withoutReferences(test.stated.text)}”</p>}
      </td>
    </tr>)}</tbody>
  </table>;
}

/** "Tests and studies on record": every test with its outcome and what that says. Failed and inconclusive ones stand first. */
export function Tests({ page }: { page: ModelPageView }) {
  const { chartOnly, measured: { tests } } = page;
  const others = chartOnly.length > 0 && <div>
    <p>The charts also use {chartOnly.length === 1 ? "a record that is" : "records that are"} not counted here:</p>
    <ul className={styles.plain}>{chartOnly.map(({ name, outcome, label }) => <li key={`${name}-${label}`} data-chart-only><Outcome tone={outcome ?? "absent"}>{label}</Outcome> {name}</li>)}</ul>
  </div>;
  if (tests.length === 0) return <><p>{NO_TEST}</p>{others}</>;
  const place = (outcome: string | null) => { const at = ORDER.indexOf(outcome ?? ""); return at < 0 ? ORDER.length : at; };
  const plain = tests.filter(({ outcome, note }) => outcome === "passed" && note === null);
  const later = new Set(plain.length > FIRST_PASSED + 1 ? plain.slice(FIRST_PASSED) : []);
  return <>
    {tests.some(({ outcome }) => outcome === "passed") && <p className={styles.small}>{page.passed}</p>}
    <TestTable tests={tests.filter((test) => !later.has(test)).sort((a, b) => place(a.outcome) - place(b.outcome))}
      caption={`${tests.length === 1 ? "One test" : `${tests.length} tests`}. A test that failed or gave no clear answer stands first.`} />
    {later.size > 0 && <details className={styles.more}>
      <summary>Show {later.size} more tests that passed</summary>
      <TestTable tests={[...later]} caption="In each of these tests the recorded checks agreed." />
    </details>}
    {others}
  </>;
}
