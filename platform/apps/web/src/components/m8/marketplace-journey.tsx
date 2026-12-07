"use client";

import { useState } from "react";
import { startPublication } from "@/lib/m8/listing-publication";
import { ListingPublication } from "./listing-publication";
import { MarketplaceDiscovery } from "./marketplace-discovery";

/** One tab-scoped listing record connects publication and new-use discovery. */
export function MarketplaceJourney() {
  const [publication, setPublication] = useState(startPublication);
  return <>
    <MarketplaceDiscovery publication={publication} />
    <ListingPublication publication={publication} onChange={setPublication} />
  </>;
}
