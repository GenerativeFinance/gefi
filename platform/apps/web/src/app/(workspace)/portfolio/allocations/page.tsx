import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";
import { PaperBoardPage } from "@/components/m8/paper-board-screen";
import { pickState } from "@/lib/m8/paper-portfolio-board";
import { boardScreen } from "@/lib/m8/paper-portfolio-board-data";

export const metadata = { title: "Model allocations · Paper portfolio — GeFi" };
export default async function AllocationsPage({ searchParams }: { searchParams: BoardSearchParams }) {
  const params = await searchParams;
  const licence = boardScreen("licence");
  return <PaperBoardRoute screenKey="allocations" crumb="Model allocations" params={params}>
    {/* G04-S14 · held: subscriptions and model licence billing, a decision panel on the same route. */}
    <section id="pf-licence" className="card col" style={{ marginTop: 16 }}>
      <PaperBoardPage screen={licence} screenKey="licence" initialState={pickState(licence, params.licence)} param="licence" level={2} />
    </section>
  </PaperBoardRoute>;
}
