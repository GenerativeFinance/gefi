// G04 board screen data (server side). Pages read one screen and pass it to the client, so the whole board is
// never shipped to the browser.
import board from "./paper-portfolio-board.json" with { type: "json" };
import { hrefFor, type BoardScreen, type ScreenKey } from "./paper-portfolio-board.ts";

const data = board as unknown as { identity: string; nav: [ScreenKey, string][]; flow: [string, ScreenKey][]; screens: Record<ScreenKey, BoardScreen> };

export const BOARD_IDENTITY = data.identity;
export const BOARD_FLOW = data.flow;
export const SCREEN_KEYS = Object.keys(data.screens) as ScreenKey[];

export function boardScreen(key: ScreenKey): BoardScreen {
  return data.screens[key];
}

/** Portfolio section navigation, labels from the design. */
export const BOARD_NAV: { key: ScreenKey; label: string; href: string }[] = data.nav.map(([key, label]) => ({ key, label, href: hrefFor(key) }));
