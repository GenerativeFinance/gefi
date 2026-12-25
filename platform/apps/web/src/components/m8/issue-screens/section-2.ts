"use client";
// #1513 section 2 · Institutional workspace and learning: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  1529: dynamic(() => import("./i1529"), { ssr: false, loading: ScreenLoading }),
  1530: dynamic(() => import("./i1530"), { ssr: false, loading: ScreenLoading }),
  1531: dynamic(() => import("./i1531"), { ssr: false, loading: ScreenLoading }),
  1532: dynamic(() => import("./i1532"), { ssr: false, loading: ScreenLoading }),
  1533: dynamic(() => import("./i1533"), { ssr: false, loading: ScreenLoading }),
  1534: dynamic(() => import("./i1534"), { ssr: false, loading: ScreenLoading }),
  1558: dynamic(() => import("./i1558"), { ssr: false, loading: ScreenLoading }),
};
