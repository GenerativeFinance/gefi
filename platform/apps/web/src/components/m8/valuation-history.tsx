"use client";

import type { Scope } from "@gefi/schemas/domain/common";
import type { OutputReceipt } from "@gefi/schemas/domain/manifests";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Failure, Outcome } from "@/lib/m8/project-model-registry";
import { runwayHref, runwayWarningText } from "@/lib/m8/runway-compare";
import { runwayVersionId } from "@/lib/m8/runway-run";
import { parseValuationSelection, readReceiptWarnings, readRetainedValuation, readValuationArtifact, readValuationHistory, readWorkspaceModels,
  type RetainedValuation, type StoredWarnings, type ValuationHistoryRow, type ValuationSelection } from "@/lib/m8/valuation-history";

const linkStyle = "break-all text-cyan-300 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const actionStyle = `${linkStyle} inline-flex min-h-11 items-center text-left`;
const focusStyle = "focus:outline focus:outline-2 focus:outline-cyan-300";
const failureText: Record<Failure, string> = {
  signed_out: "Sign in again to read saved valuations.",
  denied: "This session does not have permission to read this valuation resource.",
  not_found: "This model, scenario or run is unavailable in the selected history. Check the link and your project access.",
  invalid_identity: "The valuation link has an invalid model, scenario or run identifier.",
  unavailable: "The valuation service could not complete this read. Try again.",
  malformed: "The returned valuation records could not be matched. Check this history again.",
};

type Href = (values: ValuationSelection) => string;

function HistoryProblem({ kind, retry }: { kind: Failure; retry?: () => void }) {
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => { alert.current?.focus(); }, [kind]);
  return <div ref={alert} tabIndex={-1} role="alert" className={`space-y-2 ${focusStyle}`}>
    <p>{failureText[kind]}</p>
    {retry && <button type="button" className={linkStyle} onClick={retry}>Retry valuation history</button>}
  </div>;
}

