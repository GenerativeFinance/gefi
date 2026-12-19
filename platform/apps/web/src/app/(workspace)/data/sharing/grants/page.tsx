import Link from "next/link";
import { DatasetGrants } from "@/components/m8/dataset-grants";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import { GRANT_LINKS, NO_TERMS_DATASET, READBACK_DATASET_KEY, SHARING_LINKS, selectGrantState } from "@/lib/m8/provider-sharing";

export const metadata = { title: "Grants, refusals and revocation — GeFi" };

// Design source: G03-S15 "Grants, refusals and revocation" (#100). No grant service is connected; the rows are
// demo records. An unknown version is a page state (/data/loading.tsx wraps this route, so it must never be a 404).
export default async function DatasetGrantsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const dataset = typeof params.dataset === "string" ? params.dataset : READBACK_DATASET_KEY;
  const selection = selectGrantState(params.state);
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Sharing", "Grants"]} role="Data provider">
      <div className="ph">
        <div>
          <h1>Grants, refusals and revocation</h1>
          <p>
            Every grant on this version, whether it is active, expired, refused or revoked, and what happens to results
            that already used the data. Revoking is one explicit action; the page shows what it affects before you take it.
          </p>
        </div>
      </div>
      {dataset === READBACK_DATASET_KEY ? (
        selection.kind === "unknown" ? (
          <StatePanel title="No such grant example" tone="warning" action={{ href: GRANT_LINKS.example("active"), label: "Show the grants" }}>
            <p>&quot;{selection.requested}&quot; is not one of the grant examples for {READBACK_DATASET_KEY}. Nothing was read or changed.</p>
          </StatePanel>
        ) : (
          <DatasetGrants key={selection.kind === "state" ? selection.key : "active"} state={selection.kind === "state" ? selection.key : "active"} />
        )
      ) : dataset === NO_TERMS_DATASET.datasetRef ? (
        <StatePanel title="This version has never been shared" action={{ href: SHARING_LINKS.rights, label: "Check its rights" }}>
          <p>
            {NO_TERMS_DATASET.snapshotId} {NO_TERMS_DATASET.name} has no recorded terms, so no grant can exist for it and
            none is listed. Nothing was looked up on a service.
          </p>
        </StatePanel>
      ) : (
        <StatePanel title={`No grants can be shown for ${dataset}`} tone="warning" action={{ href: "/data", label: "Open dataset inputs" }}>
          <p>
            <span className="mono">{dataset}</span> is not a dataset version this page knows, so no grant is shown for it.
            Nothing was looked up on a service.
          </p>
        </StatePanel>
      )}
      {dataset !== READBACK_DATASET_KEY && (
        <nav className="acts" aria-label="Grant page actions">
          <Link prefetch={false} className="btn" href={SHARING_LINKS.provider}>Back to your provider profile</Link>
        </nav>
      )}
    </Shell>
  );
}
