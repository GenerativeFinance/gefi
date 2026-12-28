import { RunRecordView } from "@/components/m8/run-record/run-record-view";

export const metadata = { title: "Run record — GeFi" };

type Query = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);

export default async function RunRecordPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  return (
    <>
      <div className="ph"><div>
        <h1>Run record</h1>
        <p>Where one stored result came from: its inputs, engine, checks, review and how to repeat it.</p>
      </div></div>
      <RunRecordView projectId={one(query.project)} runId={one(query.run)} compareId={one(query.compare)} />
    </>
  );
}
