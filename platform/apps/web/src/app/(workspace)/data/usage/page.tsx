import { AddressNotice } from "@/components/m8/address-notice";
import Link from "next/link";
import { DatasetUsage } from "@/components/m8/dataset-usage";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import { NO_TERMS_DATASET, READBACK_DATASET_KEY, SHARING_LINKS, USAGE_LINKS, USAGE_PERIOD, selectUsageState } from "@/lib/m8/provider-sharing";

export const metadata = { title: "How your data has been used — GeFi" };

// Design source: G03-S16 "How your data has been used" (#100). No usage ledger is connected; the counts are demo
// records. An unknown version is a page state (/data/loading.tsx wraps this route, so it must never be a 404).
export default async function DatasetUsagePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const dataset = typeof params.dataset === "string" ? params.dataset : READBACK_DATASET_KEY;
  const selection = selectUsageState(params.state);
  const known = dataset === READBACK_DATASET_KEY || dataset === NO_TERMS_DATASET.datasetRef;
  const state = dataset === NO_TERMS_DATASET.datasetRef ? "notshared" : selection.kind === "state" ? selection.key : "recorded";
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Usage"]} role="Data provider">
      <AddressNotice values={[
        { what: "provider", asked: params.provider, known: ["PRV-0007"], shown: "PRV-0007" },
        { what: "period", asked: params.from || params.to ? `${params.from ?? "?"} to ${params.to ?? "?"}` : undefined, known: [`${USAGE_PERIOD.from} to ${USAGE_PERIOD.to}`], shown: "2 Dec to 10 Dec 2026" },
      ]} />
      <div className="ph">
        <div>
          <h1>How your data has been used</h1>
          <p>
            For one exact version and a named period: which results used it, through which grant and method, and how
            often. A method nobody used reads 0; a method with no service reads &quot;Unavailable&quot;; they are never mixed.
          </p>
        </div>
      </div>
      {!known ? (
        <StatePanel title={`No usage can be shown for ${dataset}`} tone="warning" action={{ href: "/data", label: "Open dataset inputs" }}>
          <p>
            <span className="mono">{dataset}</span> is not a dataset version this page knows, so no usage is shown for it.
            Nothing was looked up on a service.
          </p>
        </StatePanel>
      ) : selection.kind === "unknown" && dataset === READBACK_DATASET_KEY ? (
        <StatePanel title="No such usage example" tone="warning" action={{ href: USAGE_LINKS.example("recorded"), label: "Show recorded usage" }}>
          <p>&quot;{selection.requested}&quot; is not one of the usage examples for {READBACK_DATASET_KEY}. Nothing was read.</p>
        </StatePanel>
      ) : (
        <DatasetUsage key={state} state={state} />
      )}
      {!known && (
        <nav className="acts" aria-label="Usage page actions">
          <Link prefetch={false} className="btn" href={SHARING_LINKS.provider}>Back to your provider profile</Link>
        </nav>
      )}
    </Shell>
  );
}
