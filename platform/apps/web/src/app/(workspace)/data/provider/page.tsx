import { Shell } from "@/components/m8/shell";
import { ProviderProfile } from "@/components/m8/provider-profile";
import { parseProviderState } from "@/lib/m8/provider-profile";

export const metadata = { title: "Your provider profile — GeFi" };

// Design source: G03-S01 "Your provider profile" (#100).
export default async function ProviderProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const state = parseProviderState(params.state);
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Northwind Analytics", "Data", "Provider profile"]} role="Data provider">
      <div className="ph">
        <div>
          <h1 id="h-provider-profile" tabIndex={-1}>Your provider profile</h1>
          <p>
            Who you are sharing as, and everything you have described or shared from this workspace. Start a new dataset
            here, or open one to see its exact version, who may use it and how it has been used.
          </p>
        </div>
      </div>
      <ProviderProfile key={state} state={state} />
    </Shell>
  );
}
