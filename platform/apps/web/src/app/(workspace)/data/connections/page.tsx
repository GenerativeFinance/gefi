import Link from "next/link";
import { ConnectionsView } from "@/components/m8/connections-view";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import { PROJECT_DATASET_CONNECTIONS, RECOVERY_HREF, parseConnectionsState } from "@/lib/m8/connections";

export const metadata = { title: "Connections — GeFi" };

// Design source: G01-S12 "Connections" and G03-S03 (#100). No connections read is connected: demo records.
export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const state = parseConnectionsState(params.state);
  // The PRJ-014 dataset table does not depend on connection health, so every state shows it.
  const datasets = (
    <section className="col">
      <h2 id="h-project-datasets" className="sm b">Datasets in Atlas Runway Plan (PRJ-014) and their connection</h2>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="h-project-datasets">
        <table className="tbl sm">
          <thead>
            <tr>
              <th scope="col">Dataset version</th>
              <th scope="col">Rights recorded</th>
              <th scope="col">Connection</th>
              <th scope="col">Meaning</th>
            </tr>
          </thead>
          <tbody>
            {PROJECT_DATASET_CONNECTIONS.map((d) => (
              <tr key={d.version}>
                <th scope="row">{d.version}</th>
                <td>{d.rights}</td>
                <td>{d.connection}</td>
                <td style={{ whiteSpace: "normal" }}>
                  {d.meaning}
                  {d.rightsHref && <> (see <Link href={d.rightsHref}>Dataset rights</Link>)</>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
  return (
    <Shell project="Atlas Runway Plan" active="conn" crumbs={["Northwind Analytics", "Data", "Connections"]} role="Data custodian">
      <div className="ph">
        <div>
          <h1>Connections</h1>
          <p>
            Every data connection in this workspace, its health and what you can do next. Datasets provided as file
            snapshots need no connection.
          </p>
        </div>
      </div>
      {state ? (
        <ConnectionsView key={state} initial={state} datasets={datasets} />
      ) : (
        <StatePanel title="Connections example unavailable" tone="error" action={{ href: "/data/connections", label: "Show the list" }}>
          The address names a connections example that does not exist, so nothing is shown in its place.
        </StatePanel>
      )}
      <nav className="acts" aria-label="Onward">
        <Link className="btn" href="/data">Datasets</Link>
        <Link className="btn" href={RECOVERY_HREF}>Where does the data stay?</Link>
      </nav>
    </Shell>
  );
}
