"use client";

import { CashPolicyTerms } from "./cash-policy-terms";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  artifactResponse,
  cashCall,
  checkCitations,
  checkSupportingEvidence,
  CLAIM_LABEL,
  evidenceRecord,
  privacyAnswers,
  receiptRecord,
  explanationResponse,
  recordedValue,
  recordedCashContext,
  contextsResponse,
  exportMismatch,
  formatMinor,
  projectsResponse,
  recoveryFor,
  registryResponse,
  reviewResponse,
  reviewsResponse,
  runResponse,
  runsResponse,
  sha256Hex,
  versionResponse,
  type CashExplanation,
  type CashPeriod,
  type CashReview,
  type CashRevision,
  type CashRun,
  type CitationCheck,
  type Recovery,
} from "@/lib/m8/authorized-cash";
import { approvedCashExport, hasCashExportScope } from "@/lib/m8/cash-approved-export";
import { API_BASE } from "@/lib/utils";
import { notListedRecovery, parseReviewLink, reviewLinkFor, type ReviewLink } from "@/lib/m8/cash-review-link";
import { ModelActivationPanel } from "./model-activation-panel";
import { StatePanel } from "./state-panel";
import { AuthorizedCashEditor } from "./authorized-cash-editor";
import { CashReplayPanel } from "./cash-replay-panel";

type Context = z.infer<typeof contextsResponse>["contexts"][number];
type Version = z.infer<typeof registryResponse>["versions"][number];
type Explained =
  | { state: "verified"; data: CashExplanation; checks: CitationCheck[] }
  | { state: "mismatch"; data: CashExplanation; checks: CitationCheck[] }
  | { state: "unavailable"; reason: string };
type OpenRun = {
  runId: string;
  context: Context;
  /** The model version this run was calculated at (from the run record, not the current context). */
  modelVersion: number;
  manifestId: string;
  receiptSha: string;
  byteLength: number;
  periods: CashPeriod[];
  artifactVerified: boolean;
  revision: CashRevision | null;
  explained: Explained;
  /** The owner's run record and the verified bytes, for the privacy and export answers. */
  record: CashRun;
  text: string;
  document: Record<string, unknown>;
};

const statusText: Record<CashReview["effectiveStatus"], string> = {
  pending: "Pending · awaiting assigned reviewers",
  approved: "Approved · every assigned reviewer approved this exact result",
  rejected: "Rejected · a counted reviewer rejected this result",
  stale: "Stale · the result no longer matches the review",
};
const key = () => crypto.randomUUID();

