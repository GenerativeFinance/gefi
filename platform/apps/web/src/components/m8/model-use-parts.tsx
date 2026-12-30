"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { utc, type Problem } from "@/lib/m8/model-uses";

export const panel = "flex min-w-0 flex-col gap-3 rounded-lg border border-slate-700 p-4 sm:p-6";
export const button = "min-h-11 self-start rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-50";
export const field = "min-h-11 [color-scheme:dark] w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100";
export const heading = "pt-3 text-lg font-semibold";
export const link = "[overflow-wrap:anywhere] text-cyan-300 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const PROBLEMS: Record<Exclude<Problem["kind"], "refused">, string> = {
  signed_out: "Your session has ended, so everything from this project was cleared. Sign in again to continue.",
  denied: "Your access does not cover this project's model uses. Nothing is shown. Ask the project administrator for access.",
  not_found: "Not found, or your access does not cover it. Choose a use from the list, or ask the project administrator.",
  invalid_identity: "That link is not valid. Choose from the lists instead.",
  unavailable: "The register did not answer, so nothing is shown. If you had just sent a step, it may have been recorded. Read the register again before you send anything.",
  malformed: "The register answered with data this page cannot check, so nothing is shown.",
};

/** A message that takes the focus when it appears, so nobody misses it. */
export function Note({ tone, testId, children }: { tone: "alert" | "status"; testId: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return <div ref={box} tabIndex={-1} role={tone} data-testid={testId} className={`flex flex-col gap-2 rounded-md border p-3 focus:outline focus:outline-2 focus:outline-cyan-300 ${tone === "alert" ? "border-amber-400/60" : "border-emerald-400/60"}`}>{children}</div>;
}
export function ProblemNote({ problem, retry }: { problem: Problem; retry?: () => void }) {
  return <Note tone="alert" testId={`problem-${problem.kind}`}>
    <p className="break-words">{problem.kind === "refused" ? problem.text : PROBLEMS[problem.kind]}</p>
    {retry && (problem.kind === "unavailable" || problem.kind === "malformed") && <button type="button" className={button} onClick={retry}>Read again</button>}
  </Note>;
}
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="grid min-w-0 gap-x-4 gap-y-1 text-sm sm:grid-cols-[12rem_1fr]">
    {rows.map(([name, value]) => <div key={name} className="contents"><dt className="text-slate-400">{name}</dt><dd className="mb-2 min-w-0 break-words sm:mb-0">{value}</dd></div>)}
  </dl>;
}
export const When = ({ at }: { at: string }) => <time dateTime={at}>{utc(at)}</time>;
