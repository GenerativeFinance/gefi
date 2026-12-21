import { Shell } from "@/components/m8/shell";
import { FundingRequests } from "@/components/m8/funding-requests";
import { BoardActions, DemoStateLinks } from "@/components/m8/g09-board";
import { FocusHeadingOnMount } from "@/components/m8/g09-client";
import { boardScreen, boardState, stateParam } from "@/lib/m8/g09-decisions";

export const metadata = { title: "Your requests and pledges — GeFi" };

const LIVE = ["local", "nomatch", "none", "offline"];

// Design source: G01–G10 specs · G09-S03 (platform/docs/design/g01-g10/g09-decisions.md).
export default async function FundingRequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const key = stateParam(await searchParams);
  const screen = boardScreen("mine");
  const chosen = boardState("mine", key);
  // Live states follow the briefs in this tab; only the states that need a directory are fixed demos.
  const demo = chosen && !LIVE.includes(chosen.key) ? chosen : null;
  return (
    <Shell project="Atlas Runway Plan" active="funding" crumbs={["Northwind Analytics", "Funding & bounties", "Your requests and pledges"]}>
      <FocusHeadingOnMount id="g09-h1" />
      <div className="ph">
        <div>
          <h1 id="g09-h1" tabIndex={-1}>{screen.h1}</h1>
          <p>{screen.lede}</p>
        </div>
      </div>
      <p className="xs mu"><span className="chip ol">Kept in this tab</span> PRJ-014 · Ana Ribeiro (workspace owner, demo) · all records are fictional demo fixtures</p>
      <FundingRequests demo={demo} />
      <DemoStateLinks title="States on this screen" path="/funding/requests" states={screen.states} current={key} live={LIVE} />
      {screen.actions && <BoardActions actions={screen.actions} />}
    </Shell>
  );
}
