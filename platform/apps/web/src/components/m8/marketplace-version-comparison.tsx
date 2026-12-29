"use client";

import { FieldsFollowPage } from "@/components/fields-follow-page";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent } from "react";
import {
  CLAIMS, DEMO_TODAY, LISTING, VERSIONS, newListingUseRestriction, type ModelVersion,
} from "@/lib/m8/listing-publication";
import { comparisonEvidence, marketplaceComparisonHref } from "@/lib/m8/marketplace-comparison";
import { marketSearch, type MarketState } from "@/lib/m8/marketplace";
import { useWorkspace } from "./workspace-provider";
import { dayText } from "@/lib/m8/marketplace-board";
import { g07Href, stateOf, type BoardScreen } from "@/lib/m8/g07-board";
import { BoardNav, BoardStateBanner, BoardStateIndex, BoardTiles } from "./g07-board";

function VersionProfile({ version }: { version: ModelVersion }) {
  const { marketplacePublication } = useWorkspace();
  const restriction = newListingUseRestriction(marketplacePublication, LISTING.model, version.version);
  return (
    <article className="card col" aria-labelledby={`market-version-${version.version}`}>
      <h2 className="b" id={`market-version-${version.version}`}>Version {version.version}</h2>
      <dl className="kvs">
        <dt>Registered</dt><dd>{dayText(version.registered)}</dd>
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

export function MarketplaceVersionComparison({ listing, first, second, chosen, screen, single, unavailable = false }: {
  listing: MarketState;
  first?: ModelVersion;
  second?: ModelVersion;
  chosen: { first: string; second: string };
  /** G07-S03 copy; optional so the page still renders without the board. */
  screen?: BoardScreen;
  /** A model with one registered version: there is nothing to compare (G07-S03.oneversion). */
  single?: { id: string; name: string; version: string };
  /** G07-S03.unavailable as a labelled demo state: no version service exists to fail. */
  unavailable?: boolean;
}) {
  const router = useRouter();
  const { marketplacePublication } = useWorkspace();
  const withdrawn = first && second
    ? [first, second].find((v) => newListingUseRestriction(marketplacePublication, LISTING.model, v.version))
    : undefined;
  const expiredGrant = [first, second].find((v) => v?.data.some((grant) => grant.until < DEMO_TODAY));
  const liveKey = single ? "oneversion" : !first || !second ? "same" : withdrawn ? "withdrawn" : expiredGrant ? "expiredgrant" : "pair";
  const shown = screen ? (unavailable ? stateOf(screen, "unavailable") : stateOf(screen, liveKey)) : null;
  const banner = shown && single ? {
    ...shown, text: `${single.name} has one registered version, v${single.version}. Versions can be compared only within a listing that has two or more; the model page says how many exist.`,
    cta: `Open ${single.name}`,
  } : shown && !unavailable && liveKey === "pair" && first && second ? { ...shown, title: `v${first.version} and v${second.version} are shown side by side` } : shown;
  const here = "/marketplace/compare?model=MDL-0012&first=0.5&second=0.6";

  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    router.push(marketplaceComparisonHref(listing, String(form.get("first")), String(form.get("second"))));
  }

  if (single && banner && screen) {
    return (
      <div className="col">
        <BoardNav current="market" />
        <div className="ph"><div>
          <h1>Compare marketplace versions</h1>
          <p>{single.name} · {single.id} · 1 version (v{single.version}) · nothing to compare</p>
        </div></div>
        <BoardStateBanner state={banner} demo={false}
          action={<Link className="btn p" href={`/marketplace?model=${single.id}#marketplace-selection`}>Open {single.name}</Link>} />
        <BoardTiles kv={[["Model", `${single.name} · ${single.id}`], ["Versions", `1 (v${single.version})`], ["Compared", "Nothing · one version only"], ["Price, terms, checkout", "Unavailable"]]} />
        <BoardStateIndex screen={screen} live={["pair", "same", "expiredgrant", "withdrawn", "oneversion"]} here={here} current="oneversion" />
      </div>
    );
  }

  return (
    <div className="col">
      {screen && <BoardNav current="market" />}
      <div className="ph"><div>
        <h1>Compare marketplace versions</h1>
        <p>{LISTING.title} · {LISTING.model} · {LISTING.id}</p>
      </div></div>
      {banner && (
        <BoardStateBanner state={banner} demo={unavailable} here={here} live={["pair"]}
          action={liveKey === "expiredgrant" && !unavailable ? <Link className="btn p" href={here}>Back to v0.5 and v0.6</Link>
            : liveKey === "same" && !unavailable ? <Link className="btn p" href={here}>Compare v0.5 with v0.6</Link>
              : liveKey === "pair" && !unavailable ? <Link className="btn p" href={g07Href("detail", "expired")}>Return to selected listing</Link> : undefined} />
      )}
      <Link className="btn" href={`/marketplace${marketSearch(listing)}#marketplace-selection`}>
        Return to selected listing
      </Link>
      <form className="card col" onSubmit={compare}>
        <div className="market-filter-grid">
          <label className="col sm">First version
            <select className="btn" name="first" defaultValue={chosen.first}>
              {VERSIONS.map(({ version }) => <option key={version} value={version}>v{version}</option>)}
            </select>
          </label>
          <label className="col sm">Second version
            <select className="btn" name="second" defaultValue={chosen.second}>
              {VERSIONS.map(({ version }) => <option key={version} value={version}>v{version}</option>)}
            </select>
          </label>
        </div>
        <button className="btn" type="submit">Compare selected versions</button>
        <FieldsFollowPage values={chosen} />
        {(!first || !second) && !banner && <p role="status">Choose two different versions from this listing to compare.</p>}
      </form>
      {first && second && !unavailable && <>
        <p className="call sim">These records describe demo versions. Evaluation numbers are fixture observations and provide no performance ranking. Price, approved terms and checkout are unavailable.</p>
        <div className="g2">
          <VersionProfile version={first} />
          <VersionProfile version={second} />
        </div>
      </>}
      {screen && !unavailable && (
        <section aria-labelledby="all-versions" className="col" style={{ gap: 8 }}>
          <h2 id="all-versions" className="b">All versions of {LISTING.id}</h2>
          <div className="tw" role="region" aria-label={`All versions of ${LISTING.id}`} tabIndex={0}>
            <table className="tbl sm" style={{ minWidth: 760 }}>
              <thead><tr><th scope="col">Version</th><th scope="col">Registered</th><th scope="col">Review</th><th scope="col">Evaluation of this exact version</th><th scope="col">Runtime</th><th scope="col">Data grant</th></tr></thead>
              <tbody>
                {VERSIONS.map((v) => (
                  <tr key={v.version}>
                    <th scope="row">v{v.version}</th>
                    <td>{dayText(v.registered)}</td>
                    <td>{v.review ? `${v.review.id} · ${v.review.state.replaceAll("_", " ")}` : "None"}</td>
                    <td>{v.evaluation?.evaluates === v.version ? `${v.evaluation.id} · ${v.evaluation.result}` : `None · ${v.evaluation?.id ?? "no record"} covers v${v.evaluation?.evaluates ?? "—"} only`}</td>
                    <td>{v.runtime.label}{v.runtime.supported ? "" : " · unsupported"}</td>
                    <td>{v.data.map((g) => `${g.grant} · ${g.until < DEMO_TODAY ? "expired" : "through"} ${dayText(g.until)}`).join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <BoardStateIndex screen={screen} live={["pair", "same", "expiredgrant", "withdrawn", "oneversion"]} here={here} current={unavailable ? "unavailable" : liveKey} />
        </section>
      )}
    </div>
  );
}
