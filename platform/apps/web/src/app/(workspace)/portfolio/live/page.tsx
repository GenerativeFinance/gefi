import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";

export const metadata = { title: "Live orders (held) · Paper portfolio — GeFi" };
export default async function LiveOrdersPage({ searchParams }: { searchParams: BoardSearchParams }) {
  return <PaperBoardRoute screenKey="execution" crumb="Live orders (held)" params={await searchParams} />;
}
