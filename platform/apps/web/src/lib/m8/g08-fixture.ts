// G08 board fixture: the screens of platform/docs/design/g01-g10/data/g08.json (reuse, keyboard, narrow-width
// and note text dropped). Server-only by convention: pages pass one screen to the client component, so the
// whole board is never sent to the browser. Every record is a fictional demo fixture.
import board from "./g08-board.json";
import type { Screen, ScreenKey } from "./g08-board";

export const G08_SCREENS = board.screens as unknown as Record<ScreenKey, Screen>;
export const g08Screen = (key: ScreenKey): Screen => G08_SCREENS[key];
