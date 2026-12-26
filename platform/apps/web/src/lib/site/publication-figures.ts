/** Reads each figure of a study from its recorded source (#1534). A figure is never typed into the text. */
import runwayStudy from "../../../../../services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json" with { type: "json" };
import type { Revision } from "./publications.ts";

const SOURCES: Readonly<Record<string, unknown>> = { "services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json": runwayStudy };

export function figureText(row: Revision, id: string): string {
  const figure = row.figures.find((item) => item.id === id), source = SOURCES[row.source.file] as { cases: { id: string; observed?: unknown }[] } | undefined;
  const observed = source?.cases.find((item) => item.id === figure?.case)?.observed;
  const value = figure?.path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], observed);
  if (figure?.show === "months") {
    const { status, numerator, denominator } = (value ?? {}) as { status?: string; numerator?: string; denominator?: string };
    if (status !== "finite" || BigInt(numerator!) % BigInt(denominator!) !== 0n) throw new Error(`figure_unavailable: ${id}`);
    return `${BigInt(numerator!) / BigInt(denominator!)} months`;
  }
  if (typeof value !== "string") throw new Error(`figure_unavailable: ${id}`);
  return value.replaceAll("_", " ");
}
export const withFigures = (row: Revision, text: string) => text.replaceAll(/\{(\w+)\}/g, (_, id: string) => figureText(row, id));