/** storedRuns counts runs stored from this page; a new count re-reads the open list without closing anything. */
export function ValuationHistory({ projectId, tenantId, versionId, definitionId, storedRuns = 0, onOpenRunway }: {
  projectId: string; tenantId: string; versionId: string; definitionId: string; storedRuns?: number; onOpenRunway?: () => void;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const selected = parseValuationSelection(params);
  const [models, setModels] = useState<Awaited<ReturnType<typeof readWorkspaceModels>>>();
  const [refresh, setRefresh] = useState(0);
  // An open runway receipt and its comparison stay open while the person looks through the history.
  const kept = Object.fromEntries(["runwayReceipt", "compareReceipt"].flatMap(name => {
    const value = params.get(name);
    return value ? [[name, value]] : [];
  }));
  const href: Href = values => `${pathname}?${new URLSearchParams({ project: projectId, version: versionId, ...(params.get("history") === "1" && { history: "1" }),
    ...Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)), ...kept,
  })}`;

  useEffect(() => {
    const controller = new AbortController();
    readWorkspaceModels({ projectId, tenantId }, controller.signal).then(result => {
      if (!controller.signal.aborted) setModels(result);
    }).catch(() => {});
    return () => controller.abort();
  }, [projectId, tenantId, refresh]);

  const knownModel = models?.kind === "ok" && models.data.some(model => model.id === selected?.model);
  return <section aria-labelledby="valuation-history-heading" className="space-y-3 border-t border-slate-700 pt-4">
    <h3 id="valuation-history-heading" className="text-lg font-semibold">Saved valuations</h3>
    {!selected && <HistoryProblem kind="invalid_identity" />}
    {selected && !models && <p role="status">Checking which workspace models you can read…</p>}
    {selected && models && models.kind !== "ok" && <HistoryProblem kind={models.kind} retry={() => {
      setModels(undefined);
      setRefresh(value => value + 1);
    }} />}
    {selected && models?.kind === "ok" && <>
      {models.data.length === 0 ? <p>No workspace models are available in this project.</p> : <>
        <label htmlFor="valuation-workspace-model" className="block text-sm font-semibold">Workspace model</label>
        <select id="valuation-workspace-model" value={knownModel ? selected.model : ""}
          className="w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100 sm:max-w-md"
          onChange={event => router.push(href({ model: event.currentTarget.value || undefined }), { scroll: false })}>
          <option value="">Select a workspace model</option>
          {models.data.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
        </select>
      </>}
      {selected.model && !knownModel && <HistoryProblem kind="not_found" />}
      {knownModel && selected.model && <HistoryPage key={JSON.stringify(selected)} scope={{ projectId, tenantId }}
        versionId={versionId} definitionId={definitionId} selected={{ ...selected, model: selected.model }} href={href}
        storedRuns={storedRuns} onOpenRunway={onOpenRunway} />}
    </>}
  </section>;
}

function HistoryPage({ scope, versionId, definitionId, selected, href, storedRuns, onOpenRunway }: {
  scope: Scope; versionId: string; definitionId: string; selected: ValuationSelection & { model: string }; href: Href;
  storedRuns: number; onOpenRunway?: () => void;
}) {
  const { projectId, tenantId } = scope;
  const { model, scenario, run, after } = selected;
  const [page, setPage] = useState<Awaited<ReturnType<typeof readValuationHistory>>>();
  const [opened, setOpened] = useState<Outcome<RetainedValuation>>();
  const [refresh, setRefresh] = useState(0);
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      const scope = { projectId, tenantId };
      const result = await readValuationHistory(scope, versionId, { model, scenario, run, after }, signal);
      if (signal.aborted) return;
      // A new run re-reads this list in place. If only that read fails, the earlier list stays and says so.
      setPage(shown => result.kind === "unavailable" && shown?.kind === "ok" ? shown : result);
      setOutdated(result.kind === "unavailable");
      if (result.kind !== "ok") return;
      const row = result.data.runs.find(item => item.runId === run);
      if (!row) return;
      const detail = await readRetainedValuation(scope, versionId, definitionId, row, signal);
      if (!signal.aborted) setOpened(detail);
    }
    load().catch(() => {});
    return () => controller.abort();
  }, [projectId, tenantId, versionId, definitionId, model, scenario, run, after, refresh, storedRuns]);

  const retry = () => { setPage(undefined); setOpened(undefined); setRefresh(value => value + 1); };
  if (!page) return <p role="status">Loading saved valuations…</p>;
  if (page.kind !== "ok") return <>
    <HistoryProblem kind={page.kind} retry={retry} />
    <Link className={linkStyle} href={href({ model })} scroll={false}>Back to model history</Link>
  </>;

  const row = page.data.runs.find(row => row.runId === run);
  return <div className="space-y-3">
    {scenario && <p className="break-words text-sm">Scenario <code className="break-all">{scenario}</code> · {" "}
      <Link className={linkStyle} href={href({ model })} scroll={false}>Show all model runs</Link></p>}
    {page.data.runs.length === 0 ? <p>No saved valuations for this selection.</p> :
      <ul className="space-y-2" aria-label="Saved valuation runs">
        {page.data.runs.map(item => <li key={item.runId} className="rounded-md border border-slate-700 p-3 text-sm">
          <Link className={linkStyle} href={href({ model, scenario, after, run: item.runId })} scroll={false}
            aria-current={item.runId === run ? "true" : undefined}>Open run <code>{item.runId}</code></Link>
          <p><time dateTime={item.createdAt}>{item.createdAt}</time> · {item.status ?? "Outcome unavailable"}
            {item.revision.status === "stale" && " · Earlier workspace revision"}</p>
        </li>)}
      </ul>}
    {outdated && <div className="space-y-1 text-sm"><p role="status">This list could not be updated. A newer run may be missing.</p>
      <button type="button" className={linkStyle} onClick={retry}>Read saved valuations again</button></div>}
    <div className="flex flex-wrap gap-3 text-sm">
      {after && <Link className={linkStyle} href={href({ model, scenario })} scroll={false}>First page</Link>}
      {page.data.next && <Link className={linkStyle} href={href({ model, scenario, after: page.data.next })} scroll={false}>Older runs</Link>}
    </div>
    {row && (opened?.kind === "ok" ? <OpenedRun row={row} detail={opened.data} href={href} model={model} onOpenRunway={onOpenRunway} />
      : opened ? <HistoryProblem kind={opened.kind} retry={retry} /> : <p role="status">Reopening the retained run and attempt…</p>)}
  </div>;
}

