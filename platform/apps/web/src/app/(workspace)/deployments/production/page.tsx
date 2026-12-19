import { DeveloperBoardPage } from "@/components/m8/developer-board-page";

export const metadata = { title: "Production start, stop and configuration (held) — GeFi" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <DeveloperBoardPage screen="live" query={await searchParams} />;
}
