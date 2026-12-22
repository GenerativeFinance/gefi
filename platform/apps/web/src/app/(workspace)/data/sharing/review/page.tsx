import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { SharingReview } from "@/components/m8/sharing-review";
import { StatePanel } from "@/components/m8/state-panel";
import { SHARING_CONTEXT, SHARING_LINKS } from "@/lib/m8/provider-sharing";

export const metadata = { title: "Save and review — GeFi" };

// Design source: G03-S11 "Save and review" (#100, #85, #1127). A reading of local drafts; no provider write route
// exists. An unknown version is a page state (/data/loading.tsx wraps this route, so it must never be a 404).
export default async function SharingReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const dataset = typeof params.dataset === "string" ? params.dataset : SHARING_CONTEXT.datasetRef;
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Sharing method", "Save and review"]} role="Data provider">
      <div className="ph">
        <div>
          <h1 id="h-sharing-review" tabIndex={-1}>Save and review</h1>
          <p>
            Everything that would be submitted, in one place: the dataset description, its terms, the version to bind and
            the grant. Reading it changes nothing. Submitting is one explicit action, and this page says plainly whether
            that action exists.
          </p>
        </div>
      </div>
      {dataset === SHARING_CONTEXT.datasetRef ? <SharingReview /> : (
        <>
          <StatePanel title="Dataset version not found" tone="warning" action={{ href: SHARING_LINKS.cards, label: "Back to the method cards" }}>
            <p>
              <span className="mono">{dataset}</span> is not a dataset version with drafts in this browser. Nothing was
              looked up on a service.
            </p>
          </StatePanel>
          <nav className="acts" aria-label="Review actions">
            <Link prefetch={false} className="btn" href="/data/provider">Return to your provider profile</Link>
          </nav>
        </>
      )}
    </Shell>
  );
}