export function AuthorizedCashReview() {
  const [projects, setProjects] = useState<string[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [versionId, setVersionId] = useState("");
  const [exactCash, setExactCash] = useState<z.infer<typeof versionResponse>["exactCash"] | null>(null);
  const [activations, setActivations] = useState<z.infer<typeof versionResponse>["activations"] | null>(null);
  const [contexts, setContexts] = useState<Context[]>([]);
  const [runs, setRuns] = useState<z.infer<typeof runsResponse>["runs"]>([]);
  const [run, setRun] = useState<OpenRun | null>(null);
  const [review, setReview] = useState<CashReview | null>(null);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingRun, setLoadingRun] = useState("");
  const recoveryRegion = useRef<HTMLElement>(null);
  const projectPicker = useRef<HTMLSelectElement>(null);
  /** The run the analyst most recently asked to open; a slower response for any other run is discarded. */
  const opening = useRef("");
  const selection = useRef(0);
  /** A reload or shared link still being restored; cleared when it completes, fails or the analyst chooses. */
  const pending = useRef<ReviewLink | null>(null);
  const [loadedProject, setLoadedProject] = useState("");
  const [loadedVersion, setLoadedVersion] = useState("");

  /** The reader has used a control here. The pressed button is disabled while it waits, which drops focus to the page. */
  const acted = useRef(false);

  // Move focus to a recovery only after the reader acted (or focus is on a control). A failure of the automatic
  // read on page load is announced by the region without taking focus, so the first Tab still reaches the skip link (#96).
  useEffect(() => {
    if (!recovery) return;
    const active = document.activeElement;
    if (acted.current || (active && active !== document.body && active !== document.documentElement)) recoveryRegion.current?.focus();
  }, [recovery]);

  const fail = useCallback((status: number, error: string, clear = false, operation: "read" | "decision" = "read") => {
    const next = recoveryFor(status, error, projectId || undefined, operation);
    // A refused read means the user is no longer authorized to see the values shown earlier.
    if (clear || next.kind === "access_revoked" || next.kind === "decision_not_authorized" || next.kind === "sign_in") {
      selection.current++; opening.current = ""; setLoadingRun(""); setBusy(false);
      setRun(null); setReview(null); setActivations(null); setVersions([]); setContexts([]); setRuns([]); setExactCash(null); setVersionId("");
    }
    setRecovery(next);
  }, [projectId]);

  const loadProjects = useCallback(async () => {
    setRecovery(null);
    const result = await cashCall("/v1/financial/cash-projects", projectsResponse);
    if (!result.ok) return fail(result.status, result.error, true);
    setProjects(result.data.projectIds);
  }, [fail]);
  useEffect(() => { void loadProjects(); }, [loadProjects]);

  // Restore a reload or shared link one step at a time, each step re-read from the owner.
  useEffect(() => {
    const parsed = parseReviewLink(window.location.search);
    if (!parsed.ok) return setRecovery(parsed.recovery);
    if (parsed.link.project) pending.current = parsed.link;
  }, []);
  useEffect(() => { if (recovery) pending.current = null; }, [recovery]);
  useEffect(() => {
    const link = pending.current;
    if (!projects || !link?.project || projectId) return;
    if (!projects.includes(link.project)) return setRecovery(notListedRecovery("project", link.project));
    void chooseProject(link.project);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the authorized project list arrives
  }, [projects]);
  useEffect(() => {
    const link = pending.current;
    if (!link || !loadedProject || link.project !== loadedProject) return;
    if (link.version) {
      if (!versions.some((version) => version.id === link.version))
        return setRecovery(notListedRecovery("version", link.version, loadedProject));
      void chooseVersion(link.version);
      return;
    }
    restoreRun(link);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once the linked project's lists are loaded
  }, [loadedProject]);
  useEffect(() => {
    const link = pending.current;
    if (!link || !loadedVersion || link.version !== loadedVersion) return;
    restoreRun(link);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once the linked version is loaded
  }, [loadedVersion]);
  function restoreRun(link: ReviewLink) {
    pending.current = null;
    if (!link.run) return;
    if (!runs.some((candidate) => candidate.runId === link.run)) return setRecovery(notListedRecovery("run", link.run, projectId));
    void openRun(link.run);
  }
  // Keep the address in step with what is selected, so a reload reopens the same objects.
  useEffect(() => {
    if (pending.current) return;
    const query = reviewLinkFor({ project: projectId, version: versionId, run: run?.runId }, opening.current);
    if (window.location.search !== query) window.history.replaceState(window.history.state, "", window.location.pathname + query);
  }, [projectId, versionId, loadingRun, run?.runId]);

  async function chooseProject(id: string) {
    const epoch = ++selection.current;
    setLoadingRun(""); setBusy(false);
    opening.current = ""; setLoadedProject(""); setLoadedVersion(""); setProjectId(id); setVersionId(""); setExactCash(null); setActivations(null); setRun(null); setReview(null); setRecovery(null); setRuns([]);
    setVersions([]); setContexts([]);
    if (!id) return;
    const [registry, found, listed] = await Promise.all([
      cashCall(`/v1/projects/${encodeURIComponent(id)}/model-registry`, registryResponse),
      cashCall(`/v1/financial/cash-projects/${encodeURIComponent(id)}/contexts`, contextsResponse),
      cashCall(`/v1/financial/cash-runs?projectId=${encodeURIComponent(id)}`, runsResponse),
    ]);
    if (selection.current !== epoch) return;
    if (!registry.ok) return fail(registry.status, registry.error);
    if (!found.ok) return fail(found.status, found.error);
    if (!listed.ok) return fail(listed.status, listed.error);
    setVersions(registry.data.versions);
    setContexts(found.data.contexts);
    setRuns(listed.data.runs);
    setLoadedProject(id);
  }

  async function chooseVersion(id: string) {
    const epoch = ++selection.current;
    setLoadingRun(""); setBusy(false);
    opening.current = ""; setLoadedVersion(""); setVersionId(id); setExactCash(null); setActivations(null); setRun(null); setReview(null); setRecovery(null);
    if (!id) return;
    const detail = await cashCall(`/v1/projects/${encodeURIComponent(projectId)}/model-registry/${encodeURIComponent(id)}`, versionResponse);
    if (selection.current !== epoch) return;
    if (!detail.ok) return fail(detail.status, detail.error);
    if (detail.data.version.id !== id) return fail(502, "unexpected_response_shape", true);
    setExactCash(detail.data.exactCash);
    setActivations(detail.data.activations);
    setLoadedVersion(id);
  }

  async function readReview(runId: string, reviewId: string, epoch = selection.current) {
    const current = await cashCall(`/v1/financial/cash-runs/${runId}/reviews/${reviewId}`, reviewResponse);
    if (opening.current !== runId || selection.current !== epoch) return;
    if (!current.ok) return fail(current.status, current.error);
    if (current.data.runId !== runId || current.data.reviewId !== reviewId || current.data.projectId !== projectId)
      return fail(502, "unexpected_response_shape", true);
    setReview(current.data);
    return current.data;
  }

  async function openRun(runId: string, availableContexts = contexts, availableRuns = runs) {
    pending.current = null;
    const epoch = ++selection.current;
    opening.current = runId;
    setLoadingRun(runId); setBusy(false);
    setRecovery(null); setReview(null); setRun(null); setMessage("");
    const superseded = () => opening.current !== runId || selection.current !== epoch;
    try {
      const record = await cashCall(`/v1/financial/cash-runs/${runId}`, runResponse);
      if (superseded()) return;
      if (!record.ok) return fail(record.status, record.error);
      if (record.data.runId !== runId || (record.data.manifest.body && record.data.manifest.body.scope.projectId !== projectId))
        return fail(502, "unexpected_response_shape", true);
      const receipt = record.data.receipt;
      let listed = availableRuns.find((candidate) => candidate.runId === runId);
      if (!listed) {
        // A recalculation named by a revision may be newer than the list read when the project was chosen.
        const fresh = await cashCall(`/v1/financial/cash-runs?projectId=${encodeURIComponent(projectId)}`, runsResponse);
        if (superseded()) return;
        if (!fresh.ok) return fail(fresh.status, fresh.error);
        setRuns(fresh.data.runs);
        listed = fresh.data.runs.find((candidate) => candidate.runId === runId);
      }
      if (!listed)
        return setRecovery({ kind: "not_found", title: "This run is not in the authorized project history",
          detail: "The owner did not list this run for the selected project.", action: "Reload the project" });
      if (!receipt || record.data.wire.status !== "passed")
        return setRecovery({ kind: "not_found", title: "No exact result was recorded for this run",
          detail: `The run's status is ${record.data.wire.status}; there are no result bytes to review.`, action: "Choose another run" });
      let bytes: ArrayBuffer;
      try {
        const response = await fetch(`${API_BASE}/v1/financial/cash-runs/${runId}/artifact`, { cache: "no-store" });
        if (superseded()) return;
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          if (superseded()) return;
          return fail(response.status, body?.error ?? "unknown");
        }
        bytes = await response.arrayBuffer();
        if (superseded()) return;
      } catch {
        if (!superseded()) fail(0, "control_api_unavailable");
        return;
      }
      const computed = await sha256Hex(bytes);
      if (superseded()) return;
      const parsed = artifactResponse.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
      if (computed !== receipt.artifact.sha256 || !parsed.success)
        return setRecovery({ kind: "integrity", title: "Result bytes do not match the receipt",
          detail: "The displayed result was withheld because its SHA-256 differs from the run receipt.", action: "Reload the run" });
      const document = JSON.parse(new TextDecoder().decode(bytes));
      if (document.runId !== runId || document.manifestId !== record.data.manifest.manifestId || document.scope?.projectId !== projectId)
        return fail(502, "unexpected_response_shape", true);
      const context = recordedCashContext(projectId, listed, record.data, parsed.data.result, availableContexts);
      // The explanation is resolved against these verified bytes; a statement with any unmatched citation is withheld.
      let explained: Explained;
      const explanation = await cashCall(`/v1/financial/cash-runs/${runId}/explanations/first-shortfall`, explanationResponse);
      if (superseded()) return;
      if (!explanation.ok) {
        if (explanation.status === 401 || explanation.status === 403) return fail(explanation.status, explanation.error);
        explained = { state: "unavailable", reason: explanation.error === "cash_explanation_inconsistent"
          ? "The owner found that the producer's recorded threshold crossing disagrees with the reported series, so no explanation is given."
          : explanation.status === 404 ? "The owner reports no explanation for this run (no exact result was recorded)."
          : `The owner did not return an explanation (${explanation.error}).` };
      } else {
        const checks = checkCitations(explanation.data.explanation.citations, document);
        const bound = explanation.data.runId === runId && explanation.data.source.artifact.sha256 === receipt.artifact.sha256 &&
          explanation.data.manifestId === record.data.manifest.manifestId;
        explained = { state: bound && checks.every((check) => check.ok) ? "verified" : "mismatch", data: explanation.data, checks };
      }
      setRun({ runId, context, manifestId: record.data.manifest.manifestId, receiptSha: receipt.artifact.sha256, byteLength: bytes.byteLength,
        modelVersion: record.data.revision?.used.modelVersion ?? record.data.input?.modelVersion ?? context.modelVersion,
        periods: parsed.data.result.periods, artifactVerified: true, revision: record.data.revision ?? null, explained,
        record: record.data, text: new TextDecoder().decode(bytes), document });
      const reviews = await cashCall(`/v1/financial/cash-runs/${runId}/reviews`, reviewsResponse);
      if (superseded()) return;
      if (!reviews.ok) return fail(reviews.status, reviews.error);
      const latest = [...reviews.data.reviews].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (latest) await readReview(runId, latest.reviewId, epoch);
      if (superseded()) return;
    } catch {
      if (!superseded()) fail(502, "unexpected_response_shape", true);
    } finally {
      if (!superseded()) setLoadingRun("");
    }
  }

  async function openCalculatedRun(runId: string) {
    const epoch = ++selection.current;
    opening.current = runId; setLoadingRun(runId); setRun(null); setReview(null);
    const [found, registry, listed] = await Promise.all([
      cashCall(`/v1/financial/cash-projects/${encodeURIComponent(projectId)}/contexts`, contextsResponse),
      cashCall(`/v1/projects/${encodeURIComponent(projectId)}/model-registry`, registryResponse),
      cashCall(`/v1/financial/cash-runs?projectId=${encodeURIComponent(projectId)}`, runsResponse),
    ]);
    if (selection.current !== epoch) return;
    if (!found.ok) return fail(found.status, found.error, true);
    if (!registry.ok) return fail(registry.status, registry.error, true);
    if (!listed.ok) return fail(listed.status, listed.error, true);
    const row = listed.data.runs.find(r => r.runId === runId);
    const context = row && found.data.contexts.find(c => c.modelId === row.modelId && c.scenarioId === row.scenarioId);
    if (!context) return fail(404, "cash_context_unavailable", true);
    const detail = await cashCall(`/v1/projects/${encodeURIComponent(projectId)}/model-registry/${encodeURIComponent(context.registryVersionId)}`, versionResponse);
    if (selection.current !== epoch) return;
    if (!detail.ok) return fail(detail.status, detail.error, true);
    if (detail.data.version.id !== context.registryVersionId) return fail(502, "unexpected_response_shape", true);
    setContexts(found.data.contexts); setVersions(registry.data.versions); setRuns(listed.data.runs);
    setVersionId(context.registryVersionId); setExactCash(detail.data.exactCash); setActivations(detail.data.activations);
    await openRun(runId, found.data.contexts, listed.data.runs);
  }

  async function requestReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run) return;
    const form = new FormData(event.currentTarget);
    const reviewerIds = String(form.get("reviewers") ?? "").split(/[\s,]+/).filter(Boolean);
    const reason = String(form.get("reason") ?? "").trim();
    const epoch = selection.current;
    setBusy(true); setRecovery(null);
    const created = await cashCall(`/v1/financial/cash-runs/${run.runId}/reviews`, reviewResponse, {
      method: "POST", headers: { "content-type": "application/json", "idempotency-key": key() },
      body: JSON.stringify({ reviewerIds, reason }),
    });
    if (selection.current !== epoch || opening.current !== run.runId) return;
    setBusy(false);
    if (!created.ok) return fail(created.status, created.error);
    if (created.data.runId !== run.runId || created.data.projectId !== projectId)
      return fail(502, "unexpected_response_shape", true);
    setReview(created.data);
    setMessage(`Review ${created.data.reviewId} requested for run ${run.runId}.`);
  }

  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run || !review) return;
    const form = new FormData(event.currentTarget);
    const epoch = selection.current;
    setBusy(true); setRecovery(null);
    const decided = await cashCall(`/v1/financial/cash-runs/${run.runId}/reviews/${review.reviewId}/decisions`, reviewResponse, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: form.get("decision"), reason: String(form.get("decisionReason") ?? "").trim() }),
    });
    if (selection.current !== epoch || opening.current !== run.runId) return;
    setBusy(false);
    if (!decided.ok) return fail(decided.status, decided.error, false, "decision");
    if (decided.data.runId !== run.runId || decided.data.reviewId !== review.reviewId || decided.data.projectId !== projectId)
      return fail(502, "unexpected_response_shape", true);
    setReview(decided.data);
    setMessage(`Decision recorded. Current status: ${decided.data.effectiveStatus}.`);
  }

  async function checkExportApproval() {
    if (!run || !review) return;
    const epoch = selection.current;
    setBusy(true); setRecovery(null); setMessage("");
    try {
      const current = await readReview(run.runId, review.reviewId, epoch);
      if (current?.effectiveStatus === "pending") fail(403, "cash_review_not_approved");
    } finally {
      if (selection.current === epoch) setBusy(false);
    }
  }

  async function download() {
    if (!run || !review) return;
    const selected = { projectId, runId: run.runId, receiptSha: run.receiptSha };
    const offered = approvedCashExport(review, selected);
    if (!offered) return;
    const epoch = selection.current;
    const superseded = () => selection.current !== epoch || opening.current !== run.runId;
    setBusy(true); setRecovery(null); setMessage("");
    try {
      const response = await fetch(`${API_BASE}${offered.path}`, { cache: "no-store" });
      if (superseded()) return;
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        if (superseded()) return;
        if (body?.error === "cash_review_not_approved") {
          const fresh = await readReview(run.runId, review.reviewId, epoch);
          if (superseded() || !fresh) return;
        }
        return fail(response.status, body?.error ?? "unknown");
      }
      const bytes = await response.arrayBuffer();
      const computed = await sha256Hex(bytes);
      if (superseded()) return;
      // The approved digest comes from a fresh review read, not from a value cached in the page.
      const current = await cashCall(`/v1/financial/cash-runs/${run.runId}/reviews/${review.reviewId}`, reviewResponse);
      if (superseded()) return;
      if (!current.ok) return fail(current.status, current.error);
      if (current.data.runId !== run.runId || current.data.reviewId !== review.reviewId || current.data.projectId !== projectId)
        return fail(502, "unexpected_response_shape", true);
      setReview(current.data);
      if (current.data.effectiveStatus === "pending") return fail(403, "cash_review_not_approved");
      const approved = approvedCashExport(current.data, selected);
      if (!approved || !hasCashExportScope(response.headers, approved)) {
        return setRecovery({ kind: "integrity", title: "Download scope could not be confirmed",
          detail: "The response, current approval and selected result must identify the same run, review and binding. No file was saved.",
          action: "Recheck export" });
      }
      const mismatch = exportMismatch(computed, {
        header: response.headers.get("x-content-sha256"), review: approved.sha256, receipt: run.receiptSha,
      });
      if (mismatch)
        return setRecovery({ kind: "integrity", title: "Downloaded bytes failed verification · not saved",
          detail: `The SHA-256 of the received bytes does not match the ${mismatch}.`, action: "Retry the download" });
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `cash-run-${run.runId}-review-${review.reviewId}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const produced = run.revision
        ? ` They were produced by model version ${run.revision.used.modelVersion} (snapshot ${run.revision.used.snapshotDigest}, input ${run.revision.used.inputDigest})${run.revision.status === "stale" ? `; the model's current version is ${run.revision.current?.modelVersion ?? "unknown"}, so these approved bytes describe the earlier revision` : ""}.`
        : " The owner did not report which input revision produced them.";
      setMessage(`Downloaded the approved bytes of run ${run.runId}. SHA-256 ${computed} matches the response header, the approved review and the run receipt.${produced}`);
    } catch {
      if (!superseded()) fail(0, "control_api_unavailable");
    } finally {
      if (!superseded()) setBusy(false);
    }
  }

  async function recover() {
    if (!recovery) return;
    if (recovery.kind === "pending_approval" && run && review) {
      setRecovery(null);
      return readReview(run.runId, review.reviewId);
    }
    if (recovery.kind === "access_revoked" || recovery.kind === "decision_not_authorized" || recovery.kind === "sign_in" || recovery.kind === "not_found" || recovery.kind === "unavailable") {
      // Re-read current authority from the start; the project is reopened only if it is still granted.
      const result = await cashCall("/v1/financial/cash-projects", projectsResponse);
      if (!result.ok) return fail(result.status, result.error, true);
      setProjects(result.data.projectIds);
      if (projectId && result.data.projectIds.includes(projectId)) {
        await chooseProject(projectId);
        if (versionId) await chooseVersion(versionId);
        projectPicker.current?.focus();
        return;
      }
      setProjectId(""); setVersionId(""); setExactCash(null); setActivations(null); setRecovery(null);
      setMessage(projectId ? `Project ${projectId} is no longer among your authorized projects.` : "");
      // The recovery control is removed with the alert: keep keyboard focus on the project choice it offered.
      projectPicker.current?.focus();
      return;
    }
    if (recovery.kind === "stale_review") { setReview(null); setRecovery(null); return; }
    if (recovery.kind === "integrity" && run) return openRun(run.runId);
    setRecovery(null);
  }

  const closing = run?.periods.at(-1);
  const exportAvailable = run && review && approvedCashExport(review, { projectId, runId: run.runId, receiptSha: run.receiptSha });
  const counted = review?.decisions.filter((decision) => decision.counted && decision.decision === "approve").length ?? 0;

  return (
    <section className="col" aria-label="Authorized cash result review"
      onClickCapture={() => { acted.current = true; }} onChangeCapture={() => { acted.current = true; }}>
      {recovery && (
        <section ref={recoveryRegion} tabIndex={-1} role="alert" className={`st ${recovery.kind === "pending_approval" ? "warn" : "err"}`}
          aria-label="Recovery">
          <h2 className="sm b">{recovery.title}</h2>
          <p className="sm mu">{recovery.detail}</p>
          {recovery.kind === "pending_approval" && review && (
            <p className="sm">{counted} of {review.reviewerIds.length} assigned reviewers have a counted approval.</p>
          )}
          <button type="button" className="btn s" onClick={() => void recover()}>{recovery.action}</button>
        </section>
      )}
      <section className="card col">
        <h2 className="b">1 · Authorized project and returned model version</h2>
        {projects === null && !recovery && <p className="sm mu" role="status">Reading your authorized cash projects…</p>}
        {projects?.length === 0 && (
          <StatePanel title="No authorized cash project">
            Your identity holds no current project grant for exact cash results. Ask a project owner for access.
          </StatePanel>
        )}
        {!!projects?.length && (
          <label className="col sm">
            Authorized project
            <select ref={projectPicker} className="btn" value={projectId} onChange={(event) => { pending.current = null; void chooseProject(event.target.value); }}>
              <option value="">Choose a project</option>
              {projects.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
          </label>
        )}
        {projectId && (
          <label className="col sm">
            Returned model version
            <select className="btn" value={versionId} onChange={(event) => { pending.current = null; void chooseVersion(event.target.value); }}>
              <option value="">Choose a version</option>
              {versions.map((version) => (
                <option key={version.id} value={version.id}>{version.definitionId} · v{version.version} · {version.id}</option>
              ))}
            </select>
          </label>
        )}
        {activations && <ModelActivationPanel activations={activations} />}
        {exactCash?.status === "blocked" && (
          <StatePanel title="Exact cash is unavailable for this version" tone="warning">
            The owner reported {exactCash.reason}. New calculations are unavailable for this version. Access to retained results below is checked separately.
          </StatePanel>
        )}
        {exactCash?.status === "available" && (
          <p className="sm" role="status">Exact cash available · {exactCash.profile}. Recorded project results below retain the version that produced each run.</p>
        )}
        {projectId && runs.length > 0 && <>
          <h3 className="b">Recorded project results</h3>
          <p className="sm">Historical results can be reviewed even when new calculations are unavailable. Opening a run checks current access and verifies its original version and currency against the recorded bytes.</p>
          <ul className="col" aria-label="Recorded runs">
            {runs.map((candidate) => {
              const context = contexts.find((item) => item.modelId === candidate.modelId && item.scenarioId === candidate.scenarioId);
              return (
                <li key={candidate.runId}>
                  <button type="button" className="btn wrap" aria-pressed={run?.runId === candidate.runId} onClick={() => void openRun(candidate.runId)}>
                    Open run {candidate.runId} · {context?.modelName ?? `Model ${candidate.modelId}`} · {context?.scenarioName ?? `Scenario ${candidate.scenarioId}`} · {candidate.status}
                  </button>
                </li>
              );
            })}
          </ul>
        </>}
      </section>
      {loadingRun && <p className="sm" role="status">Reading run {loadingRun} and its current review…</p>}
      {run && closing && (
        <section className="card col" aria-label="Opened cash result" style={{ minWidth: 0 }}>
          <h2 className="b">2 · Result of run <code>{run.runId}</code></h2>
          <p className="sm">
            {run.context.modelName} v{run.modelVersion} · {run.context.scenarioName} · {run.context.currency} ·
            manifest <code>{run.manifestId}</code>
          </p>
          <p className="sm">Result bytes verified against the receipt · SHA-256 <code data-testid="receipt-sha">{run.receiptSha}</code></p>
          <div className="kpi">
            <div className="kl">Closing cash · period ending {closing.endExclusive} (exclusive)</div>
            <div className="kv" data-testid="authorized-closing">{formatMinor(closing.closingMinor, run.context.minorDigits, run.context.currency)}</div>
          </div>
          <div className="tw" style={{ maxWidth: "100%", minWidth: 0 }} tabIndex={0} role="region" aria-label="Cash result periods">
            <table className="tbl">
              <caption className="sm">Monthly periods in {run.context.currency}, exact minor units</caption>
              <thead><tr><th scope="col">Period</th><th scope="col">Opening</th><th scope="col">Inflows</th><th scope="col">Outflows</th><th scope="col">Closing</th></tr></thead>
              <tbody>
                {run.periods.map((period) => (
                  <tr key={period.startDate}>
                    <th scope="row">{period.startDate}</th>
                    {[period.openingMinor, period.inflowsMinor, period.outflowsMinor, period.closingMinor].map((value, index) => (
                      <td key={index}>{formatMinor(value, run.context.minorDigits, run.context.currency)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {run && (
        <RevisionPanel run={run} onOpen={(id) => void openRun(id)} />
      )}
      {run && !loadingRun && <AuthorizedCashEditor key={run.runId}
        projectId={projectId} modelId={run.context.modelId} scenarioId={run.context.scenarioId} runId={run.runId}
        revision={run.revision} input={run.document.input}
        currency={run.context.currency} minorDigits={run.context.minorDigits}
        onApplied={async version => {
          const epoch = selection.current + 1;
          await openRun(run.runId);
          if (selection.current === epoch && opening.current === run.runId) setMessage(`Input change applied at version ${version}. This historical result still describes version ${run.modelVersion}.`);
        }} onCalculated={openCalculatedRun} />}
      {run && (
        <ShortfallPanel run={run} />
      )}
      {run && <PrivacyPanel key={`${projectId}:${run.runId}:${run.receiptSha}`} run={run} projectId={projectId} review={review} />}
      {run && (
        <section className="card col" aria-label="Review of this result">
          <h2 className="b">6 · Review and approved export</h2>
          <p className="sm">Project <b>{projectId}</b> · run <code>{run.runId}</code> · model version {run.modelVersion}.</p>
          <p className="sm">The approved JSON includes every field listed under <a href="#privacy-heading">What does the export contain?</a> Field selection is fixed to the recorded result. A separate supporting-evidence export is unavailable.</p>
          {loadingRun ? <p className="sm" role="status">Reading the current review before enabling review actions…</p> : !review ? (
            <form className="col" onSubmit={(event) => void requestReview(event)}>
              <p className="sm">Approved export unavailable. Request a review from independent project reviewers.</p>
              <label className="col sm">
                Reviewer member IDs (comma or space separated)
                <input className="btn" name="reviewers" required />
              </label>
              <label className="col sm">
                Reason for review
                <input className="btn" name="reason" required maxLength={2048} />
              </label>
              <button type="submit" className="btn p wrap" disabled={busy}>Request review of run {run.runId}</button>
            </form>
          ) : (
            <>
              <p className="sm" data-testid="review-status">
                <b>{statusText[review.effectiveStatus]}</b> · review <code>{review.reviewId}</code>
              </p>
              <p className="xs mu">Status as of the last owner response; it is re-read before every download.</p>
              <ul className="sm" aria-label="Assigned reviewers">
                {review.reviewerIds.map((id) => {
                  const decision = review.decisions.find((item) => item.reviewerId === id);
                  return (
                    <li key={id}>
                      <code>{id}</code> · {decision ? `${decision.decision}${decision.counted ? "" : " (not counted: authority no longer current)"} · ${decision.reason}` : "no decision yet"}
                    </li>
                  );
                })}
              </ul>
              {review.effectiveStatus === "pending" && (
                <form className="col" onSubmit={(event) => void decide(event)}>
                  <fieldset className="col sm">
                    <legend>Record your decision (assigned reviewers only)</legend>
                    <label className="row"><input type="radio" name="decision" value="approve" required /> Approve this exact result</label>
                    <label className="row"><input type="radio" name="decision" value="reject" /> Reject</label>
                    <label className="col">Decision reason<input className="btn" name="decisionReason" required maxLength={2048} /></label>
                  </fieldset>
                  <button type="submit" className="btn" disabled={busy}>Record decision</button>
                </form>
              )}
              {review.effectiveStatus === "stale" || review.effectiveStatus === "rejected" ? (
                <button type="button" className="btn" onClick={() => setReview(null)}>Request a new review</button>
              ) : exportAvailable ? (
                <button type="button" className="btn p" disabled={busy} onClick={() => void download()}>
                  Download approved bytes
                </button>
              ) : review.effectiveStatus === "pending" ? (
                <>
                  <p className="sm">Approved export unavailable while review is pending.</p>
                  <button type="button" className="btn" disabled={busy} onClick={() => void checkExportApproval()}>
                    Check approval for export
                  </button>
                </>
              ) : (
                <p className="sm">Approved export unavailable. The owner has supplied no matching export contract for this result.</p>
              )}
            </>
          )}
        </section>
      )}
      {run && !loadingRun && <CashReplayPanel runId={run.runId} receiptSha={run.receiptSha} />}
      {message && <p role="status" className="sm">{message}</p>}
    </section>
  );
}

function RevisionPanel({ run, onOpen }: { run: OpenRun; onOpen: (runId: string) => void }) {
  const revision = run.revision;
  return (
    <section className="card col" aria-labelledby="revision-heading" style={{ minWidth: 0 }}>
      <h2 className="b" id="revision-heading">3 · Which input revision produced this result?</h2>
      {!revision ? (
        <StatePanel title="Revision not reported" tone="warning">
          The owner did not report which model revision this run used. It is not shown as current.
        </StatePanel>
      ) : (
        <>
          <p className="sm" data-testid="revision-status">
            <b>{revision.status === "current" ? "Current" : "Stale"}</b> · calculated at model version {revision.used.modelVersion}
            {revision.status === "stale" && revision.current ? `; the model is now at version ${revision.current.modelVersion}` : ""}.
          </p>
          <dl className="sm kv-list">
            <dt>Model snapshot used</dt><dd><code data-testid="revision-snapshot">{revision.used.snapshotDigest}</code></dd>
            <dt>Input digest</dt><dd><code data-testid="revision-input">{revision.used.inputDigest}</code></dd>
          </dl>
          <h3 className="sm b">Which assumption changed?</h3>
          {revision.changedAssumptions === null ? (
            <p className="sm" data-testid="changed-assumptions">Unknown · a snapshot could not be read, so a change cannot be ruled out.</p>
          ) : revision.changedAssumptions.length === 0 ? (
            <p className="sm" data-testid="changed-assumptions">None · the model&apos;s assumptions for this scenario are the ones this run used.</p>
          ) : (
            <div className="tw" style={{ maxWidth: "100%", minWidth: 0 }} tabIndex={0} role="region" aria-label="Changed assumptions">
              <table className="tbl" data-testid="changed-assumptions">
                <caption className="sm">Recorded values, as each model snapshot stores them</caption>
                <thead><tr><th scope="col">Assumption</th><th scope="col">Used by this run (v{revision.used.modelVersion})</th><th scope="col">Now (v{revision.current?.modelVersion ?? "?"})</th></tr></thead>
                <tbody>
                  {revision.changedAssumptions.map((change) => (
                    <tr key={change.key}><th scope="row"><code>{change.key}</code></th><td>{recordedValue(change.before)}</td><td>{recordedValue(change.after)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {revision.recalculation && (
            revision.recalculation.runId ? (
              <p className="sm">
                A passed run at version {revision.recalculation.modelVersion} covers this change.{" "}
                <button type="button" className="btn s wrap" onClick={() => onOpen(revision.recalculation!.runId!)}>
                  Open recalculated run {revision.recalculation.runId}
                </button>
              </p>
            ) : (
              <StatePanel title="Recalculation required" tone="warning">
                No passed run exists at model version {revision.recalculation.modelVersion} yet. This result, its review and any approved
                export still describe version {revision.used.modelVersion}.
              </StatePanel>
            )
          )}
        </>
      )}
    </section>
  );
}

function ShortfallPanel({ run }: { run: OpenRun }) {
  const explained = run.explained;
  return (
    <section className="card col" aria-labelledby="shortfall-heading" style={{ minWidth: 0 }}>
      <h2 className="b" id="shortfall-heading">4 · When did cash first cross the threshold?</h2>
      {explained.state === "unavailable" ? (
        <StatePanel title="No explanation" tone="warning">{explained.reason}</StatePanel>
      ) : explained.state === "mismatch" ? (
        <section role="alert" className="st err">
          <h3 className="sm b">Explanation withheld · its citations do not match the verified result</h3>
          <p className="sm mu">
            {explained.checks.filter((check) => !check.ok).map((check) => CLAIM_LABEL[check.claim] ?? check.claim).join(", ") ||
              "The explanation names a different run, manifest or artifact digest"}.
          </p>
        </section>
      ) : (
        <>
          <p className="sm" data-testid="shortfall-statement">{explained.data.explanation.statement}</p>
          <p className="xs mu">
            {explained.data.method === "deterministic_template_over_receipt_bytes" ? "Deterministic template over the receipt bytes; no model or AI output." : explained.data.method}{" "}
            Every cited value below was resolved in the bytes this page verified against SHA-256 {run.receiptSha.slice(0, 12)}….
          </p>
          <ul className="col" aria-label="Citations resolved in the verified result" style={{ listStyle: "none", padding: 0, margin: 0, gap: 6 }}>
            {explained.checks.map((check) => (
              <li key={check.pointer + check.claim} data-testid={`citation-${check.claim}`} className="sm" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <b>{CLAIM_LABEL[check.claim] ?? check.claim}</b> · matches · <code>{check.pointer}</code>
                <br />
                <code>{typeof check.cited === "string" ? check.cited : JSON.stringify(check.cited)}</code>
              </li>
            ))}
          </ul>
          <ul className="xs mu">{explained.data.limitations.map((limit) => <li key={limit}>{limit}</li>)}</ul>
        </>
      )}
    </section>
  );
}

const PRIVACY_STATE: Record<string, { label: string; tone: string }> = {
  recorded: { label: "Recorded by the owner", tone: "inf" },
  checked: { label: "Checked in this browser", tone: "ok" },
  unknown: { label: "Unknown", tone: "wa" },
  mismatch: { label: "Does not match", tone: "bad" },
};
type Supporting =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "loaded"; result: ReturnType<typeof checkSupportingEvidence> }
  | { state: "unavailable"; reason: string };

/** What an export of this exact result applies to, who can receive it, what it contains and what is not known. */
function PrivacyPanel({ run, projectId, review }: { run: OpenRun; projectId: string; review: CashReview | null }) {
  const answers = privacyAnswers({ projectId, run: run.record, receiptSha: run.receiptSha, text: run.text, document: run.document, review });
  const body = run.record.manifest.body;
  const policyScope = body?.scope.tenantId && body.scope.projectId === projectId ? { tenantId: body.scope.tenantId, projectId } : null;
  const [supporting, setSupporting] = useState<Supporting>({ state: "idle" });
  const opener = useRef<HTMLButtonElement>(null);
  const result = useRef<HTMLElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (supporting.state === "loaded" || supporting.state === "unavailable") result.current?.focus(); }, [supporting.state]);
  async function inspect() {
    const receiptId = run.record.receipt?.id;
    const evidenceId = run.record.evidenceId;
    if (!receiptId || !evidenceId)
      return setSupporting({ state: "unavailable", reason: "The owner did not return a receipt or evidence identity for this run." });
    request.current?.abort();
    const active = new AbortController();
    request.current = active;
    setSupporting({ state: "loading" });
    const base = `/v1/projects/${encodeURIComponent(projectId)}`;
    const [receipt, evidence] = await Promise.all([
      cashCall(`${base}/receipts/${encodeURIComponent(receiptId)}`, receiptRecord, { signal: active.signal }),
      cashCall(`${base}/evidence/${encodeURIComponent(evidenceId)}`, evidenceRecord, { signal: active.signal }),
    ]);
    if (active.signal.aborted) return;
    if (!receipt.ok || !evidence.ok) {
      const failed = !receipt.ok ? receipt : evidence;
      if (failed.ok) return;
      return setSupporting({ state: "unavailable", reason: failed.status === 403 || failed.status === 401
        ? "Your current access does not allow reading this evidence. The answers above are unchanged; nothing was exported."
        : failed.status === 404 ? "The owner returned no evidence record for you. It answers \u201cnot found\u201d both when a record does not exist and when your access no longer covers it. The answers above are unchanged and nothing was exported; reload the project to recheck your access."
        : failed.error === "unexpected_response_shape" ? "The owner returned malformed or incomplete evidence. No supporting outcome is available."
        : `The owner did not return the evidence (${failed.error}).` });
    }
    setSupporting({ state: "loaded", result: checkSupportingEvidence({
      projectId, run: run.record, receiptSha: run.receiptSha, bytes: run.byteLength, document: run.document,
      receipt: receipt.data, evidence: evidence.data,
    }) });
  }
  return (
    <section className="card col" aria-labelledby="privacy-heading" data-testid="privacy-panel" style={{ minWidth: 0 }}>
      <h2 className="b" id="privacy-heading">5 · Before you export: privacy and contents</h2>
      <p className="xs mu">Each answer says where it comes from: recorded by the owner, checked in this browser against the verified bytes, or unknown.</p>
      <ul className="col" style={{ listStyle: "none", padding: 0, margin: 0, gap: 10 }}>
        {answers.map((answer) => (
          <li key={answer.id} className="sm" data-testid={`privacy-${answer.id}`} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
            <b>{answer.question}</b> {!(answer.id === "input-use" && policyScope && body?.datasets.length) &&
              <span className={`chip ${PRIVACY_STATE[answer.state].tone}`}>{PRIVACY_STATE[answer.state].label}</span>}
            <br />
            {answer.summary}
            {answer.details.length > 0 && !(answer.id === "input-use" && policyScope) && (
              <ul className="xs mu" style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {answer.details.map((detail) => <li key={detail}>{detail}</li>)}
              </ul>
            )}
            {answer.id === "input-use" && policyScope && body?.datasets.map(binding => <CashPolicyTerms
                key={`${run.runId}:${run.record.manifest.manifestId}:${binding.datasetId}:${binding.snapshotId}:${binding.policyDigest}`}
                expected={{ ...binding, scope: policyScope }}
              />)}
          </li>
        ))}
      </ul>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <button ref={opener} type="button" className="btn s" onClick={() => void inspect()} disabled={supporting.state === "loading"}>
          {supporting.state === "loading" ? "Reading supporting evidence…" : "Inspect supporting evidence"}
        </button>
      </div>
      {(supporting.state === "loaded" || supporting.state === "unavailable") && (
        <section ref={result} tabIndex={-1} aria-labelledby="supporting-heading" className="col" data-testid="supporting-evidence"
          style={{ minWidth: 0, gap: 6 }}>
          <h3 className="sm b" id="supporting-heading">
            {supporting.state === "unavailable" ? "Supporting evidence unavailable"
              : supporting.result.state === "mismatch" ? "Supporting evidence does not match this result"
              : supporting.result.state === "simulated" ? "Simulated assurance context"
              : supporting.result.revision === "stale" ? "Supporting evidence matches this historical result"
              : "Supporting evidence matches this result"}
          </h3>
          {supporting.state === "unavailable" ? (
            <p className="sm">{supporting.reason}</p>
          ) : (
            <>
              <ul className="sm" style={{ margin: 0, paddingLeft: 18 }}>
                {supporting.result.checks.map((check) => (
                  <li key={check.id} data-testid={`supporting-${check.id}`}>{check.ok ? "Matches" : "Does not match"} · {check.label}</li>
                ))}
              </ul>
              {supporting.result.state === "matched" ? (
                <p className="xs mu" data-testid="supporting-outcomes">
                  {supporting.result.revision === "stale" ? "Recorded for the historical artifact. The selected model revision is stale. "
                    : supporting.result.revision === "unknown" ? "The owner did not report whether this revision is current. " : ""}
                  Owner-recorded outcomes · computation {supporting.result.states.computation.replaceAll("_", " ")},
                  proof {supporting.result.states.proof.replaceAll("_", " ")},
                  privacy {supporting.result.states.privacy.replaceAll("_", " ")},
                  review {supporting.result.states.review}.
                </p>
              ) : (
                <p className="xs mu">
                  {supporting.result.state === "simulated"
                    ? "The selected manifest requests simulation. This receipt establishes no formal privacy or proof assurance."
                    : "The returned outcomes were withheld because the records could not be bound to this result."}
                </p>
              )}
              <p className="xs mu" style={{ overflowWrap: "anywhere" }}>
                Selected run <code>{run.runId}</code> · artifact <code>{run.record.receipt?.artifact.id ?? "unknown"}</code>.
                Output receipt <code>{run.record.receipt?.id}</code> · execution evidence <code>{run.record.evidenceId}</code>.
              </p>
            </>
          )}
          <button type="button" className="btn s" onClick={() => { setSupporting({ state: "idle" }); opener.current?.focus(); }}>
            Close evidence and return to the answers
          </button>
        </section>
      )}
    </section>
  );
}
