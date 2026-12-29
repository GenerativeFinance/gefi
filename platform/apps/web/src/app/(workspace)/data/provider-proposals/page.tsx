import { AddressNotice } from "@/components/m8/address-notice";
import Link from "next/link";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { Shell } from "@/components/m8/shell";
import tableStyles from "@/components/m8/dataset-versions.module.css";
import styles from "@/components/m8/sharing-methods.module.css";
import {
  providerProposalFixtureId, providerProposalHref, providerProposalRevisionIds, providerProposalRows, providerProposalStatusLabel as statusLabel,
  readProviderProposalFixture,
} from "@/lib/m8/provider-proposal-fixture";
import { SHARING_CONTEXT, SHARING_LINKS } from "@/lib/m8/provider-sharing";

export const metadata = { title: "Provider proposal review fixture — GeFi" };

const OWN_PROPOSAL = SHARING_CONTEXT.datasetId;
const ownProposalHref = `/data/provider-proposals?proposal=${OWN_PROPOSAL}`;
const outputLabel = (output: string) => (output === "raw_records" ? "raw records" : "aggregate metrics");
// ISO times wrap after the date at narrow widths.
const isoTime = (iso: string) => { const [day, time] = iso.split("T"); return <time dateTime={iso}>{day}T<wbr />{time}</time>; };

export default async function ProviderProposalPage({ searchParams }: { searchParams: Promise<{ revision?: string | string[]; proposal?: string | string[] }> }) {
  const params = await searchParams;
  const own = params.proposal === OWN_PROPOSAL && params.revision === undefined;
  const requested = params.revision ?? "1";
  const proposal = !own && typeof requested === "string" ? await readProviderProposalFixture(requested).catch(() => null) : null;
  const rows = own ? [] : await providerProposalRows();
  const chosen = params.revision !== undefined;

  return <Shell project={own ? "Atlas Runway Plan" : "SME Credit Pilot"} active="data" crumbs={["Data", "Provider proposal"]} role="Data custodian">
    <AddressNotice values={[{ what: "proposal", asked: params.proposal, known: [OWN_PROPOSAL], shown: "the worked example, DS-0102," }]} />
    <div className="ph"><div>
      <h1>Provider proposal review fixture</h1>
      <p>{providerProposalFixtureId} · synthetic submission history. The policy checks below use the recorded dataset terms at the fixture dates.</p>
    </div></div>
    <nav className="acts" aria-label="Proposal revisions">
      {providerProposalRevisionIds.map(revision => <Link key={revision} className={`btn ${styles.action}`} href={providerProposalHref(revision)}
        aria-current={!own && proposal?.revision === revision ? "page" : undefined}>Revision {revision}</Link>)}
      <Link className={`btn ${styles.action}`} href={ownProposalHref} aria-current={own ? "page" : undefined}>Your proposal · {OWN_PROPOSAL}</Link>
      <Link className={`btn ${styles.action}`} href="/data">Back to dataset inputs</Link>
    </nav>
    {!own && <section className="col" aria-labelledby="proposal-compare">
      <h2 id="proposal-compare" className="sm b">Compare the revisions</h2>
      <div className="tw" role="region" tabIndex={0} aria-label="Proposal revisions compared">
        <table className={`tbl sm ${tableStyles.stack}`}>
          <thead><tr>
            <th scope="col">Revision</th><th scope="col">Source version</th><th scope="col">Requested use</th>
            <th scope="col">Submitted (UTC)</th><th scope="col">Checked (UTC)</th><th scope="col">Outcome</th><th scope="col">Open</th>
          </tr></thead>
          <tbody>
            {rows.map(row => <tr key={row.revision}>
              <th scope="row">Revision {row.revision}</th>
              {row.available ? <>
                <td data-label="Source version">{row.source.replace("@", " v")}</td>
                <td data-label="Requested use">Evaluation · {outputLabel(row.output)}</td>
                <td data-label="Submitted (UTC)">{isoTime(row.submittedAt)}</td>
                <td data-label="Checked (UTC)">{row.checkedAt ? isoTime(row.checkedAt) : "Not checked yet"}</td>
                <td data-label="Outcome">{row.outcome}</td>
              </> : <td data-label="Outcome" colSpan={5}>— · unavailable: its identities did not reproduce</td>}
              <td data-label="Open"><Link className={`btn s ${styles.action}`} href={providerProposalHref(row.revision)}>Open revision {row.revision}</Link></td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>}
    {own ? <section className="card col" aria-labelledby="own-proposal">
      <FocusOnMount id="own-proposal" />
      <h2 id="own-proposal" tabIndex={-1}>Your own proposal is not in this worked example</h2>
      <p>
        The worked example is DS-0102. A proposal for {OWN_PROPOSAL} {SHARING_CONTEXT.datasetName} would appear here with
        the same three outcomes once GeFi can receive provider submissions. Until then it has no status.
      </p>
      <div className="row"><Link prefetch={false} className={`btn p ${styles.action}`} href={SHARING_LINKS.review}>Back to save and review</Link></div>
    </section> : !proposal ? <section className="card col" role="alert">
      {chosen && <FocusOnMount key="unavailable" id="proposal-unavailable" />}
      <h2 id="proposal-unavailable" tabIndex={-1}>Proposal revision unavailable</h2>
      <p>Choose an available revision above to inspect its evidence. The address named a revision this proposal does not have, or its identities did not reproduce.</p>
      <div className="row"><Link className={`btn ${styles.action}`} href={providerProposalHref("3")}>Open revision 3</Link></div>
    </section> : <section className="card col" id="proposal-section" aria-labelledby="proposal-revision">
      {chosen && <FocusOnMount key={proposal.revision} id="proposal-revision" within="proposal-section" />}
      <h2 id="proposal-revision" tabIndex={-1}>Revision {proposal.revision} · {statusLabel[proposal.status]}</h2>
      <p>{proposal.reason}</p>
      <p className="sm">Fixture outcome only. Provider submission and publication require an authorized owner service.</p>
      <dl className="kvs">
        <dt>Requested use</dt>
        <dd>Evaluation · {outputLabel(proposal.output)}</dd>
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
      {proposal.status === "eligible" && <div className="row">
        <Link prefetch={false} className={`btn p ${styles.action}`} href={SHARING_LINKS.version}>See the readback for your own dataset, {OWN_PROPOSAL}</Link>
      </div>}
      {proposal.status !== "eligible" && <div className="row">
        <Link className={`btn ${styles.action}`} href={providerProposalHref("3")}>Open revision 3</Link>
      </div>}
    </section>}
  </Shell>;
}
