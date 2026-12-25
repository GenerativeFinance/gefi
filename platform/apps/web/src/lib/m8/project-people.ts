/**
 * Who can open one project, and giving, changing or removing that access (#1276's grant routes). The service decides every
 * step: it refuses more access than the person giving it holds, and it refuses to leave a project without an administrator.
 */
import { z } from "zod";
import { cashCall, type CashCallResult } from "./authorized-cash.ts";
import type { Done } from "./pack-setup.ts";
import { currentAccess, type RunRecordState } from "./run-record.ts";

const READ = ["evidence:read", "models:read", "runs:read"];
/** The access levels this page offers. "Review" is owner decision 1265-2: a reviewer repeats a run before deciding. */
export const LEVELS = [
  { id: "read", label: "Read", does: "Opens models, results and evidence. Changes nothing.", permissions: READ },
  { id: "review", label: "Review", does: "Reads, repeats a stored calculation, and decides on evidence sent for review.",
    permissions: [...READ, "replay:read", "replay:run", "results:review", "runs:write"] },
  { id: "calculate", label: "Set up and calculate", does: "Reads, saves models, adds and approves model versions, calculates, and sends results for review.",
    permissions: [...READ, "evidence:write", "models:activate", "models:write", "replay:read", "replay:run", "runs:write"] },
] as const satisfies ReadonlyArray<{ id: string; label: string; does: string; permissions: readonly string[] }>;
export type LevelId = (typeof LEVELS)[number]["id"] | "same";
/** Everything the person giving access holds. Another administrator needs it to pass on every level. */
export const SAME = { id: "same", label: "The same as you", does: "Everything you can do in this project." } as const;

const Grant = z.object({ userId: z.uuid(), permissions: z.array(z.string()), expiresAt: z.iso.datetime().nullable(), revokedAt: z.iso.datetime().nullable() });
const Grants = z.object({ items: z.array(Grant) });
const Members = z.object({ items: z.array(z.object({ userId: z.uuid(), email: z.string(), displayName: z.string(), role: z.string(), disabled: z.boolean() })) });
const Named = z.object({ name: z.string().nullable() });
const Me = z.object({ userId: z.uuid() });
export type Grant = z.infer<typeof Grant>;
export type Standing = "current" | "ended" | "removed" | "none";
export type Person = z.infer<typeof Members>["items"][number] & { you: boolean; grant: Grant | null; standing: Standing };
export type People = { kind: "ready"; /** Null when it has none or it cannot be read. */ name: string | null; people: Person[]; mine: string[] } | { kind: "refused" } | Exclude<RunRecordState, { kind: "record" }>;

const base = (id: string) => `/v1/projects/${encodeURIComponent(id)}/grants`;
export const standing = (grant: Grant | null, now: Date): Standing =>
  !grant ? "none" : grant.revokedAt ? "removed" : grant.expiresAt && new Date(grant.expiresAt) <= now ? "ended" : "current";
const sorted = (permissions: readonly string[]) => [...permissions].sort().join(" ");
const same = (a: Grant | null, b: Grant | null) => (a === null || b === null ? a === b
  : sorted(a.permissions) === sorted(b.permissions) && a.expiresAt === b.expiresAt && a.revokedAt === b.revokedAt);

/** The level a stored grant is, or null when its permissions match none of them. */
export const levelOf = (grant: Grant, mine: readonly string[]): LevelId | null =>
  LEVELS.find((level) => sorted(level.permissions) === sorted(grant.permissions))?.id ?? (sorted(grant.permissions) === sorted(mine) ? "same" : null);
export const permissionsFor = (level: LevelId, mine: readonly string[]): readonly string[] =>
  level === "same" ? mine : LEVELS.find((row) => row.id === level)!.permissions;
/** False when the level holds something the reader does not: the service would refuse it. */
export const canGive = (level: LevelId, mine: readonly string[]) => permissionsFor(level, mine).every((permission) => mine.includes(permission));

/** The last moment of a chosen day in UTC, null for no end, or undefined when the text is not a day still to come. */
export function endOfDay(day: string, now: Date): string | null | undefined {
  if (!day) return null;
  const end = new Date(`${day}T23:59:59.000Z`);
  return /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(end.getTime()) && end.toISOString().startsWith(day) && end > now ? end.toISOString() : undefined;
}

