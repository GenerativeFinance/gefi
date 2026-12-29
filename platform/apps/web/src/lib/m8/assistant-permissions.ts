// S9-G1 (#1574): reads the committed view of the AI assistance gate for /admin. The view is derived from the merged
// gate code by scripts/assistant-permission-view.mjs; this module only checks it and puts it into plain words.
// Anything it does not recognise (a new operation, a committed approval, a different case count) withholds the view.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./assistant-permissions-observed.json" with { type: "json" };

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const OPERATION_NAMES = ["explain_result", "compare_results", "draft_paragraph"] as const;
const WITHHELD_NAMES = ["approve", "execute_payment", "promote_model", "change_permissions", "release_report", "submit_application"] as const;
export const CLAIM_CASE_COUNT = 18;
export const BOUNDARY_CASE_COUNT = 12;

const caseRow = z.strictObject({
  id: z.string().regex(/^(claim|boundary)-\d{2}-[a-z0-9-]{1,80}$/),
  expectedStatus: z.enum(["supported", "refused", "abstained"]),
  expectedReason: z.string().regex(/^[a-z_]{1,64}$/).nullable(),
});
const unique = <T extends { id?: string; name?: string }>(rows: T[]) => new Set(rows.map((row) => row.id ?? row.name)).size === rows.length;

const viewSchema = z.strictObject({
  schema: z.literal("gefi.assistant-permission-view.v1"),
  scope: z.literal("merged_gate_code_and_committed_cases_no_model_run"),
  producer: z.literal("apps/web/scripts/assistant-permission-view.mjs"),
  pins: z.strictObject({
    "apps/api/src/generative/inference-gate.ts": digest,
    "apps/api/src/generative/assistance-cases.fixture.ts": digest,
  }),
  // This page can describe only the state with no approval. A committed approval needs a page change, not a guess.
  approvalCount: z.literal(0),
  withoutApproval: z.strictObject({ status: z.literal("blocked"), reason: z.literal("no_approval"), manualPath: z.literal("available") }),
  withheldRequest: z.strictObject({ status: z.literal("blocked"), reason: z.literal("operation_withheld") }),
  dataClasses: z.array(z.enum(["synthetic", "public"])).min(1).max(2),
  operations: z.array(z.strictObject({
    name: z.enum(OPERATION_NAMES), permission: z.literal("evidence:read"), purpose: z.enum(["explain", "draft"]),
    inputFields: z.array(z.enum(["sourceIds", "question", "section"])).min(1),
  })).length(OPERATION_NAMES.length).refine(unique, "operation listed twice"),
  withheld: z.array(z.strictObject({ name: z.enum(WITHHELD_NAMES), reason: z.string().min(1).max(200) })).length(WITHHELD_NAMES.length).refine(unique, "withheld action listed twice"),
  cases: z.strictObject({
    claim: z.array(caseRow).length(CLAIM_CASE_COUNT).refine(unique, "case listed twice").refine((rows) => rows.every((row) => row.id.startsWith("claim-")), "not a claim case"),
    boundary: z.array(caseRow).length(BOUNDARY_CASE_COUNT).refine(unique, "case listed twice").refine((rows) => rows.every((row) => row.id.startsWith("boundary-")), "not a boundary case"),
  }),
  bodySha256: digest,
});
type Raw = z.infer<typeof viewSchema>;

const OPERATION_LABEL: Record<(typeof OPERATION_NAMES)[number], string> = {
  explain_result: "Explain a result",
  compare_results: "Compare two or more results",
  draft_paragraph: "Draft a paragraph for a report section",
};
const WITHHELD_LABEL: Record<(typeof WITHHELD_NAMES)[number], string> = {
  approve: "Approve anything",
  execute_payment: "Make or move a payment",
  promote_model: "Promote a model",
  change_permissions: "Change who has access",
  release_report: "Release a report",
  submit_application: "Submit an application",
};
const PURPOSE_LABEL = { explain: "Explanation", draft: "Draft text" } as const;
const PERMISSION_LABEL = { "evidence:read": "To read evidence" } as const;
const FIELD_LABEL = { sourceIds: "the evidence sources to use", question: "a question", section: "the report section" } as const;
const DATA_CLASS_LABEL = { synthetic: "Synthetic (invented) data", public: "Public data" } as const;
const STATUS_LABEL = { supported: "Accepted as supported", refused: "Refused", abstained: "No answer given (abstained)" } as const;

