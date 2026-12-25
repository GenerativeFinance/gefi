"use client";
// #1513 section 9 · Generative AI: the finished screens.
import dynamic from "next/dynamic";
import { ScreenLoading, type ScreenMap } from "./screen-loading";

export const SCREENS: ScreenMap = {
  1574: dynamic(() => import("./i1574"), { ssr: false, loading: ScreenLoading }),
  1575: dynamic(() => import("./i1575"), { ssr: false, loading: ScreenLoading }),
};
