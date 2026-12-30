"use client";

// #82: the authorized model workspace entry. The project and version come from the URL, so reloading or sharing the
// link reopens the same resources after the session is checked again. A project switch aborts the previous reads and
// ignores any answer that arrives late. Registry reads create nothing; the fund, runway
// and contract-driven runners below create runs, and an approval is withdrawn (#83), only after an explicit user request.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ValuationHistory } from "./valuation-history";
import { emptyRunwayDraft, RunwayRunPanel, type RunwayDraft } from "./runway-run-panel";
import { emptyModelRunDraft, ModelRunPanel, type ModelRunDraft } from "./model-run-panel";
import { emptyWithdrawalDraft, ModelApprovals, type WithdrawalDraft } from "./model-approvals";
import { SelectedRunPanel, type RunGate } from "./selected-run-panel";
import { usePublishServiceSession } from "./service-frame";
import { useProjectLabels } from "./use-project-names";
import { runwayDefinitionId, runwayVersionId } from "@/lib/m8/runway-run";
import { workspaceAccess, type WorkspaceAccess } from "@/lib/m8/workspace-access";
import { FundCashRunner } from "./fund-cash-runner";
import { workspaceProjectHint, workspaceProjectHref } from "@/lib/m8/workspace-project-link";
import { signInHref } from "@/lib/m8/organization-sign-in";
import { runParamState } from "@/lib/m8/selected-run";
import {
  FAILURE_DETAILS,
  FAILURE_MESSAGES,
  OFFLINE_MESSAGE,
  executionSummary,
  isId,
  readProjectModelVersion,
  readProjectRegistry,
  registrySummary,
  type Failure,
  type ProjectModelVersion,
  type ProjectRegistry,
} from "@/lib/m8/project-model-registry";

type Load<T> = { kind: "idle" | "loading" } | { kind: "ok"; data: T } | { kind: Failure };
type AccessLoad = { kind: "loading" } | { kind: "ok"; data: WorkspaceAccess } | { kind: "signed_out" | "denied" | "unavailable" | "offline" };

const panel = "space-y-3 rounded-lg border border-slate-700 p-4 sm:p-6";
const button = "min-h-11 rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";

function Problem({ kind, retry, children, focusRef }: { kind: Failure | "offline"; retry?: () => void; children?: React.ReactNode; focusRef?: React.Ref<HTMLDivElement> }) {
  const [title, detail] = kind === "offline" ? [OFFLINE_MESSAGE.title, OFFLINE_MESSAGE.detail] : [FAILURE_MESSAGES[kind], FAILURE_DETAILS[kind]];
  return (
    <div ref={focusRef} tabIndex={-1} role="alert" className="space-y-2 rounded-md border border-amber-400/60 p-3 focus:outline focus:outline-2 focus:outline-cyan-300" data-testid={`problem-${kind}`}>
      <p className="break-words">{title}</p>
      {detail && <p className="break-words text-sm">{detail}</p>}
      {children}
      {retry && (kind === "unavailable" || kind === "malformed" || kind === "offline") && (
        <button type="button" className={button} onClick={retry}>Try again</button>
      )}
    </div>
  );
}

const statusCell = (cell: { value: string; reason: string }) => <>{cell.value} <span className="text-slate-400">{cell.reason}</span></>;

