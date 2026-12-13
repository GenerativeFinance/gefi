interface RecordedMetric {
  value: number | null;
  unit: string;
  denominator: number | null;
}

const fractions = new Map([
  ["share of deals", "of deals"],
  ["fraction of units", "of units"],
]);

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 21 });

function recordedMetricValue(value: number | null, unit: string): string {
  if (value === null) return "Unavailable";
  const fraction = fractions.get(unit);
  return fraction ? `${percent.format(value)} ${fraction}` : `${number.format(value)} ${unit}`;
}

export function recordedMetricText({ value, unit, denominator }: RecordedMetric): string {
  const population = denominator === null ? "population not supplied" : `n=${number.format(denominator)}`;
  return `${recordedMetricValue(value, unit)} · ${population}`;
}
