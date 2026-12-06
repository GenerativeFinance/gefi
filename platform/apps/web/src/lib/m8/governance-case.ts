/** Page-local design example. Never an API grant, legal opinion, or execution receipt. */
export type CaseActor = "author" | "reviewer" | "authority";
export type CasePhase = "blocked" | "evidence_ready" | "approved" | "authorized" | "stale";
export type CaseEvent = { kind: string; actor: string; detail: string; policy: number };
export const ACCESS_FAILURES = {
  missing_profile: { title: "Reviewer profile unavailable", detail: "No reviewer profile is connected in this sample. The organization administrator must connect the profile and eligible review role before the case can be opened." },
  wrong_organization: { title: "Wrong organization selected", detail: "This sample case is outside the selected organization. Check the organization with its administrator; no case contents or permission are granted by switching a page perspective." },
  no_permission: { title: "Case access no longer permitted", detail: "The current viewer is not permitted to read the case. The assignment owner must confirm an eligible independent reviewer and current access before retrying." },
  service_error: { title: "Case service unavailable", detail: "The service cannot confirm current evidence or rights in this sample. The service operator restores availability; the reviewer must retry before relying on a prior decision." },
} as const;
export type AccessFailure = keyof typeof ACCESS_FAILURES;
export type CaseState = { accessReason?: AccessFailure; access: boolean; phase: CasePhase; policy: number; history: CaseEvent[] };
export type CaseAction = "supply" | "approve" | "authorize" | "change_policy" | "reassess" | "lose_access" | "restore" | AccessFailure;
export const initialCase = (): CaseState => ({ access: true, phase: "blocked", policy: 2, history: [
  { kind: "Finding opened", actor: "Mara · assigned reviewer", detail: "DS-0115 v1 permission does not cover model training. Research release blocked; owner: Noor, due 10 Dec 2026.", policy: 2 },
] });
export function caseTransition(state: CaseState, action: CaseAction, actor: CaseActor): CaseState {
  if (action === "restore") return state.access ? state : initialCase();
  // Clear private example data instead of leaving the previous record behind the denied view.
  if (action === "lose_access" || Object.hasOwn(ACCESS_FAILURES, action)) return {
    access: false, accessReason: action === "lose_access" ? "no_permission" : action as AccessFailure,
    phase: "blocked", policy: 2, history: [],
  };
  if (!state.access) return state;
  const add = (phase: CasePhase, kind: string, detail: string, policy = state.policy): CaseState => ({
    ...state, phase, policy, history: [...state.history, { kind, actor: action === "change_policy" ? "Policy owner · simulation" : actor === "author" ? "Noor · author / custodian" : actor === "reviewer" ? "Mara · assigned reviewer" : "Ivo · release authority", detail, policy }],
  });
  if (action === "supply" && actor === "author" && state.phase === "blocked") return add("evidence_ready", "Remediation submitted", "EVD-0091 v1 documents research training permission for DS-0115 v1; awaiting independent reassessment.");
  if (action === "approve" && actor === "reviewer" && state.phase === "evidence_ready") return add("approved", "Independent decision recorded", `Finding resolved after checking EVD-0091 v${state.policy - 1}. Approved for research only, on this artifact and policy version; paper and live use remain blocked.`);
  if (action === "authorize" && actor === "authority" && state.phase === "approved") return add("authorized", "Release authorized", "Research scope only. Execution: not_executed. No runtime request was sent.");
  if (action === "change_policy" && (state.phase === "approved" || state.phase === "authorized")) return add("stale", "Policy changed", "POL-DATA-04 now requires renewed purpose attestation. Earlier decision retained, but not a current permission.", state.policy + 1);
  if (action === "reassess" && actor === "author" && state.phase === "stale") return add("evidence_ready", "Reassessment requested", `EVD-0091 v${state.policy - 1} supplies the renewed purpose attestation. A new independent decision is required.`);
  return state;
}
export function caseSummary(state: CaseState) {
  switch (state.phase) {
    case "blocked": return { title: "Research release blocked", missing: "Training permission for DS-0115 v1 is missing from the submitted evidence.", next: "Noor · author / custodian: supply purpose-specific permission evidence." };
    case "evidence_ready": return { title: "New evidence awaiting independent review", missing: "Evidence supplied; the reviewer must verify its scope and resolve the finding.", next: "Mara · assigned reviewer: reassess the evidence and record a research-only decision." };
    case "approved": return { title: "Research use approved · release not authorized", missing: "Independent release authorization is still required.", next: "Ivo · release authority: check current rights and the exact artifact before authorizing." };
    case "authorized": return { title: "Authorized, awaiting execution", missing: "Execution is not_executed. No runtime outcome exists.", next: "Runtime operator: obtain an authorized adapter and confirmed execution outcome. This sample cannot execute." };
    case "stale": return { title: "Earlier decision stale · release blocked", missing: "The policy changed after approval; renewed purpose attestation and a new review are required.", next: "Noor · author: request reassessment against the current policy. Mara must decide independently again." };
  }
}
