import { PaperWatchlist } from "@/components/m8/paper-watchlist";
import { Shell } from "@/components/m8/shell";
import type { BoardSearchParams } from "@/components/m8/paper-board-route";
import { pickState } from "@/lib/m8/paper-portfolio-board";
import { BOARD_NAV, boardScreen } from "@/lib/m8/paper-portfolio-board-data";

export const metadata = { title: "Watchlist · Paper portfolio — GeFi" };
export default async function WatchlistPage({ searchParams }: { searchParams: BoardSearchParams }) {
  const params = await searchParams;
  const screen = boardScreen("watchlist");
  return <Shell active="portfolio" crumbs={["Northwind Analytics", "Portfolio", "Watchlist"]}>
    <PaperWatchlist screen={screen} initialState={pickState(screen, params.state)} nav={BOARD_NAV} />
  </Shell>;
}
