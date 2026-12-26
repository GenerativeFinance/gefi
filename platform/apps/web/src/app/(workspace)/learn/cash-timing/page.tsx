import { LearningCase } from "@/components/m8/learning-case";
import { Shell } from "@/components/m8/shell";
import { LESSON } from "@/lib/m8/learning-case";
import { parseLearningOrigin } from "@/lib/m8/learning-context";

export const metadata = { title: "Practice: when cash runs short — GeFi", robots: { index: false } };

export default async function CashTimingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const demo = params.state === "changed" || params.state === "unavailable" ? params.state : null;
  return <Shell active="learn" crumbs={["Learning & docs", "When cash runs short"]}>
    <div className="ph"><div><h1>When cash runs short</h1><p>Find a shortfall that the last balance hides.</p></div></div>
    <p className="xs mu"><span className="chip ol">Draft</span> No named person has reviewed this lesson or its answers. Invented amounts. Version {LESSON.version}.</p>
    <LearningCase origin={parseLearningOrigin(params)} demo={demo} />
  </Shell>;
}
