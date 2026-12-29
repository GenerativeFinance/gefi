import Link from "next/link";
import type { ModelRunState } from "@/lib/site/model-run-state";
import { workspaceVersionHref } from "@/lib/m8/workspace-project-link";
import styles from "./model-page.module.css";
import { PhoneFold } from "./phone-fold";
import { SourceLink } from "./pieces";

/** "Where it runs": nothing is deployed, what exists as code, and what must be decided first. Information only. */
export function Deployment({ run }: { run: ModelRunState }) {
  const { environments, demo, runner, api, first, calculator } = run;
  const written = new Set(environments.flatMap(({ asOf }) => asOf?.text ?? []));
  return <>
    <p className={styles.strong}>{run.sentence}</p>
    <p>This part is information only. Nothing on this page starts, orders or prices a deployment.</p>
    {calculator && <p>{calculator.text}</p>}
    <PhoneFold label="Show the places, the code and the open decisions">
    <table className={`${styles.table} ${styles.stack}`}>
      <caption>Places where a model could run{written.size === 1 && `, as written down on ${[...written][0]}`}</caption>
      <thead><tr><th scope="col">Place</th><th scope="col">Today</th><th scope="col">What that means</th></tr></thead>
      <tbody>{environments.map(({ id, name, state, text }) => <tr key={id}><th scope="row">{name}</th><td>{state}</td><td>{text}</td></tr>)}</tbody>
    </table>
    <h3>What exists as code</h3>
    <p>A demo for one computer, a closed container for one calculation, and an API, which is a service that other software can call. No visitor of this site can use any of them. {api.text}</p>
    {api.versions.map(({ id, version }) => <p key={id}>
      An organization that runs its own copy of the API can run this version in a project. The project first checks access, the evidence and the activation.{" "}
      <Link href={workspaceVersionHref(id)}>Open {version} in a project</Link>
    </p>)}
    <details className={styles.more}>
      <summary>Show what the demo and the closed container do</summary>
      <div className={styles.moreBody}><p><b>The demo.</b> {demo.text}</p><p><b>The closed container.</b> {runner.text} {runner.missing.text} {runner.own.text}</p></div>
    </details>
    <h3>What must be decided first</h3>
    <ul className={styles.list}>{first.map(({ id, title, text, href }) => <li key={id}><b>{title}.</b> {text} <SourceLink href={href}>Read “{title}”</SourceLink></li>)}</ul>
    </PhoneFold>
  </>;
}