export function ProjectModelRegistry() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const projectId = params.get("project");
  const versionId = params.get("version");
  const historicalReceipt = params.get("runwayReceipt");
  const compareReceipt = params.get("compareReceipt");
  // G01-S08: `run` names a selected cash run unless it travels with a saved-valuation `model`.
  const runParam = runParamState(params.get("run"), params.get("model"));
  const selectedRun = runParam.kind === "none" ? null : runParam.runId;

  const [access, setAccess] = useState<AccessLoad>({ kind: "loading" });
  const [registry, setRegistry] = useState<Load<ProjectRegistry>>({ kind: "idle" });
  const [version, setVersion] = useState<Load<ProjectModelVersion>>({ kind: "idle" });
  const [attempt, setAttempt] = useState(0);
  const [loadedProject, setLoadedProject] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  // The runway request being typed lives here so a tab switch or an opened receipt does not lose it. It stays in memory,
  // belongs to one organization, user, project and version, and shows again only after access is rechecked.
  const [heldRunway, setHeldRunway] = useState<{ owner: string; draft: RunwayDraft }>({ owner: "", draft: emptyRunwayDraft });
  // The same rule for the form that every other runnable version gets from its contract.
  const [heldRun, setHeldRun] = useState<{ owner: string; draft: ModelRunDraft }>({ owner: "", draft: emptyModelRunDraft });
  // And for the reason of a withdrawal: it and its outcome survive the re-read that follows.
  const [heldWithdrawal, setHeldWithdrawal] = useState<{ owner: string; draft: WithdrawalDraft }>({ owner: "", draft: emptyWithdrawalDraft });
  const withdrawalFocus = useRef(false);
  const withdrawalMessage = useRef<HTMLParagraphElement>(null);
  const [runsStored, setRunsStored] = useState(0);
  const runwayFocus = useRef(false);
  const sequence = useRef(0);
  const focusAfterRead = useRef(false);
  // Set only by an in-page action (Retry, a project or version choice). A fresh page load or a tab return reads
  // without moving focus, so the first Tab still reaches the layout's skip link (WCAG 2.4.1).
  const userAction = useRef(false);
  const accessStatus = useRef<HTMLParagraphElement>(null);
  const versionsHeading = useRef<HTMLHeadingElement>(null);
  const versionHeading = useRef<HTMLHeadingElement>(null);
  const problem = useRef<HTMLDivElement>(null);
  const runClaimsFocus = useRef(false);

  const navigate = useCallback(
    (next: { project?: string | null; version?: string | null; run?: string | null }, mode: "push" | "replace" = "push") => {
      const query = new URLSearchParams();
      const project = next.project === undefined ? projectId : next.project;
      const selected = next.version === undefined ? versionId : next.version;
      // A run is never carried across a project or version change. An open runway receipt and its comparison are
      // closed on purpose by any choice made here.
      const run = next.run !== undefined ? next.run : project === projectId && selected === versionId ? selectedRun : null;
      if (project) query.set("project", project);
      if (project && selected) query.set("version", selected);
      if (run) query.set("run", run);
      const href = query.size ? `${pathname}?${query}` : pathname;
      userAction.current = true;
      if (mode === "push") router.push(href, { scroll: false });
      else router.replace(href, { scroll: false });
    },
    [pathname, projectId, router, versionId, selectedRun],
  );

  // One effect owns every read for the current URL. A newer URL or a retry aborts it, and the sequence number keeps
  // an answer that was already in flight from replacing the newer state.
  useEffect(() => {
    const current = ++sequence.current;
    const controller = new AbortController();
    const live = () => current === sequence.current && !controller.signal.aborted;
    focusAfterRead.current = userAction.current;
    userAction.current = false;
    // Offline: nothing is requested and no earlier list is kept as current.
    if (!navigator.onLine) {
      setOffline(true);
      setAccess({ kind: "offline" });
      setRegistry({ kind: "idle" });
      setVersion({ kind: "idle" });
      return;
    }
    setAccess({ kind: "loading" });
    setRegistry({ kind: projectId ? "loading" : "idle" });
    setVersion({ kind: projectId && versionId ? "loading" : "idle" });

    (async () => {
      let session: WorkspaceAccess;
      try {
        const response = await fetch("/api/workspace/access", { cache: "no-store", signal: controller.signal });
        if (!live()) return;
        if (!response.ok) {
          setAccess({ kind: response.status === 401 ? "signed_out" : response.status === 403 ? "denied" : "unavailable" });
          setRegistry({ kind: "idle" });
          setVersion({ kind: "idle" });
          return;
        }
        const parsed = workspaceAccess.safeParse(await response.json().catch(() => null));
        if (!live()) return;
        if (!parsed.success) {
          setAccess({ kind: "unavailable" });
          setRegistry({ kind: "idle" });
          setVersion({ kind: "idle" });
          return;
        }
        session = parsed.data;
        setAccess({ kind: "ok", data: session });
      } catch {
        if (live()) setAccess({ kind: navigator.onLine ? "unavailable" : "offline" });
        return;
      }
      if (!projectId) return;
      // A project outside the session's current grants is refused here, without asking the registry about it.
      if (!isId(projectId)) return void (setRegistry({ kind: "invalid_identity" }), setVersion({ kind: "idle" }));
      if (!session.projectIds.includes(projectId)) return void (setRegistry({ kind: "denied" }), setVersion({ kind: "idle" }));

      const [list, detail] = await Promise.all([
        readProjectRegistry(projectId, controller.signal),
        versionId
          ? isId(versionId)
            ? readProjectModelVersion(projectId, versionId, controller.signal)
            : Promise.resolve({ kind: "invalid_identity" as const, status: null })
          : Promise.resolve(null),
      ]).catch(() => [null, null] as const);
      if (!live() || !list) return;
      setLoadedProject(projectId);
      setRegistry(list.kind === "ok" ? list : { kind: list.kind });
      if (detail) setVersion(detail.kind === "ok" ? detail : { kind: detail.kind });
      // An expired session on either read means none of this project's data may stay on screen.
      if (list.kind === "signed_out" || detail?.kind === "signed_out") {
        setAccess({ kind: "signed_out" });
        setRegistry({ kind: "idle" });
        setVersion({ kind: "idle" });
      }
    })();
    return () => controller.abort();
  }, [projectId, versionId, attempt]);

  // G01-S13: the service header shows this page's own access answer; it makes no request of its own.
  const publishSession = usePublishServiceSession();
  useEffect(() => {
    publishSession(access.kind === "loading" ? { outcome: "checking" } : access.kind === "ok"
      ? { outcome: "current", userId: access.data.userId, projectId: projectId && access.data.projectIds.includes(projectId) ? projectId : null }
      : { outcome: access.kind });
  }, [access, projectId, publishSession]);

  const readsSettled = access.kind !== "loading" && registry.kind !== "loading" && !(registry.kind === "ok" && version.kind === "loading");
  // The loading state removes the version/Retry button used by a keyboard reader.
  // Restore a useful destination once the current authorized read has settled.
  useEffect(() => {
    if (!focusAfterRead.current || document.visibilityState === "hidden" || !readsSettled) return;
    focusAfterRead.current = false;
    // The selected run is moving focus to its own alert (for example a grant removed while it was shown), or keeps it
    // on its own "Try again". The claim covers this one restore.
    if (runClaimsFocus.current) {
      runClaimsFocus.current = false;
      return;
    }
    const outcome = withdrawalFocus.current ? withdrawalMessage.current : null;
    withdrawalFocus.current = false;
    const destination = problem.current ?? outcome ?? (access.kind === "ok" && registry.kind === "ok"
      ? (versionHeading.current ?? versionsHeading.current ?? accessStatus.current) : accessStatus.current);
    destination?.focus();
  }, [access, registry, version, readsSettled]);

  // Leaving the tab clears project data; returning checks the session and grants again before showing anything.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        sequence.current += 1;
        runwayFocus.current = false; // a tab return never moves focus
        setAccess({ kind: "loading" });
        setRegistry({ kind: "idle" });
        setVersion({ kind: "idle" });
      } else setAttempt((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Going offline drops the version list (it can no longer be rechecked); coming back reads everything again.
  useEffect(() => {
    const onOffline = () => {
      sequence.current += 1;
      runwayFocus.current = false;
      focusAfterRead.current = true;
      setOffline(true);
      setAccess({ kind: "offline" });
      setRegistry({ kind: "idle" });
      setVersion({ kind: "idle" });
    };
    const onOnline = () => {
      setOffline(false);
      setAttempt((n) => n + 1);
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  // Access goes back to "checking" in the same render, so a selected run is never re-read before access is.
  const retry = () => {
    userAction.current = true;
    setAccess({ kind: "loading" });
    setAttempt((n) => n + 1);
  };
  const session = access.kind === "ok" ? access.data : null;
  const projects = useProjectLabels(session?.projectIds);
  const runwayOwner = session ? JSON.stringify([session.organizationId, session.userId, projectId, versionId]) : null;
  // A change of organization, user, project or version drops the previous draft for good instead of keeping it out of sight.
  if (runwayOwner !== null && heldRunway.owner !== runwayOwner) setHeldRunway({ owner: runwayOwner, draft: emptyRunwayDraft });
  if (runwayOwner !== null && heldRun.owner !== runwayOwner) setHeldRun({ owner: runwayOwner, draft: emptyModelRunDraft });
  if (runwayOwner !== null && heldWithdrawal.owner !== runwayOwner) setHeldWithdrawal({ owner: runwayOwner, draft: emptyWithdrawalDraft });
  const updateRunwayDraft = (change: (draft: RunwayDraft) => RunwayDraft) =>
    setHeldRunway((held) => held.owner === runwayOwner ? { ...held, draft: change(held.draft) } : held);
  const list = registry.kind === "ok" && loadedProject === projectId ? registry.data : null;
  const detail = list && version.kind === "ok" && version.data.version.id === versionId ? version.data : null;
  const execution = executionSummary(detail?.execution);
  const historyRequested = params.get("history") === "1" || ["model", "scenario", "after"].some(key => params.has(key)) ||
    (params.has("run") && runParam.kind === "none");
  const valuationVersion = detail?.execution &&
    (detail.execution.status === "available" || detail.execution.reason !== "valuation_version_unsupported");
  const runwaySelected = !!session && !!detail &&
    detail.version.id === runwayVersionId && detail.version.definitionId === runwayDefinitionId;
  const runsFromContract = !!session && !!detail && valuationVersion && !runwaySelected && detail.version.id !== "fund-cash-model-1_0_0";
  const definitionOf = (id: string) => list?.definitions.find((d) => d.id === id);
  const publicPage = detail && definitionOf(detail.version.definitionId)?.slug;
  const projectHint = workspaceProjectHint(params.toString());
  const accessHref = projectHint.kind === "project" && session?.projectIds.includes(projectHint.projectId)
    ? workspaceProjectHref("/workspace/access", projectHint.projectId)
    : "/workspace/access";
  const query = params.toString();
  const signIn = signInHref(query ? `${pathname}?${query}` : pathname);
  const summary = list && projectId ? registrySummary(list, projectId) : null;
  const isOffline = offline || access.kind === "offline";
  const runGate: RunGate = isOffline ? "offline"
    : access.kind === "signed_out" ? "expired"
      : access.kind === "loading" || registry.kind === "loading" || version.kind === "loading" ? "waiting"
        : session && projectId && !session.projectIds.includes(projectId) ? "not_granted"
          : session && detail ? "ready" : "blocked";
  const backToVersions = () => {
    navigate({ run: null });
    focusAfterRead.current = false;
    requestAnimationFrame(() => versionsHeading.current?.focus());
  };

  return (
    <div className="space-y-4">
      <section className={panel} aria-labelledby="registry-project-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="registry-project-heading" className="text-xl font-semibold">Project</h2>
          <button type="button" className={button} onClick={retry}>Check access again</button>
        </div>
        <p ref={accessStatus} tabIndex={-1} role="status" className="break-words focus:outline focus:outline-2 focus:outline-cyan-300" data-testid="registry-access-status">
          {access.kind === "loading"
            ? "Checking workspace access…"
            : access.kind === "ok"
              ? access.data.projectIds.length
                ? `${access.data.projectIds.length} authorized project${access.data.projectIds.length === 1 ? "" : "s"} in this session.`
                : "This session has no authorized projects."
              : access.kind === "signed_out"
                ? FAILURE_MESSAGES.signed_out
                : access.kind === "offline"
                  ? `${OFFLINE_MESSAGE.title}. Workspace access cannot be checked until you are online.`
                  : access.kind === "denied"
                  ? "This session does not have workspace access."
                  : "The workspace access service is unavailable. Try checking again."}
        </p>
        {access.kind === "signed_out" && (
          <div className="space-y-1 text-sm" data-testid="registry-signed-out">
            {projectId && <p>{FAILURE_DETAILS.signed_out}</p>}
            <Link className="text-cyan-300 underline" href={signIn}>Sign in through your organization</Link>
          </div>
        )}
        <label htmlFor="registry-project" className="block text-sm font-semibold">Authorized project</label>
        <select
          id="registry-project"
          className="w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100 sm:max-w-md"
          aria-disabled={!session?.projectIds.length}
          value={session && projectId && session.projectIds.includes(projectId) ? projectId : ""}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (!session || (next && !session.projectIds.includes(next))) return;
            // A public model page links to a version without a project. It stays selected for the first project chosen.
            navigate({ project: next || null, version: projectId ? null : versionId });
          }}
        >
          <option value="">Select a project</option>
          {session?.projectIds.map((id) => <option key={id} value={id}>{projects.label(id)}</option>)}
        </select>
        {!projectId && versionId && isId(versionId) && (
          <p className="break-words text-sm" data-testid="registry-version-hint">
            You opened version <code>{versionId}</code> from a model page. Select a project to see whether it has this version and may run it.
          </p>
        )}
      </section>

      {projectId && (registry.kind !== "idle" || access.kind === "offline") && (
        <section className={panel} aria-labelledby="registry-versions-heading" aria-busy={registry.kind === "loading"}>
          <h2 ref={versionsHeading} tabIndex={-1} id="registry-versions-heading" className="text-xl font-semibold break-all focus:outline focus:outline-2 focus:outline-cyan-300">Model versions · {projectId}</h2>
          {access.kind === "offline" && <Problem kind="offline" retry={retry} focusRef={problem} />}
          {registry.kind === "loading" && <p>Loading this project&apos;s model registry…</p>}
          {registry.kind !== "loading" && registry.kind !== "ok" && registry.kind !== "idle" && (
            <Problem kind={registry.kind} retry={retry} focusRef={problem}>
              {registry.kind === "denied" && session && !session.projectIds.includes(projectId) && (
                <p className="text-sm">This project is not among this session&apos;s current grants.</p>
              )}
              {registry.kind === "denied" && <Link className="block text-cyan-300 underline" href={accessHref}>Review workspace access</Link>}
              {(registry.kind === "not_found" || registry.kind === "invalid_identity") && (
                <button type="button" className={button} onClick={() => navigate({ project: null, version: null })}>Show the list</button>
              )}
            </Problem>
          )}
          {list && summary && (
            <>
              <p className="break-words" data-testid="registry-summary">
                <span className="break-all font-semibold">{summary.statusLine}</span> — Read from the project&apos;s model registry after your access was checked.
              </p>
              <dl className="grid min-w-0 grid-cols-1 gap-3 min-[360px]:grid-cols-2" aria-label={`Summary · ${projectId}`}>
                {([
                  ["Project", <span key="p" className="break-all font-mono">{projectId}</span>, "Display name not returned by the access check"],
                  ["Model versions in this project", String(summary.count), summary.count === 0 ? "The registry answered with an empty list" : null],
                  ["Latest version", list.versions.length ? summary.latest.value : "None yet", list.versions.length ? summary.latest.reason : null],
                ] as const).map(([term, value, note]) => (
                  <div key={term} className="min-w-0 rounded-md border border-slate-700 p-3">
                    <dt className="text-sm text-slate-300">{term}</dt>
                    <dd className="break-words text-lg font-semibold">{value}</dd>
                    {note && <dd className="text-xs text-slate-400">{note}</dd>}
                  </div>
                ))}
              </dl>
            </>
          )}
          {list && summary && (list.versions.length === 0 ? (
            <div data-testid="registry-empty" className="space-y-1">
              <p className="font-semibold">This project has no model versions yet</p>
              <p className="text-sm">The registry answered and the list is empty. This is a real zero, not a failure.</p>
              <Link className="text-cyan-300 underline" href="/home">Open the demo workspace</Link>
            </div>
          ) : (
            <div role="region" tabIndex={0} aria-labelledby="registry-versions-heading" className="overflow-x-auto focus:outline focus:outline-2 focus:outline-cyan-300">
              <table className="min-w-[720px] text-left text-sm" aria-label="Stored model versions">
                <thead>
                  <tr>{["Model version", "Name", "Status", "Assumptions", "Runs you can open", "Action"].map((label) => (
                    <th key={label} scope="col" className="border-b border-slate-700 px-2 py-1 align-bottom">{label}</th>
                  ))}</tr>
                </thead>
                <tbody>
                  {summary.rows.map((row) => {
                    const selected = row.id === versionId;
                    return (
                      <tr key={row.id} className="align-top">
                        <th scope="row" className="px-2 py-2 font-normal"><span className="break-all font-mono text-xs">{row.id}</span> · version {row.version}</th>
                        <td className="px-2 py-2 break-words">{row.name}</td>
                        <td className="px-2 py-2">{statusCell(row.status)}</td>
                        <td className="px-2 py-2">{statusCell(row.assumptions)}</td>
                        <td className="px-2 py-2">{row.runs.reason}</td>
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            className={`${button} text-left ${selected ? "border-cyan-300" : ""}`}
                            aria-current={selected ? "true" : undefined}
                            aria-label={`Open version ${row.version} · ${row.name}`}
                            onClick={() => navigate({ version: row.id })}
                          >
                            Open version {row.version}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      )}

      {projectId && versionId && version.kind !== "idle" && registry.kind === "ok" && (
        <section className={panel} aria-labelledby="registry-version-heading" aria-busy={version.kind === "loading"} data-testid="registry-version">
          <h2 ref={versionHeading} tabIndex={-1} id="registry-version-heading" className="text-xl font-semibold break-all focus:outline focus:outline-2 focus:outline-cyan-300">Version {versionId}</h2>
          {version.kind === "loading" && <p>Loading the exact version…</p>}
          {version.kind !== "loading" && version.kind !== "ok" && (
            <Problem kind={version.kind} retry={retry} focusRef={problem}>
              {(version.kind === "not_found" || version.kind === "invalid_identity") && (
                <button type="button" className={button} onClick={() => navigate({ version: null })}>Show the list</button>
              )}
              {version.kind === "denied" && <Link className="block text-cyan-300 underline" href={accessHref}>Review workspace access</Link>}
            </Problem>
          )}
          {detail && (
            <>
              <p className="text-sm">
                {definitionOf(detail.version.definitionId)?.experimentId ?? detail.version.definitionId} ·{" "}
                {definitionOf(detail.version.definitionId)?.name ?? "definition not in catalogue"} · version {detail.version.version}
              </p>
              {publicPage && <p className="text-sm"><Link className="text-cyan-300 underline" href={`/explore/models/${publicPage}`}>Read the method, tests and limits of this model</Link></p>}
              <section aria-label={detail.version.id === "fund-cash-model-1_0_0" ? "Fund forecast execution" : "Valuation execution"} className="space-y-2" data-testid="registry-execution">
                <h3 className="font-semibold">{detail.version.id === "fund-cash-model-1_0_0" ? execution.title.replace("Valuation", "Fund forecast") : execution.title}</h3>
                <p className="text-sm">{detail.version.id === "fund-cash-model-1_0_0" ? execution.detail.replaceAll("valuation", "fund forecast") : execution.detail}</p>
                {detail.execution?.status === "blocked" && <p className="break-words text-sm">Service reason: <code>{detail.execution.reason}</code></p>}
                {detail.version.id !== "fund-cash-model-1_0_0" && !runwaySelected && !runsFromContract && <p className="text-sm">No financial result is loaded here. This registry reader does not submit valuation runs. Caller-supplied assumptions, output uncertainty and retained receipts must be inspected with each actual result; no predictive accuracy, privacy protection or complete-workload proof is implied.</p>}
                {detail.execution?.status === "available" && <details className="text-sm">
                  <summary className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">Inspect the execution binding</summary>
                  <dl className="space-y-1 break-all pt-2">
                    <dt>Current activation</dt><dd><code>{detail.execution.activationId}</code></dd>
                    <dt>Activation digest</dt><dd><code>{detail.execution.activationDigest}</code></dd>
                    <dt>Configuration declaration</dt><dd><code>{detail.execution.configuration.id}</code> · {detail.execution.configuration.bytes} bytes · SHA-256 <code>{detail.execution.configuration.sha256}</code></dd>
                    <dt>Execution environment digest</dt><dd><code>{detail.execution.runtimeEnvironmentDigest}</code></dd>
                  </dl>
                </details>}
                <button type="button" className={button} onClick={retry}>Recheck execution and access</button>
              </section>
              {detail.version.id === "fund-cash-model-1_0_0" && <FundCashRunner key={`${projectId}:${versionId}`} projectId={projectId} detail={detail} recheck={retry} />}
              {runwaySelected && projectId && (
                <RunwayRunPanel key={JSON.stringify([session.organizationId, session.userId, projectId, versionId, historicalReceipt])}
                  tenantId={session.organizationId} projectId={projectId} userId={session.userId} versionId={detail.version.id}
                  pathname={pathname} search={query} historicalReceipt={historicalReceipt} compareReceipt={compareReceipt}
                  canRun={detail.execution?.status === "available"} draft={heldRunway.draft} onDraft={updateRunwayDraft}
                  focusNext={runwayFocus} onStored={() => setRunsStored((n) => n + 1)} />
              )}
              {runsFromContract && projectId && (
                <ModelRunPanel key={runwayOwner} projectId={projectId} tenantId={session.organizationId} versionId={detail.version.id}
                  canRun={detail.execution?.status === "available"} held={heldRun.draft}
                  onHeld={(draft) => setHeldRun((held) => held.owner === runwayOwner ? { ...held, draft } : held)}
                  onStored={() => setRunsStored((n) => n + 1)} />
              )}
              <dl className="grid gap-2 text-sm sm:grid-cols-[max-content_1fr] sm:gap-x-4">
                <dt className="font-semibold">Capabilities declared</dt><dd>{detail.version.capabilities.join(", ")}</dd>
                <dt className="font-semibold">Engine</dt><dd className="break-all font-mono text-xs">{detail.version.engine.id} · sha256:{detail.version.engine.sha256}</dd>
                <dt className="font-semibold">Configuration</dt><dd className="break-all font-mono text-xs">{detail.version.configuration.id} · sha256:{detail.version.configuration.sha256}</dd>
                <dt className="font-semibold">Environment</dt><dd className="break-all font-mono text-xs">{detail.version.environment.id} · sha256:{detail.version.environment.sha256}</dd>
                <dt className="font-semibold">Implementation evidence</dt>
                <dd data-testid="registry-evidence">
                  {detail.evidenceStatus === "bound" && detail.source
                    ? <>Bound to source revision <span className="break-all font-mono text-xs">{detail.source.sourceRevision}</span></>
                    : "Not bound: no accepted implementation evidence for this version in this project."}
                </dd>
                <dt className="font-semibold">Exact cash calculation</dt>
                <dd data-testid="registry-exact-cash">
                  {detail.exactCash.status === "available" ? `Available (${detail.exactCash.profile})` : `Blocked: ${detail.exactCash.reason.replaceAll("_", " ")}`}
                </dd>
              </dl>
              {session && projectId && (
                <ModelApprovals key={`approvals:${runwayOwner}`} projectId={projectId} versionId={detail.version.id} roles={session.roles}
                  activations={detail.activations} draft={heldWithdrawal.draft} messageRef={withdrawalMessage}
                  onDraft={(change) => setHeldWithdrawal((held) => held.owner === runwayOwner ? { ...held, draft: change(held.draft) } : held)}
                  onChanged={(focus) => { withdrawalFocus.current = focus === "message"; retry(); }} />
              )}
              {session && (historyRequested || valuationVersion ?
                <ValuationHistory key={`${session.userId}:${projectId}:${versionId}:${attempt}`} projectId={projectId}
                  tenantId={session.organizationId} versionId={versionId} definitionId={detail.version.definitionId}
                  storedRuns={runsStored} onOpenRunway={() => { runwayFocus.current = true; }} /> :
                <Link className="text-sm text-cyan-300 underline" scroll={false}
                  href={`${pathname}?${new URLSearchParams({ project: projectId, version: versionId, history: "1" })}`}>
                  Browse saved valuations
                </Link>)}
              <p className="text-xs text-slate-400">{detail.version.id === "fund-cash-model-1_0_0" ? "The fund forecast submits only explicit requests to the service. Activation remains a separate authorized owner action." : runwaySelected ? "A runway run starts only when you ask for one, and it is stored in this project. This page does not activate models or create organizations or versions." : runsFromContract ? "A run starts only when you ask for one, and it is stored in this project. This page does not activate models or create organizations or versions." : "Read-only. Running or activating a model is not offered here, so no organization, version or result is created by this page."}</p>
            </>
          )}
        </section>
      )}
      {runParam.kind !== "none" && (runParam.kind === "local" || (projectId && versionId)) && (
        <SelectedRunPanel key={runParam.runId} param={runParam} projectId={projectId} versionId={versionId} gate={runGate}
          settled={readsSettled} attempt={attempt} accessHref={accessHref} signIn={signIn} retry={retry} onBack={backToVersions}
          onExpired={() => {
            sequence.current += 1;
            setAccess({ kind: "signed_out" });
            setRegistry({ kind: "idle" });
            setVersion({ kind: "idle" });
          }}
          onShowRun={(id) => navigate({ run: id })} claimFocus={runClaimsFocus} />
      )}
      <nav className="flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-label="Model registry recovery">
        <Link className="text-cyan-300 underline" href={accessHref}>Review workspace access</Link>
        <Link className="text-cyan-300 underline" href="/explore/models">Browse the public model catalogue</Link>
        <Link className="text-cyan-300 underline" href="/explore/models/cash-flow-runway">Open the public runway calculator</Link>
      </nav>
    </div>
  );
}
