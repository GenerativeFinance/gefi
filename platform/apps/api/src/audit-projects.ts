// Which project an audit event is about (#1557), for an export that is limited to one project. The event says it itself, its subject is a
// project, or its subject is stored with one. Null for everything else, such as members, sign-ins and billing, and for a subject stored with more
// than one project or with none. A limited export leaves those out.
import type { MemoryStore } from "@gefi/db";

type AuditEvent = MemoryStore["auditEvents"][number];
/** Subjects that are the project itself. */
const PROJECT_SUBJECTS = new Set(["project", "award_accounts", "cash_data", "control_register", "dataset_setup", "grant_shortlist", "project_questions", "scenario_comparisons", "sponsored_work"]);

export function auditProjects(state: MemoryStore, organizationId: string): (event: AuditEvent) => string | null {
  const known = new Set(state.domainProjects.filter(row => row.organizationId === organizationId).map(row => row.id));
  const stored = new Map<string, string | null>();
  const add = (type: string, rows: readonly { organizationId: string; projectId?: string | null }[], subject: (row: never) => string) => {
    for (const row of rows) {
      if (row.organizationId !== organizationId || !row.projectId) continue;
      const key = `${type} ${subject(row as never)}`, before = stored.get(key);
      stored.set(key, before === undefined || before === row.projectId ? row.projectId : null);
    }
  };
  const id = (row: { id: string }) => row.id;
  add("model", state.models, id);
  add("cash_run", state.cashRuns, id);
  add("valuation_run", state.runAttempts, (row: { runId: string }) => row.runId);
  add("run_output", state.runOutputs, id);
  add("job", state.durableJobs, id);
  add("evidence_review", state.evidenceReviews, id);
  add("experiment_result", state.experimentResults, id);
  add("model_activation", state.modelActivations, id);
  add("model_use", state.modelUses, id);
  add("institutional_report", state.reportRecords, (row: { reportId: string }) => row.reportId);
  return ({ subjectType, subjectId, payload }) => {
    const said = typeof payload.projectId === "string" ? payload.projectId : null, held = PROJECT_SUBJECTS.has(subjectType) ? subjectId : stored.get(`${subjectType} ${subjectId}`);
    // Two answers that differ settle nothing.
    if (held === null || said !== null && held !== undefined && held !== said) return null;
    const project = held ?? said;
    return project !== null && known.has(project) ? project : null;
  };
}
