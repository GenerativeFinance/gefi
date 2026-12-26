/**
 * What an assistant could use to talk about one model, and why it cannot be used today. Everything about the model is copied
 * from its committed version declarations and the evidence register. Server only: both files are large.
 *
 * The gate is apps/api/src/generative/inference-gate.ts (#1574). This page never calls a model. `model-assistant.test.mjs`
 * compares the lists below with that file, so approving a model there fails here until this page is changed to match.
 */
import context from "./model-assistant-context.json" with { type: "json" };
import { modelEvidenceFor } from "../site/model-evidence.ts";

export type Line = readonly [label: string | null, text: string];
export type AssistantVersion = Readonly<{ version: string; file: string; sha256: string; permittedUse: Line[]; prohibitedUses: Line[]; limitations: Line[]; assumptions: Line[];
  units: Line[]; horizon: Line[]; missingValues: Line[]; dataRequirement: Line[]; inputs: { name: string; required: boolean }[] | null }>;
const MODELS = context.models as unknown as Readonly<Record<string, AssistantVersion[]>>;

/** Number of approvals committed in the gate. Zero keeps every question from being sent. */
export const APPROVED_MODELS = 0;
export const DATA_CLASSES = ["synthetic", "public"] as const;
/** The three questions the gate would take, in the words of this page. */
export const OPERATIONS: Readonly<Record<string, string>> = {
  explain_result: "Explain one stored result",
  compare_results: "Compare two or more stored results",
  draft_paragraph: "Draft a paragraph for a person to review",
};
export const WITHHELD: Readonly<Record<string, string>> = {
  approve: "Approve anything", execute_payment: "Make a payment", promote_model: "Promote a model version",
  change_permissions: "Change who has access", release_report: "Release a report", submit_application: "Submit an application",
};

export type AssistantContext = Readonly<{ versions: AssistantVersion[]; evidence: ReturnType<typeof modelEvidenceFor> }>;
export function assistantContext(modelId: string, slug: string): AssistantContext {
  return { versions: MODELS[modelId] ?? [], evidence: modelEvidenceFor(slug) };
}
