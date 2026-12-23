"use client";

import Link from "next/link";
import { useState } from "react";
import { demoState, g07Href, stateOf, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import { dayText, developerBySlug, profileVersions, projectLabel } from "@/lib/m8/marketplace-board";
import { marketListing } from "@/lib/m8/marketplace";
import {
  BoardActions, BoardCards, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTiles, boardStyles,
} from "./g07-board";

const LIVE = ["published", "notfound", "draft"];
const ABOUT_LIMIT = 280;

/**
 * G07-S05 · Developer profile. Only Kenji Mori's profile is drawn in the spec. Version facts are
 * read from listing-publication.ts; the publication acknowledgement PRF-ACK-0003 is a design
 * fixture, because no member-profile service exists.
 */
export function DeveloperProfile({ screen, defs, slug, requested }: {
  screen: BoardScreen; defs: readonly Definition[]; slug: string; requested: string;
}) {
  const here = `/marketplace/developers/${slug}`;
  const developer = slug === "kenji-mori" ? developerBySlug(slug) : null;
  const [about, setAbout] = useState("");
  const [draftView, setDraftView] = useState(requested === "draft");
  const demo = developer ? demoState(screen, requested, LIVE) : null;

  if (!developer) {
    const notFound = stateOf(screen, "notfound");
    return (
      <div className="col">
        <BoardNav current="developers" />
        <BoardHeading screen={screen} ctx={`Developer profile · ${here} · not found`} />
        <BoardStateBanner
          state={{ ...notFound, text: `Nothing is published at ${here}. The person may not have published a profile, may have left the workspace, or the address may be mistyped.` }}
          demo={false}
        />
        <BoardDefinitions defs={defs} />
      </div>
    );
  }

  const model = developer.models[0];
  const listing = marketListing(model.id);
  const versions = profileVersions(model.version);
  const own = versions.filter((v) => v.ownEvaluation).length;
  const reviewed = versions.filter((v) => v.reviewed).length;
  const current = demo ?? (draftView ? stateOf(screen, "draft") : stateOf(screen, "published"));
  const hideAll = demo?.noRows;
  const kv = current.kv ?? [
    ["Developer", developer.name],
    ["Member of", developer.projects.map(projectLabel).join(" · ")],
    ["Owns", `${developer.models.length} model · ${model.id} · ${versions.length} versions`],
    ["Versions with their own evaluation", `${own} of ${versions.length}`],
    ["Versions reviewed", `${reviewed} of ${versions.length}`],
    ["Identity check", "Not performed"],
    ["Visible to", "Workspace members only"],
    ["Published", "4 Dec 2026 09:20 UTC · PRF-ACK-0003 (design fixture)"],
  ];

  return (
    <div className="col">
      <BoardNav current="developers" />
      <BoardHeading screen={screen} ctx={current.ctxHere ?? screen.ctx} />
      {demo ? (
        <BoardStateBanner state={demo} demo here={here} live={LIVE} />
      ) : draftView ? (
        <BoardStateBanner state={current} demo={false}
          action={<button type="button" className="btn p" onClick={() => setDraftView(false)}>See the published view</button>} />
      ) : (
        <BoardStateBanner state={current} demo={false}
          action={<Link className="btn p" href={g07Href("detail", "expired")}>Open MDL-0012 v0.5</Link>} />
      )}
      {!hideAll && <BoardTiles kv={kv} />}
      {!hideAll && (
        <div className="tw" role="region" aria-label={screen.tableLabel} tabIndex={0} data-testid="profile-versions">
          <table className={`tbl sm ${boardStyles.wrapTable}`} style={{ minWidth: 860 }}>
            <thead><tr>{screen.cols?.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Action</th></tr></thead>
            <tbody>
              {versions.map(({ version, listing: place, ownEvaluation, reviewed: isReviewed }) => (
                <tr key={version.version}>
                  <th scope="row">{model.id} v{version.version} · registered {dayText(version.registered)}</th>
                  <td>LST-0031 · {place.toLowerCase()}</td>
                  <td>{ownEvaluation ? `${version.evaluation!.id} · ${version.evaluation!.result}` : `None · ${version.evaluation?.id ?? "no evaluation"} covers v${version.evaluation?.evaluates ?? "—"} only`}</td>
                  <td>{isReviewed ? `${version.review!.id} · ${version.review!.state.replaceAll("_", " ")}` : "None"}</td>
                  <td>{version.runtime.label}{version.runtime.supported ? "" : " · unsupported"}</td>
                  <td>{place === "Listed version" && listing.entitlement.state === "expired"
                    ? `Entitlement expired · ${listing.entitlement.id}`
                    : version.data.some((g) => g.until < "2026-12-07") ? `Data grant ${version.data[0].grant} expired ${dayText(version.data[0].until)}` : "Not offered"}</td>
                  <td>
                    {place === "Listed version" && <Link className="btn s" href={g07Href("detail", "expired")}>Open model<span className="sr-only"> {model.id} v{version.version}</span></Link>}
                    {place === "Earlier version" && <Link className="btn s" href={g07Href("compare", "expiredgrant")}>Compare versions<span className="sr-only"> including v{version.version}</span></Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!demo?.noCards && <BoardCards title={screen.cardsTitle} cards={current.cards ?? screen.cards ?? []} />}
      {(draftView && !demo) && (
        <section className="card col" aria-labelledby="profile-draft">
          <h2 id="profile-draft" className="b sm">About (draft in this browser tab)</h2>
          <label className={boardStyles.field} htmlFor="profile-about">
            About
            <textarea id="profile-about" className="btn" maxLength={ABOUT_LIMIT} value={about} aria-describedby="profile-about-left"
              onChange={(e) => setAbout(e.target.value)} />
          </label>
          <p id="profile-about-left" className="xs mu" aria-live="polite">{ABOUT_LIMIT - about.length} characters left</p>
          <button type="button" className={`btn ${boardStyles.full}`} aria-disabled="true" aria-describedby="profile-publish-reason"
            onClick={(e) => e.preventDefault()}>Publish to the workspace</button>
          <p id="profile-publish-reason" className="xs mu">
            No member-profile service exists, so nothing can be published. Your text stays in this tab and nobody else can read it.
          </p>
        </section>
      )}
      {!demo && !draftView && (
        <button type="button" className="btn" onClick={() => setDraftView(true)}>Demo: edit this profile as its owner</button>
      )}
      <BoardActions actions={screen.actions ?? []} />
      <BoardStateIndex screen={screen} live={LIVE} here={here} current={current.key} />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
