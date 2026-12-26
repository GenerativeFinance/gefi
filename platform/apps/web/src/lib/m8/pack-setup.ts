/**
 * What a new project needs before the round pack can calculate (#1294, #1276): one saved model, and the three model versions
 * GeFi has approved for this release. Every step is an owner API call that decides for itself who may do it; nothing here grants.
 */
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { cashCall, type CashCallResult } from "./authorized-cash.ts";
import { projectModelVersion, projectRegistry } from "./project-model-registry.ts";
import { openProject, type ProjectModel } from "./round-pack-results.ts";
import type { RunRecordState } from "./run-record.ts";
import { planVersionId, runwayVersionId, vcVersionId, type PackVersion } from "./venture-round-pack.ts";

const project = (id: string) => `/v1/projects/${encodeURIComponent(id)}`;
const JSON_TYPE = { "content-type": "application/json" };

/** The pack's versions in the order the page uses them, with the experiment whose evidence file each one needs. */
export const PACK_VERSIONS: ReadonlyArray<{ id: PackVersion; experiment: string; needed: string }> = [
  { id: vcVersionId, experiment: "GF-M32", needed: "Values the round" },
  { id: runwayVersionId, experiment: "GF-M38", needed: "Shows how long the cash lasts" },
  { id: planVersionId, experiment: "GF-M31", needed: "Customer plan (optional)" },
];
/** What an approval here covers. It is printed before anyone approves, and stored with the approval. */
export const PERMITTED_USE = "Synthetic venture round pack pilot";
export const LIMITATION = "Inputs are entered by the analyst and are not checked against any source";

const Approved = z.object({ items: z.array(z.object({ id: Id, definitionId: Id, name: z.string().nullable(), version: z.string(), inProject: z.boolean() })) });
const Active = z.object({ versionId: Id, capability: z.string() });
export type VersionStep = "not_released" | "needs_evidence" | "needs_approval" | "ready";
export type VersionRow = (typeof PACK_VERSIONS)[number] & { name: string; version: string | null; step: VersionStep };
export type Setup = { kind: "ready"; models: ProjectModel[]; versions: VersionRow[] } | { kind: "refused" } | Exclude<RunRecordState, { kind: "record" }>;

export async function readSetup(projectId: string, signal?: AbortSignal): Promise<Setup> {
  const opened = await openProject(projectId, signal);
  if (!opened.ok) return opened.state;
  const [approved, registry] = await Promise.all([cashCall(`${project(projectId)}/approved-model-versions`, Approved, { signal }), cashCall(`${project(projectId)}/model-registry`, projectRegistry, { signal })]);
  for (const answer of [approved, registry]) if (!answer.ok) return answer.status === 403 ? { kind: "refused" } : { kind: "unavailable", status: answer.status, code: answer.error };
  if (!approved.ok || !registry.ok) throw new Error("unreachable");
  const active = new Set(registry.data.activations.flatMap((row) => { const read = Active.safeParse(row); return read.success && read.data.capability === "deterministic" ? [read.data.versionId] : []; }));
  return { kind: "ready", models: opened.models, versions: PACK_VERSIONS.map((row) => {
    const found = approved.data.items.find((item) => item.id === row.id);
    return { ...row, name: found?.name ?? row.experiment, version: found?.version ?? null,
      step: !found ? "not_released" : !found.inProject ? "needs_evidence" : active.has(row.id) ? "ready" : "needs_approval" };
  }) };
}

export type Done<T = unknown> = { ok: true; value: T } | { ok: false; code: string; /** No answer came back, so the step may have happened. */ unknown: boolean };
const done = <T,>(answer: CashCallResult<T>): Done<T> => (answer.ok ? { ok: true, value: answer.data }
  : { ok: false, code: answer.status === 401 ? "signed_out" : answer.error, unknown: answer.status === 0 || answer.status >= 500 });
const refuse = (code: string): Done<never> => ({ ok: false, code, unknown: false });

const EvidenceFile = z.object({ experimentId: z.string(), producer: z.object({ modelVersionId: Id }) });
const Adopted = z.object({ resultId: Id, version: z.object({ id: Id }), bundle: z.object({ sha256: z.string() }) });

/**
 * Puts one version's recorded check into the project, then the version itself. A file for another version is refused before
 * anything is sent, because evidence cannot be taken out of a project again. Both calls answer the same when repeated.
 */
