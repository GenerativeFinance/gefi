// #1276 / #82: the browser's client for a project's name and its archive (/workspace/access/settings), through the
// server-side proxy.
//   GET  /v1/projects/:projectId/name     the current name, its version and every earlier name
//   PUT  /v1/projects/:projectId/name     { name, expectedRevision }, owner or admin only
//   POST /v1/projects/:projectId/archive  { expectedRevision }, owner or admin only
// A project is called renamed or archived only from a record the service returned and this file could read. When an
// answer is lost, the name is read again and the page says what is true now.
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { cashCall } from "./authorized-cash.ts";
import { workspaceAccess, type WorkspaceAccess } from "./workspace-access.ts";
import { workspaceProjectHint } from "./workspace-project-link.ts";

export const SETTINGS_ROUTE = "/workspace/access/settings";
export const NAME_LIMIT = 120;

/** What one project's names look like. The current name must be the newest row of its history, else nothing is shown. */
export const projectNames = z.object({
  projectId: Id,
  name: z.string().min(1).nullable(),
  revision: z.number().int().min(0),
  history: z.array(z.object({
    revision: z.number().int().min(1), name: z.string().min(1), actorId: z.string().min(1), createdAt: z.iso.datetime(),
  })),
}).refine(({ name, revision, history }) => revision === (history.at(-1)?.revision ?? 0) && name === (history.at(-1)?.name ?? null));
export type ProjectNames = z.infer<typeof projectNames>;

/** The record of an archived project. Without the service's own time there is no such record. */
export const archivedProject = z.object({
  projectId: Id, name: z.string().min(1).nullable(), createdAt: z.iso.datetime(), archivedAt: z.iso.datetime(),
});
export type ArchivedProject = z.infer<typeof archivedProject>;

/** Read before the choice. What stays is said as plainly as what ends. */
export const ARCHIVE_FACTS = [
  { label: "Closed", text: "It leaves every list. Nobody can open it, read its runs or start a new one, not even you." },
  { label: "Kept", text: "Its records and its activity entries. Archiving deletes nothing, but organization activity no longer shows the entries about its runs and models." },
  { label: "No way back", text: "Neither this site nor the service can open it again." },
] as const;

export const WHO_CAN = "Only an owner or administrator of your organization can rename or archive this project.";
export const canAdminister = (roles: readonly string[]) => roles.includes("owner") || roles.includes("admin");

/**
 * Why a typed name is not sent, or null. The rule of the service: 1 to 120 characters after trimming, none of them a
 * control character (its table refuses U+0080 to U+009F as well, without saying why). A name that is already the current
 * one would be refused as unchanged, so it is not sent either.
 */
export function nameProblem(typed: string, current: string | null): string | null {
  const name = typed.trim(), length = [...name].length; // counted as the service counts: an emoji is one character
  if (!name) return "Enter a name.";
  if (length > NAME_LIMIT) return `Use at most ${NAME_LIMIT} characters. This name has ${length}.`;
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) return "Remove the tab or other hidden character from this name.";
  if (name === current) return "This is already the name of the project.";
  return null;
}

/** Answers after which the project cannot be shown any more. "denied": this account may not read its name. */
type Shut = "signed_out" | "denied" | "not_found";
/** Reasons a 503 can name. With any of them the request was turned away before it changed anything. */
const TURNED_AWAY = new Set(["runtime_not_configured", "project_access_unavailable", "identity_verifier_unavailable",
  "identity_verifier_required", "identity_environment_unknown"]);

/**
 * What a write that was not accepted means. Nothing was changed after any of these answers, except "lost": there the
 * request may have reached the service (the website stops waiting after five seconds and then answers 503 itself), so
 * only another read can tell. "changed": the service refused because its record is no longer the one the person saw.
 */
export function writeAnswer(status: number, error: string): Shut | "not_allowed" | "changed" | "refused" | "lost" {
  if (status === 401) return "signed_out";
  if (status === 403 && error === "membership_required") return "denied";
  if (status === 403 && error === "permission_denied") return "not_allowed";
  if (status === 404 && error === "not_found") return "not_found";
  if (status === 409) return "changed";
  if (status === 503 && TURNED_AWAY.has(error)) return "refused";
  return status >= 400 && status < 500 && status !== 408 && status !== 499 ? "refused" : "lost";
}

/** A write, and each read that belongs to one, waits no longer than this. Afterwards its answer counts as lost. */
const patience = () => AbortSignal.timeout(15_000);

export type NamesRead = { kind: "ok"; names: ProjectNames } | { kind: Shut | "unavailable" };
const path = (projectId: string, resource: "name" | "archive") => `/v1/projects/${encodeURIComponent(projectId)}/${resource}`;

