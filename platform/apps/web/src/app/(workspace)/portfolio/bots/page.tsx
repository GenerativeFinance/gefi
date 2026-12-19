import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";

export const metadata = { title: "Bots (held) · Paper portfolio — GeFi" };
export default async function BotsPage({ searchParams }: { searchParams: BoardSearchParams }) {
  return <PaperBoardRoute screenKey="bots" crumb="Bots (held)" params={await searchParams} />;
}
