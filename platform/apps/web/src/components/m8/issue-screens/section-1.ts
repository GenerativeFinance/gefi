"use client";
// #1513 section 1 · Existing pilot UI: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  82: dynamic(() => import("./i82"), { ssr: false, loading: ScreenLoading }),
  1280: dynamic(() => import("./i1280"), { ssr: false, loading: ScreenLoading }),
  1288: dynamic(() => import("./i1288"), { ssr: false, loading: ScreenLoading }),
  1292: dynamic(() => import("./i1292"), { ssr: false, loading: ScreenLoading }),
  1293: dynamic(() => import("./i1293"), { ssr: false, loading: ScreenLoading }),
  1294: dynamic(() => import("./i1294"), { ssr: false, loading: ScreenLoading }),
  1295: dynamic(() => import("./i1295"), { ssr: false, loading: ScreenLoading }),
  1535: dynamic(() => import("./i1535"), { ssr: false, loading: ScreenLoading }),
};
