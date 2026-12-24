import { Suspense } from "react";
import { ProjectBacktests } from "@/components/m8/project-backtests";

export const metadata = { title: "Project backtests — GeFi" };

export default function WorkspaceBacktestsPage() {
  return <section className="flex max-w-5xl min-w-0 flex-col gap-6">
    <h1 className="text-3xl font-semibold">Project backtests</h1>
    <p className="max-w-3xl text-slate-300">Test a trading rule on made-up prices, with costs, limits and a reviewer. Nothing here places an order, and a good result does not mean future profit.</p>
    <Suspense fallback={<p>Checking workspace access…</p>}><ProjectBacktests /></Suspense>
  </section>;
}
