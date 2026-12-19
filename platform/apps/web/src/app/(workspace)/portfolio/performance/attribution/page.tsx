import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";

export const metadata = { title: "What drove the return · Paper portfolio — GeFi" };
export default async function AttributionPage({ searchParams }: { searchParams: BoardSearchParams }) {
  return <PaperBoardRoute screenKey="attribution" crumb="What drove the return" params={await searchParams} />;
}
