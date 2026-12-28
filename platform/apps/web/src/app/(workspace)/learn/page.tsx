import Link from "next/link";
import { ModuleWorkbench } from "@/components/m8/module-workbench";
import { originParams, parseLearningOrigin } from "@/lib/m8/learning-context";
import { Shell } from "@/components/m8/shell";
import { LearningLibrary } from "@/components/m8/learning-library";
import { LearningEvents } from "@/components/m8/learning-events";
import { LearningCommunity } from "@/components/m8/learning-community";
import { BoardActions, BoardStateNotice, DemoStateLinks } from "@/components/m8/g09-board";
import { boardScreen, boardState, stateParam } from "@/lib/m8/g09-decisions";

export const metadata = { title: "Learning & docs — GeFi" };

// G09-S11: states reached by what the reader does or by a real URL are live; the rest need a run or service that is
// not in this tab, so they are labelled demo notices.
const DEMO_ONLY = ["fromrun", "mismatch", "offline"];
const LIVE_HREFS: Record<string, string> = {
  ready: "/learn",
  runlost: "/learn?guide=runway&from-run=LOCAL-RUN-88b1fd41&from-view=builder&metric=runway",
  marked: "/learn?guide=runway",
  nomatch: "/learn?guide=runway",
  notfound: "/learn?guide=portfolio-basics",
};

export default async function LearningPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const guide = typeof params.guide === "string" ? params.guide : undefined;
  const documentId = typeof params.doc === "string" ? params.doc : undefined;
  const origin = parseLearningOrigin(params);
  const screen = boardScreen("learn");
  const key = stateParam(params);
  const demo = key && DEMO_ONLY.includes(key) ? boardState("learn", key) : null;
  return <Shell active="learn" crumbs={["Northwind Analytics", "Learning & docs"]}>
    <div className="ph"><div><h1>Learn a supported task</h1><p>Understand a result, try a labelled example and return to your analysis. Read markers and local drafts are session-only; they are not assessments or certificates.</p><p className="sm"><Link href="/learn/keyboard-and-touch">Keyboard and touch: the keys and taps for the main tasks</Link></p></div></div>
    {screen.actions && <BoardActions actions={screen.actions} label="Paths, certificates and discussion" />}
    <p className="sm"><Link href={`/learn/cash-timing${origin ? `?${originParams(origin)}` : ""}`}>Practice: when cash runs short</Link> <span className="chip ol">Draft</span></p>
    {demo && <BoardStateNotice state={demo} demo testId="learn-state" href="/learn" />}
    <div className="col" style={{ gap: 28 }}>
      <ModuleWorkbench key="learn" view="learn" guide={guide} origin={origin} />
      <LearningLibrary documentId={documentId} />
      <LearningEvents />
      <LearningCommunity />
      <DemoStateLinks title="States on this screen" path="/learn" states={screen.states} current={key} live={Object.keys(LIVE_HREFS)} hrefs={LIVE_HREFS} />
    </div>
  </Shell>;
}
