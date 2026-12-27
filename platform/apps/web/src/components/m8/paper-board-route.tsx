// Server wrapper for one G04 board page: reads the screen data on the server and hands only that screen to the client.
import type { ReactNode } from "react";
import { Shell } from "./shell";
import { PaperBoardPage } from "./paper-board-screen";
import { PaperAttributionPage } from "./paper-attribution-effects";
import { PaperRiskPage } from "./paper-risk-stress";
import { pickState, type BoardRow, type ScreenKey } from "@/lib/m8/paper-portfolio-board";
import { BOARD_NAV, boardScreen } from "@/lib/m8/paper-portfolio-board-data";

export type BoardSearchParams = Promise<Record<string, string | string[] | undefined>>;
export const firstParam = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function PaperBoardRoute({ screenKey, crumb, params, rowsByState, children }: {
  screenKey: ScreenKey; crumb: string; params: Record<string, string | string[] | undefined>;
  rowsByState?: Record<string, BoardRow[]>; children?: ReactNode;
}) {
  const screen = boardScreen(screenKey);
  const initialState = pickState(screen, params.state);
  // Attribution and risk add a section that follows the selected example state.
  const Page = screenKey === "attribution" ? PaperAttributionPage : screenKey === "risk" ? PaperRiskPage : null;
  return <Shell active="portfolio" crumbs={["Northwind Analytics", "Portfolio", crumb]}>
    {Page ? <Page screen={screen} initialState={initialState} nav={BOARD_NAV} />
      : <PaperBoardPage screen={screen} screenKey={screenKey} initialState={initialState} nav={BOARD_NAV}
        rowsByState={rowsByState} initialQuery={firstParam(params.q)} />}
    {children}
  </Shell>;
}
