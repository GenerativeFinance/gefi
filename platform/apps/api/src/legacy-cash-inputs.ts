import type { CalculationRequest } from "@gefi/schemas";

const requiredUnits = {
  cash_on_hand: "currency",
  monthly_burn: "currency",
  monthly_revenue: "currency",
  revenue_growth_mom: "percentage",
} as const;

/** The prototype reads these four fields. Check them before it can supply a fallback. */
export function legacyCashInputIssues(
  assumptions: CalculationRequest["assumptions"],
  sensitivity?: { paramKey: unknown; deltas: unknown },
): string[] {
  const byKey = new Map<string, CalculationRequest["assumptions"][number]>();
  const issues: string[] = [];
  for (const assumption of assumptions) {
    if (byKey.has(assumption.key)) issues.push(`duplicate assumption: ${assumption.key}`);
    byKey.set(assumption.key, assumption);
  }
  for (const [key, unit] of Object.entries(requiredUnits)) {
    const assumption = byKey.get(key);
    if (!assumption) {
      issues.push(`missing required assumption: ${key}`);
      continue;
    }
    if (assumption.unit !== unit) issues.push(`${key} must use unit ${unit}`);
    const minimum = key === "revenue_growth_mom" ? -1 : 0;
    if (typeof assumption.value !== "number" || !Number.isFinite(assumption.value) || assumption.value < minimum) {
      issues.push(`${key} must be a finite number greater than or equal to ${minimum}`);
    }
  }
  if (sensitivity) {
    const { paramKey, deltas } = sensitivity;
    if (typeof paramKey !== "string" || !Object.hasOwn(requiredUnits, paramKey) ||
        !Array.isArray(deltas) || !deltas.length) {
      issues.push("sensitivity requires an explicit cash assumption and deltas");
    } else if (issues.length === 0) {
      const base = byKey.get(paramKey)?.value;
      const minimum = paramKey === "revenue_growth_mom" ? -1 : 0;
      if (typeof base !== "number" || deltas.some(delta => {
        const adjusted = base * (1 + delta);
        return !Number.isFinite(adjusted) || adjusted < minimum;
      })) {
        issues.push("sensitivity deltas produce an invalid cash assumption");
      }
    }
  }
  return issues;
}

export const LEGACY_CASH_MODE_HEADER = "X-GeFi-Calculation-Mode";
export const LEGACY_CASH_MODE = "legacy_demo";
