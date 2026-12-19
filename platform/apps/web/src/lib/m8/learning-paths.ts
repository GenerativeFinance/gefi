/**
 * G09-S12 learning paths (#111). A path is an ordered list of existing task
 * guides and references for one job, with an ID and a version. It adds no new
 * content. Marks are the session-only read markers the /learn page already
 * keeps ("learning" local drafts): a guide step is marked by the guide's own
 * marker, a reference step by a marker scoped `doc:<id>`. Nothing is saved to
 * an account; a mark is not an assessment, completion or certificate.
 */
import { GUIDES } from "./module-workflows";
import { LEARNING_DOCS } from "./learning-content";

export type PathStepRef = { kind: "guide" | "doc"; id: string };
export type LearningPath = { id: string; version: string; title: string; audience: string; writtenFor: string; before: string; steps: readonly PathStepRef[] };

export const LEARNING_PATHS: readonly LearningPath[] = [
  {
    id: "LP-01", version: "v1", title: "From inputs to a runway result", audience: "Model builder / analyst",
    writtenFor: "MDL-0007 v1.3", before: "None. It uses the labelled demo model and inputs.",
    steps: [{ kind: "guide", id: "runway" }, { kind: "doc", id: "runway" }, { kind: "doc", id: "scenarios" }],
  },
  {
    id: "LP-02", version: "v1", title: "Review a result and read a release decision", audience: "Reviewer / operator",
    writtenFor: "Owner API v1 · cashflow-1-0-0", before: "A result to review. The examples use labelled demo records.",
    steps: [{ kind: "doc", id: "cash-review" }, { kind: "doc", id: "release" }],
  },
];

/** The marker scope a step is read by on /learn. */
export function stepScope(step: PathStepRef) {
  return step.kind === "guide" ? step.id : `doc:${step.id}`;
}

export function stepTitle(step: PathStepRef): string {
  if (step.kind === "guide") return GUIDES.find((g) => g.id === step.id)?.title ?? step.id;
  return LEARNING_DOCS.find((d) => d.id === step.id)?.title ?? step.id;
}

export function stepHref(step: PathStepRef) {
  return step.kind === "guide" ? `/learn?guide=${step.id}` : `/learn?doc=${step.id}#learning-reference-heading`;
}

/** round(marked ÷ steps × 100) as an integer percentage. Paths always have steps, so the denominator is never empty. */
const pct = (marked: number, total: number) => (total > 0 ? Math.round((marked / total) * 100) : 0);

/**
 * Progress over the paths, given the marker scopes in the order they were made.
 * Resume: the lowest-numbered unmarked step in the path marked most recently
 * (the first path when nothing is marked).
 */
export function pathProgress(markedScopes: readonly string[], paths: readonly LearningPath[] = LEARNING_PATHS) {
  const marked = new Set(markedScopes);
  const rows = paths.map((path) => {
    const steps = path.steps.map((step, index) => ({
      n: index + 1,
      ref: step,
      scope: stepScope(step),
      title: stepTitle(step),
      kind: step.kind === "guide" ? "Task guide" : "Reference",
      href: stepHref(step),
      marked: marked.has(stepScope(step)),
    }));
    const count = steps.filter((s) => s.marked).length;
    const next = steps.find((s) => !s.marked) ?? null;
    return {
      ...path, steps, marked: count, total: steps.length, share: pct(count, steps.length), next,
      status: count === 0 ? `Not started · 0 of ${steps.length}` : count === steps.length ? "Path read" : `${count} of ${steps.length} marked · ${pct(count, steps.length)}%`,
      lastMarkedAt: Math.max(-1, ...steps.filter((s) => s.marked).map((s) => markedScopes.lastIndexOf(s.scope))),
    };
  });
  const total = rows.reduce((sum, p) => sum + p.total, 0);
  const done = rows.reduce((sum, p) => sum + p.marked, 0);
  const recent = rows.filter((p) => p.marked > 0 && p.next).sort((a, b) => b.lastMarkedAt - a.lastMarkedAt)[0];
  const resumePath = recent ?? rows.find((p) => p.next) ?? null;
  return {
    paths: rows,
    marked: done,
    total,
    share: pct(done, total),
    started: rows.filter((p) => p.marked > 0).length,
    resume: resumePath && resumePath.next ? { path: resumePath.id, step: resumePath.next.n, of: resumePath.total, title: resumePath.next.title, href: resumePath.next.href } : null,
  };
}

/** The two steps the board's "This session" example marks: LP-01 steps 1 and 2. */
export const EXAMPLE_MARKS: readonly PathStepRef[] = LEARNING_PATHS[0].steps.slice(0, 2);
