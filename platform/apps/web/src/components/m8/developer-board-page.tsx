import { Shell } from "@/components/m8/shell";
import { DeveloperBoardView } from "@/components/m8/developer-board-view";
import { getScreen, resolveState, screenForClient, stateView } from "@/lib/m8/developer-board";
import { keptQuery, type ScreenKey } from "@/lib/m8/developer-board-types";

type Query = Record<string, string | string[] | undefined>;

const ACTIVE: Record<ScreenKey, string> = {
  overview: "home", mine: "registry", version: "registry", build: "builder", coverage: "eval", submit: "deploy",
  queue: "deploy", bench: "eval", approve: "review", release: "deploy", env: "deploy", live: "deploy", monitor: "monitor", assign: "collab",
};

const PARENT: Record<ScreenKey, string> = {
  overview: "Home", mine: "Models", version: "Models", build: "Model Builder", coverage: "Evaluation", submit: "Deployments",
  queue: "Deployments", bench: "Evaluation", approve: "Reviews", release: "Deployments", env: "Deployments", live: "Deployments",
  monitor: "Deployments", assign: "Collaboration",
};

/** G05 · Developer work: one board screen in the workspace shell, in the state the link names (demo fixtures only). */
export function DeveloperBoardPage({ screen: screenKey, query }: { screen: ScreenKey; query: Query }) {
  const screen = getScreen(screenKey);
  const { state, unknown } = resolveState(screen, query.state);
  return (
    <Shell
      active={ACTIVE[screenKey]}
      crumbs={screenKey === "overview" ? ["Home", "Developer work"] : [PARENT[screenKey], "Developer work", screen.h1]}
      project="SME Credit Pilot"
      axes={[
        { icon: "db", label: "Data", value: "Demo fixture" },
        { icon: "cpu", label: "Compute", value: "Not connected" },
        { icon: "shield", label: "Verification", value: "Not integrated" },
        { icon: "flag", label: "Environment", value: "Paper (highest)" },
      ]}
    >
      <DeveloperBoardView
        key={screenKey}
        screenKey={screenKey}
        screen={screenForClient(screen)}
        state={state}
        unknownState={unknown}
        view={stateView(screen, state)}
        keep={keptQuery({ project: query.project, version: query.version })}
      />
    </Shell>
  );
}
