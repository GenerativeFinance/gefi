"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { formatMinor } from "@/lib/m8/authorized-cash";
import { isId } from "@/lib/m8/project-model-registry";
import {
  prepareRunwayRequest, reopenRunway, requestRunway, RunwayRequestError, runwayVersionId, type RunwayResult,
} from "@/lib/m8/runway-run";

const button = "rounded-md border border-slate-500 px-3 py-2 hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-60";
type Load =
  | { kind: "idle" | "loading" }
  | { kind: "error"; text: string }
  | { kind: "uncompleted"; reason: string; status: string; attemptId: string }
  | { kind: "result"; result: RunwayResult; replayed: boolean };

function errorText(error: unknown) {
  if (error instanceof RunwayRequestError) {
    if (error.status === 401) return "Sign in again to access this project's runway runs.";
    if (error.status === 403 || error.status === 404) return "This run or receipt is unavailable under the current project access.";
    if (error.status === 409) return "The service refused this request. Recheck the current model snapshot and activation before trying again.";
    if (error.status === 502) return "The runway receipt, artifact or balances could not be verified.";
    if (error.status === 400) return "Check the request or receipt identifier and retry.";
  }
  return "The owner service did not return a usable runway result. You can retry the same request.";
}

export function RunwayRunPanel({ projectId, tenantId, pathname, historicalReceipt, canRun }: {
  projectId: string; tenantId: string; pathname: string; historicalReceipt: string | null; canRun: boolean;
}) {
  const [load, setLoad] = useState<Load>({ kind: "idle" });
  const [request, setRequest] = useState("");
  const [receiptInput, setReceiptInput] = useState("");
  const [retry, setRetry] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const requestIdentity = useRef<{ body: string; key: string } | null>(null);
  const headingId = useId();
  const receiptHref = (id?: string) => {
    const query = new URLSearchParams({ project: projectId, version: runwayVersionId });
    if (id !== undefined) query.set("runwayReceipt", id);
    return pathname + "?" + query.toString();
  };

  useEffect(() => {
    if (historicalReceipt === null) return;
    const controller = new AbortController();
    reopenRunway({ tenantId, projectId }, historicalReceipt, controller.signal).then(
      (result) => { if (!controller.signal.aborted) setLoad({ kind: "result", result, replayed: false }); },
      (error) => { if (!controller.signal.aborted) setLoad({ kind: "error", text: errorText(error) }); },
    );
    return () => controller.abort();
  }, [historicalReceipt, projectId, retry, tenantId]);

  useEffect(() => () => pending.current?.abort(), []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRun || pending.current) return;
    let body: string;
    try { body = prepareRunwayRequest(request); }
    catch {
      setLoad({ kind: "error", text: "Provide JSON with the current modelId, modelVersion and complete runway input. Use strings for exact minor units." });
      return;
    }
    if (requestIdentity.current?.body !== body) requestIdentity.current = { body, key: crypto.randomUUID() };
    const controller = new AbortController();
    pending.current = controller;
    setLoad({ kind: "loading" });
    const scope = { projectId, tenantId };
    try {
      const run = await requestRunway(scope, body, requestIdentity.current.key, controller.signal);
      if (controller.signal.aborted) return;
      if (!run.receipt) {
        setLoad({ kind: "uncompleted", reason: run.result.wire.reason ?? "reason_unavailable",
          status: run.result.wire.status, attemptId: run.attempt.id });
        return;
      }
      const result = await reopenRunway(scope, run.receipt.id, controller.signal, run.receipt);
      if (!controller.signal.aborted) setLoad({ kind: "result", result, replayed: run.replayed });
    } catch (error) {
      if (!controller.signal.aborted) setLoad({ kind: "error", text: errorText(error) });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  const historical = historicalReceipt !== null;
  const loading = load.kind === "loading" || (historical && load.kind === "idle");
  return (
    <section aria-labelledby={headingId} className="space-y-4 rounded-md border border-slate-700 p-3 text-sm" data-testid="runway-run-panel">
      <h3 id={headingId} className="text-lg font-semibold">{historical ? "Historical runway receipt" : "Startup runway run"}</h3>
      <p>Alert delivery unavailable. The runway service records no delivery outcome.</p>
      {historical ? (
        <Link className="underline" href={receiptHref()}>Back to this version&apos;s runs</Link>
      ) : <>
        {canRun ? (
          <form onSubmit={submit} className="space-y-2">
            <label className="block font-semibold" htmlFor={headingId + "-input"}>Run request JSON</label>
            <p id={headingId + "-help"}>Use your current project model snapshot. Provide modelId, modelVersion and input with the cash schedule, hiring, funding and source freshness settings.</p>
            <textarea id={headingId + "-input"} aria-describedby={headingId + "-help"} rows={5} required
              spellCheck={false} value={request} disabled={loading} onChange={(event) => setRequest(event.currentTarget.value)}
              className="w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 p-2 font-mono text-slate-100" />
            <button className={button} type="submit" disabled={loading}>Run runway projection</button>
          </form>
        ) : <p>New runs require a matching current activation and a configured runtime.</p>}
        <div className="flex flex-wrap items-end gap-2">
          <label className="block min-w-0" htmlFor={headingId + "-receipt"}>Historical receipt ID
            <input id={headingId + "-receipt"} value={receiptInput} onChange={(event) => setReceiptInput(event.currentTarget.value)}
              className="block w-full rounded-md border border-slate-500 bg-slate-950 p-2 text-slate-100" />
          </label>
          {isId(receiptInput.trim()) && <Link className={button} href={receiptHref(receiptInput.trim())}>Open historical receipt</Link>}
        </div>
      </>}
      {loading && <p role="status">{historical ? "Checking the stored receipt…" : "Submitting the run and checking its receipt…"}</p>}
      {load.kind === "error" && <>
        <p role="alert">{load.text}</p>
        {historical && <button type="button" className={button} onClick={() => {
          setLoad({ kind: "loading" });
          setRetry((n) => n + 1);
        }}>Retry receipt</button>}
      </>}
      {load.kind === "uncompleted" && <div role="status" className="space-y-1 break-words">
        <p>{load.reason === "STALE_INPUT" ? "Run refused because the supplied source observation is stale." : "The service recorded no runway artifact."}</p>
        <p>Attempt <code>{load.attemptId}</code> · {load.status} · <code>{load.reason}</code></p>
      </div>}
      {load.kind === "result" && <>
        <RunwayResultView result={load.result} title={historical ? "Reopened historical result" : load.replayed ? "Replayed run request" : "New run result"} />
        {!historical && <Link className="underline" href={receiptHref(load.result.receipt.id)}>Reopen this exact receipt</Link>}
      </>}
    </section>
  );
}

function RunwayResultView({ result, title }: { result: RunwayResult; title: string }) {
  const { receipt, output } = result;
  const p = output.projection;
  const money = (minor: string) => formatMinor(minor, p.minorDigits, p.currency);
  const crossing = (value: typeof p.zeroCashCrossing) => value.status === "observed" ? value.date : "Not reached within the horizon";
  return (
    <div className="space-y-3" data-testid="runway-result">
      <h4 className="font-semibold">{title}</h4>
      <dl className="grid gap-2 sm:grid-cols-[max-content_1fr] sm:gap-x-4">
        <dt>Run</dt><dd className="break-all"><code>{receipt.runId}</code></dd>
        <dt>Attempt</dt><dd className="break-all"><code>{receipt.attemptId}</code></dd>
        <dt>Manifest</dt><dd className="break-all"><code>{receipt.manifestId}</code></dd>
        <dt>Receipt</dt><dd className="break-all"><code>{receipt.id}</code></dd>
        <dt>Model version</dt><dd>{receipt.modelVersionId} · {output.modelVersion}</dd>
        <dt>Verified artifact SHA-256</dt><dd className="break-all"><code>{receipt.artifact.sha256}</code></dd>
        <dt>Projection horizon</dt><dd>{p.startDate} to {p.endExclusive} (end excluded)</dd>
        <dt>First threshold crossing</dt><dd>{crossing(p.thresholdCrossing)}</dd>
        <dt>First zero cash or below</dt><dd>{crossing(p.zeroCashCrossing)}</dd>
        <dt>Current net burn</dt><dd>{money(p.currentNetBurnMinor)}</dd>
        <dt>Static runway</dt><dd>{p.staticRunway.status === "unbounded"
          ? "Unbounded at zero or negative current net burn"
          : `${p.staticRunway.numerator} / ${p.staticRunway.denominator} months`}. Uses base recurring inputs.</dd>
        <dt>Receipts beyond the horizon</dt><dd>{money(p.pendingReceiptsMinor)}</dd>
        <dt>Source observation</dt><dd>{output.dataFreshness.status === "stale" ? "Stale" : "Fresh"} at projection start · {output.dataFreshness.sourceObservedOn} · {output.dataFreshness.ageDays} days old (limit {output.dataFreshness.maxAgeDays})</dd>
        <dt>Verified reconciliation residual</dt><dd>{money(p.reconciliationResidualMinor)}</dd>
      </dl>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Monthly runway balances">
        <table className="w-full min-w-max border-collapse text-left">
          <caption className="text-left font-semibold">Monthly balances</caption>
          <thead><tr>{["Period start", "Opening", "Cash in", "Cash out", "Closing"].map((label) =>
            <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
          <tbody>{p.periods.map((period) => <tr key={period.startDate} className="border-t border-slate-700">
            <th scope="row" className="p-2 font-normal">{period.startDate}</th>
            {[period.openingMinor, period.inflowsMinor, period.outflowsMinor, period.closingMinor].map((amount, i) =>
              <td key={i} className="p-2">{money(amount)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer font-semibold">Dated cash postings</summary>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Runway posting amounts">
          <table className="w-full min-w-max border-collapse text-left">
            <thead><tr>{["Date", "Opening", "Cash in", "Cash out", "Closing"].map((label) =>
              <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
            <tbody>{p.points.filter((point) => point.kind === "posting").map((point) => <tr key={point.date} className="border-t border-slate-700">
              <th scope="row" className="p-2 font-normal">{point.date}</th>
              {[point.openingMinor, point.inflowsMinor, point.outflowsMinor, point.closingMinor].map((amount, i) =>
                <td key={i} className="p-2">{money(amount)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
