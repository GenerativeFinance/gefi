import { HeldDecisionPage } from "@/components/m8/held-decision-page";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Data feeds and paid dataset access (held) — Datasets — GeFi" };

// G07-S13 · Gated decision concept: no feed, subscription or paid access can be started here.
export default async function DataFeedsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = firstParam((await searchParams).state);
  return (
    <Shell active="data" crumbs={["Northwind Analytics", "Datasets", "Feeds (held)"]} role="Data provider">
      <HeldDecisionPage screen={g07Screen("feeds")} defs={g07Definitions("feeds")} requested={state} here="/data/feeds"
        nav="feeds" reason="Held: needs an owner decision and a data licence. No feed for DS-0131 can be started and nothing is delivered or charged." />
    </Shell>
  );
}
