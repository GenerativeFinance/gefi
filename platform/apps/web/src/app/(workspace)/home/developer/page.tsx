import { DeveloperBoardPage } from "@/components/m8/developer-board-page";

export const metadata = { title: "Developer work — GeFi" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <DeveloperBoardPage screen="overview" query={await searchParams} />;
}
