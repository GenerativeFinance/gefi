"use client";
// #1513 section 6 · Funding Hub: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  1566: dynamic(() => import("./i1566"), { ssr: false, loading: ScreenLoading }),
  1567: dynamic(() => import("./i1567"), { ssr: false, loading: ScreenLoading }),
  1568: dynamic(() => import("./i1568"), { ssr: false, loading: ScreenLoading }),
  1569: dynamic(() => import("./i1569"), { ssr: false, loading: ScreenLoading }),
  1570: dynamic(() => import("./i1570"), { ssr: false, loading: ScreenLoading }),
  1571: dynamic(() => import("./i1571"), { ssr: false, loading: ScreenLoading }),
  1572: dynamic(() => import("./i1572"), { ssr: false, loading: ScreenLoading }),
  1573: dynamic(() => import("./i1573"), { ssr: false, loading: ScreenLoading }),
};
