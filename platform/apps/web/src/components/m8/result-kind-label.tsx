import { RESULT_KINDS, type ResultKind } from "@/lib/m8/result-kind";

const TONE: Record<ResultKind, string> = {
  historical_study: "ol", research_specification: "ol", demo_fixture: "sim", browser_local: "wa", authorized_run: "ok",
};

/** G02-S06: the result-kind label, as plain text (never a control and never colour alone). Pass `id` so a heading can reference it with aria-describedby. */
export function ResultKindLabel({ kind, id }: { kind: ResultKind; id?: string }) {
  return <span id={id} className={`chip ${TONE[kind]}`} data-result-kind={kind}>{RESULT_KINDS[kind].chipText}</span>;
}
