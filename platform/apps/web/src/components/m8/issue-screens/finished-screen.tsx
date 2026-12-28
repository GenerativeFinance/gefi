"use client";
// Picks the finished screen for an issue. Each section keeps its own list, so sections can be added independently.
import type { ScreenMap } from "./screen-loading";
import { SCREENS as S1 } from "./section-1";
import { SCREENS as S2 } from "./section-2";
import { SCREENS as S3 } from "./section-3";
import { SCREENS as S4 } from "./section-4";
import { SCREENS as S5 } from "./section-5";
import { SCREENS as S6 } from "./section-6";
import { SCREENS as S7 } from "./section-7";
import { SCREENS as S8 } from "./section-8";
import { SCREENS as S9 } from "./section-9";

const SCREENS: ScreenMap = { ...S1, ...S2, ...S3, ...S4, ...S5, ...S6, ...S7, ...S8, ...S9 };

export function FinishedScreen({ issue }: { issue: number }) {
  const Screen = SCREENS[issue];
  return Screen ? <Screen /> : null;
}
