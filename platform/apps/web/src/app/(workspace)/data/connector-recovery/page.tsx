import Link from "next/link";
import { ProviderLocation } from "@/components/m8/provider-location";
import { Shell } from "@/components/m8/shell";
import { parseProviderView } from "@/lib/m8/connector-recovery";

export const metadata = { title: "Where does the data stay? — GeFi" };

// Design source: G03-S03 "Where does the data stay?" (#100), around the connector recovery fixture (#1119).
export default async function ConnectorRecoveryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const initial = parseProviderView(params["provider-state"]);
  return (
    <Shell project="Atlas Runway Plan" active="conn" crumbs={["Northwind Analytics", "Data", "Where does the data stay?"]} role="Data provider">
      <div className="ph">
        <div>
          <h1>Where does the data stay?</h1>
          <p>
            Registration starts with where the records live. Choose to leave them where they are and connect in
            place, and check that the connection can be reached before you describe the dataset.
          </p>
        </div>
      </div>
      <ProviderLocation key={initial} initial={initial} />
      <nav className="acts" aria-label="Onward">
        <Link className="btn" href="/data/provider">Back to your provider profile</Link>
        <Link className="btn" href="/data/connections">All connections</Link>
        <Link className="btn" href="/data">Back to datasets</Link>
      </nav>
    </Shell>
  );
}