export async function addVersion(projectId: string, versionId: PackVersion, bytes: Uint8Array<ArrayBuffer>): Promise<Done> {
  let file;
  try { file = EvidenceFile.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))); } catch { return refuse("not_an_evidence_file"); }
  if (!file.success) return refuse("not_an_evidence_file");
  if (file.data.producer.modelVersionId !== versionId) return refuse("evidence_for_another_version");
  const adopted = await cashCall(`${project(projectId)}/model-evidence/admission-bundles`, Adopted, { method: "POST", headers: JSON_TYPE, body: bytes });
  if (!adopted.ok) return done(adopted);
  const sent = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (adopted.data.version.id !== versionId || adopted.data.bundle.sha256 !== sent) return refuse("evidence_mismatch");
  return done(await cashCall(`${project(projectId)}/model-registry/${versionId}`, z.object({ id: z.literal(versionId) }), { method: "POST", headers: JSON_TYPE, body: JSON.stringify({ experimentResultId: adopted.data.resultId }) }));
}

/** Approves one added version for use in this project, on the evidence it was added with. */
export async function approveVersion(projectId: string, versionId: PackVersion, reason: string, key: string): Promise<Done> {
  const version = await cashCall(`${project(projectId)}/model-registry/${versionId}`, projectModelVersion);
  if (!version.ok) return done(version);
  const [experimentResultId] = version.data.version.acceptedEvidenceIds;
  if (!experimentResultId) return refuse("evidence_not_admitted_with_version");
  return done(await cashCall(`${project(projectId)}/model-registry/${versionId}/activations`, z.object({ activationId: Id }), { method: "POST", headers: { ...JSON_TYPE, "Idempotency-Key": key },
    body: JSON.stringify({ capability: "deterministic", experimentResultId, permittedUse: [PERMITTED_USE], limitations: [LIMITATION], reason: reason.trim() }) }));
}

const Change = z.object({ id: z.uuid(), tool: z.literal("create_model"), args: z.object({ name: z.string(), projectId: Id }), state: z.enum(["proposed", "approved", "cancelled", "applied"]) });
export type ModelChange = z.infer<typeof Change>;
const change = (id: string) => `/v1/ai/changes/${encodeURIComponent(id)}`;

/** A saved model is proposed by one person and approved by another; the owner API refuses the same person for both. */
export const proposeModel = async (projectId: string, name: string, key: string) => done(await cashCall("/v1/ai/tools/create_model", Change, { method: "POST", headers: { ...JSON_TYPE, "Idempotency-Key": key }, body: JSON.stringify({ projectId, name: name.trim() }) }));
export async function readModelChange(projectId: string, id: string, signal?: AbortSignal): Promise<Done<ModelChange>> {
  const answer = await cashCall(change(id), Change, { signal });
  // A proposal for another project is never shown under this one.
  return answer.ok && answer.data.args.projectId !== projectId ? refuse("not_found") : done(answer);
}
export async function decideModel(id: string, decision: "approve" | "reject", reason: string): Promise<Done> {
  const reviewed = done(await cashCall(`${change(id)}/review`, Change, { method: "POST", headers: JSON_TYPE, body: JSON.stringify({ decision, reason: reason.trim() }) }));
  return reviewed.ok && decision === "approve" ? applyModel(id) : reviewed;
}
export const applyModel = async (id: string) => done(await cashCall(`${change(id)}/apply`, z.object({ applied: z.literal(true), modelId: z.uuid() }), { method: "POST" }));

const WORDS: Readonly<Record<string, string>> = {
  not_an_evidence_file: "This is not a GeFi evidence file. Nothing was sent.",
  evidence_for_another_version: "This file is for a different model. Nothing was sent.",
  evidence_mismatch: "The service answered for a different file. The version was not added.",
  admission_bundle_rejected: "The service checked the file and refused it. The version was not added.",
  admission_bundle_too_large: "The file is too large. Nothing was added.",
  model_version_evidence_unavailable: "The evidence in this project does not match this version. The version was not added.",
  model_version_not_approved: "This release has not approved this version.",
  model_version_exists: "This project already has this version, added on other evidence.",
  activation_evidence_rejected: "The evidence no longer supports this version. It was not approved.",
  activation_exists: "This version is already approved here. Reload to see it.",
  independent_reviewer_required: "You proposed this model, or you are not an owner or administrator. Someone else who is must approve it.",
  change_already_decided: "Someone has already decided this. Reload to see it.",
  review_required: "This model still needs another person's approval.",
  permission_denied: "Your role does not allow this step. An owner or administrator can do it.",
  not_found: "This was not found, or you do not have access to it.",
  signed_out: "Your session has ended. Sign in again.",
};
export const setupProblem = ({ code, unknown }: { code: string; unknown: boolean }) =>
  unknown ? "No answer came back, so this step may have happened. Press the button again: repeating it adds nothing twice." : WORDS[code] ?? `The service refused this step. Code: ${code}`;
