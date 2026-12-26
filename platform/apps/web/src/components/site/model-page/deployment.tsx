import type { ModelRunState } from "@/lib/site/model-run-state";
import styles from "./model-page.module.css";
import { SourceLink } from "./pieces";

/** "Where it runs": nothing is deployed, what exists as code, and what must be decided first. Information only. */
export function Deployment({ run }: { run: ModelRunState }) {
  const { environments, demo, runner, api, first, calculator } = run;
  return <>
    <p className={styles.strong}>{run.sentence}</p>
    {calculator && <p>{calculator.text}</p>}
    <table className={`${styles.table} ${styles.stack}`}>
      <caption>Places where models of this platform could run</caption>
      <thead><tr><th scope="col">Place</th><th scope="col">State</th><th scope="col">What it is</th></tr></thead>
      <tbody>{environments.map(({ id, name, state, text, asOf }) => <tr key={id}>
        <th scope="row">{name}</th><td>{state}{asOf && <span className={styles.unit}>Written on {asOf.text}</span>}</td><td>{text}</td>
      </tr>)}</tbody>
    </table>
    <h3>What exists as code</h3>
    <ul className={styles.list}><li>{demo.text}</li><li>{runner.text} {runner.missing.text} {runner.own.text}</li><li>{api.text}</li></ul>
    <h3>What must be decided first</h3>
    <ul className={styles.list}>{first.map(({ id, title, text, href }) => <li key={id}><b>{title}.</b> {text} <SourceLink href={href}>Read “{title}”</SourceLink></li>)}</ul>
  </>;
}
