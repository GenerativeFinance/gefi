"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { ServiceProblem } from "./service-problem";

const UNREAD = () => "Your projects could not be read. Nothing was decided about your access.";

/** For a page whose address names no project: the projects this person may open, each as a link to the same page. */
export function ProjectChoice({ href }: { href: (projectId: string) => string }) {
  const [answer, setAnswer] = useState<{ projects: ProjectRow[] } | { error: string } | null>(null), [turn, setTurn] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    void listProjects(request.signal).then(result => { if (!request.signal.aborted) setAnswer(result.ok ? { projects: result.projects } : { error: result.error }); });
    return () => request.abort();
  }, [turn]);
  if (!answer) return <p role="status">Reading your projects…</p>;
  if ("error" in answer) return <div role="alert"><ServiceProblem code={answer.error} explain={UNREAD} onRetry={() => { setAnswer(null); setTurn(turn + 1); }} /></div>;
  if (!answer.projects.length) return <p>No project is available to you. An owner or administrator of a project can give you access. <Link href="/workspace/access">Check project access</Link></p>;
  return <nav aria-label="Choose a project"><p>Choose a project:</p>
    <ul className="col" style={{ listStyle: "none", padding: 0, gap: 4 }}>{answer.projects.map(row => <li key={row.id}>
      <Link href={href(row.id)} style={{ display: "inline-block", padding: "10px 0", overflowWrap: "anywhere" }}>{row.name ?? row.id}</Link></li>)}</ul></nav>;
}
