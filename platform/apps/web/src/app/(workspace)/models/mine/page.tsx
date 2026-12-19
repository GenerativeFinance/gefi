import { DeveloperBoardPage } from "@/components/m8/developer-board-page";

export const metadata = { title: "My models — GeFi" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <DeveloperBoardPage screen="mine" query={await searchParams} />;
}
