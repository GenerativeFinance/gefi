import { calculateSessionRun } from "../m8/model-workspace.ts";

/** Public fields use percentage points, just like the shared calculator's editor. */
export function calculateRunwayForm(values: Record<string, string>, sequence: number) {
  const raw = Object.fromEntries(Object.entries(values).map(([id, text]) =>
    [id, text.replace(/[,\s]/g, "")]));
  // Preserve text: the shared parser performs the single exact percentage conversion
  // and rejects blank, non-finite, malformed and out-of-range values.
  return calculateSessionRun(raw, sequence);
}
