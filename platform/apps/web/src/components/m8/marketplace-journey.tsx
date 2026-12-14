"use client";

import { ListingPublication } from "./listing-publication";
import { MarketplaceDiscovery } from "./marketplace-discovery";
import { useWorkspace } from "./workspace-provider";

/** One tab-scoped listing record connects publication and new-use discovery. */
export function MarketplaceJourney() {
  const { marketplacePublication: publication, setMarketplacePublication: setPublication } = useWorkspace();
  return <>
    <MarketplaceDiscovery publication={publication} />
    <ListingPublication publication={publication} onChange={setPublication} />
  </>;
}
