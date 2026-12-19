import { DeveloperBoardPage } from "@/components/m8/developer-board-page";

export const metadata = { title: "My training jobs — GeFi" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <DeveloperBoardPage screen="queue" query={await searchParams} />;
}
