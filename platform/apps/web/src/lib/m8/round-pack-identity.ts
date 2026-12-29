// Which results may stand together in one venture round pack (#2326): those stored on the same version of the same project model.
// The GF-M tags of the three calculations are a different thing and never decide this.

/** A saved model of the project at one version. Its snapshot is fixed once stored. */
export type PackModel = { modelId: string; modelVersion: number };
export const sameModel = (left: PackModel | null | undefined, right: PackModel | null | undefined) =>
  !!left && !!right && left.modelId === right.modelId && left.modelVersion === right.modelVersion;

/** The one model behind the runs that a link names, null when it names none, or "mixed" when they contradict each other or the link. */
export function modelOfLink(named: string | null, runs: ({ model: PackModel } | null)[]): PackModel | null | "mixed" {
  const models = runs.flatMap((run) => (run ? [run.model] : [])), [first] = models;
  if (!first) return null;
  return models.every((model) => sameModel(model, first)) && (!named || named === first.modelId) ? first : "mixed";
}

/** What a set of reviews was read for (#2325). Reviews read for one selection are never shown for another. */
export const reviewKey = (workspace: string | null, projectId: string, runIds: string[]) => JSON.stringify([workspace, projectId, ...runIds]);
