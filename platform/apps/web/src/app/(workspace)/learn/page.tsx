import Link from "next/link";
import { ModuleWorkbench } from "@/components/m8/module-workbench";
import { parseLearningOrigin } from "@/lib/m8/learning-context";
import { Shell } from "@/components/m8/shell";
import { LearningLibrary } from "@/components/m8/learning-library";
import { LearningEvents } from "@/components/m8/learning-events";
import { LearningCommunity } from "@/components/m8/learning-community";

export const metadata = { title: "Learning & docs — GeFi" };

export default async function LearningPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const guide = typeof params.guide === "string" ? params.guide : undefined;
  const documentId = typeof params.doc === "string" ? params.doc : undefined;
  return <Shell active="learn" crumbs={["Northwind Analytics", "Learning & docs"]}>
    <div className="ph"><div><h1>Learn a supported task</h1><p>Understand a result, try a labelled example and return to your analysis. Read markers and local drafts are session-only; they are not assessments or certificates.</p><p className="sm"><Link href="/learn/keyboard-and-touch">Keyboard and touch: the keys and taps for the main tasks</Link></p></div></div>
    <div className="col" style={{ gap: 28 }}>
      <ModuleWorkbench key="learn" view="learn" guide={guide} origin={parseLearningOrigin(params)} />
      <LearningLibrary documentId={documentId} />
      <LearningEvents />
      <LearningCommunity />
    </div>
  </Shell>;
}
