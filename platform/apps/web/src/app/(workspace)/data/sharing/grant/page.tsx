import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { SharingGrantForm } from "@/components/m8/sharing-grant-form";
import { StatePanel } from "@/components/m8/state-panel";
import { SHARING_CONTEXT, SHARING_LINKS } from "@/lib/m8/provider-sharing";
import { GRANT_METHOD } from "@/lib/m8/sharing-grant";

export const metadata = { title: "Who may use it, for what, until when — GeFi" };

// Design source: G03-S10 "Who may use it, for what, until when" (#100, #85). A draft kept in this browser; no grant
// contract exists. An unknown version or method is a page state (/data/loading.tsx wraps this route, so never a 404).
export default async function SharingGrantPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const dataset = typeof params.dataset === "string" ? params.dataset : SHARING_CONTEXT.datasetRef;
  const method = typeof params.method === "string" ? params.method : GRANT_METHOD;
  const example = params.state === "notmember" ? "notmember" : null;
  const known = dataset === SHARING_CONTEXT.datasetRef;
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Sharing method", "Recipient, purpose and expiry"]} role="Data provider">
      <div className="ph">
        <div>
          <h1 id="h-sharing-grant" tabIndex={-1}>Who may use it, for what, until when</h1>
          <p>
            Name the recipient, the purpose and the date access ends. The form checks your choices against the recorded
            terms and keeps a draft in this browser. It does not create a grant.
          </p>
        </div>
      </div>
      {known && method === GRANT_METHOD ? (
        <>
          <nav aria-label="Example states" className="row">
            <span className="xs mu">Example states (demo fixture):</span>
            <Link prefetch={false} className="btn s" aria-current={example ? undefined : "page"} href={`/data/sharing/grant?dataset=${encodeURIComponent(dataset)}&method=${GRANT_METHOD}`}>Current members</Link>
            <Link prefetch={false} className="btn s" aria-current={example ? "page" : undefined} href={`/data/sharing/grant?dataset=${encodeURIComponent(dataset)}&method=${GRANT_METHOD}&state=notmember`}>Recipient left</Link>
          </nav>
          <SharingGrantForm key={example ?? "current"} example={example} focusHeading={typeof params.from === "string"} />
        </>
      ) : known && method === "aggregate" ? (
        <>
          <StatePanel title="This form drafts direct-read grants only" tone="warning" action={{ href: SHARING_LINKS.aggregate, label: "Back to the aggregate preview" }}>
            <p>
              An aggregate-output grant names who may request totals rather than which fields they may read, and its
              draft form is not available yet. Nothing was saved and no grant exists.
            </p>
          </StatePanel>
          <nav className="acts" aria-label="Grant draft actions">
            <Link prefetch={false} className="btn" href={SHARING_LINKS.cards}>Back to the method cards</Link>
          </nav>
        </>
      ) : (
        <>
          <StatePanel title={known ? "Sharing method not available here" : "Dataset version not found"} tone="warning" action={{ href: SHARING_LINKS.cards, label: "Back to the method cards" }}>
            <p>
              {known
                ? <><span className="mono">{method}</span> is not a method this form can draft. Choose an eligible method on the method cards. </>
                : <><span className="mono">{dataset}</span> is not a dataset version this form knows. </>}
              Nothing was looked up on a service and nothing was saved.
            </p>
          </StatePanel>
          <nav className="acts" aria-label="Grant draft actions">
            <Link prefetch={false} className="btn" href="/data/provider">Return to your provider profile</Link>
          </nav>
        </>
      )}
    </Shell>
  );
}