function OpenedRun({ row, detail, href, model, onOpenRunway }: {
  row: ValuationHistoryRow; detail: RetainedValuation; href: Href; model: string; onOpenRunway?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const { used, current, status } = row.revision;
  return <section aria-labelledby="valuation-run-heading" className="space-y-3 rounded-md border border-slate-600 p-3 sm:p-4">
    <h4 ref={heading} tabIndex={-1} id="valuation-run-heading" className={`text-base font-semibold ${focusStyle}`}>Retained valuation run</h4>
    <dl className="space-y-1 break-all text-sm">
      <dt>Run ID</dt><dd><code>{detail.run.runId}</code></dd>
      <dt>Scenario used</dt><dd>{row.scenarioId ? <>
        <code>{row.scenarioId}</code> · <Link className={linkStyle} href={href({ model, scenario: row.scenarioId })} scroll={false}>View scenario history</Link>
      </> : "Direct inputs"}</dd>
      <dt>Revision used by this run</dt><dd>Workspace revision {used.modelVersion} · snapshot <code>{used.snapshotDigest}</code></dd>
      {status !== "current" && <>
        <dt>Current workspace revision</dt><dd>{status === "stale" ? <>Workspace revision {current.modelVersion} · snapshot {" "}
          <code>{current.snapshotDigest}</code></> : "Snapshot unavailable"}</dd>
      </>}
      <dt>Manifest</dt><dd><code>{detail.run.manifestId}</code></dd>
      <dt>Producer source revision</dt><dd><code>{detail.run.sourceRevision}</code></dd>
      <dt>Attempt</dt><dd><code>{detail.record.attempt.id}</code></dd>
      <dt>Recorded outcome</dt><dd>{detail.record.evidence ? <>{detail.record.evidence.status} · evidence <code>{detail.record.evidence.id}</code></> : "Evidence unavailable to this session"}</dd>
    </dl>
    {detail.record.receipts.length > 0 ? <ul className="space-y-3" aria-label="Output receipts">
      {detail.record.receipts.map(receipt => <li key={receipt.id}><ValuationReceipt receipt={receipt} onOpenRunway={onOpenRunway} /></li>)}
    </ul> : <p className="text-sm">This attempt has no output receipt.</p>}
  </section>;
}

/** What the stored output itself says about warnings. A failed read is never worded as "no warnings". */
function ReceiptWarnings({ receipt }: { receipt: OutputReceipt }) {
  const [answer, setAnswer] = useState<Outcome<StoredWarnings>>();
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readReceiptWarnings(receipt, controller.signal).then(result => { if (!controller.signal.aborted) setAnswer(result); }).catch(() => {});
    return () => controller.abort();
  }, [receipt, refresh]);
  return <div className="space-y-1" data-testid="receipt-warnings">
    <h5 className="font-semibold">Warnings kept with this run</h5>
    {!answer ? <p role="status">Reading the stored warnings…</p>
      : answer.kind !== "ok" ? <>
        <p role="status">The stored warnings could not be read, so this run may have some. {answer.kind === "malformed"
          ? "The answer did not match this receipt." : failureText[answer.kind]}</p>
        <button type="button" className={actionStyle} onClick={() => { setAnswer(undefined); setRefresh(value => value + 1); }}>Read warnings again</button>
      </>
        : answer.data.warningsStatus === "reported" ? <ul className="list-disc space-y-1 break-words pl-5">
          {answer.data.warnings?.map((code, index) => <li key={index}>{runwayWarningText(code)}</li>)}</ul>
          : <p>{answer.data.warningsStatus === "none_reported" ? "The model reported no warnings."
            : answer.data.warningsStatus === "unreadable" ? "The stored warnings are not readable. Download the artifact to inspect it."
              : "This model does not report warnings in its output. That does not mean there is nothing to check."}</p>}
  </div>;
}

function RunwayLinks({ receipt, onOpenRunway }: { receipt: OutputReceipt; onOpenRunway?: () => void }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const open = params.get("runwayReceipt");
  if (open === receipt.id) return <p>This run&apos;s figures are open above.</p>;
  return <div className="flex flex-wrap gap-x-4">
    <Link className={actionStyle} href={runwayHref(pathname, params.toString(), { runwayReceipt: receipt.id, compareReceipt: null })}
      onClick={onOpenRunway}>Open the runway result</Link>
    {open && params.get("compareReceipt") === receipt.id ? <p className="flex min-h-11 items-center">This run is being compared above.</p>
      : open && <Link className={actionStyle} href={runwayHref(pathname, params.toString(), { compareReceipt: receipt.id })}
      onClick={onOpenRunway}>Compare with the open run</Link>}
  </div>;
}

function ValuationReceipt({ receipt, onOpenRunway }: { receipt: OutputReceipt; onOpenRunway?: () => void }) {
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState("");
  useEffect(() => () => request.current?.abort(), []);

  async function download() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState("Checking artifact access and bytes…");
    try {
      const outcome = await readValuationArtifact(receipt, controller.signal);
      if (controller.signal.aborted) return;
      if (outcome.kind !== "ok") {
        setState(outcome.kind === "malformed" ? "The artifact does not match its receipt." : failureText[outcome.kind]);
        return;
      }
      const url = URL.createObjectURL(new Blob([outcome.data], { type: receipt.artifact.mediaType }));
      const target = document.createElement("a");
      target.href = url;
      target.download = `gefi-valuation-${receipt.id}.json`;
      target.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setState("Verified artifact downloaded.");
    } catch {
      if (!controller.signal.aborted) setState(failureText.unavailable);
    }
  }

  return <div className="space-y-2 text-sm">
    <dl className="break-all"><dt>Output receipt</dt><dd><code>{receipt.id}</code></dd>
      <dt>Artifact</dt><dd>{receipt.artifact.bytes} bytes · SHA-256 <code>{receipt.artifact.sha256}</code></dd></dl>
    <ReceiptWarnings receipt={receipt} />
    {receipt.modelVersionId === runwayVersionId && <RunwayLinks receipt={receipt} onOpenRunway={onOpenRunway} />}
    <button className={actionStyle} type="button" onClick={() => void download()}>Download verified artifact</button>
    <p role="status">{state}</p>
  </div>;
}