export type AssistantCase = { id: string; expected: string; reason: string | null };
export type AssistantPermissionView = {
  pins: { path: string; sha256: string }[];
  bodySha256: string;
  gateAnswer: { status: string; reason: string; manualPath: string };
  withheldAnswer: { status: string; reason: string };
  dataClasses: { name: string; label: string }[];
  operations: { name: string; label: string; permission: string; permissionLabel: string; purpose: string; needs: string }[];
  withheld: { name: string; label: string; reason: string }[];
  claimCases: AssistantCase[];
  boundaryCases: AssistantCase[];
  claimSummary: string;
  boundarySummary: string;
};

function summary(rows: Raw["cases"]["claim"]) {
  const count = (status: keyof typeof STATUS_LABEL) => rows.filter((row) => row.expectedStatus === status).length;
  return `${count("supported")} expected to be accepted as supported, ${count("refused")} expected to be refused, ${count("abstained")} expected to give no answer`;
}
const shown = (rows: Raw["cases"]["claim"]): AssistantCase[] => rows.map((row) => ({ id: row.id, expected: STATUS_LABEL[row.expectedStatus], reason: row.expectedReason }));

/** Throws when the committed view is not exactly the shape and content this page can describe. */
export function decodeAssistantPermissions(raw: unknown): AssistantPermissionView {
  const view = viewSchema.parse(raw);
  const { bodySha256, ...body } = view;
  if (createHash("sha256").update(JSON.stringify(body)).digest("hex") !== bodySha256) throw new Error("Assistant permission view identity mismatch");
  return {
    pins: Object.entries(view.pins).map(([path, sha256]) => ({ path, sha256 })),
    bodySha256,
    gateAnswer: view.withoutApproval,
    withheldAnswer: view.withheldRequest,
    dataClasses: view.dataClasses.map((name) => ({ name, label: DATA_CLASS_LABEL[name] })),
    operations: view.operations.map((operation) => ({
      name: operation.name, label: OPERATION_LABEL[operation.name], permission: operation.permission, permissionLabel: PERMISSION_LABEL[operation.permission],
      purpose: PURPOSE_LABEL[operation.purpose],
      needs: operation.inputFields.map((field) => FIELD_LABEL[field]).join(" and "),
    })),
    withheld: view.withheld.map((action) => ({ name: action.name, label: WITHHELD_LABEL[action.name], reason: action.reason })),
    claimCases: shown(view.cases.claim), boundaryCases: shown(view.cases.boundary),
    claimSummary: summary(view.cases.claim), boundarySummary: summary(view.cases.boundary),
  };
}

export type AssistantPermissionRead = { kind: "ready"; view: AssistantPermissionView } | { kind: "unavailable"; reason: string };
export function readAssistantPermissions(raw: unknown = observed): AssistantPermissionRead {
  try { return { kind: "ready", view: decodeAssistantPermissions(raw) }; }
  catch { return { kind: "unavailable", reason: "The committed record of the gate does not match what this page can describe, so none of it is shown. Nothing about AI assistance is switched on by this." }; }
}

// Sentences owned by this page. They restate limits of the merged code and are not copied from a document.
export const ASSISTANT_STATE =
  "AI assistance is off. No page and no service route of GeFi can call a language model. The gate code blocks every call because no approval is committed, and there is no fallback provider.";
export const ASSISTANT_LIMITS: readonly string[] = [
  "No language model has been measured: there is no accuracy, refusal, cost or reviewer figure to show.",
  "The cases feed written replies to the checker. No model produced those replies.",
  "The planned research set is not available here. The cases were written for this gate and all their data is invented.",
  "No run of the cases is recorded, so this page shows what each case expects, not a result and not a pass count.",
  "Whether a provider's gateway keeps no log and no cache of content has not been verified.",
];
export const ASSISTANT_UNAVAILABLE: readonly { control: string; reason: string }[] = [
  { control: "Turn AI assistance on", reason: "No provider is chosen and no test thresholds are set. The owner decided on 25 December 2026 that a language model may read public and synthetic data only. Counsel has not reviewed this." },
  { control: "Choose a provider or a region", reason: "No provider is chosen. The owner allows one at most, under an agreement that it never trains on customer data." },
  { control: "Change which data an operation may read", reason: "The owner allows public and synthetic data only. The gate code holds the same two classes, and no service accepts a change." },
  { control: "Run the cases from this page", reason: "No service route runs them. A developer runs them outside the product, with the command in the case list above." },
];
/** For engineers, in the closed case list: where the records and the owner's answers are, and how the cases are run. */
export const ASSISTANT_SOURCE_NOTE =
  "The owner's answers of 25 December 2026 on language models and data classes are in issue #1257, and counsel has not reviewed them. The choice of a provider and the thresholds are still open. The research set is R25 of issue #1574. The gate is described for developers in platform/docs/inference-gate.md. A developer runs the cases from platform/apps/api with";
export const ASSISTANT_CASE_COMMAND = "pnpm exec vitest run src/generative/inference-gate.test.ts";
