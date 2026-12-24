"use client";
// #1513 section 4 · Backtesting and financial analysis: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  1549: dynamic(() => import("./i1549"), { ssr: false, loading: ScreenLoading }),
  1550: dynamic(() => import("./i1550"), { ssr: false, loading: ScreenLoading }),
  1559: dynamic(() => import("./i1559"), { ssr: false, loading: ScreenLoading }),
  1560: dynamic(() => import("./i1560"), { ssr: false, loading: ScreenLoading }),
  1561: dynamic(() => import("./i1561"), { ssr: false, loading: ScreenLoading }),
  1562: dynamic(() => import("./i1562"), { ssr: false, loading: ScreenLoading }),
  1563: dynamic(() => import("./i1563"), { ssr: false, loading: ScreenLoading }),
};