export async function readPeople(projectId: string, signal?: AbortSignal, now = new Date()): Promise<People> {
  const access = await currentAccess(projectId, signal);
  if (!access.ok) return access.state;
  const [grants, members, me, named] = await Promise.all([cashCall(base(projectId), Grants, { signal }), cashCall("/v1/members", Members, { signal }), cashCall("/v1/auth/me", Me, { signal }),
    cashCall(`/v1/projects/${encodeURIComponent(projectId)}/name`, Named, { signal })]);
  // The service answers 403 when the role may not manage people, whatever the project.
  if ([grants, members].some((answer) => !answer.ok && answer.status === 403)) return { kind: "refused" };
  for (const answer of [grants, members, me]) if (!answer.ok) return answer.status === 404 ? { kind: "no_current_access", projectId } : { kind: "unavailable", status: answer.status, code: answer.error };
  if (!grants.ok || !members.ok || !me.ok) throw new Error("unreachable");
  const people = members.data.items.map((member) => {
    const grant = grants.data.items.find((row) => row.userId === member.userId) ?? null;
    return { ...member, you: member.userId === me.data.userId, grant, standing: standing(grant, now) };
  }).sort((a, b) => Number(b.standing === "current") - Number(a.standing === "current") || a.displayName.localeCompare(b.displayName));
  return { kind: "ready", name: named.ok ? named.data.name : null, people, mine: people.find((person) => person.you)?.grant?.permissions ?? [] };
}

const done = <T,>(answer: CashCallResult<T>): Done<T> => (answer.ok ? { ok: true, value: answer.data }
  : { ok: false, code: answer.status === 401 ? "signed_out" : answer.error, unknown: answer.status === 0 || answer.status >= 500 });

/**
 * Sends one change after reading the grant again. A change someone else made since the page was read is never overwritten
 * unseen. A repeat after a lost answer finds its own change stored, and sends nothing more.
 */
async function change(projectId: string, person: Person, stored: (grant: Grant | null) => boolean, send: () => Promise<CashCallResult<Grant>>): Promise<Done> {
  const read = await cashCall(base(projectId), Grants);
  if (!read.ok) return { ...(done(read) as Extract<Done, { ok: false }>), unknown: false };
  const current = read.data.items.find((row) => row.userId === person.userId) ?? null;
  if (stored(current)) return { ok: true, value: current };
  if (!same(current, person.grant)) return { ok: false, code: "access_changed_since_read", unknown: false };
  return done(await send());
}
const JSON_TYPE = { "content-type": "application/json" };

export function giveAccess(projectId: string, person: Person, permissions: readonly string[], expiresAt: string | null): Promise<Done> {
  const wanted: Grant = { userId: person.userId, permissions: [...permissions], expiresAt, revokedAt: null };
  return change(projectId, person, (grant) => same(grant, wanted), () => cashCall(`${base(projectId)}/${person.userId}`, Grant,
    { method: "PUT", headers: JSON_TYPE, body: JSON.stringify({ permissions: wanted.permissions, expiresAt }) }));
}
export function removeAccess(projectId: string, person: Person): Promise<Done> {
  return change(projectId, person, (grant) => grant?.revokedAt != null, () => cashCall(`${base(projectId)}/${person.userId}/revocations`, Grant, { method: "POST" }));
}

const WORDS: Readonly<Record<string, string>> = {
  access_changed_since_read: "Someone else changed this person's access after you opened this page. Nothing was sent. Reload to see it.",
  grant_exceeds_actor: "You cannot give more access than you hold, or for longer than you hold it. Nothing was changed.",
  grant_expiry_in_past: "The last day is over. Choose a later one. Nothing was changed.",
  grantee_not_member: "This person is no longer an active member of your organisation. Nothing was changed.",
  last_project_administrator: "This would leave the project without an owner or administrator who can manage it. Give another one access first. Nothing was changed.",
  permission_denied: "Your role does not allow this. An owner or administrator can do it.",
  not_found: "You no longer have access to this project, or this person's access was already removed.",
  signed_out: "Your session has ended. Sign in again.",
};
export const peopleProblem = ({ code, unknown }: { code: string; unknown: boolean }) =>
  unknown ? "No answer came back, so the change may have happened. Press the button again: it checks first and changes nothing twice." : WORDS[code] ?? `The service refused this change. Code: ${code}`;
