import { DeveloperBoardPage } from "@/components/m8/developer-board-page";

export const metadata = { title: "Dataset coverage and backtest window — GeFi" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <DeveloperBoardPage screen="coverage" query={await searchParams} />;
}
