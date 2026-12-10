"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent } from "react";
import {
  CLAIMS, DEMO_TODAY, LISTING, VERSIONS, newListingUseRestriction, type ModelVersion,
} from "@/lib/m8/listing-publication";
import { comparisonEvidence, marketplaceComparisonHref } from "@/lib/m8/marketplace-comparison";
import { marketSearch, type MarketState } from "@/lib/m8/marketplace";
import { useWorkspace } from "./workspace-provider";

function VersionProfile({ version }: { version: ModelVersion }) {
  const { marketplacePublication } = useWorkspace();
  const restriction = newListingUseRestriction(marketplacePublication, LISTING.model, version.version);
  return (
    <article className="card col" aria-labelledby={`market-version-${version.version}`}>
      <h2 className="b" id={`market-version-${version.version}`}>Version {version.version}</h2>
      <dl className="kvs">
        <dt>Evaluation</dt><dd>{comparisonEvidence(version)}</dd>
        <dt>Review</dt>
        <dd>{version.review ? (
          <>{version.review.id} · {version.review.state.replaceAll("_", " ")}.
            {version.review.conditions.map((condition) => <p key={condition}>{condition}</p>)}</>
        ) : "No review covers this version."}</dd>
        <dt>Supported use</dt>
        <dd>{CLAIMS.find((claim) => claim.basis === "spec")?.text}. Inspect the demo specification and retained evidence.</dd>
        <dt>Runtime</dt>
        <dd>{version.runtime.label}. {version.runtime.supported
          ? "Publication simulation only. Training and deployment are unavailable."
          : "Unsupported in this workspace."}</dd>
        <dt>Fixture data grants</dt>
        <dd>{version.data.map((grant) => (
          <p key={grant.grant}>{grant.dataset} · {grant.grant} · {grant.until < DEMO_TODAY ? "expired" : "recorded through"} {grant.until}</p>
        ))}</dd>
        <dt>Paper use</dt><dd>Ineligible. This listing has no connected runtime or signals for a paper portfolio.</dd>
        {restriction && <><dt>Listing status</dt><dd>{restriction}</dd></>}
      </dl>
    </article>
  );
}

export function MarketplaceVersionComparison({ listing, first, second }: {
  listing: MarketState;
  first?: ModelVersion;
  second?: ModelVersion;
}) {
  const router = useRouter();

  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    router.push(marketplaceComparisonHref(listing, String(form.get("first")), String(form.get("second"))));
  }

  return (
    <div className="col">
      <div className="ph"><div>
        <h1>Compare marketplace versions</h1>
        <p>{LISTING.title} · {LISTING.model} · {LISTING.id}</p>
      </div></div>
      <Link className="btn" href={`/marketplace${marketSearch(listing)}#marketplace-selection`}>
        Return to selected listing
      </Link>
      <form className="card col" onSubmit={compare}>
        <div className="market-filter-grid">
          <label className="col sm">First version
            <select className="btn" name="first" defaultValue={first?.version ?? "0.5"}>
              {VERSIONS.map(({ version }) => <option key={version} value={version}>v{version}</option>)}
            </select>
          </label>
          <label className="col sm">Second version
            <select className="btn" name="second" defaultValue={second?.version ?? "0.6"}>
              {VERSIONS.map(({ version }) => <option key={version} value={version}>v{version}</option>)}
            </select>
          </label>
        </div>
        <button className="btn" type="submit">Compare selected versions</button>
        {(!first || !second) && <p role="status">Choose two different versions from this listing to compare.</p>}
      </form>
      {first && second && <>
        <p className="call sim">These records describe demo versions. Evaluation numbers are fixture observations and provide no performance ranking. Price, approved terms and checkout are unavailable.</p>
        <div className="g2">
          <VersionProfile version={first} />
          <VersionProfile version={second} />
        </div>
      </>}
    </div>
  );
}
