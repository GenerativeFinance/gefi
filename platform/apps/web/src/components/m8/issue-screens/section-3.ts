"use client";
// #1513 section 3 · Financial models and marketplace: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  1540: dynamic(() => import("./i1540"), { ssr: false, loading: ScreenLoading }),
  1541: dynamic(() => import("./i1541"), { ssr: false, loading: ScreenLoading }),
  1542: dynamic(() => import("./i1542"), { ssr: false, loading: ScreenLoading }),
  1543: dynamic(() => import("./i1543"), { ssr: false, loading: ScreenLoading }),
  1544: dynamic(() => import("./i1544"), { ssr: false, loading: ScreenLoading }),
  1545: dynamic(() => import("./i1545"), { ssr: false, loading: ScreenLoading }),
  1546: dynamic(() => import("./i1546"), { ssr: false, loading: ScreenLoading }),
};
