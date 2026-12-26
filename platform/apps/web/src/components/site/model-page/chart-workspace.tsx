import type { ChartView } from "@/lib/site/model-chart";
import { ChartFigure } from "./chart-figure";
import styles from "./model-page.module.css";

/** "Charts": every view of recorded rows that the page holds for the model `model` ("GF-M31"). `reason` is the sentence to print when there is none. */
export function ChartWorkspace({ model, views, reason }: { model: string; views: readonly ChartView[]; reason: string | null }) {
  if (views.length === 0) return <p>{reason}</p>;
  return <>
    <p className={styles.small}>{views.length === 1 ? "One view" : `${views.length} views`} of recorded rows, with the values as they stand in the files.</p>
    <div className={styles.views} data-chart-model={model}>{views.map((view, index) => <ChartFigure key={view.id} view={view} open={index === 0} />)}</div>
  </>;
}
