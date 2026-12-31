// #2267: the explanation of one stored runway result that works without an assistant: each figure with its date and origin,
// the limits, the way to the sources, and why there is no AI text. There is no send button, because nothing could answer.
import Link from "next/link";
import { useId } from "react";
import { EXPLANATION_STATES, explainedFigures, FIGURE_KINDS, RUNWAY_LIMITS } from "@/lib/m8/runway-explanation";
import { recordHref } from "@/lib/m8/run-record";
import type { RunwayResult } from "@/lib/m8/runway-run";

const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const link = `inline-flex min-h-11 items-center text-cyan-300 underline ${focusRing}`;

export function RunwayExplanation({ result, projectId }: { result: RunwayResult; projectId: string }) {
  const id = useId();
  const { receipt, output } = result, { dataFreshness: source } = output;
  return <section aria-labelledby={id} className="min-w-0 space-y-3 border-t border-slate-700 pt-4" data-testid="runway-explanation">
    <h4 id={id} className="font-semibold">What this result rests on</h4>
    <p className="break-words">Run <code className="break-all">{receipt.runId}</code>, {output.modelVersion}. Its source data was observed on {source.sourceObservedOn}, {source.ageDays === 1 ? "1 day" : `${source.ageDays} days`} before the start.</p>
    <dl className="space-y-2">
      {explainedFigures(result).map((figure) => <div key={figure.id} className="border-t border-slate-800 pt-2">
        <dt>{figure.label}</dt>
        <dd className="break-words"><span className="font-semibold tabular-nums">{figure.value}</span> · {figure.kind}, {FIGURE_KINDS[figure.kind]} · {figure.when}</dd>
      </div>)}
    </dl>
    <h5 className="font-semibold">Limits</h5>
    <ul className="list-disc space-y-1 break-words pl-5">
      {RUNWAY_LIMITS.map((text) => <li key={text}>{text}</li>)}
      <li>The result does not list the request line by line, and it does not record the cash threshold.</li>
      <li>The figures use the funding plan <code className="break-all">{output.fundingScenarioId}</code> as entered.</li>
    </ul>
    <div className="flex flex-wrap gap-x-4">
      <Link className={link} href={recordHref(projectId, receipt.runId)}>See where the inputs came from</Link>
      <Link className={link} href="/models/startup-runway-tracker">Read the method and limits of this model</Link>
    </div>
    <h5 className="font-semibold">Kinds of explanation</h5>
    <dl className="space-y-2" data-testid="runway-explanation-states">
      {EXPLANATION_STATES.map((row) => <div key={row.id}>
        <dt>{row.name}: <span className="font-semibold">{row.state}</span></dt><dd className="break-words">{row.text}</dd>
      </div>)}
    </dl>
  </section>;
}
