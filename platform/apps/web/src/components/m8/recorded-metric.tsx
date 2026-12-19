import { recordedMetricText } from "../../lib/m8/recorded-metric";

export function RecordedMetric({ metric }: { metric: Parameters<typeof recordedMetricText>[0] }) {
  return <span>{recordedMetricText(metric)}</span>;
}