export async function readProjectNames(projectId: string, signal = patience()): Promise<NamesRead> {
  const result = await cashCall(path(projectId, "name"), projectNames, { signal });
  // Names answered under another ID are not the ones that were asked for.
  if (result.ok) return result.data.projectId === projectId ? { kind: "ok", names: result.data } : { kind: "unavailable" };
  if (result.status === 401) return { kind: "signed_out" };
  if (result.status === 403) return { kind: "denied" };
  return { kind: result.status === 404 && result.error === "not_found" ? "not_found" : "unavailable" };
}

type WriteEnd =
  /** `lost`: the request itself had no answer, so whether it was carried out stays open. Otherwise nothing was changed. */
  | { kind: Shut; lost: boolean }
  /** This account may read the name, but only owners and administrators change it. */
  | { kind: "not_allowed" }
  /** Refused for another reason. Nothing was changed. */
  | { kind: "refused" }
  /** The answer was lost, and the project could not be read again. */
  | { kind: "unknown" };

export type SentName = { name: string; revision: number };
export type RenameResult =
  /** The service's own record of the new name. `lost`: its answer never came, and this page read the record afterwards. */
  | { kind: "renamed"; names: ProjectNames; lost: boolean }
  /** The project already has the name that was sent. */
  | { kind: "same"; names: ProjectNames }
  /** Another name was given first, and the sent one was refused. */
  | { kind: "conflict"; names: ProjectNames }
  /** The answer was lost. The sent name is in the record, but the project has been renamed again since. */
  | { kind: "replaced"; names: ProjectNames; revision: number }
  /** The answer was lost, and the project had its earlier name when it was read again. */
  | { kind: "not_renamed"; names: ProjectNames }
  | WriteEnd;

/** What is true now, from a second read. `lost`: the rename itself had no answer. Otherwise the service refused it with a 409. */
export function settleRename(read: NamesRead, sent: SentName, lost: boolean): RenameResult {
  if (read.kind === "unavailable") return { kind: lost ? "unknown" : "refused" };
  if (read.kind !== "ok") return { kind: read.kind, lost };
  const { names } = read, revision = sent.revision + 1;
  if (names.name === sent.name) return lost && names.revision > sent.revision ? { kind: "renamed", names, lost } : { kind: "same", names };
  if (names.revision === sent.revision) return lost ? { kind: "not_renamed", names } : { kind: "refused" };
  return lost && names.history.some((row) => row.revision === revision && row.name === sent.name)
    ? { kind: "replaced", names, revision } : { kind: "conflict", names };
}

/** Sends one rename on top of the version the person saw. */
export async function renameProject(projectId: string, sent: SentName): Promise<RenameResult> {
  const result = await cashCall(path(projectId, "name"), projectNames, {
    method: "PUT", headers: { "content-type": "application/json" }, signal: patience(),
    body: JSON.stringify({ name: sent.name, expectedRevision: sent.revision }),
  });
  if (result.ok && result.data.projectId === projectId && result.data.name === sent.name && result.data.revision === sent.revision + 1)
    return { kind: "renamed", names: result.data, lost: false };
  const answer = result.ok ? "lost" : writeAnswer(result.status, result.error);
  if (answer === "lost" || answer === "changed") return recheckRename(projectId, sent, answer === "lost");
  return answer === "not_allowed" || answer === "refused" ? { kind: answer } : { kind: answer, lost: false };
}
export const recheckRename = async (projectId: string, sent: SentName, lost = true) => settleRename(await readProjectNames(projectId), sent, lost);

export type ArchiveResult =
  | { kind: "archived"; record: ArchivedProject }
  /** The answer was lost, and the project was still open when it was read again. */
  | { kind: "still_open"; names: ProjectNames }
  /** The box was not ticked. Nothing was sent. */
  | { kind: "not_confirmed" }
  /** The project has another name than the ticked one, so the service refused. */
  | { kind: "changed"; names: ProjectNames }
  /** Here `not_found` after a lost answer is what an archived project answers. It is no record that it was archived. */
  | WriteEnd;

/** What is true now, from a second read. `refused`: the version that the service refused with a 409, null when the archive had no answer. */
export function settleArchive(read: NamesRead, refused: number | null): ArchiveResult {
  const lost = refused === null;
  if (read.kind === "unavailable") return { kind: lost ? "unknown" : "refused" };
  if (read.kind !== "ok") return { kind: read.kind, lost };
  if (lost) return { kind: "still_open", names: read.names };
  return read.names.revision === refused ? { kind: "refused" } : { kind: "changed", names: read.names };
}

