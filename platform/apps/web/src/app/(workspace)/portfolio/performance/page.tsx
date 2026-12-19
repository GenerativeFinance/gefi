import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";
import { performanceTableRows } from "@/lib/m8/paper-portfolio-history";

export const metadata = { title: "Performance · Paper portfolio — GeFi" };
export default async function PerformancePage({ searchParams }: { searchParams: BoardSearchParams }) {
  // Dated history: the month rows are computed from the journal and the demo month-end closes.
  return <PaperBoardRoute screenKey="performance" crumb="Performance" params={await searchParams} rowsByState={{ history: performanceTableRows() }} />;
}
