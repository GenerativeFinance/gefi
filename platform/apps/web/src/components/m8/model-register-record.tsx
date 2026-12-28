import Link from "next/link";
import { LEGEND_PATH, type ChipTone, type EvidenceChip } from "@/lib/site/model-evidence";
import { NOT_CONNECTED, REGISTER_HREF, STUDY_SUMMARIES, UNRECORDED_FIELDS, runPaths, runRecords, studyPageFor, type RegisterRecord } from "@/lib/m8/model-register-record";
import reflow from "./g09-board.module.css";
import styles from "./model-tables.module.css";

const TONE: Record<ChipTone, string> = {
  passed: "ok", failed: "bad", inconclusive: "wa", blocked: "wa", not_run: "ol", absent: "ol", unavailable: "wa",
};

const TARGET = { display: "inline-flex", alignItems: "center", minHeight: 44 } as const;
const SUMMARY = { minHeight: 44, paddingBlock: 12 } as const;

/** A register label in the workspace theme. Always printed in words; the colour only repeats it. */
export function RegisterChip({ chip }: { chip: Pick<EvidenceChip, "label" | "tone"> }) {
  return <span className={`chip ${TONE[chip.tone]}`} data-register-label>{chip.label}</span>;
}

/** Why this page cannot start the model: the service it lacks, then the records that are missing. */
export function RegisterRunReason({ record }: { record: RegisterRecord }) {
  const { missing, routed } = runRecords(record);
  return <div className="col" data-run-reason>
    <p>{NOT_CONNECTED}</p>
    {routed && <p>{routed}</p>}
    {missing.length > 0 && <>
      <p>{missing.length === 1 ? "One record is" : `${missing.length} records are`} also missing:</p>
      <ol style={{ margin: 0, paddingLeft: 20 }}>{missing.map((reason) => <li key={reason}>{reason}</li>)}</ol>
    </>}
    {runPaths(record).map(({ versionId, page, guide }) => <p key={versionId} data-run-path={versionId}>
      {page ? <>A project that is allowed to use <code>{versionId}</code> starts and saves its runs in the <Link href={page.href} style={TARGET}>{page.name}</Link>. That page checks your access first.</>
        : <>No page starts a run of <code>{versionId}</code> yet.</>}
      {guide && <> <Link href={guide} style={TARGET}>Read the guide to {versionId}</Link></>}
    </p>)}
  </div>;
}

