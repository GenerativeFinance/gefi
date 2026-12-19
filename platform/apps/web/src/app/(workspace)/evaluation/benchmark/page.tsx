import { DeveloperBoardPage } from "@/components/m8/developer-board-page";

export const metadata = { title: "Benchmark and costs — GeFi" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <DeveloperBoardPage screen="bench" query={await searchParams} />;
}
