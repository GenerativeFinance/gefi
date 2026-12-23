/**
 * Home (G01-S09) and the workspace role on Home (G01-S15). Pure decisions and copy only: the page supplies what it
 * observed (a run held in this tab, how the page was loaded, the browser's connection and the access check's answer).
 */
import { signedUsd, summarizeRun, type RunSnapshot } from "./model-workspace.ts";

/** sessionStorage key holding only the ID of the latest browser-local run; never its inputs or results. */
export const LOCAL_RUN_MARKER = "gefi:last-local-run-id";

export type HomeStart =
  | { kind: "returning" }
  | { kind: "reloaded"; runId: string }
  | { kind: "first" };

/**
 * A run in this tab's memory is offered first. Without one, a page reload that cleared a run named by the marker says
 * so; anything else is first use. A marker seen on an ordinary navigation is not reported as a reload.
 */
export function homeStart({ hasLocalRun, reloaded, markedRunId }: {
  hasLocalRun: boolean; reloaded: boolean; markedRunId: string | null;
}): HomeStart {
  if (hasLocalRun) return { kind: "returning" };
  if (reloaded && markedRunId && /^LOCAL-RUN-[\w-]{1,64}$/.test(markedRunId)) return { kind: "reloaded", runId: markedRunId };
  return { kind: "first" };
}

export function reloadedText(runId: string) {
  return `${runId} existed only in the previous page load and cannot be resumed. Start again from the local sample.`;
}

export const OFFLINE_HOME =
  "You are offline — Pages of the demo already loaded keep working and local runs stay in this tab. Project access cannot be checked.";

/** Result line of the resume card, computed from the run's own periods. */
export function resumeResult(run: RunSnapshot) {
  const summary = summarizeRun(run);
  const end = run.periods.at(-1)!.label;
  return {
    runway: `${summary.runway} months`,
    firstNegative: summary.firstNegative ? summary.firstNegative.label : `None through ${end}`,
    closing: `${signedUsd(summary.closing)} USD`,
    end,
  };
}

export function resumeResultText(run: RunSnapshot) {
  const result = resumeResult(run);
  return `Runway ${result.runway} · first month below zero: ${result.firstNegative} · closing cash ${result.end}: ${result.closing}`;
}

/** What the access check on Home found. Roles and project IDs are kept exactly as returned. */
export type HomeAccess =
  | { kind: "checking" }
  | { kind: "offline" }
  | { kind: "member"; roles: readonly string[]; projectIds: readonly string[] }
  | { kind: "signed_out" }
  | { kind: "denied" }
  | { kind: "unknown" };

/** status null: no answer arrived. body: the parsed access answer of a 2xx, or null when it could not be read. */
export function homeAccess(status: number | null, body: { roles: readonly string[]; projectIds: readonly string[] } | null, online: boolean): HomeAccess {
  if (!online) return { kind: "offline" };
  if (status !== null && status >= 200 && status < 300) {
    return body ? { kind: "member", roles: body.roles, projectIds: body.projectIds } : { kind: "unknown" };
  }
  if (status === 401) return { kind: "signed_out" };
  if (status === 403) return { kind: "denied" };
  return { kind: "unknown" };
}

export type RoleText = { label: string; notes: string[] };

const ROLE_LIMIT =
  "Read from the access answer for this session. This does not specify a project role, a permission list or authority to change access; each page checks what you may do.";

/** The workspace role line. The demo perspective never stands in for a role; with no answer the card says "Role not available" instead. */
export function workspaceRoleText(access: HomeAccess): RoleText | null {
  switch (access.kind) {
    case "member": {
      const roles = access.roles.filter((role) => role.trim() !== "");
      if (!roles.length) return { label: "Your workspace role: Not available", notes: ["The access answer named no role."] };
      if (roles.length === 1) return { label: `Your workspace role: ${roles[0]}`, notes: [ROLE_LIMIT] };
      return {
        label: `Your workspace roles: ${roles.join(", ")}`,
        notes: ["All returned roles are listed in the order returned. There is no active role to pick.", ROLE_LIMIT],
      };
    }
    case "signed_out":
      return { label: "Your workspace role: Not signed in", notes: ["No role is shown without a current session."] };
    default:
      return null;
  }
}

export const ROLE_UNAVAILABLE = {
  heading: "Role not available",
  text: "The access service did not answer, so no workspace role is shown. The demo perspective is not used in its place.",
};