/**
 * Archives one project. `ticked` is the version of the name that the box on screen was ticked for, null without a tick:
 * then nothing is sent. The service archives no other version: someone may have given the project another name since the
 * page read it, and the tick was not for that one.
 */
export async function archiveProject(projectId: string, ticked: number | null): Promise<ArchiveResult> {
  if (ticked === null) return { kind: "not_confirmed" };
  const result = await cashCall(path(projectId, "archive"), archivedProject, {
    method: "POST", headers: { "content-type": "application/json" }, signal: patience(), body: JSON.stringify({ expectedRevision: ticked }),
  });
  if (result.ok && result.data.projectId === projectId) return { kind: "archived", record: result.data };
  const answer = result.ok ? "lost" : writeAnswer(result.status, result.error);
  if (answer === "lost" || answer === "changed") return settleArchive(await readProjectNames(projectId), answer === "lost" ? null : ticked);
  return answer === "not_allowed" || answer === "refused" ? { kind: answer } : { kind: answer, lost: false };
}
export const recheckArchive = async (projectId: string) => settleArchive(await readProjectNames(projectId), null);

export type ProjectRow = { projectId: string; name: string | null; read: boolean };
export type Loaded =
  | { kind: "signed_out" | "denied" | "unavailable" }
  /** `badLink`: the address names no valid project, or more than one. */
  | { kind: "list"; access: WorkspaceAccess; rows: ProjectRow[]; badLink: boolean }
  | { kind: "project"; names: ProjectNames; userId: string | null; administers: boolean }
  | { kind: "missing"; projectId: string; userId: string | null };

async function readAccess(signal?: AbortSignal): Promise<WorkspaceAccess | "signed_out" | "denied" | "unavailable"> {
  try {
    const response = await fetch("/api/workspace/access", { cache: "no-store", signal });
    if (!response.ok) return response.status === 401 ? "signed_out" : response.status === 403 ? "denied" : "unavailable";
    const parsed = workspaceAccess.safeParse(await response.json().catch(() => null));
    return parsed.success ? parsed.data : "unavailable";
  } catch {
    return "unavailable";
  }
}

/** What the address asks for, read from the service: one project, or every project this session may open. */
export async function loadSettings(search: string, signal?: AbortSignal): Promise<Loaded> {
  const hint = workspaceProjectHint(search), access = await readAccess(signal);
  if (access === "signed_out" || access === "unavailable") return { kind: access };
  const session = access === "denied" ? null : access, userId = session?.userId ?? null;
  if (hint.kind !== "project") return session ? readList(session, hint.kind === "invalid", signal) : { kind: "denied" };
  const { projectId } = hint;
  if (session && !session.projectIds.includes(projectId)) return { kind: "missing", projectId, userId };
  // The access check turns some roles away. The name route decides for itself who may read a name, so it is still asked.
  const read = await readProjectNames(projectId, signal);
  if (read.kind === "ok") return { kind: "project", names: read.names, userId, administers: canAdminister(session?.roles ?? []) };
  return read.kind === "not_found" ? { kind: "missing", projectId, userId } : { kind: read.kind };
}

const READERS = 4;
/** Every project with its name, a few reads at a time, sorted by name. Projects without a name follow, by ID. */
async function readList(access: WorkspaceAccess, badLink: boolean, signal?: AbortSignal): Promise<Loaded> {
  const waiting = [...access.projectIds], reads = new Map<string, NamesRead["kind"]>(), names = new Map<string, string | null>();
  await Promise.all(Array.from({ length: READERS }, async () => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      const read = await readProjectNames(id, signal);
      reads.set(id, read.kind);
      if (read.kind === "ok") names.set(id, read.names.name);
      // As many failures as readers: the service is not answering, so the rest is not asked one by one.
      if ([...reads.values()].filter((kind) => kind === "unavailable").length >= READERS) waiting.length = 0;
    }
  }));
  for (const kind of ["signed_out", "denied"] as const) if ([...reads.values()].includes(kind)) return { kind };
  const rows = access.projectIds.filter((id) => reads.get(id) !== "not_found") // archived between the two reads
    .map((projectId) => ({ projectId, name: names.get(projectId) ?? null, read: names.has(projectId) }));
  rows.sort((a, b) => Number(a.name === null) - Number(b.name === null)
    || (a.name ?? "").localeCompare(b.name ?? "", "en", { sensitivity: "base", numeric: true }) || (a.projectId < b.projectId ? -1 : 1));
  return { kind: "list", access, rows, badLink };
}
