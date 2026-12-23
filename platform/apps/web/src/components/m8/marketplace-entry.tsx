"use client";

import { demoState, type BoardScreen } from "@/lib/m8/g07-board";
import { entitlementSplit } from "@/lib/m8/marketplace-board";
import { MODELS } from "@/lib/m8/model-workspace";
import { useWorkspace } from "./workspace-provider";
import { BoardCards, BoardNav, BoardStateBanner, BoardTiles } from "./g07-board";

/** States of G07-S01 that the catalogue produces itself (search, filters, selection, withdrawal). */
export const CATALOGUE_LIVE = ["results", "zero", "filtered", "outside", "withdrawn"];

/**
 * G07-S01 additions above the existing discovery: the four ways into the one catalogue, the
 * summary tiles and the two catalogue states that need a service (unavailable, offline), shown
 * as labelled demo states. Investors, analysts and developers all use this same route.
 */
export function MarketplaceEntry({ screen, requested }: { screen: BoardScreen; requested: string }) {
  const { marketplaceLicences } = useWorkspace();
  const demo = demoState(screen, requested, CATALOGUE_LIVE);
  const split = entitlementSplit(marketplaceLicences);
  const runnable = MODELS.filter((m) => m.capability === "local_fixture").length;
  const unavailable = demo?.key === "unavailable";
  const entitlements = [
    split.inForce ? `${split.inForce} in force` : null,
    split.paused ? `${split.paused} paused` : null,
    `${split.none} none`,
    `${split.expired} expired`,
  ].filter(Boolean).join(" · ");
  return (
    <div className="col">
      <BoardNav current="market" />
      {demo && <BoardStateBanner state={demo} demo here="/marketplace" live={CATALOGUE_LIVE} />}
      <BoardTiles label="Catalogue summary" kv={demo?.kv ?? [
        ["Can run here", `${runnable} (local sample)`],
        ["Runtime not connected", String(MODELS.length - runnable)],
        ["Entitlements", entitlements],
        ["Price", "Unavailable · none approved"],
        ["Ratings and popularity", "Not collected · not used"],
      ]} />
      {!unavailable && <BoardCards title={screen.cardsTitle} cards={(screen.cards ?? []).slice(0, 4)} />}
    </div>
  );
}
