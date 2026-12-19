import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";

export const metadata = { title: "Insights · Paper portfolio — GeFi" };
export default async function InsightsPage({ searchParams }: { searchParams: BoardSearchParams }) {
  return <PaperBoardRoute screenKey="insights" crumb="Insights" params={await searchParams} />;
}
