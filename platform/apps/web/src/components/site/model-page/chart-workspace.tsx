import type { ChartView } from "@/lib/site/model-chart";
import { exampleRequests } from "@/lib/site/model-chart-request";
import { measureSourceHref, outcomeLabel, viewsSentence } from "@/lib/site/model-measure";
import { plainText } from "@/lib/site/model-record";
import type { ChartEntry } from "./chart-figure";
import { ChartViews } from "./chart-views";

/** The recorded codes of a view and their plain words, for the names of its rows and the texts in its table. */
const wordsOf = ({ rows }: ChartView): Readonly<Record<string, string>> => Object.fromEntries(
  rows.flatMap(({ order, name, cells }) => [order, name, ...cells]).flatMap((text) => {
    const words = text ? plainText({ text }) : text;
    return text && words && words !== text ? [[text, words]] : [];
  }));

/** "Charts": every view of recorded rows that the page holds for the model `model` ("GF-M31"). `reason` is the sentence to print when there is none. */
export function ChartWorkspace({ model, views, reason }: { model: string; views: readonly ChartView[]; reason: string | null }) {
  if (views.length === 0) return <p>{reason}</p>;
  const entries: ChartEntry[] = views.map((view) => ({
    view, outcome: outcomeLabel(view.test.outcome), links: view.sources.map(measureSourceHref), words: wordsOf(view),
  }));
  return <>
    {views.length > 1 && <p>{viewsSentence(views.map(({ test }) => test.outcome))}</p>}
    <ChartViews model={model} entries={entries} examples={exampleRequests(views)} />
  </>;
}
