import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import {
  missingInputs, PERSPECTIVES, QUEUES, queueClaims, screening, screeningHref, screeningSelection, stateCounts, STATES,
  type Perspective, type Queue, type ScreenedClaim,
} from "@/lib/m8/claim-screening";

export const metadata = { title: "Claim Fraud Vision screening states — GeFi" };

type Props = { searchParams: Promise<{ claim?: string | string[]; queue?: string | string[]; as?: string | string[] }> };
const sourcePath = `https://github.com/GenerativeFinance/gefi/blob/${screening.source.revision}`;

function PerspectiveNav({ claim, queue, perspective }: { claim: string | null; queue: Queue; perspective: Perspective }) {
  return <nav aria-label="Demo perspective" className="col">
    <p className="sm">Demo perspectives only. Choosing one never changes anyone&apos;s real access, and no reviewer session exists.</p>
    <ul className="row" style={{ flexWrap: "wrap", gap: 8, listStyle: "none", padding: 0 }}>
      {(Object.keys(PERSPECTIVES) as Perspective[]).map(key => <li key={key}>
        <Link className="btn" href={screeningHref(claim, queue, key)} aria-current={key === perspective ? "true" : undefined}>{PERSPECTIVES[key].name}</Link>
      </li>)}
    </ul>
    <p className="sm">{PERSPECTIVES[perspective].detail}</p>
  </nav>;
}

function QueueNav({ queue, perspective }: { queue: Queue; perspective: Perspective }) {
  const counts = stateCounts();
  return <nav aria-label="Screening queue">
    <ul className="row" style={{ flexWrap: "wrap", gap: 8, listStyle: "none", padding: 0 }}>
      {(Object.keys(QUEUES) as Queue[]).map(key => <li key={key}>
        <Link className="btn" href={screeningHref(null, key, perspective)} aria-current={key === queue ? "true" : undefined}>
          {QUEUES[key].name} ({QUEUES[key].states.reduce((total, state) => total + counts[state], 0)})
        </Link>
      </li>)}
    </ul>
  </nav>;
}

function Claim({ claim, queue, perspective }: { claim: ScreenedClaim; queue: Queue; perspective: Perspective }) {
  const evidenceAllowed = perspective === "reviewer";
  const state = STATES[claim.state];
  const missing = missingInputs(claim);
  return <section className="card col" aria-labelledby="claim-heading" style={{ overflowWrap: "anywhere" }}>
    <h2 id="claim-heading">Claim <code>{claim.claimId}</code></h2>
    <section className="card col" aria-labelledby="claim-state-heading" data-state={claim.state}>
      <h3 id="claim-state-heading">Screening state · {state.heading}</h3>
      <p>{state.detail}</p>
      {missing.length > 0 && <p>Missing inputs: {missing.join(", ")}.</p>}
      {state.recovery && <p><b>Next step:</b> {state.recovery}</p>}
      <p>Nothing here denies the claim, records a fraud finding or changes the claim.</p>
    </section>
    <h3>Image evidence</h3>
    {!evidenceAllowed && <p role="note">Image evidence is withheld for the {PERSPECTIVES[perspective].name} perspective: files, digests and matched images are not shown.</p>}
    {evidenceAllowed && <>
      <ul className="col" aria-label="Claim images">
        {claim.images.map(image => <li key={image.imageId}>
          <code>{image.fileName}</code> · {image.byteSize} bytes · payload <code>{image.payloadSha256.slice(0, 12)}</code>
          <p>Perceptual hash {image.hashSupplied ? "supplied" : "not supplied"} · capture metadata {image.suppliedExifPresent || image.encodedExifPresent ? "present" : "absent"} · authored sidecar, not extracted from the file</p>
        </li>)}
      </ul>
      {claim.detectedPairs.length > 0 ? <ul className="col" aria-label="Matched source images">
        {claim.detectedPairs.map(pair => <li key={pair.imageId + pair.sourceImageId}>
          <code>{pair.imageId}</code> matched <code>{pair.sourceImageId}</code> at hash distance {pair.distance}{pair.byteEqual ? " · byte-identical" : " · files differ"}
        </li>)}
      </ul> : claim.state === "referred" && <p>The retained trace lists no direct source pair for this referral.</p>}
    </>}
    <Link className="btn" href={screeningHref(null, queue, perspective)}>Return to {QUEUES[queue].name.toLowerCase()}</Link>
  </section>;
}

export default async function ScreeningPage({ searchParams }: Props) {
  const { claim, queue, as } = await searchParams;
  const selection = screeningSelection(claim, queue, as);
  const currentClaim = selection.kind === "claim" ? selection.claim.claimId : null;
  const counts = stateCounts();
  return <Shell active="registry" crumbs={["Models", "Claim Fraud Vision", "Screening states"]}>
    <div className="ph"><div><h1>Claim screening states</h1><p>GF-M12 · retained synthetic development trace · read only</p></div></div>
    <section className="card col" aria-labelledby="screening-source">
      <h2 id="screening-source">Source and limits</h2>
      <p>Synthetic development diagnostics from the retained GF-M12 trace (<a href={`${sourcePath}/${screening.source.result}`}>result</a>, SHA-256 <code>{screening.source.resultSha256.slice(0, 12)}</code>, source <code>{screening.source.revision.slice(0, 12)}</code>). Not customer data and not a scored holdout. Exact perceptual-hash match only; automated denial is not supported.</p>
      <ul>{screening.limitations.map(limit => <li key={limit}>{limit}</li>)}</ul>
      <PerspectiveNav claim={currentClaim} queue={selection.queue} perspective={selection.perspective} />
    </section>
    {counts.screening_unavailable > 0 && <StatePanel title={`${counts.screening_unavailable} claims could not be screened`} tone="warning">
      No hash and no capture metadata. They are not cleared and need manual image review. In this synthetic trace all {screening.unavailableAuthoredAsReuse.claims} were authored as content-reuse copies, which is why a missing hash must never read as clear.
    </StatePanel>}
    {selection.kind === "unavailable" && <StatePanel title="Screening record unavailable" tone="warning">
      {selection.reason} <Link href={screeningHref(null, selection.queue, selection.perspective)}>Return to the screening queues</Link>
    </StatePanel>}
    {selection.kind === "claim" && <Claim claim={selection.claim} queue={selection.queue} perspective={selection.perspective} />}
    {selection.kind !== "claim" && <section className="card col" aria-labelledby="screening-queue-heading">
      <h2 id="screening-queue-heading">{QUEUES[selection.queue].name}</h2>
      <QueueNav queue={selection.queue} perspective={selection.perspective} />
      <ul className="col" aria-label="Screened claims">{queueClaims(selection.queue).map(item => <li key={item.claimId} data-state={item.state}>
        <Link href={screeningHref(item.claimId, selection.queue, selection.perspective)}><code>{item.claimId}</code></Link> · {STATES[item.state].heading}
      </li>)}</ul>
      <Link className="btn" href="/models/claim-fraud-vision">Return to Claim Fraud Vision</Link>
    </section>}
  </Shell>;
}
