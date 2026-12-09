import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import {
  providerProposalFixtureId, providerProposalHref, providerProposalRevisionIds, readProviderProposalFixture,
} from "@/lib/m8/provider-proposal-fixture";

export const metadata = { title: "Provider proposal review fixture — GeFi" };

const statusLabel = { pending: "Pending policy check", refused: "Refused", eligible: "Eligible for review" } as const;

export default async function ProviderProposalPage({ searchParams }: { searchParams: Promise<{ revision?: string | string[] }> }) {
  const requested = (await searchParams).revision ?? "1";
  const proposal = typeof requested === "string" ? await readProviderProposalFixture(requested).catch(() => null) : null;

  return <Shell project="SME Credit Pilot" active="data" crumbs={["Data", "Provider proposal"]} role="Data custodian">
    <div className="ph"><div>
      <h1>Provider proposal review fixture</h1>
      <p>{providerProposalFixtureId} · synthetic submission history. The policy checks below use the recorded dataset terms at the fixture dates.</p>
    </div></div>
    <nav className="acts" aria-label="Proposal revisions">
      {providerProposalRevisionIds.map(revision => <Link key={revision} className="btn" href={providerProposalHref(revision)}
        aria-current={proposal?.revision === revision ? "page" : undefined}>Revision {revision}</Link>)}
      <Link className="btn" href="/data">Back to dataset inputs</Link>
    </nav>
    {!proposal ? <section className="card col" role="alert">
      <h2>Proposal revision unavailable</h2>
      <p>Choose an available revision above to inspect its evidence.</p>
    </section> : <section className="card col" aria-labelledby="proposal-revision">
      <h2 id="proposal-revision">Revision {proposal.revision} · {statusLabel[proposal.status]}</h2>
      <p>{proposal.reason}</p>
      <p className="sm">Fixture outcome only. Provider submission and publication require an authorized owner service.</p>
      <dl className="kvs">
        <dt>Requested use</dt>
        <dd>Evaluation · {proposal.output === "raw_records" ? "raw records" : "aggregate metrics"}</dd>
        <dt>Source version</dt>
        <dd><Link href={`/data?dataset=${encodeURIComponent(proposal.source)}`}>{proposal.source.replace("@", " v")}</Link> · <code>{proposal.snapshotId}</code></dd>
        <dt>Snapshot as of</dt>
        <dd><time dateTime={proposal.asOf}>{proposal.asOf}</time></dd>
        <dt>Recorded use policy</dt>
        <dd>{proposal.recordedPolicy} · {proposal.storageBoundary === "participant_local" ? "records stay with the provider" : "tenant storage"}</dd>
      </dl>
      <details>
        <summary>Evidence identities for revision {proposal.revision}</summary>
        <dl className="kvs" style={{ overflowWrap: "anywhere" }}>
          <dt>Snapshot SHA-256</dt><dd><code>{proposal.snapshotDigest}</code></dd>
          <dt>Schema SHA-256</dt><dd><code>{proposal.schemaDigest}</code></dd>
          <dt>Recorded policy SHA-256</dt><dd><code>{proposal.policyDigest}</code></dd>
        </dl>
      </details>
      <section className="col" aria-labelledby="proposal-history">
        <h3 id="proposal-history">History · Revision {proposal.revision}</h3>
        <ol className="col">
          <li><time dateTime={proposal.submittedAt}>{proposal.submittedAt}</time> · Fixture submission recorded.</li>
          {proposal.checkedAt && <li><time dateTime={proposal.checkedAt}>{proposal.checkedAt}</time> · Recorded use check · {statusLabel[proposal.status]}.</li>}
        </ol>
      </section>
    </section>}
  </Shell>;
}
