import { Shell } from "@/components/m8/shell";
import { SharingMethodMatrix } from "@/components/m8/sharing-method-matrix";
import { parseS08State } from "@/lib/m8/provider-sharing";

export const metadata = { title: "What each sharing method needs — GeFi" };

// Design source: G03-S08 "What each sharing method needs" (#101). Read-only; no capability service is contacted.
export default async function SharingMethodNeedsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const state = parseS08State(params.state);
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Sharing method", "What each method needs"]} role="Data provider">
      <div className="ph">
        <div>
          <h1 id="h-sharing-needs" tabIndex={-1}>What each sharing method needs</h1>
          <p>
            One row per method: what the recorded terms must allow, which service must exist, and what the method does
            and does not establish. Use it to understand an unavailable card; nothing here can be switched on from this
            page.
          </p>
        </div>
      </div>
      <SharingMethodMatrix key={state} state={state} />
    </Shell>
  );
}
