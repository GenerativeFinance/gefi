"use client";
import type { ComponentType } from "react";

export type ScreenMap = Record<number, ComponentType>;

/** Shown while a screen's own code loads; each issue page loads only its own screen. */
export function ScreenLoading() {
  return <p role="status" className="card mu">Loading the screen…</p>;
}
