"use client";

// #1543: the uses of a project's models, read and changed through the register API. The address holds the project and the
// use, so a reload or a shared link reopens them after access is checked again.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ModelUseDetail } from "./model-use-detail";
import { button, field, link, panel, ProblemNote } from "./model-use-parts";
import type { Draft } from "./model-use-steps";
import { usePublishServiceSession } from "./service-frame";
import { byAttention, listUses, SOON_DAYS, STATUS_LABEL, words, type Sent } from "@/lib/m8/model-uses";
import { signInHref } from "@/lib/m8/organization-sign-in";
import { isId } from "@/lib/m8/project-model-registry";
import { workspaceAccess, type WorkspaceAccess } from "@/lib/m8/workspace-access";

type Access = { kind: "loading" | "signed_out" | "denied" | "unavailable" | "offline" } | { kind: "ok"; data: WorkspaceAccess };
const ACCESS: Record<Exclude<Access["kind"], "ok">, string> = {
  loading: "Checking workspace access…", signed_out: "Sign in to see your projects.", denied: "This session does not have workspace access. Ask your organization's administrator.",
  unavailable: "The workspace access service is unavailable. Try checking again.", offline: "You are offline. Nothing can be read or changed until you are back online.",
};

export function ProjectModelUses() {
  const router = useRouter(), pathname = usePathname(), params = useSearchParams(), publish = usePublishServiceSession();
  const project = params.get("project"), useId = params.get("use");
  const [access, setAccess] = useState<Access>({ kind: "loading" });
  const [checks, setChecks] = useState(0), [refresh, setRefresh] = useState(0);
  const [listed, setListed] = useState<{ project: string; answer: Awaited<ReturnType<typeof listUses>> }>();
  // What a person is typing, and a step whose answer has not been seen, outlive a lost connection but not a project change.
  const [draft, setDraft] = useState<Draft | null>(null);
  const sent = useRef<Sent>(null), focus = useRef(false);

  const href = useCallback((next: { project?: string | null; use?: string | null }) => {
    const query = new URLSearchParams(), values = { project: next.project === undefined ? project : next.project, use: next.use };
    for (const [name, value] of Object.entries(values)) if (value) query.set(name, value);
    return query.size ? `${pathname}?${query}` : pathname;
  }, [pathname, project]);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      if (!navigator.onLine) return setAccess({ kind: "offline" });
      const response = await fetch("/api/workspace/access", { cache: "no-store", signal: controller.signal });
      const parsed = response.ok ? workspaceAccess.safeParse(await response.json().catch(() => null)) : null;
      controller.signal.throwIfAborted();
      setAccess(parsed?.success ? { kind: "ok", data: parsed.data } : { kind: response.status === 401 ? "signed_out" : response.status === 403 ? "denied" : "unavailable" });
    })().catch(() => { if (!controller.signal.aborted) setAccess({ kind: navigator.onLine ? "unavailable" : "offline" }); });
    return () => controller.abort();
  }, [checks]);
  const recheck = useCallback(() => { setAccess({ kind: "loading" }); setChecks(n => n + 1); }, []);
  // A page left open is checked again when the reader returns, and shows nothing private in between.
  useEffect(() => {
    const visible = () => document.visibilityState === "hidden" ? setAccess({ kind: "loading" }) : recheck();
    const offline = () => setAccess({ kind: "offline" });
    document.addEventListener("visibilitychange", visible); addEventListener("offline", offline); addEventListener("online", recheck);
    return () => { document.removeEventListener("visibilitychange", visible); removeEventListener("offline", offline); removeEventListener("online", recheck); };
  }, [recheck]);

  const granted = access.kind === "ok" && project !== null && isId(project) && access.data.projectIds.includes(project) ? project : null;
  useEffect(() => { publish(access.kind === "loading" ? { outcome: "checking" } : access.kind === "ok" ? { outcome: "current", userId: access.data.userId, projectId: granted } : { outcome: access.kind }); }, [access, granted, publish]);
  const clear = useCallback(() => { setListed(undefined); setDraft(null); sent.current = null; }, []);
  useEffect(() => clear, [project, clear]);
  useEffect(() => {
    if (!granted) return;
    const controller = new AbortController();
    listUses(granted, controller.signal).then(answer => {
      if (answer.kind === "signed_out") { clear(); setAccess({ kind: "signed_out" }); } else setListed({ project: granted, answer });
    }, () => {});
    return () => controller.abort();
  }, [granted, refresh, checks, clear]);
  const list = listed?.project === granted ? listed?.answer : undefined;
  // The register answers "not found" both for a project that is gone and for one this person may no longer read.
  const lost = access.kind === "signed_out" || access.kind === "denied" || access.kind === "ok" && project !== null && !granted || list?.kind === "denied" || list?.kind === "not_found";
  useEffect(() => { if (lost) { setDraft(null); sent.current = null; } }, [lost]);
  /** Any part of the page that learns access is gone clears every part. */
  const onLost = useCallback(() => { clear(); recheck(); }, [clear, recheck]);
  const changed = useCallback(() => setRefresh(n => n + 1), []);

  return <div className="min-w-0 space-y-4">
    <section className={panel} aria-labelledby="uses-project">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="uses-project" className="text-xl font-semibold">Project</h2>
        <button type="button" className={button} onClick={recheck}>Check access again</button>
      </div>
      <p role="status" data-testid="uses-access">{access.kind === "ok" ? `${access.data.projectIds.length} ${access.data.projectIds.length === 1 ? "project" : "projects"} available to you.` : ACCESS[access.kind]}</p>
      {access.kind === "signed_out" && <Link className={link} href={signInHref(params.size ? `${pathname}?${params}` : pathname)}>Sign in through your organization</Link>}
      {access.kind === "ok" && <>
        <label htmlFor="uses-project-id" className="block text-sm font-semibold">Authorized project</label>
        <select id="uses-project-id" className={`${field} sm:max-w-md`} value={granted ?? ""} onChange={event => router.push(href({ project: event.currentTarget.value || null }), { scroll: false })}>
          <option value="">Select a project</option>
          {access.data.projectIds.map(id => <option key={id}>{id}</option>)}
        </select>
        {project && !granted && <ProblemNote problem={{ kind: "denied" }} />}
      </>}
    </section>

    {granted && <section className={panel} aria-labelledby="uses-list" aria-busy={!list}>
      <h2 id="uses-list" className="text-xl font-semibold">Uses</h2>
      {!list && <p role="status">Reading the register…</p>}
      {list && list.kind !== "ok" && <ProblemNote problem={list.kind === "not_found" ? { kind: "denied" } : list} retry={() => { setListed(undefined); changed(); }} />}
      {list?.kind === "ok" && (list.data.uses.length === 0 ? <p>No model use is registered in this project yet. A use is registered through the API.</p> : <>
        <p className="text-sm text-slate-300">Uses that need attention come first. Evidence counts as near its end {SOON_DAYS} days before it expires. A missed review suspends a use.</p>
        <ul className="flex flex-col gap-3" aria-label="Model uses">{byAttention(list.data.uses).map(({ use, note, rank }) => <li key={use.useId} data-rank={rank} className={`min-w-0 border-l-4 pl-3 text-sm ${rank < 5 ? "border-amber-400" : "border-emerald-400"}`}>
          <Link className={link} scroll={false} aria-current={use.useId === useId ? "true" : undefined} onClick={() => { setDraft(null); focus.current = use.useId !== useId; }} href={href({ use: use.useId })}>{use.versionId} · {words(use.modelClass)}</Link>
          <span className="block"><strong>{STATUS_LABEL[use.status]}.</strong> {note}{use.outOfScopeFlags > 0 && ` Requests outside its scope: ${use.outOfScopeFlags}.`}</span></li>)}</ul></>)}
    </section>}

    {granted && list?.kind === "ok" && access.kind === "ok" && useId && (z.uuid().safeParse(useId).success
      ? <ModelUseDetail key={`${granted}/${useId}/${checks}`} project={granted} useId={useId} userId={access.data.userId} roles={access.data.roles} refresh={refresh} draft={draft} sent={sent} focus={focus}
        href={id => href({ use: id })} onDraft={setDraft} onLost={onLost} onChanged={changed} />
      : <ProblemNote problem={{ kind: "invalid_identity" }} />)}
  </div>;
}
