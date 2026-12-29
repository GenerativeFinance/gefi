"use client";

import { useEffect, useRef, useState } from "react";
import { cashCall } from "@/lib/m8/authorized-cash";
import { AUDIENCE, type Report } from "@/lib/m8/institutional-reports";
import { checkFiles, filesResponse, NOT_RELEASED, savedName, setDigest, toSaved, type CheckedFiles } from "@/lib/m8/report-files";

type Text = { path: string; text: string };

export function SaveLinks({ files, prefix = "" }: { files: readonly Text[]; prefix?: string }) {
  return <p className="row wrap">{files.map(file => <a key={file.path} className="btn s" download={`${prefix}${file.path}`} href={`data:application/octet-stream;charset=utf-8,${encodeURIComponent(file.text)}`}>Save {file.path}</a>)}</p>;
}

export function Fingerprint({ digest, children }: { digest: string; children?: string }) {
  return <p className="xs" style={{ overflowWrap: "anywhere" }}>{children ?? "Note this SHA-256 apart from the files:"} <code>{digest}</code></p>;
}

/** What a named reader saves. They compare the SHA-256 with the one that the project sees for this copy. */
export function OpenedFiles({ files }: { files: readonly Text[] }) {
  const [digest, setDigestShown] = useState<string | null>(null);
  useEffect(() => { let current = true; void setDigest(toSaved(files)).then(found => { if (current) setDigestShown(found); }); return () => { current = false; }; }, [files]);
  return <><SaveLinks files={files} />{digest && <Fingerprint digest={digest}>Note this SHA-256 apart from the files. The people who prepared your copy see the same one:</Fingerprint>}</>;
}

/** The exact files that the reviewers decide on. They are checked here before they are offered. */
export function ReportFiles({ report, onRefused }: { report: Report; onRefused: (code: string, status: number) => void }) {
  const [files, setFiles] = useState<Text[] | null>(null), [problems, setProblems] = useState<string[]>([]), [busy, setBusy] = useState(false), left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  async function get() {
    setBusy(true); setFiles(null); setProblems([]);
    const result = await cashCall(`/v1/projects/${encodeURIComponent(report.projectId)}/reports/${report.reportId}/files`, filesResponse);
    if (left.current) return;
    setBusy(false);
    if (!result.ok) return onRefused(result.error, result.status);
    const checked = await checkFiles(toSaved(result.data.files), report.manifestDigest);
    if (left.current) return;
    if (checked.ok) setFiles(result.data.files); else setProblems(checked.problems);
  }
  return <section className="card col" aria-labelledby="report-files"><h2 className="b" id="report-files">Files</h2>
    <p className="sm">The page, the table and the figures of version {report.revision}, for people with access to this project.{report.status !== "released" && " This version is not released, so do not pass them on."}</p>
    <Fingerprint digest={report.manifestDigest} />
    <button type="button" className="btn wrap" disabled={busy} onClick={() => void get()}>Get the files</button>
    <div role="status" aria-label="Files of this report" className="sm">{files && <><p>{files.length} files, unchanged since the report was prepared. Checked in this browser.</p><SaveLinks files={files} prefix={report.status === "released" ? "" : NOT_RELEASED} /></>}{problems.map(text => <p key={text}>{text}</p>)}</div>
  </section>;
}

export function CheckReportFiles() {
  const [result, setResult] = useState<CheckedFiles | null>(null);
  return <section className="card col" aria-labelledby="check-files"><h2 className="b" id="check-files">Check saved report files</h2>
    <p className="sm">The files stay on your computer. The check needs no access and does not ask the service. It cannot tell whether the report was corrected or withdrawn later: the report&apos;s own page says that.</p>
    <form className="col" onChange={() => setResult(null)} onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget);
      void Promise.all((form.getAll("files") as File[]).map(async file => ({ path: savedName(file.name), bytes: new Uint8Array(await file.arrayBuffer()) }))).then(files => checkFiles(files, String(form.get("digest")))).then(setResult); }}>
      <label className="col sm">All files of the report<input className="btn" type="file" name="files" multiple required /></label>
      <label className="col sm">The SHA-256 noted when they were saved<input className="btn" name="digest" required pattern="\s*[0-9a-fA-F]{64}\s*" /></label><button className="btn wrap">Check them</button></form>
    <div role="status" aria-label="Result of the file check" className="sm">{result && (result.ok ? <p>Unchanged and complete. {AUDIENCE[result.audience] ?? result.audience}, {result.from} to {result.to}{result.copy && ", a named reader's copy"}. {result.reviewed ? "The calculation behind it was reviewed." : "It is a draft."}</p> : result.problems.map(text => <p key={text}>{text}</p>))}</div></section>;
}
