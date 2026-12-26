"use client";
import { useEffect, useReducer } from "react";

/** Milliseconds after an action at which an unfinished page change is woken. */
const WAKE_AFTER = [150, 400, 1000, 2000, 4000, 8000];
const ACTIONS = ["click", "submit", "change", "popstate"] as const;

/**
 * #2152: the React version inside Next 15 can miss the last wake-up of a page change whose data arrives in many
 * pieces. The data is there, but the old page stays. Any later update makes React look at the waiting page again, so
 * this asks for a few after each action. It renders nothing, and an update with no page waiting changes nothing.
 * Remove it once scripts/navigation-wake-browser-check.mjs passes without it.
 */
export function NavigationWake() {
  const [, wake] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    let timers: number[] = [];
    const clear = () => { for (const timer of timers) window.clearTimeout(timer); };
    const schedule = () => { clear(); timers = WAKE_AFTER.map(delay => window.setTimeout(wake, delay)); };
    for (const action of ACTIONS) window.addEventListener(action, schedule, true);
    return () => { clear(); for (const action of ACTIONS) window.removeEventListener(action, schedule, true); };
  }, []);
  return null;
}
