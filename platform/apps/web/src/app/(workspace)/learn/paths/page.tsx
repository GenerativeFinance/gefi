import { Shell } from "@/components/m8/shell";
import { LearningPaths } from "@/components/m8/learning-paths";
import { BoardActions, DemoStateLinks } from "@/components/m8/g09-board";
import { FocusHeadingOnMount } from "@/components/m8/g09-client";
import { boardScreen, boardState, stateParam } from "@/lib/m8/g09-decisions";

export const metadata = { title: "Learning paths — GeFi" };

// "session" and "offline" follow this tab. "lost" also follows a real reload (Navigation Timing); `?state=lost` shows it as a demo.
const LIVE = ["session", "offline"];

// Design source: G01–G10 specs · G09-S12 (platform/docs/design/g01-g10/g09-decisions.md).
export default async function LearningPathsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const key = stateParam(await searchParams);
  const screen = boardScreen("paths");
  const chosen = boardState("paths", key);
  const demo = chosen && !LIVE.includes(chosen.key) ? chosen : null;
  return (
    <Shell active="learn" crumbs={["Northwind Analytics", "Learning & docs", "Learning paths"]}>
      <FocusHeadingOnMount id="g09-h1" />
      <div className="ph">
        <div>
          <h1 id="g09-h1" tabIndex={-1}>{screen.h1}</h1>
          <p>{screen.lede}</p>
        </div>
      </div>
      <p className="xs mu"><span className="chip ol">Proposed paths · demo content</span> Northwind Analytics (demo) · LP-01 v1 and LP-02 v1 · marks this session only</p>
      <LearningPaths demo={demo} />
      <DemoStateLinks title="States on this screen" path="/learn/paths" states={screen.states} current={key} live={LIVE} />
      {screen.actions && <BoardActions actions={screen.actions} />}
    </Shell>
  );
}
