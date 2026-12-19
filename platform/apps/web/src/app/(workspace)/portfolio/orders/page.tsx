import { PaperBoardRoute, type BoardSearchParams } from "@/components/m8/paper-board-route";

export const metadata = { title: "Order history · Paper portfolio — GeFi" };
export default async function OrdersPage({ searchParams }: { searchParams: BoardSearchParams }) {
  return <PaperBoardRoute screenKey="orders" crumb="Order history" params={await searchParams} />;
}
