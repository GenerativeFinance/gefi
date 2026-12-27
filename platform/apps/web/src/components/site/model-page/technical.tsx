import type { ModelPageView } from "@/lib/site/model-page-view";
import { measureSourceHref } from "@/lib/site/model-measure";
import { declarationHref, decisionNote, newerVersion, sourceOf, versionsNotDescribed } from "@/lib/site/model-record";
import styles from "./model-page.module.css";
import { SourceLink } from "./pieces";

/** The version that this page describes, the names of its tests in the files, and every file behind the page with its sha256. */
export function DescribedVersion({ page }: { page: ModelPageView }) {
  const { record, register, measured, views } = page, { version, decision } = record;
  const newer = versionsNotDescribed(record, register.versions), newest = newerVersion(record, register.versions);
  const files = new Map([...record.sources, ...measured.sources, ...views.flatMap(({ sources }) => sources)].map(({ path, sha256 }) => [path, sha256]));
  return <div className={styles.part}>
    <h3>Version described on this page</h3>
    {version.state === "absent" ? <p>{version.sentence}</p> : <>
      <p>{version.reason}</p>
      {newest && <p>This page describes an older version. The newest version with the same name is <span className={styles.code}>{newest}</span>.</p>}
      <dl className={styles.facts}>
        <dt>Version</dt><dd className={styles.code}>{version.version}</dd>
        <dt>Its file</dt><dd><SourceLink className={styles.alone} href={sourceOf(record, version).href}>Read {version.file}</SourceLink></dd>
        <dt>Calculation</dt><dd className={styles.code}>{version.calculation.entry}</dd>
        <dt>Code file</dt><dd className={styles.code}>{version.calculation.path}</dd>
      </dl>
      {version.others.length > 0 && <>
        <p>Other declared versions of this model have files of their own:</p>
        <ul className={styles.plain}>{version.others.map(({ file, example }) => <li key={file}>
          <SourceLink className={styles.alone} href={declarationHref(file)}>Read {file}</SourceLink>
          {example && <><br /><SourceLink className={styles.alone} href={declarationHref(example)}>Read {example}</SourceLink></>}
        </li>)}</ul>
      </>}
    </>}
    {newer.length > 0 && <>
      <p>Declared after this page was written:</p>
      <ul className={styles.plain}>{newer.map(({ version: name, file, href }) => <li key={file}><SourceLink className={styles.alone} href={href}>Read {name}</SourceLink></li>)}</ul>
    </>}
    {decision && <><h3>Decision on record</h3><p>{decisionNote(record)}</p><blockquote className={styles.quote}>{decision.text}</blockquote></>}
    {measured.tests.length > 0 && <details className={styles.more}>
      <summary>Names of the tests in the files ({measured.tests.length})</summary>
      <dl className={styles.facts}>{measured.tests.map(({ id, name }) => <div key={id} className={styles.pair}><dt>{name}</dt><dd className={styles.code}>{id}</dd></div>)}</dl>
    </details>}
    <details className={styles.more}>
      <summary>Files behind this page, with their SHA-256 ({files.size})</summary>
      <div className={styles.moreBody}>
        <p>Where a recorded text names a file, an issue or a commit, the parts above say [file], [issue] or commit [id]. The files have the full words.</p>
        <ul className={styles.plain}>{[...files].map(([path, sha256]) => <li key={path} className={styles.code}><a href={measureSourceHref({ path })}>{path}</a><br />{sha256}</li>)}</ul>
      </div>
    </details>
  </div>;
}