/** What the evidence register records for this definition, and what it does not. `showReason` is for pages with no run panel. */
export function ModelRegisterRecord({ record, showReason = false }: { record: RegisterRecord; showReason?: boolean }) {
  const { evidence, versions } = record;
  return <section className="card col" aria-labelledby="register-heading" data-register-slug={record.slug}>
    <h2 id="register-heading">Evidence register record</h2>
    <p className="sm">Read from the <a href={REGISTER_HREF}>model evidence register</a> at the last build. <Link href={LEGEND_PATH}>What these labels mean</Link></p>
    <dl className="kvs">
      <dt>Recorded evidence</dt>
      <dd><RegisterChip chip={evidence.headline} /><div className="sm" style={{ marginTop: 4 }}>{evidence.sentence.replace(`Recorded evidence: ${evidence.headline.label}. `, "")}</div></dd>
      {record.loaded && <>
        <dt>Accountable owner</dt>
        <dd>{record.owner ?? (record.ownedVersions.length ? record.ownedVersions.map(({ version, owner }) => <div key={version}>{owner}, for <code className="any">{version}</code> only</div>) : "Nobody is assigned")}
          {(record.owner !== null || record.ownedVersions.length > 0) && <div className="sm">Answers for the version. This is not a review or an approval.</div>}</dd>
        <dt>Routed API version</dt>
        <dd>{record.routedApiVersions.length ? <>{record.routedApiVersions.map((version) => <code key={version} className="any">{version}</code>)}<div className="sm">Recorded as routed. This is not permission to use it.</div></> : "None recorded"}</dd>
      </>}
    </dl>
    {record.loaded && <details className="sm"><summary style={SUMMARY}>Source records (for engineers)</summary>
      <p>Implementation issue: {record.issue ? <a href={record.issue.href} style={TARGET}>#{record.issue.number}</a> : "not recorded"}</p></details>}
    {evidence.pairs.length > 0 && <>
      <h3 className="b">Where the experiment and a study disagree</h3>
      <ul className="col" style={{ listStyle: "none", margin: 0, padding: 0 }}>{evidence.pairs.map((pair) => <li key={pair.studyId} className="col" data-register-disagreement>
        <div className="row"><span className="sm">Experiment {evidence.experimentId}</span><RegisterChip chip={pair.experiment} /></div>
        <div className="row"><span className="sm any">Study {pair.studyId}</span><RegisterChip chip={pair.study} /></div>
        <p className="sm">Neither outcome replaces the other.</p>
      </li>)}</ul>
    </>}
    {evidence.items.length > 0 && <>
      <h3 className="b">Experiment and studies</h3>
      <div className="tw" role="region" aria-label="Experiment and studies table" tabIndex={0}>
        <table className={`tbl ${styles.names} ${reflow.stack}`}>
          <caption>Each item keeps its own outcome</caption>
          <thead><tr><th scope="col">Record</th><th scope="col">Type</th><th scope="col">Outcome</th><th scope="col">Files</th></tr></thead>
          <tbody>{evidence.items.map((item) => {
            const study = studyPageFor(item);
            return <tr key={`${item.kind}:${item.id}`}>
              <th scope="row" className="mono">{item.id}</th><td data-label="Type">{item.kindLabel}</td>
              <td data-label="Outcome"><RegisterChip chip={item.chip} />
                <div className="sm" style={{ marginTop: 4 }}>{item.meaning}</div>
                {study && STUDY_SUMMARIES[study.studyId] && <div className="sm">{STUDY_SUMMARIES[study.studyId]}</div>}
                {/* The only fact of a reference study is a plain sentence; the others are file names and hashes. */}
                {item.kind === "reference_study" ? <div className="sm">{item.facts.join(" ")}</div>
                  : <details className="sm"><summary style={SUMMARY}>Technical details</summary>{item.facts.map((fact) => <div key={fact} className="any">{fact}</div>)}</details>}</td>
              <td data-label="Files"><div className="row" style={{ gap: "0 12px" }}>
                {study && <Link href={study.href} style={TARGET} aria-label={`Open study ${study.studyId} on this site`} data-study-page>Open study</Link>}
                <a href={item.record.href} style={TARGET} aria-label={`Raw record (JSON) of ${item.id}`}>Raw record (JSON)</a>
                {item.result && <a href={item.result.href} style={TARGET} aria-label={`Raw result (JSON) of ${item.id}`}>Raw result (JSON)</a>}
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </>}
    {record.loaded && <>
      <h3 className="b">Declared versions</h3>
      {versions.length ? <>
        <p className="sm">A declared version is a written description of a build. It is not a version you can start here. Its file holds any limits and permitted uses recorded for it.</p>
        <div className="tw" role="region" aria-label="Declared versions table" tabIndex={0}>
          <table className={`tbl ${styles.names} ${reflow.stack}`}>
            <caption>Declared versions and how each relates to the experiment</caption>
            <thead><tr><th scope="col">Version</th><th scope="col">Relation to the experiment</th><th scope="col">Declaration file</th><th scope="col">File hash (SHA-256)</th></tr></thead>
            <tbody>{versions.map((version) => <tr key={version.file}>
              <th scope="row" className="mono">{version.version}</th><td data-label="Relation to the experiment">{version.meaning}</td>
              <td data-label="Declaration file"><a href={version.href} style={TARGET} aria-label={`Read declaration ${version.file}`}>Read declaration</a><div className="sm mono">{version.file}</div></td>
              <td data-label="File hash (SHA-256)"><details><summary style={SUMMARY}><code>{version.sha256.slice(0, 12)}…</code> Show in full</summary><code className="any">{version.sha256}</code></details></td>
            </tr>)}</tbody>
          </table>
        </div>
      </> : <p>No version of this model is declared.</p>}
      <h3 className="b">What the register does not record</h3>
      <ul style={{ margin: 0, paddingLeft: 20 }}>{UNRECORDED_FIELDS.map((field) => <li key={field}>{field}</li>)}</ul>
    </>}
    {showReason && <>
      <h3 className="b">Why this page cannot run it</h3>
      <RegisterRunReason record={record} />
      {record.routedApiVersions.length > 0 && <Link className="btn wrap" style={{ minHeight: 44 }} href="/workspace/models">Check authorized model versions</Link>}
    </>}
  </section>;
}
