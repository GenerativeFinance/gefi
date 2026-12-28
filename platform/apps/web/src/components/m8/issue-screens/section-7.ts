"use client";
// #1513 section 7 · Data management and integrations: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  1536: dynamic(() => import("./i1536"), { ssr: false, loading: ScreenLoading }),
  1537: dynamic(() => import("./i1537"), { ssr: false, loading: ScreenLoading }),
  1538: dynamic(() => import("./i1538"), { ssr: false, loading: ScreenLoading }),
  1539: dynamic(() => import("./i1539"), { ssr: false, loading: ScreenLoading }),
};
