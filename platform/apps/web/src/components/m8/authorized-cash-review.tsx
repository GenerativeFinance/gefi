"use client";

import { CashPolicyTerms } from "./cash-policy-terms";
import { ProjectQuestions, QuestionInbox } from "./project-questions";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";
import {
  cashCall,
  cashReviewStanding,
  checkCitations,
  checkSupportingEvidence,
  CLAIM_LABEL,
  evidenceRecord,
  privacyAnswers,
  receiptRecord,
  explanationResponse,
  recordedTime,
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
  runEntryFor,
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
import { ACCESS_CHECK_MS, accessGate, accessLostRecovery, projectAccess, runAccess, runWithheldRecovery, type RunAccess } from "@/lib/m8/cash-access-check";
import { approvedCashExport, hasCashExportScope } from "@/lib/m8/cash-approved-export";
import { API_BASE } from "@/lib/utils";
import { cashReferenceHref, cashReferenceLabel, recordedNumericsVersion } from "@/lib/m8/cash-reference";
import { notListedRecovery, parseReviewLink, reviewLinkFor, unconfirmedReviewRequest, type ReviewLink } from "@/lib/m8/cash-review-link";
import { chooseReview, newestFirst, requestKeys, withReview, type ListedReview } from "@/lib/m8/cash-review-list";
import { cashTiming } from "@/lib/m8/cash-timing";
import { compareCashRuns, verifyCashRunBytes, type CashRunComparison } from "@/lib/m8/cash-run-compare";
import { hasUnsentText, markSent, textIn } from "@/lib/m8/cash-unsent-text";
import { ModelActivationPanel } from "./model-activation-panel";
import { StatePanel } from "./state-panel";
import { AuthorizedCashEditor } from "./authorized-cash-editor";
import { CashReplayPanel } from "./cash-replay-panel";
import { useProjectLabels } from "./use-project-names";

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

/** #1559: the recalculated run read beside the open one. It is tied to the open run and removed with it. */
type Compared = { forRun: string; otherRun: string } & (
  | { state: "reading" }
  | { state: "unavailable"; reason: string }
  | { state: "ready"; other: { runId: string; manifestId: string; receiptSha: string; modelVersion: number }; result: CashRunComparison });

/** The stored bytes of one run, as the owner returns them. Shared by opening a run and by comparing it with another. */
async function fetchRunBytes(runId: string): Promise<{ ok: true; bytes: ArrayBuffer } | { ok: false; status: number; error: string }> {
  try {
    const response = await fetch(`${API_BASE}/v1/financial/cash-runs/${runId}/artifact`, { cache: "no-store" });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      return { ok: false, status: response.status, error: body?.error ?? "unknown" };
    }
    return { ok: true, bytes: await response.arrayBuffer() };
  } catch {
    return { ok: false, status: 0, error: "control_api_unavailable" };
  }
}

const statusText: Record<CashReview["effectiveStatus"], string> = {
  pending: "Pending · awaiting assigned reviewers",
  approved: "Approved · every assigned reviewer approved this exact result",
  rejected: "Rejected · a counted reviewer rejected this result",
  stale: "Stale · the result no longer matches the review",
};
const shortStatus: Record<CashReview["effectiveStatus"], string> = {
  pending: "Pending", approved: "Approved", rejected: "Rejected", stale: "Stale",
};
/** Pressing these recoveries leaves the open run and its forms in place. */
const KEEPS_FORMS = new Set<Recovery["kind"]>(["pending_approval", "invalid", "rejected", "unconfirmed_request", "choose_review"]);
/** The forms a change replaces: opening or requesting another review keeps the input-change form. */
const ALL_FORMS = "form[data-unsent]";
const REVIEW_FORMS = 'form[data-unsent^="review-"]';
const TARGET = { minHeight: 44 };

/** Current access to one project: the project list, and the run list that needs the same permissions as the figures. */
async function readProjectAccess(projectId: string, init?: RequestInit) {
  const [projects, runs] = await Promise.all([
    cashCall("/v1/financial/cash-projects", projectsResponse, init),
    projectId ? cashCall(`/v1/financial/cash-runs?projectId=${encodeURIComponent(projectId)}`, runsResponse, init) : null,
  ]);
  return projectAccess(projectId, projects, runs);
}

