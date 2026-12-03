import Link from "next/link";

export default function HomePage() {
  return (
    <div className="space-y-10">
      <section className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-950 to-cyan-950 p-10">
        <p className="text-sm uppercase tracking-[0.2em] text-cyan-400/80">GeFi Platform</p>
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-white md:text-5xl">
          Explore financial models and their evidence.
        </h1>
        <p className="mt-4 max-w-2xl text-slate-300">
          Compare cash-flow assumptions, review run snapshots and inspect federation readiness in the demo workspace.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/home"
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-cyan-400"
          >
            Open M8 workspace
          </Link>
          <Link
            href="/workspace"
            className="rounded-lg border border-slate-600 px-4 py-2 text-sm text-slate-100 hover:border-slate-400"
          >
            Local calculation lookup
          </Link>
          <Link
            href="/federations"
            className="rounded-lg border border-slate-600 px-4 py-2 text-sm text-slate-100 hover:border-slate-400"
          >
            Federation readiness
          </Link>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[
          {
            title: "Calculation graph",
            body: "Assumptions, scenarios, and deterministic engines — not LLM-written spreadsheets.",
          },
          {
            title: "Layered privacy",
            body: "Inspect the data location, aggregation requirements, privacy budget and proof scope for a selected configuration.",
          },
          {
            title: "Review evidence",
            body: "Review source-linked explanations and the assumptions behind each selected demo run.",
          },
        ].map((card) => (
          <div key={card.title} className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <h2 className="text-lg font-medium text-white">{card.title}</h2>
            <p className="mt-2 text-sm text-slate-400">{card.body}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
