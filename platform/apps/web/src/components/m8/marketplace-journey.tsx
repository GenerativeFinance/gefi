"use client";

import type { BoardState } from "@/lib/m8/g07-board";
import { ListingPublication } from "./listing-publication";
import { MarketplaceDiscovery } from "./marketplace-discovery";
import { useWorkspace } from "./workspace-provider";

/** One tab-scoped listing record connects publication and new-use discovery. */
export function MarketplaceJourney({ catalogueState = "", detailDemo = null }: { catalogueState?: string; detailDemo?: BoardState | null }) {
  const { marketplacePublication: publication, setMarketplacePublication: setPublication } = useWorkspace();
  return <>
    <MarketplaceDiscovery publication={publication} catalogueState={catalogueState} detailDemo={detailDemo} />
    <ListingPublication publication={publication} onChange={setPublication} />
  </>;
}
