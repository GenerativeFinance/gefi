"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { legendOrigin, type LegendModel } from "@/lib/site/legend-origin";

const noChanges = () => () => {};
const readReferrer = () => document.referrer;
const readOpenedAt = () => performance.getEntriesByType("navigation")[0]?.name ?? "";
const nothing = () => "";

/** "Back to <model>" on the evidence-labels page, only when the reader came from a model page here. */
export function LegendReturn({ models, legendPath }: { models: readonly LegendModel[]; legendPath: string }) {
  const referrer = useSyncExternalStore(noChanges, readReferrer, nothing);
  const openedAt = useSyncExternalStore(noChanges, readOpenedAt, nothing);
  const from = referrer ? legendOrigin({ referrer, origin: window.location.origin, openedAt, legendPath, models }) : null;
  if (!from) return null;
  return (
    <p data-legend-return style={{ marginTop: 16 }}>
      <Link className="btn p" style={{ whiteSpace: "normal" }} href={`/explore/models/${from.slug}`}>Back to {from.name}</Link>
    </p>
  );
}
