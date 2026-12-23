import Link from "next/link";
import { AggregatePreview } from "@/components/m8/aggregate-preview";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import { SHARING_CONTEXT, parseS09State } from "@/lib/m8/provider-sharing";

export const metadata = { title: "What the recipient would receive — GeFi" };

// Design source: G03-S09 "What the recipient would receive" (#100). A preview for the provider; nothing is
// released. An unknown version is a page state (/data/loading.tsx wraps this route, so it must never be a 404).
export default async function AggregatePreviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const dataset = typeof params.dataset === "string" ? params.dataset : SHARING_CONTEXT.datasetRef;
  const state = parseS09State(params.state);
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Sharing method", "Aggregate preview"]} role="Data provider">
      <div className="ph">
        <div>
          <h1 id="h-aggregate-preview" tabIndex={-1}>What the recipient would receive</h1>
          <p>
            With &quot;aggregate outputs only&quot;, the recipient gets these monthly totals and nothing else: no invoice rows,
            no customers, no e-mail addresses. Check the totals before you decide who may request them.
          </p>
        </div>
      </div>
      {dataset === SHARING_CONTEXT.datasetRef ? (
        <AggregatePreview key={state} state={state} focusHeading={typeof params.from === "string"} />
      ) : (
        <>
          <StatePanel title="No aggregate preview for this version" tone="warning" action={{ href: "/data/sharing", label: "Back to the method cards" }}>
            <p>
              <span className="mono">{dataset}</span> has no aggregate preview: aggregate outputs are previewed only for a
              registered version whose recorded terms permit them. Nothing was computed.
            </p>
          </StatePanel>
          <nav className="acts" aria-label="Aggregate preview actions">
            <Link prefetch={false} className="btn" href="/data">Open dataset inputs</Link>
          </nav>
        </>
      )}
    </Shell>
  );
}
