import { DeveloperBoardPage } from "@/components/m8/developer-board-page";

export const metadata = { title: "Monitoring, alerts and logs — GeFi" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <DeveloperBoardPage screen="monitor" query={await searchParams} />;
}
