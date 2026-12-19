import Link from "next/link";
import { SCREEN_NAMES, SCREEN_ROUTES, type ScreenKey } from "@/lib/m8/developer-board-types";

/** Links from an existing page to the developer view of it (G05 · Developer work, demo fixtures only). */
export function DeveloperViewLinks({ screens }: { screens: ScreenKey[] }) {
  return (
    <nav className="card row" aria-label="Developer view">
      <span className="sm mu">Developer view (demo fixtures):</span>
      {screens.map((key) => <Link key={key} className="btn s" href={SCREEN_ROUTES[key]}>{SCREEN_NAMES[key]}</Link>)}
    </nav>
  );
}
