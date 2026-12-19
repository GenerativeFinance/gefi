import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";

export const metadata = { title: "Risk · Paper portfolio — GeFi" };
export default async function RiskPage({ searchParams }: { searchParams: BoardSearchParams }) {
  return <PaperBoardRoute screenKey="risk" crumb="Risk" params={await searchParams} />;
}
