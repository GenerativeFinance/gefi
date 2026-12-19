import { DeveloperBoardPage } from "@/components/m8/developer-board-page";

export const metadata = { title: "Shared assignments — GeFi" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <DeveloperBoardPage screen="assign" query={await searchParams} />;
}
