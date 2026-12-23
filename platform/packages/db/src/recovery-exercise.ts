// Disaster-recovery exercise result (#1285). RPO and RTO are computed from recorded timestamps only, never estimated.
//   RPO = declared incident time − newest marker row present in the restored database.
//   RTO = time from the declared incident to the API reporting ready with the restore check passed.
// The targets (#1281: 15 minutes and 4 hours at the time of writing) are planning hypotheses until an exercise measures
// them. A miss is `failed` with its cause, and a later attempt is a new record: it never overwrites this one.

export const RECOVERY_EXERCISE_SCHEMA = "gefi.recovery-exercise/v1" as const;

export type RecoveryExerciseInput = {
  exerciseId: string;
  environment: "staging";
  /** Source revision and the image digests #1284 deployed; the recovered environment must run the same ones. */
  sourceRevision: string;
  deployedImages: Record<string, string>;
  recoveredImages: Record<string, string>;
  backup: { id: string; takenAt: string };
  startedAt: string;
  incidentDeclaredAt: string;
  /** Newest marker in the restored database (from the exercise's own schema, outside `public`); null if none survived. */
  newestRestoredMarkerAt: string | null;
  apiReadyAt: string | null;
  restoreCheck: { checkedAt: string; status: "passed" | "failed" | "blocked" | "inconclusive" | "not_run" } | null;
  endedAt: string;
  targets: { rpoSeconds: number; rtoSeconds: number; source: string };
};

export type RecoveryExerciseRecord = RecoveryExerciseInput & {
  schema: typeof RECOVERY_EXERCISE_SCHEMA;
  measured: { rpoSeconds: number | null; rtoSeconds: number | null };
  result: "passed" | "failed" | "inconclusive";
  causes: string[];
};

const ms = (value: string, name: string) => {
  const t = Date.parse(value);
  if (!/^\d{4}-\d\d-\d\dT/.test(value) || Number.isNaN(t)) throw new Error(`recovery_exercise_time_invalid:${name}`);
  return t;
};

export function recoveryExerciseRecord(input: RecoveryExerciseInput): RecoveryExerciseRecord {
  const causes: string[] = [];
  const incident = ms(input.incidentDeclaredAt, "incidentDeclaredAt");
  const started = ms(input.startedAt, "startedAt"), ended = ms(input.endedAt, "endedAt");
  if (!(started <= incident && incident <= ended)) throw new Error("recovery_exercise_times_out_of_order");
  if (!(input.targets.rpoSeconds > 0 && input.targets.rtoSeconds > 0)) throw new Error("recovery_exercise_targets_invalid");

  for (const [component, digest] of Object.entries(input.deployedImages)) {
    if (input.recoveredImages[component] !== digest) causes.push(`image_mismatch:${component}`);
  }
  for (const component of Object.keys(input.recoveredImages)) {
    if (!(component in input.deployedImages)) causes.push(`image_not_deployed:${component}`);
  }

  let rpo: number | null = null;
  if (input.newestRestoredMarkerAt === null) causes.push("no_marker_restored");
  else {
    const marker = ms(input.newestRestoredMarkerAt, "newestRestoredMarkerAt");
    if (marker > incident) causes.push("marker_after_incident");
    rpo = Math.round((incident - marker) / 1000);
    if (rpo > input.targets.rpoSeconds) causes.push(`rpo_missed:${rpo}s>${input.targets.rpoSeconds}s`);
  }

  let rto: number | null = null;
  const check = input.restoreCheck;
  if (!input.apiReadyAt) causes.push("api_not_ready");
  if (!check) causes.push("restore_check_not_run");
  else if (check.status !== "passed") causes.push(`restore_check_${check.status}`);
  if (input.apiReadyAt && check) {
    const ready = Math.max(ms(input.apiReadyAt, "apiReadyAt"), ms(check.checkedAt, "restoreCheck.checkedAt"));
    rto = Math.round((ready - incident) / 1000);
    if (check.status === "passed" && rto > input.targets.rtoSeconds) causes.push(`rto_missed:${rto}s>${input.targets.rtoSeconds}s`);
  }

  // A blocked or inconclusive restore check leaves the exercise unproven, not failed; any other cause fails it.
  const onlyUnproven = causes.length > 0 && causes.every(cause => cause === "restore_check_blocked" || cause === "restore_check_inconclusive");
  return { ...input, schema: RECOVERY_EXERCISE_SCHEMA, measured: { rpoSeconds: rpo, rtoSeconds: rto },
    result: causes.length === 0 ? "passed" : onlyUnproven ? "inconclusive" : "failed", causes };
}
