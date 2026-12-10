import { Shell } from "@/components/m8/shell";
import { CalendarContracts } from "@/components/m8/calendar-contracts";
import { readCalendarArchive } from "@/lib/m8/calendar-contracts";
import archive from "@/lib/m8/calendar-contracts-evidence.json";
export const metadata = { title: "Calendar contracts and exit limits — GeFi" };
export default async function CalendarReference({ searchParams }: { searchParams: Promise<{ record?: string | string[] }> }) {
  const params = await searchParams;
  return <Shell active="eval" crumbs={["Evaluation", "Calendar contracts"]} axes={[
    { icon: "db", label: "Data", value: "Retained synthetic contracts" }, { icon: "cpu", label: "Compute", value: "Date review; no new strategy run" },
    { icon: "shield", label: "Verification", value: "Recorded evidence + missing fields" }, { icon: "flag", label: "Environment", value: "Research · simulated" },
  ]}><CalendarContracts read={await readCalendarArchive(archive)} initialId={typeof params.record === "string" ? params.record : undefined} /></Shell>;
}
