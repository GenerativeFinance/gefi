"use client";
// #1513 section 8 · Cloudflare, cybersecurity and administration: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  1517: dynamic(() => import("./i1517"), { ssr: false, loading: ScreenLoading }),
  1518: dynamic(() => import("./i1518"), { ssr: false, loading: ScreenLoading }),
  1522: dynamic(() => import("./i1522"), { ssr: false, loading: ScreenLoading }),
  1523: dynamic(() => import("./i1523"), { ssr: false, loading: ScreenLoading }),
  1527: dynamic(() => import("./i1527"), { ssr: false, loading: ScreenLoading }),
  1576: dynamic(() => import("./i1576"), { ssr: false, loading: ScreenLoading }),
  1577: dynamic(() => import("./i1577"), { ssr: false, loading: ScreenLoading }),
  1578: dynamic(() => import("./i1578"), { ssr: false, loading: ScreenLoading }),
};
