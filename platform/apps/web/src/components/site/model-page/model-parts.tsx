import { Children, type ReactNode } from "react";
import { MODEL_PARTS, type ModelPartId } from "@/lib/site/model-page-parts";
import type { ModelPageView } from "@/lib/site/model-page-view";
import { AskPanel } from "./ask-panel";
import { ChartWorkspace } from "./chart-workspace";
import { Deployment } from "./deployment";
import { DoNow } from "./do-now";
import { Checks, Fields } from "./fields";
import { Glance } from "./glance";
import { HowToUse } from "./how-to-use";
import { Limits } from "./limits";
import { Measured } from "./measured";
import { Method } from "./method";
import styles from "./model-page.module.css";
import { People } from "./people";
import { PhoneFold } from "./phone-fold";
import { Outcome, Part } from "./pieces";
import { RoleOrder } from "./role-order";
import { Statistics } from "./statistics";
import { DescribedVersion } from "./technical";
import { Tests } from "./tests";
import { WorkedExample } from "./worked-example";

/**
 * Every part of a model page below its first screen, in the order of `MODEL_PARTS`. The slots hold what only one of the
 * pages adds to a part. The children are the model's own panels; without any, that part is left out.
 */
export function ModelParts({ page, run, now, summary, method, charts, assistant, technical, unfolded, children }: {
  page: ModelPageView;
  /** The reason in the row "Run it on your own numbers", in the page's own form. */
  run?: ReactNode;
  now?: ReactNode;
  /** Replaces the written summary under "How it works", where the page has its own text for it. */
  summary?: ReactNode;
  method?: ReactNode;
  /** Stands between the label of the evidence register and the charts. */
  charts?: ReactNode;
  /** What an assistant could use for this model. It stands below the fixed questions. */
  assistant?: ReactNode;
  technical?: ReactNode;
  /** The end of the technical record. A phone shows it without a press on a button. */
  unfolded?: ReactNode;
  children?: ReactNode;
}) {
  const { record, measured, answer } = page;
  const own = Children.toArray(children);
  const body: Readonly<Record<ModelPartId, ReactNode>> = {
    glance: <Glance page={page} />,
    now: <DoNow page={page} run={run}>{now}</DoNow>,
    method: <Method page={page} summary={summary}>{method}</Method>,
    inputs: <><Fields side={record.inputs} title="What the calculation needs" /><Checks record={record} /></>,
    outputs: <><Fields side={record.outputs} title="What the calculation gives" /><WorkedExample record={record} /></>,
    charts: <>
      <p>The evidence register says: <Outcome tone={answer.tone}>{answer.label}</Outcome></p>
      {answer.stored && <p>{answer.stored}</p>}
      {charts}
      <ChartWorkspace model={record.id} views={page.views} reason={page.noViews} />
    </>,
    measured: <Measured page={page} />,
    tests: <Tests page={page} />,
    limits: <Limits record={record} />,
    use: <HowToUse page={page} />,
    questions: <AskPanel page={page}>{assistant}</AskPanel>,
    statistics: <Statistics statistics={measured.statistics} />,
    people: <People people={measured.people} />,
    deployment: <Deployment run={page.run} />,
    own,
    technical: <><PhoneFold label={`Show the version, the files and the register record (${answer.label.toLowerCase()})`}><DescribedVersion page={page} />{technical}</PhoneFold>{unfolded}</>,
  };
  const parts = MODEL_PARTS.filter(({ id }) => id !== "own" || own.length > 0);
  return <div className={styles.page} data-address={page.address} data-model-parts={record.id}>
    <RoleOrder parts={parts.filter(({ fixed }) => !fixed)} fixed={parts.filter(({ fixed }) => fixed)}>
      {parts.map(({ id }) => <Part key={id} id={id}>{body[id]}</Part>)}
    </RoleOrder>
  </div>;
}