export function AuthorizedCashReview() {
  const [projects, setProjects] = useState<string[] | null>(null);
  const labels = useProjectLabels(projects);
  const [projectId, setProjectId] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [versionId, setVersionId] = useState("");
  const [exactCash, setExactCash] = useState<z.infer<typeof versionResponse>["exactCash"] | null>(null);
  const [activations, setActivations] = useState<z.infer<typeof versionResponse>["activations"] | null>(null);
  const [contexts, setContexts] = useState<Context[]>([]);
  const [runs, setRuns] = useState<z.infer<typeof runsResponse>["runs"]>([]);
  const [run, setRun] = useState<OpenRun | null>(null);
  const [review, setReview] = useState<CashReview | null>(null);
  const [compared, setCompared] = useState<Compared | null>(null);
  const comparison = useRef<HTMLHeadingElement>(null);
  /** The reader asked for the comparison, so its answer may take focus. A change made by the automatic access check may not. */
  const compareAsked = useRef(false);
  /** Every review the owner recorded for the opened run, newest first. */
  const [reviews, setReviews] = useState<ListedReview[]>([]);
  /** The reader asked for the request form although reviews exist. */
  const [asking, setAsking] = useState(false);
  const [openingReview, setOpeningReview] = useState("");
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingRun, setLoadingRun] = useState("");
  const recoveryRegion = useRef<HTMLElement>(null);
  const projectPicker = useRef<HTMLSelectElement>(null);
  const region = useRef<HTMLElement>(null);
  const reviewStatus = useRef<HTMLParagraphElement>(null);
  const reviewList = useRef<HTMLHeadingElement>(null);
  const requestButton = useRef<HTMLButtonElement>(null);
  const reviewersInput = useRef<HTMLInputElement>(null);
  const [focusReview, setFocusReview] = useState(0);
  /** The exact review a link names, until it is shown or the reader chooses another. */
  const namedReview = useRef("");
  const reviewAsked = useRef("");
  const [keys] = useState(() => requestKeys());
  /** A change of project, version, run or review that waits for the reader to decide about unsent text. */
  const [held, setHeld] = useState<{ what: string; go: () => void; from: HTMLElement } | null>(null);
  const discardDialog = useRef<HTMLDialogElement>(null);
  /** Project content is covered while the tab is away and until access is confirmed again. It stays mounted, so typed text survives. */
  const [cover, setCover] = useState<null | "checking" | "unanswered" | "retrying">(null);
  const [gate] = useState(accessGate);
  const awayFocus = useRef<HTMLElement | null>(null);
  const manualCheck = useRef(false);
  /** The next recovery comes from an automatic check: announce it without taking focus. */
  const quiet = useRef(false);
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
    if (quiet.current) { quiet.current = false; return; }
    const active = document.activeElement;
    if (acted.current || (active && active !== document.body && active !== document.documentElement)) recoveryRegion.current?.focus();
  }, [recovery]);

  /** Removes everything read for the project, and with it any unsent text. */
  const clearScoped = useCallback(() => {
    selection.current++; opening.current = ""; namedReview.current = ""; keys.clear();
    setLoadingRun(""); setBusy(false); setHeld(null); setMessage(""); setOpeningReview(""); setAsking(false);
    setRun(null); setCompared(null); setReview(null); setReviews([]); setActivations(null); setVersions([]); setContexts([]); setRuns([]); setExactCash(null); setVersionId("");
  }, [keys]);

  const fail = useCallback((status: number, error: string, clear = false, operation: "read" | "decision" = "read") => {
    const next = recoveryFor(status, error, projectId || undefined, operation);
    // A refused read means the user is no longer authorized to see the values shown earlier.
    if (clear || next.kind === "access_revoked" || next.kind === "decision_not_authorized" || next.kind === "sign_in") clearScoped();
    setRecovery(next);
  }, [projectId, clearScoped]);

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
    // The run list holds at most 100 runs, so an unlisted run is still asked for by its ID.
    void openRun(link.run, contexts, runs, link.review);
  }
  // Keep the address in step with what is selected, so a reload reopens the same objects.
  useEffect(() => {
    if (pending.current) return;
    const query = reviewLinkFor({ project: projectId, version: versionId, run: run?.runId,
      review: review?.reviewId ?? namedReview.current }, opening.current);
    if (window.location.search !== query) window.history.replaceState(window.history.state, "", window.location.pathname + query);
  }, [projectId, versionId, loadingRun, run?.runId, review?.reviewId]);

  function clearReviews(named = "") {
    namedReview.current = named; reviewAsked.current = "";
    setReviews([]); setAsking(false); setOpeningReview("");
  }

  async function chooseProject(id: string) {
    const epoch = ++selection.current;
    setLoadingRun(""); setBusy(false);
    opening.current = ""; clearReviews(); setLoadedProject(""); setLoadedVersion(""); setProjectId(id); setVersionId(""); setExactCash(null); setActivations(null); setRun(null); setReview(null); setRecovery(null); setMessage(""); setRuns([]);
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
    opening.current = ""; clearReviews(); setLoadedVersion(""); setVersionId(id); setExactCash(null); setActivations(null); setRun(null); setReview(null); setRecovery(null); setMessage("");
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
    reviewAsked.current = reviewId;
    const current = await cashCall(`/v1/financial/cash-runs/${runId}/reviews/${reviewId}`, reviewResponse);
    if (opening.current !== runId || selection.current !== epoch || reviewAsked.current !== reviewId) return;
    if (!current.ok) return fail(current.status, current.error);
    if (current.data.runId !== runId || current.data.reviewId !== reviewId || current.data.projectId !== projectId)
      return fail(502, "unexpected_response_shape", true);
    showReview(current.data);
    return current.data;
  }

  /** The one place a review is put on the page, so the list, the address and the open review agree. */
  function showReview(read: CashReview) {
    namedReview.current = ""; reviewAsked.current = read.reviewId;
    // A request whose answer was lost turned out to be recorded: the same words may now ask for another review.
    keys.seen(read);
    setReview(read); setReviews((listed) => withReview(listed, read)); setAsking(false);
  }

  async function openReview(reviewId: string) {
    if (!run) return;
    const epoch = selection.current;
    setBusy(true); setRecovery(null); setMessage(""); setOpeningReview(reviewId);
    const opened = await readReview(run.runId, reviewId, epoch);
    if (selection.current !== epoch) return;
    setBusy(false); setOpeningReview("");
    if (opened) setFocusReview((n) => n + 1);
  }
  useEffect(() => { if (focusReview) reviewStatus.current?.focus(); }, [focusReview]);

  // The button that asked for the form is replaced by it.
  useEffect(() => { if (asking) reviewersInput.current?.focus(); }, [asking]);

  /** The owner refused one run. Project access is read again before deciding whether only this run is withheld. */
  async function refusedRun(runId: string, status: number, error: string, epoch: number) {
    const access = await readProjectAccess(projectId);
    if (opening.current !== runId || selection.current !== epoch) return;
    if (access.state === "signed_out") return fail(access.status, access.error, true);
    if (access.state !== "granted") return fail(status, error, true);
    setRun(null); setReview(null); clearReviews();
    if (access.runs) setRuns(access.runs);
    // A run of a project this reader cannot open reads the same as an unknown run.
    setRecovery(error === "cash_project_permission_required" ? notListedRecovery("run", runId, projectId) : runWithheldRecovery(runId, projectId, "refused"));
  }

  async function openRun(runId: string, availableContexts = contexts, availableRuns = runs, linkedReview = "") {
    pending.current = null;
    const epoch = ++selection.current;
    opening.current = runId;
    setLoadingRun(runId); setBusy(false);
    setRecovery(null); setReview(null); setRun(null); setMessage(""); clearReviews(linkedReview);
    const superseded = () => opening.current !== runId || selection.current !== epoch;
    try {
      const record = await cashCall(`/v1/financial/cash-runs/${runId}`, runResponse);
      if (superseded()) return;
      if (!record.ok) {
        if (record.status === 404) return setRecovery(notListedRecovery("run", runId, projectId));
        if (record.status === 403) return await refusedRun(runId, record.status, record.error, epoch);
        return fail(record.status, record.error);
      }
      if (record.data.runId !== runId) return fail(502, "unexpected_response_shape", true);
      const own = runEntryFor(record.data, projectId);
      if (own.state === "other_project") return setRecovery(notListedRecovery("run", runId, projectId));
      const receipt = record.data.receipt;
      let listed = availableRuns.find((candidate) => candidate.runId === runId);
      if (!listed) {
        // A recalculation may be newer than the list; an older run may be outside it. The run's own record names it either way.
        const fresh = await cashCall(`/v1/financial/cash-runs?projectId=${encodeURIComponent(projectId)}`, runsResponse);
        if (superseded()) return;
        if (!fresh.ok && (fresh.status === 401 || fresh.status === 403)) return fail(fresh.status, fresh.error, true);
        if (fresh.ok) setRuns(fresh.data.runs);
        listed = (fresh.ok ? fresh.data.runs.find((candidate) => candidate.runId === runId) : undefined) ?? (own.state === "found" ? own.entry : undefined);
      }
      if (!listed)
        return setRecovery({ kind: "not_found", title: "This run could not be matched to the selected project",
          detail: "The owner's record does not name the run's project, model and scenario. Nothing from it is shown.", action: "Reload the project" });
      if (!receipt || record.data.wire.status !== "passed")
        return setRecovery({ kind: "not_found", title: "No exact result was recorded for this run",
          detail: `The run's status is ${record.data.wire.status}; there are no result bytes to review.`, action: "Choose another run" });
      const fetched = await fetchRunBytes(runId);
      if (superseded()) return;
      if (!fetched.ok) {
        if (fetched.status === 403) return await refusedRun(runId, 403, fetched.error, epoch);
        return fail(fetched.status, fetched.error);
      }
      const bytes = fetched.bytes;
      const verified = await verifyCashRunBytes(runId, projectId, record.data, bytes);
      if (superseded()) return;
      if (!verified.ok && verified.kind === "integrity")
        return setRecovery({ kind: "integrity", title: "Result bytes do not match the receipt",
          detail: "The displayed result was withheld because its SHA-256 differs from the run receipt.", action: "Reload the run" });
      if (!verified.ok) return fail(502, "unexpected_response_shape", true);
      const document = verified.document;
      const context = recordedCashContext(projectId, listed, record.data, verified.result, availableContexts);
      // The explanation is resolved against these verified bytes; a statement with any unmatched citation is withheld.
      let explained: Explained;
      const explanation = await cashCall(`/v1/financial/cash-runs/${runId}/explanations/first-shortfall`, explanationResponse);
      if (superseded()) return;
      if (!explanation.ok) {
        if (explanation.status === 403) return await refusedRun(runId, explanation.status, explanation.error, epoch);
        if (explanation.status === 401) return fail(explanation.status, explanation.error);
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
        periods: verified.result.periods, artifactVerified: true, revision: record.data.revision ?? null, explained,
        record: record.data, text: verified.text, document });
      const recorded = await cashCall(`/v1/financial/cash-runs/${runId}/reviews`, reviewsResponse);
      if (superseded()) return;
      if (!recorded.ok) {
        if (recorded.status === 403) return await refusedRun(runId, recorded.status, recorded.error, epoch);
        return fail(recorded.status, recorded.error);
      }
      setReviews(newestFirst(recorded.data.reviews));
      const choice = chooseReview(recorded.data.reviews, linkedReview);
      if (choice.state === "open") await readReview(runId, choice.reviewId, epoch);
      else if (choice.state === "unlisted") setRecovery(notListedRecovery("review", choice.reviewId, projectId));
    } catch {
      if (!superseded()) fail(502, "unexpected_response_shape", true);
    } finally {
      if (!superseded()) setLoadingRun("");
    }
  }

  async function openCalculatedRun(runId: string) {
    const epoch = ++selection.current;
    opening.current = runId; setLoadingRun(runId); setRun(null); setReview(null); clearReviews();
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

  /**
   * Reads the run that recalculated the open one and shows the two side by side. The open result stays open. The second
   * run passes the same record, digest, identity and project checks; a refusal goes through the page's access handling.
   */
  async function compareWith(otherId: string) {
    if (!run) return;
    const from = run, epoch = selection.current;
    const stale = () => selection.current !== epoch || opening.current !== from.runId;
    const base = { forRun: from.runId, otherRun: otherId };
    const unavailable = (reason: string) => { if (!stale()) setCompared({ ...base, state: "unavailable", reason }); };
    const refused = async (status: number, error: string) => {
      if (status === 401) return fail(status, error);
      const access = await readProjectAccess(projectId);
      if (stale()) return;
      if (access.state === "signed_out") return fail(access.status, access.error, true);
      // Access to the project is gone: both results go, exactly as when the open run itself is refused.
      if (access.state === "lost") { clearScoped(); return setRecovery(accessLostRecovery(projectId)); }
      if (access.state !== "granted") return unavailable(`The owner did not return run ${otherId} (${error}), and your access could not be confirmed. Nothing from the other run is shown.`);
      unavailable(`The owner did not return run ${otherId} (${error}). Your access to this project still stands, so the result above stays open. Nothing from the other run is shown.`);
    };
    compareAsked.current = true;
    setCompared({ ...base, state: "reading" });
    try {
      const record = await cashCall(`/v1/financial/cash-runs/${otherId}`, runResponse);
      if (stale()) return;
      if (!record.ok) {
        if ([401, 403, 404].includes(record.status)) return await refused(record.status, record.error);
        return unavailable(`Run ${otherId} could not be read (${record.error}). The result above is unchanged.`);
      }
      const own = runEntryFor(record.data, projectId);
      if (record.data.runId !== otherId || own.state !== "found" || own.entry.modelId !== from.context.modelId || own.entry.scenarioId !== from.context.scenarioId)
        return unavailable(`The owner's record does not show run ${otherId} as a run of this project, model and scenario. Nothing from it is shown.`);
      if (!record.data.receipt || record.data.wire.status !== "passed")
        return unavailable(`Run ${otherId} has no exact result to compare (status ${record.data.wire.status}).`);
      const fetched = await fetchRunBytes(otherId);
      if (stale()) return;
      if (!fetched.ok) {
        if ([401, 403, 404].includes(fetched.status)) return await refused(fetched.status, fetched.error);
        return unavailable(`The result bytes of run ${otherId} could not be read (${fetched.error}). The result above is unchanged.`);
      }
      const verified = await verifyCashRunBytes(otherId, projectId, record.data, fetched.bytes);
      if (stale()) return;
      if (!verified.ok) return unavailable(verified.kind === "integrity"
        ? `The result bytes of run ${otherId} do not match its receipt, so nothing from it is shown.`
        : `The result bytes of run ${otherId} name another run, manifest or project, so nothing from it is shown.`);
      const modelVersion = record.data.revision?.used.modelVersion ?? record.data.input?.modelVersion ?? null;
      if (modelVersion === null) return unavailable(`The owner did not report which model version run ${otherId} used.`);
      setCompared({ ...base, state: "ready",
        other: { runId: otherId, manifestId: record.data.manifest.manifestId, receiptSha: record.data.receipt.artifact.sha256, modelVersion },
        result: compareCashRuns(
          { runId: from.runId, modelVersion: from.modelVersion, currency: from.context.currency, minorDigits: from.context.minorDigits, periods: from.periods, document: from.document },
          { runId: otherId, modelVersion, currency: verified.result.currency, minorDigits: verified.result.minorDigits, periods: verified.result.periods, document: verified.document }) });
    } catch {
      unavailable(`Run ${otherId} returned a response this page cannot read. The result above is unchanged.`);
    }
  }
  // A comparison belongs to the open run: when that run is closed, cleared or replaced, the second result goes with it.
  useEffect(() => { setCompared((now) => (now && now.forRun === run?.runId ? now : null)); }, [run]);
  const comparedState = compared?.state;
  useEffect(() => {
    if (comparedState !== "ready" && comparedState !== "unavailable") return;
    if (compareAsked.current) comparison.current?.focus();
    compareAsked.current = false;
  }, [comparedState]);

  async function requestReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run) return;
    const form = new FormData(event.currentTarget);
    const requestedFor = run.runId;
    const reviewerIds = String(form.get("reviewers") ?? "").split(/[\s,]+/).filter(Boolean);
    const reason = String(form.get("reason") ?? "").trim();
    const epoch = selection.current;
    setBusy(true); setRecovery(null);
    const created = await cashCall(`/v1/financial/cash-runs/${run.runId}/reviews`, reviewResponse, {
      method: "POST", headers: { "content-type": "application/json", "idempotency-key": keys.keyFor(requestedFor, reviewerIds, reason, reviews.map((item) => item.reviewId)) },
      body: JSON.stringify({ reviewerIds, reason }),
    });
    const confirmed = created.ok && created.data.runId === requestedFor && created.data.projectId === projectId;
    if (confirmed) keys.confirmed(requestedFor, reviewerIds, reason);
    if (selection.current !== epoch || opening.current !== run.runId) return;
    setBusy(false);
    if (!created.ok) {
      if (created.status === 0 || created.status >= 500) return setRecovery(unconfirmedReviewRequest(created.error));
      return fail(created.status, created.error);
    }
    if (created.data.runId !== run.runId || created.data.projectId !== projectId)
      return fail(502, "unexpected_response_shape", true);
    showReview(created.data);
    setFocusReview((n) => n + 1);
    setMessage(`Review ${created.data.reviewId} requested for run ${run.runId}.`);
  }

  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run || !review) return;
    const element = event.currentTarget, typed = textIn(element);
    const form = new FormData(element);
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
    markSent(element, typed);
    showReview(decided.data);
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
      showReview(current.data);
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
    if (recovery.kind === "stale_review") { setReview(null); setAsking(true); setRecovery(null); return; }
    if (recovery.kind === "unconfirmed_request") { setRecovery(null); requestButton.current?.focus(); return; }
    if (recovery.kind === "choose_review") { setRecovery(null); reviewList.current?.focus(); return; }
    if (recovery.kind === "integrity" && run) return openRun(run.runId);
    setRecovery(null);
  }

  /** Runs a change now, or asks first when it would discard text the reader has not sent. */
  function ask(what: string, from: HTMLElement, go: () => void, forms = ALL_FORMS) {
    if (!hasUnsentText(region.current?.querySelectorAll<HTMLFormElement>(forms) ?? [])) return go();
    setHeld({ what, from, go });
  }
  useEffect(() => {
    const dialog = discardDialog.current;
    if (held) { if (!dialog?.open) dialog?.showModal(); }
    else if (dialog?.open) dialog.close();
  }, [held]);
  function settleHeld(discard: boolean) {
    if (!held) return;
    discardDialog.current?.close();
    held.from.focus();
    setHeld(null);
    if (discard) held.go();
  }

  /** What the page holds now, for a check that finishes later. */
  const latest = useRef({ projects, projectId, run, held, compared, loaded: false });
  /**
   * Reads access again after an absence. It never reopens the run, because that would remount the forms and lose typed text,
   * and it leaves a request in flight alone unless access is gone.
   */
  async function recheck(manual: boolean) {
    const check = gate.begin();
    if (check === null) return;
    manualCheck.current = manual;
    setCover(manual ? "retrying" : "checking");
    const before = latest.current;
    // Nothing of a project has been read yet; the first read decides by itself.
    if (!before.projects) { if (gate.finish(check, true)) setCover(null); return; }
    const access = await readProjectAccess(before.projectId, { signal: AbortSignal.timeout(ACCESS_CHECK_MS) });
    if (!gate.isCurrent(check)) return;
    let runState: RunAccess = "kept";
    let checked: string | undefined;
    if (access.state === "granted") {
      // A run that finished loading during the check is checked too, once.
      for (let pass = 0; pass < 2 && runState === "kept"; pass++) {
        const open = latest.current.run;
        if (!open || open.runId === checked) break;
        checked = open.runId;
        runState = runAccess(open, latest.current.projectId, await cashCall(`/v1/financial/cash-runs/${open.runId}`, runResponse,
          { signal: AbortSignal.timeout(ACCESS_CHECK_MS) }));
        if (!gate.isCurrent(check)) return;
        // The answer describes a run that is no longer open: it decides nothing about the one that is.
        if (runState !== "signed_out" && latest.current.run?.runId !== open.runId) runState = "kept";
      }
    }
    // The run shown beside the open one is checked too. Losing it removes the comparison, not the open result.
    const beside = latest.current.compared;
    let besideLost = false;
    if (access.state === "granted" && runState === "kept" && beside?.state === "ready") {
      const besideState = runAccess(beside.other, latest.current.projectId, await cashCall(`/v1/financial/cash-runs/${beside.other.runId}`, runResponse,
        { signal: AbortSignal.timeout(ACCESS_CHECK_MS) }));
      if (!gate.isCurrent(check)) return;
      if (besideState === "signed_out") runState = "signed_out";
      else besideLost = besideState !== "kept";
    }
    const now = latest.current;
    const unchecked = !!now.run && now.run.runId !== checked;
    if (access.state === "unanswered" || runState === "unanswered" || (access.state === "granted" && runState === "kept" && unchecked)) {
      if (gate.finish(check, false)) setCover("unanswered");
      return;
    }
    gate.finish(check, true);
    setCover(null);
    if (access.state === "signed_out" || runState === "signed_out") {
      quiet.current = !manual;
      return access.state === "signed_out" ? fail(access.status, access.error, true) : fail(401, "unauthorized", true);
    }
    if (access.state === "lost" || (now.projectId && !access.projectIds.includes(now.projectId))) {
      // After an earlier refusal nothing is left to remove, and its recovery is still on the page.
      if (!now.loaded && !now.run && recovery) return;
      quiet.current = !manual;
      clearScoped();
      if (!now.projectId) setProjects([]);
      return setRecovery(accessLostRecovery(now.projectId));
    }
    setProjects(access.projectIds);
    if (besideLost && beside) setCompared((shown) => (shown?.state === "ready" && shown.otherRun === beside.otherRun
      ? { forRun: shown.forRun, otherRun: shown.otherRun, state: "unavailable", reason: `Your access to run ${shown.otherRun} could not be confirmed after you came back, so its figures were removed. The result above is unchanged.` }
      : shown));
    if (access.runs && now.projectId === before.projectId) setRuns(access.runs);
    if (runState !== "kept" && now.run) {
      quiet.current = !manual;
      selection.current++;
      setBusy(false); setLoadingRun(""); setMessage(""); setRun(null); setReview(null); clearReviews();
      setRecovery(runWithheldRecovery(now.run.runId, now.projectId, runState === "changed" ? "changed" : "refused"));
    }
  }
  const recheckNow = useRef(recheck);
  useEffect(() => {
    latest.current = { projects, projectId, run, held, compared, loaded: versions.length > 0 || runs.length > 0 || contexts.length > 0 };
    recheckNow.current = recheck;
  });
  useEffect(() => {
    function leave() {
      const active = document.activeElement;
      // An open question is closed as "keep": focus belongs to the control that raised it.
      if (gate.leave()) awayFocus.current = latest.current.held?.from ?? (region.current?.contains(active) ? active as HTMLElement : null);
      // Committed before the page is frozen or painted again, so an earlier value cannot flash on return.
      flushSync(() => { setHeld(null); setCover("checking"); });
    }
    const onVisibility = () => { if (document.visibilityState === "visible") void recheckNow.current(false); else leave(); };
    const onRestore = (event: PageTransitionEvent) => { if (event.persisted) void recheckNow.current(false); };
    if (document.visibilityState === "hidden") { gate.leave(); setCover("checking"); }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", onRestore);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", onRestore);
    };
  }, [gate]);
  // Give focus back to the control the reader left; the automatic check moves it nowhere else.
  useEffect(() => {
    if (cover) return;
    const left = awayFocus.current, manual = manualCheck.current;
    awayFocus.current = null; manualCheck.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    if (left?.isConnected) left.focus({ preventScroll: true });
    else if (manual) projectPicker.current?.focus();
  }, [cover]);

  const closing = run?.periods.at(-1);
  const exportAvailable = run && review && approvedCashExport(review, { projectId, runId: run.runId, receiptSha: run.receiptSha });
  const standing = review && cashReviewStanding(review);
  const counted = review?.decisions.filter((decision) => decision.counted && decision.decision === "approve").length ?? 0;

  return (
    <section ref={region} className="col" aria-label="Authorized cash result review"
      onClickCapture={() => { acted.current = true; }} onChangeCapture={() => { acted.current = true; }}>
      {cover && (
        <section className="st" aria-label="Access check">
          <p role="status" className="sm">{cover === "unanswered"
            ? "Your access could not be checked. The project stays hidden. Text you typed is kept."
            : "Checking your current access before showing this project again…"}</p>
          {cover !== "checking" && (
            <button type="button" className="btn" style={TARGET} onClick={() => void recheck(true)}>Check access again</button>
          )}
        </section>
      )}
      <dialog ref={discardDialog} className="report-dialog" aria-labelledby="discard-text-title" aria-describedby="discard-text-detail"
        onCancel={(event) => { event.preventDefault(); settleHeld(false); }}>
        <h2 id="discard-text-title" className="b">Discard the text you have not sent?</h2>
        <p id="discard-text-detail" className="sm">You typed text for an input change or a review of this run. It is only on this page. To {held?.what ?? "continue"}, the page must remove it.</p>
        <div className="row dialog-actions" style={{ flexWrap: "wrap", gap: 8 }}>
          <button type="button" className="btn p" onClick={() => settleHeld(false)}>Keep my text</button>
          <button type="button" className="btn" onClick={() => settleHeld(true)}>Discard and switch</button>
        </div>
      </dialog>
      <div data-testid="project-content" style={{ display: cover ? "none" : "contents" }}>
      {recovery && (
        <section ref={recoveryRegion} tabIndex={-1} role="alert" className={`st ${recovery.kind === "pending_approval" ? "warn" : "err"}`}
          aria-label="Recovery">
          <h2 className="sm b">{recovery.title}</h2>
          <p className="sm mu">{recovery.detail}</p>
          {recovery.kind === "pending_approval" && review && (
            <p className="sm">{counted} of {review.reviewerIds.length} assigned reviewers have a counted approval.</p>
          )}
          <button type="button" className="btn s" style={TARGET} onClick={(event) => {
            if (KEEPS_FORMS.has(recovery.kind)) void recover();
            else if (recovery.kind === "stale_review") ask("request a new review", event.currentTarget, () => void recover(), REVIEW_FORMS);
            else ask(recovery.kind === "integrity" ? "reload the run" : "reload the project", event.currentTarget, () => void recover());
          }}>{recovery.action}</button>
        </section>
      )}
      <QuestionInbox />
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
            <select ref={projectPicker} className="btn" value={projectId} style={TARGET} onChange={(event) => {
              const id = event.target.value;
              ask(id ? `open project ${id}` : "close this project", event.target, () => { pending.current = null; void chooseProject(id); });
            }}>
              <option value="">Choose a project</option>
              {projects.map((id) => <option key={id} value={id}>{labels.label(id)}</option>)}
            </select>
          </label>
        )}
        {projectId && (
          <label className="col sm">
            Returned model version
            <select className="btn" value={versionId} style={TARGET} onChange={(event) => {
              const id = event.target.value;
              ask(id ? `open model version ${id}` : "close this model version", event.target, () => { pending.current = null; void chooseVersion(id); });
            }}>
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
        {projectId && (runs.length > 0 || run) && <>
          <h3 className="b">Recorded project results</h3>
          <p className="sm">Historical results can be reviewed even when new calculations are unavailable. Opening a run checks current access and verifies its original version and currency against the recorded bytes.</p>
          <p className="sm">Newest first. Shows up to 100 of the latest runs you can read. A link to an older run still opens it.</p>
          {run && !runs.some((candidate) => candidate.runId === run.runId) && (
            <p className="sm" data-testid="run-outside-list">Run <code>{run.runId}</code> is open below. It is not in this list.</p>
          )}
          {runs.length > 0 && <ul className="col" aria-label="Recorded runs">
            {runs.map((candidate) => {
              const context = contexts.find((item) => item.modelId === candidate.modelId && item.scenarioId === candidate.scenarioId);
              return (
                <li key={candidate.runId}>
                  <button type="button" className="btn wrap" style={TARGET} aria-pressed={run?.runId === candidate.runId}
                    onClick={(event) => ask(`open run ${candidate.runId}`, event.currentTarget, () => void openRun(candidate.runId))}>
                    Open run {candidate.runId} · {context?.modelName ?? `Model ${candidate.modelId}`} · {context?.scenarioName ?? `Scenario ${candidate.scenarioId}`} · {candidate.status}
                  </button>
                </li>
              );
            })}
          </ul>}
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
          <CashReferenceLink document={run.document} />
          <div className="g3">
          <TimingTiles run={run} />
          <div className="kpi">
            <div className="kl">Closing cash · period ending {closing.endExclusive} (exclusive)</div>
            <div className="kv" data-testid="authorized-closing">{formatMinor(closing.closingMinor, run.context.minorDigits, run.context.currency)}</div>
          </div>
          </div>
          <TimingNotes run={run} />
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
        <RevisionPanel run={run} onOpen={(id, from) => ask(`open run ${id}`, from, () => void openRun(id))}
          comparing={compared?.forRun === run.runId && compared.state === "reading"} onCompare={(id) => void compareWith(id)} />
      )}
      {run && compared && compared.forRun === run.runId && compared.state !== "reading" && <ComparisonPanel run={run} compared={compared} heading={comparison} />}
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
      {run && <PrivacyPanel key={`${projectId}:${run.runId}:${run.receiptSha}`} run={run} projectId={projectId} review={review} reviewsListed={reviews.length} />}
      {run && (
        <section className="card col" aria-label="Review of this result">
          <h2 className="b">6 · Review and approved export</h2>
          <p className="sm">Project <b>{projectId}</b> · run <code>{run.runId}</code> · model version {run.modelVersion}.</p>
          <p className="sm">The approved JSON includes every field listed under <a href="#privacy-heading">What does the export contain?</a> Field selection is fixed to the recorded result. A separate supporting-evidence export is unavailable.</p>
          {reviews.length > 0 && <>
            <h3 className="sm b" ref={reviewList} tabIndex={-1}>Every review of this run · {reviews.length}</h3>
            <ul className="col" aria-label="Reviews of this run" style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }}>
              {reviews.map((item) => (
                <li key={item.reviewId}>
                  <button type="button" className="btn wrap" style={TARGET} aria-pressed={review?.reviewId === item.reviewId} disabled={busy || !!loadingRun}
                    onClick={(event) => review?.reviewId === item.reviewId ? void openReview(item.reviewId)
                      : ask(`open review ${item.reviewId}`, event.currentTarget, () => void openReview(item.reviewId), REVIEW_FORMS)}>
                    Open review {item.reviewId} · {shortStatus[item.effectiveStatus]} · requested {item.createdAt?.replace("T", " ").replace(/(\.\d+)?Z$/, " UTC") ?? "at an unreported time"}
                  </button>
                </li>
              ))}
            </ul>
            {openingReview && <p className="sm" role="status">Reading review {openingReview}…</p>}
          </>}
          {loadingRun ? <p className="sm" role="status">Reading the current review before enabling review actions…</p> : !review && reviews.length > 0 && !asking ? (
            <div className="col">
              <p className="sm">No review is open. Choose one above, or request a new one.</p>
              <button type="button" className="btn" style={{ ...TARGET, alignSelf: "flex-start" }} onClick={() => setAsking(true)}>Request a new review</button>
            </div>
          ) : !review ? (
            <form className="col" data-unsent="review-request" onSubmit={(event) => void requestReview(event)}>
              <p className="sm">Approved export unavailable. Request a review from independent project reviewers.</p>
              <label className="col sm">
                Reviewer member IDs (comma or space separated)
                <input ref={reviewersInput} className="btn" style={TARGET} name="reviewers" required />
              </label>
              <label className="col sm">
                Reason for review
                <input className="btn" style={TARGET} name="reason" required maxLength={2048} />
              </label>
              <button ref={requestButton} type="submit" className="btn p wrap" style={TARGET} disabled={busy}>Request review of run {run.runId}</button>
            </form>
          ) : (
            <>
              <p className="sm" data-testid="review-status" ref={reviewStatus} tabIndex={-1}>
                <b>{standing?.headline ?? statusText[review.effectiveStatus]}</b> · review <code>{review.reviewId}</code>
              </p>
              {standing && <div className="col sm" data-testid="review-not-counted">{standing.detail.map((line) => <p key={line}>{line}</p>)}</div>}
              <p className="xs mu">Status as of the last owner response; it is re-read before every download.</p>
              <ul className="sm" aria-label="Assigned reviewers">
                {review.reviewerIds.map((id) => {
                  const decision = review.decisions.find((item) => item.reviewerId === id);
                  return (
                    <li key={id}>
                      <code>{id}</code> · {decision ? `${decision.decision}${decision.counted ? "" : " (not counted: authority no longer current)"} · ${recordedTime(decision.createdAt)} · ${decision.reason}` : "no decision yet"}
                    </li>
                  );
                })}
              </ul>
              {review.effectiveStatus === "pending" && standing?.open !== false && (
                <form key={review.reviewId} className="col" data-unsent="review-decision" onSubmit={(event) => void decide(event)}>
                  <fieldset className="col sm" aria-describedby="cash-decision-limits">
                    <legend>Record your decision (assigned reviewers only)</legend>
                    <label className="row" style={TARGET}><input type="radio" name="decision" value="approve" required /> Approve this exact result</label>
                    <label className="row" style={TARGET}><input type="radio" name="decision" value="reject" /> Reject</label>
                    <label className="col">Decision reason<input className="btn" style={TARGET} name="decisionReason" required maxLength={2048} /></label>
                    <p id="cash-decision-limits">Approve is unconditional. This service has no conditional approval: a condition written in the reason is kept as text and is not checked. If a condition must be met first, do not approve yet.</p>
                  </fieldset>
                  <button type="submit" className="btn" style={TARGET} disabled={busy}>Record decision</button>
                </form>
              )}
              {review.effectiveStatus === "stale" || review.effectiveStatus === "rejected" ? (
                <button type="button" className="btn" style={TARGET} onClick={() => { setReview(null); setAsking(true); }}>Request a new review</button>
              ) : exportAvailable ? (
                <button type="button" className="btn p" style={TARGET} disabled={busy} onClick={() => void download()}>
                  Download approved bytes
                </button>
              ) : review.effectiveStatus === "pending" ? (
                <>
                  {standing && (
                    <button type="button" className="btn" style={TARGET} disabled={busy}
                      onClick={(event) => ask("request a new review", event.currentTarget, () => { setReview(null); setAsking(true); }, REVIEW_FORMS)}>
                      Request a new review
                    </button>
                  )}
                  <p className="sm">Approved export unavailable while review is pending.</p>
                  <button type="button" className="btn" style={TARGET} disabled={busy} onClick={() => void checkExportApproval()}>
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
      {run && !loadingRun && <ProjectQuestions key={`${projectId}:${run.runId}:questions`} projectId={projectId} type="cash_result" id={run.runId} />}
      {run && !loadingRun && <CashReplayPanel runId={run.runId} receiptSha={run.receiptSha} />}
      {message && <p role="status" className="sm">{message}</p>}
      </div>
    </section>
  );
}

/** Help for the exact calculation version in the verified bytes. A new tab keeps unsent text; the link names no run or project. */
function CashReferenceLink({ document }: { document: Record<string, unknown> }) {
  const version = recordedNumericsVersion(document);
  const href = cashReferenceHref(version);
  if (!version) return <p className="sm">This result does not name its calculation version, so no reference is linked.</p>;
  if (!href) return <p className="sm">No reference exists for calculation version {version}.</p>;
  return (
    <p className="sm">
      <a href={href} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", ...TARGET }}>{cashReferenceLabel(version)}</a>
    </p>
  );
}

/** First date below zero and lowest dated balance, beside the closing cash, so a recovery at the end hides neither. */
function TimingTiles({ run }: { run: OpenRun }) {
  const timing = cashTiming(run.document);
  const money = (minor: string) => formatMinor(minor, run.context.minorDigits, run.context.currency);
  const below = timing.state === "read" ? timing.firstBelowZero : { state: "withheld" as const, reason: timing.reason };
  return (
    <>
      <div className="kpi" data-testid="cash-first-below-zero">
        <div className="kl">First date with a balance below zero · {run.context.currency}</div>
        <div className="kv">{below.state === "withheld" ? "Unavailable" : below.first?.date ?? "None in this run"}</div>
        <div className="ks">{below.state === "withheld" ? below.reason : below.first ? `Balance ${money(below.first.closingMinor)}` : "No recorded balance is below zero"}</div>
      </div>
      <div className="kpi" data-testid="cash-lowest">
        <div className="kl">Lowest dated balance · {run.context.currency}</div>
        <div className="kv">{timing.state === "read" ? money(timing.lowest.closingMinor) : "Unavailable"}</div>
        <div className="ks">{timing.state === "read" ? `First reached on ${timing.lowest.date}` : timing.reason}</div>
      </div>
    </>
  );
}

function TimingNotes({ run }: { run: OpenRun }) {
  const timing = cashTiming(run.document);
  if (timing.state !== "read") return null;
  const threshold = (run.document.input as { thresholdMinor?: unknown } | undefined)?.thresholdMinor;
  const other = typeof threshold === "string" && /^-?[1-9][0-9]*$/.test(threshold) ? threshold : null;
  return (
    <div className="col sm" data-testid="cash-timing-notes" style={{ gap: 6 }}>
      <p>These dates cover this run only: {timing.startDate} up to, but not including, {timing.endExclusive}. A dated balance can fall inside a month.</p>
      {timing.zeroOrBelow && (
        <p>The producer records its first zero-cash date as {timing.zeroOrBelow}. That date includes cash of exactly zero.
          {timing.zeroFirst ? " Cash is exactly zero on that date, and zero is not below zero." : ""}</p>
      )}
      {other && (
        <p>This run also has a cash threshold of {formatMinor(other, run.context.minorDigits, run.context.currency)}. The date below that threshold answers a different question.{" "}
          <a href="#shortfall-heading">When did cash first cross the threshold?</a></p>
      )}
    </div>
  );
}

function RevisionPanel({ run, onOpen, comparing, onCompare }: {
  run: OpenRun; onOpen: (runId: string, from: HTMLElement) => void; comparing: boolean; onCompare: (runId: string) => void;
}) {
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
                <button type="button" className="btn s wrap" style={TARGET} onClick={(event) => onOpen(revision.recalculation!.runId!, event.currentTarget)}>
                  Open recalculated run {revision.recalculation.runId}
                </button>{" "}
                <button type="button" className="btn s wrap" style={TARGET} disabled={comparing} data-testid="compare-recalculated"
                  onClick={() => onCompare(revision.recalculation!.runId!)}>
                  {comparing ? "Reading the recalculated run…" : "Compare with the recalculated run"}
                </button>{" "}
                <span className="xs mu">Comparing keeps this result open. Opening replaces it.</span>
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

/** #1559: the open result beside the run that recalculated it. Two calculations with different inputs; nothing here is an outcome. */
function ComparisonPanel({ run, compared, heading }: {
  run: OpenRun; compared: Exclude<Compared, { state: "reading" }>; heading: React.RefObject<HTMLHeadingElement | null>;
}) {
  const result = compared.state === "ready" ? compared.result : null;
  const money = (minor: string) => formatMinor(minor, run.context.minorDigits, run.context.currency);
  const changes = run.revision?.changedAssumptions;
  return (
    <section className="card col" aria-labelledby="comparison-heading" data-testid="run-comparison" style={{ minWidth: 0 }}>
      <h2 className="b" id="comparison-heading" ref={heading} tabIndex={-1}>
        {result?.state === "compared" ? "This result beside its recalculated run" : "Comparison with the recalculated run is unavailable"}
      </h2>
      {compared.state === "unavailable" && <p className="st err sm" data-testid="comparison-unavailable">{compared.reason}</p>}
      {compared.state === "ready" && result?.state === "refused" && (
        <p className="st err sm" data-testid="comparison-unavailable">
          The two runs cannot be compared period by period. {result.reason} No difference is shown. The result above is unchanged.
        </p>
      )}
      {compared.state === "ready" && result?.state === "compared" && (
        <>
          <p className="sm" style={{ maxWidth: "76ch" }}>
            Original: run <code>{run.runId}</code>, calculated at model version {run.modelVersion}. Recalculated: run <code>{compared.other.runId}</code>, at model
            version {compared.other.modelVersion}. Both sets of bytes were checked against their receipts.
          </p>
          <p className="sm" style={{ maxWidth: "76ch" }}>
            <b>This is a change in inputs between two calculations.</b> It is not new information about what happened, not a measure of forecast accuracy, and
            it does not show that a shortfall was avoided.
          </p>
          <h3 className="sm b">Inputs that changed between the two versions</h3>
          {!changes ? <p className="sm">Unknown. The owner did not report which assumptions changed.</p>
            : changes.length === 0 ? <p className="sm">None recorded.</p>
            : <ul className="sm" data-testid="comparison-changes" style={{ paddingLeft: 18, overflowWrap: "anywhere" }}>
                {changes.map((change) => <li key={change.key}><code>{change.key}</code>: {recordedValue(change.before)} → {recordedValue(change.after)}</li>)}
              </ul>}
          <div className="tw" style={{ maxWidth: "100%", minWidth: 0 }} tabIndex={0} role="region" aria-label="Closing cash by period, original and recalculated">
            <table className="tbl">
              <caption className="sm">Closing cash by monthly period in {result.currency}, exact. Difference is recalculated less original.</caption>
              <thead>
                <tr>
                  <th scope="col">Period</th><th scope="col">Original (v{run.modelVersion})</th>
                  <th scope="col">Recalculated (v{compared.other.modelVersion})</th><th scope="col">Difference</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.startDate}>
                    <th scope="row">{row.startDate}</th><td>{money(row.originalMinor)}</td><td>{money(row.recalculatedMinor)}</td><td>{money(row.differenceMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="tw" style={{ maxWidth: "100%", minWidth: 0 }} tabIndex={0} role="region" aria-label="Lowest cash, original and recalculated">
            <table className="tbl">
              <caption className="sm">First date below zero and lowest dated balance of each run</caption>
              <thead><tr><th scope="col">Run</th><th scope="col">First date with a balance below zero</th><th scope="col">Lowest dated balance</th></tr></thead>
              <tbody>
                {([["Original", result.original], ["Recalculated", result.recalculated]] as const).map(([name, timing]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th><td>{timing.firstBelowZero}{timing.note ? ` · ${timing.note}` : ""}</td>
                    <td>{timing.lowest ? `${money(timing.lowest.closingMinor)}, first reached on ${timing.lowest.date}` : "Unavailable"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sm" style={{ maxWidth: "76ch" }}>
            The review and any approved export on this page still belong to the original run <code>{run.runId}</code>. The recalculated run has its own
            review; open it to see or request one.
          </p>
        </>
      )}
    </section>
  );
}

function ShortfallPanel({ run }: { run: OpenRun }) {
  const explained = run.explained;
  return (
    <section className="card col" aria-labelledby="shortfall-heading" style={{ minWidth: 0 }}>
      <h2 className="b" id="shortfall-heading" tabIndex={-1}>4 · When did cash first cross the threshold?</h2>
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
function PrivacyPanel({ run, projectId, review, reviewsListed }: { run: OpenRun; projectId: string; review: CashReview | null; reviewsListed: number }) {
  const answers = privacyAnswers({ projectId, run: run.record, receiptSha: run.receiptSha, text: run.text, document: run.document, review, reviewsListed });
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
        <button ref={opener} type="button" className="btn s" style={TARGET} onClick={() => void inspect()} disabled={supporting.state === "loading"}>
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
          <button type="button" className="btn s" style={TARGET} onClick={() => { setSupporting({ state: "idle" }); opener.current?.focus(); }}>
            Close evidence and return to the answers
          </button>
        </section>
      )}
    </section>
  );
}
