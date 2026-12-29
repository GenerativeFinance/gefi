"use client";

import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { cashCall } from "@/lib/m8/authorized-cash";
import { explain, filesResponse, impactResponse } from "@/lib/m8/institutional-reports";

/** One read on request, and never an answer that belongs to a report opened before (the parent sets a key). */
function useRead<T>(path: string, shape: z.ZodType<T>) {
  const [answer, setAnswer] = useState<{ data?: T; error?: string } | null>(null), [busy, setBusy] = useState(false), left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  return { answer, busy, read: async () => {
    setBusy(true); setAnswer(null);
    const result = await cashCall(path, shape);
    if (left.current) return;
    setAnswer(result.ok ? { data: result.data } : { error: result.error }); setBusy(false);
  } };
}

/** The files of this version, for the people who prepare or review it. A named reader gets only their own approved copy. */
export function ReportFiles({ base, reportId, revision, released }: { base: string; reportId: string; revision: number; released: boolean }) {
  const { answer, busy, read } = useRead(`${base}/${reportId}/files`, filesResponse), files = answer?.data;
  return <section className="card col" aria-labelledby="report-files">
    <h2 className="b" id="report-files">Files of version {revision}</h2>
    <p className="sm">{released ? "These are the released files." : "This version is not released. Its files are for its reviewers, not for a reader."}</p>
    <p><button type="button" className="btn s" aria-disabled={busy} onClick={() => { if (!busy) void read(); }}>Read the files</button></p>
    <div role="status" className="sm">{busy ? "Loading…" : files && `${files.files.length} files read.`}</div>
    <div role="alert" className="sm">{answer?.error && explain(answer.error)}</div>
    {files && <><p className="row wrap">{files.files.map(file => <a key={file.path} className="btn s" download={released ? file.path : `not-released-${file.path}`} href={`data:application/octet-stream;charset=utf-8,${encodeURIComponent(file.text)}`}>Save {file.path}</a>)}</p>
      <p className="xs mu any">SHA-256 of the list of files: <code>{files.manifestDigest}</code></p></>}
  </section>;
}

/** What uses this run now, read before someone records an error in it or clears one. */
export function RunUses({ projectId, runId }: { projectId: string; runId: string }) {
  const { answer, busy, read } = useRead(`/v1/projects/${encodeURIComponent(projectId)}/run-impacts/${encodeURIComponent(runId)}`, impactResponse), uses = answer?.data;
  return <div className="col">
    <p><button type="button" className="btn s" aria-disabled={busy} onClick={() => { if (!busy) void read(); }}>See what uses this run</button></p>
    <div role="status" className="sm">{busy ? "Loading…" : uses && `${uses.reports.length} ${uses.reports.length === 1 ? "report uses" : "reports use"} this run, and ${uses.fundingApplicationIds.length} funding ${uses.fundingApplicationIds.length === 1 ? "application" : "applications"}.`}</div>
    <div role="alert" className="sm">{answer?.error && explain(answer.error)}</div>
    {uses && uses.reports.length + uses.fundingApplicationIds.length > 0 && <ul className="sm" aria-label="What uses this run">
      {uses.reports.map(row => <li key={row.reportId} className="any">Report <a href={`/reports/institutional?${new URLSearchParams({ project: projectId, report: row.reportId })}`}>{row.reportId}</a> · {row.status === "released" ? "Released" : "Not released"}</li>)}
      {uses.fundingApplicationIds.map(id => <li key={id} className="any">Funding application <a href={`/funding/applications?${new URLSearchParams({ project: projectId, application: id })}`}>{id}</a></li>)}</ul>}
  </div>;
}
