import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { SharingMethodCards } from "@/components/m8/sharing-method-cards";
import { StatePanel } from "@/components/m8/state-panel";
import { parseS07State } from "@/lib/m8/provider-sharing";

export const metadata = { title: "Choose how this dataset may be shared — GeFi" };

// Design source: G03-S07 "Choose how this dataset may be shared" (#100). An unknown version is a page state
// (/data/loading.tsx wraps this route, so it must never be a 404).
export default async function SharingMethodsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const dataset = typeof params.dataset === "string" ? params.dataset : undefined;
  const state = parseS07State(dataset, params.state);
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Sharing method"]} role="Data provider">
      <div className="ph">
        <div>
          <h1 id="h-sharing" tabIndex={-1}>Choose how this dataset may be shared</h1>
          <p>
            Each card is one way of letting someone use the data. A card can be chosen only when the recorded terms
            allow it and the service for it exists; every other card says exactly why not. Choosing a method starts a
            draft; it grants nothing.
          </p>
        </div>
      </div>
      {state ? (
        <SharingMethodCards key={state} state={state} />
      ) : (
        <>
          <StatePanel title="Dataset version not found" tone="warning" action={{ href: "/data", label: "Open dataset inputs" }}>
            <p>
              {dataset ? <><span className="mono">{dataset}</span> is not a dataset version this page knows. </> : null}
              Sharing methods are shown for a registered version or a local draft; nothing was looked up on a service.
            </p>
          </StatePanel>
          <nav className="acts" aria-label="Sharing page actions">
            <Link prefetch={false} className="btn" href="/data/provider">Return to your provider profile</Link>
          </nav>
        </>
      )}
    </Shell>
  );
}
