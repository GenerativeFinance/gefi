"use client";
// #1513 section 5 · Institutional reporting and compliance: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  1551: dynamic(() => import("./i1551"), { ssr: false, loading: ScreenLoading }),
  1552: dynamic(() => import("./i1552"), { ssr: false, loading: ScreenLoading }),
  1553: dynamic(() => import("./i1553"), { ssr: false, loading: ScreenLoading }),
  1554: dynamic(() => import("./i1554"), { ssr: false, loading: ScreenLoading }),
  1555: dynamic(() => import("./i1555"), { ssr: false, loading: ScreenLoading }),
  1556: dynamic(() => import("./i1556"), { ssr: false, loading: ScreenLoading }),
  1557: dynamic(() => import("./i1557"), { ssr: false, loading: ScreenLoading }),
};
