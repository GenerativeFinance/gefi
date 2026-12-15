import { z } from "zod";
import { Digest, Revision, Timestamp, digest, immutable } from "./common";

// Exact-artifact release manifest for the canonical container runtime (#93 AC1/AC3, S05 T4/T5). It names, for one source
// revision, every service image by registry digest, the non-secret configuration by digest with its secret names only,
// and the ordered migrations by file digest. Its own digest is the approval handle: any change to an image, a
// configuration byte, a migration file or the migration order produces a different digest and is refused. Nothing here
// builds, signs, publishes or deploys; #93 keeps signing and the release broker, #1284 the first staging deployment.

export const RELEASE_MANIFEST_SCHEMA = "gefi.image-release-manifest/v1" as const;
/** Services the canonical runtime deploys as images. The web app is served by Pages under the #1256 default. */
export const RELEASE_COMPONENTS = ["api", "quant", "verifier", "web"] as const;
export type ReleaseComponent = (typeof RELEASE_COMPONENTS)[number];

const ImageReference = z.string().regex(/^[a-z0-9][a-z0-9._/:-]*@sha256:[a-f0-9]{64}$/, "image_not_pinned_by_digest");
const SecretName = z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/);
export const MigrationEntry = z.object({
  idx: z.number().int().nonnegative(), tag: z.string().regex(/^[0-9]{4}_[a-z0-9_]+$/),
  /** SHA-256 of the migration file bytes. */
  sha256: Digest, folderMillis: z.number().int().positive(),
}).strict();
export type MigrationEntry = z.infer<typeof MigrationEntry>;

export const ReleaseManifestInput = z.object({
  sourceRevision: Revision,
  components: z.array(z.object({ component: z.enum(RELEASE_COMPONENTS), image: ImageReference, revisionLabel: Revision }).strict()).min(1),
  configuration: z.object({ environment: z.enum(["staging", "production"]), sha256: Digest, secretNames: z.array(SecretName) }).strict(),
  migrations: z.array(MigrationEntry).min(1),
}).strict();
export type ReleaseManifestInput = z.infer<typeof ReleaseManifestInput>;

export const ReleaseManifest = ReleaseManifestInput.extend({
  schema: z.literal(RELEASE_MANIFEST_SCHEMA),
  migrationManifestDigest: Digest,
  manifestDigest: Digest,
}).strict();
export type ReleaseManifest = z.infer<typeof ReleaseManifest>;

/** Digest of the ordered migration list alone; the value `ReleasePolicy.migrationManifestDigest` approves. */
export async function migrationManifestDigest(entries: readonly MigrationEntry[]) {
  return digest("release-migrations", entries.map(e => ({ idx: e.idx, tag: e.tag, sha256: e.sha256, folderMillis: e.folderMillis })));
}

function problems(input: ReleaseManifestInput) {
  const found: string[] = [];
  const names = input.components.map(c => c.component);
  for (const name of names.filter((n, i) => names.indexOf(n) !== i)) found.push(`component_duplicated:${name}`);
  for (const c of input.components) if (c.revisionLabel !== input.sourceRevision) found.push(`revision_label_mismatch:${c.component}`);
  // Journal numbers may skip, but index and time strictly increase in applied order.
  input.migrations.forEach((m, i) => {
    const prior = input.migrations[i - 1];
    if (prior && (m.idx <= prior.idx || m.folderMillis <= prior.folderMillis)) found.push(`migration_order_invalid:${m.tag}`);
  });
  const tags = input.migrations.map(m => m.tag);
  for (const tag of tags.filter((t, i) => tags.indexOf(t) !== i)) found.push(`migration_duplicated:${tag}`);
  const secrets = input.configuration.secretNames;
  if (secrets.some((s, i) => i > 0 && secrets[i - 1] >= s)) found.push("secret_names_not_sorted_unique");
  return found;
}

/** Build the manifest. Components are stored in a fixed order so the digest does not depend on input order. */
export async function buildReleaseManifest(raw: unknown): Promise<Readonly<ReleaseManifest>> {
  const input = ReleaseManifestInput.parse(raw);
  const found = problems(input);
  if (found.length) throw new Error(`release_manifest_invalid:${found.join(",")}`);
  const components = [...input.components].sort((a, b) => RELEASE_COMPONENTS.indexOf(a.component) - RELEASE_COMPONENTS.indexOf(b.component));
  const body = { ...input, components, schema: RELEASE_MANIFEST_SCHEMA, migrationManifestDigest: await migrationManifestDigest(input.migrations) };
  return immutable({ ...body, manifestDigest: await digest("image-release-manifest", body) });
}

/**
 * Verify a stored manifest against the digest that was approved. Returns every reason; an empty list means the
 * manifest is exactly the approved one. A rebuilt manifest whose inputs changed in any way gets a different digest.
 */
export async function verifyReleaseManifest(raw: unknown, approvedDigest: string): Promise<{ ok: boolean; reasons: string[] }> {
  const parsed = ReleaseManifest.safeParse(raw);
  if (!parsed.success) return { ok: false, reasons: ["manifest_malformed"] };
  const { manifestDigest, ...body } = parsed.data;
  const reasons = problems(parsed.data);
  if (await migrationManifestDigest(body.migrations) !== body.migrationManifestDigest) reasons.push("migration_manifest_digest_mismatch");
  if (await digest("image-release-manifest", body) !== manifestDigest) reasons.push("manifest_digest_mismatch");
  if (manifestDigest !== approvedDigest) reasons.push("manifest_not_approved");
  return { ok: reasons.length === 0, reasons };
}

/**
 * Staging-to-release linkage: a release manifest is linked to a staged one only when they share the source revision,
 * the ordered migrations and, component by component, the image digest. Configuration is per environment and is
 * approved separately, so it is not compared. Each component's result is kept.
 */
export function linkStagedRelease(staged: ReleaseManifest, release: ReleaseManifest) {
  const results = release.components.map(c => {
    const s = staged.components.find(x => x.component === c.component);
    return { component: c.component, image: c.image, staged: s?.image ?? null,
      result: !s ? "not_staged" as const : s.image === c.image ? "linked" as const : "image_differs" as const };
  });
  const reasons = [
    ...(staged.configuration.environment === "staging" ? [] : ["staged_manifest_not_staging"]),
    ...(staged.sourceRevision === release.sourceRevision ? [] : ["source_revision_differs"]),
    ...(staged.migrationManifestDigest === release.migrationManifestDigest ? [] : ["migrations_differ"]),
    ...results.filter(r => r.result !== "linked").map(r => `${r.result}:${r.component}`),
  ];
  return immutable({ stagedManifestDigest: staged.manifestDigest, releaseManifestDigest: release.manifestDigest,
    linked: reasons.length === 0, reasons, components: results });
}

/** What an operator read back from one running component (no secrets; the readiness body is the service's own). */
export const ComponentObservation = z.object({
  component: z.enum(RELEASE_COMPONENTS),
  observedAt: Timestamp,
  /** `null` when the component could not be read; the reason says why. */
  image: z.string().nullable(), revisionLabel: z.string().nullable(),
  readiness: z.object({ status: z.number().int(), body: z.record(z.string(), z.unknown()) }).nullable(),
  unavailableReason: z.string().min(1).optional(),
}).strict();
export type ComponentObservation = z.infer<typeof ComponentObservation>;

type ComponentResult = { component: string; status: "passed" | "failed" | "blocked"; reasons: string[]; observedAt: string | null };

/**
 * Per-component version and readiness readback against the manifest. Every manifest component gets a result, and an
 * observation of a component the manifest does not name fails. One failing component never hides the others.
 * `expectedMode` is the environment's runtime mode (the #1271 staging mode once it exists); the API must also report
 * PostgreSQL storage and a non-simulated verifier, as the production smoke already requires.
 */
export function assessComponentReadback(manifest: ReleaseManifest, observations: readonly unknown[], expectedMode: string) {
  const parsed = observations.map(o => ComponentObservation.safeParse(o));
  const results: ComponentResult[] = [];
  const malformed = parsed.filter(p => !p.success).length;
  const valid = parsed.flatMap(p => p.success ? [p.data] : []);
  for (const c of manifest.components) {
    const seen = valid.filter(o => o.component === c.component);
    if (seen.length > 1) { results.push({ component: c.component, status: "failed", reasons: ["observed_more_than_once"], observedAt: null }); continue; }
    const o = seen[0];
    if (!o) { results.push({ component: c.component, status: "blocked", reasons: ["component_unobserved"], observedAt: null }); continue; }
    if (o.image === null) {
      results.push({ component: c.component, status: "blocked", reasons: [`component_unreadable:${o.unavailableReason ?? "unspecified"}`], observedAt: o.observedAt });
      continue;
    }
    const reasons: string[] = [];
    if (o.image !== c.image) reasons.push("image_digest_mismatch");
    if (o.revisionLabel !== manifest.sourceRevision) reasons.push("revision_label_mismatch");
    const body = o.readiness?.body;
    if (!o.readiness) reasons.push("readiness_unavailable");
    else if (o.readiness.status !== 200 || body?.ok !== true) reasons.push("not_ready");
    if (c.component === "api" && body) {
      if (body.mode !== expectedMode) reasons.push("mode_mismatch");
      if (body.storage !== "postgres") reasons.push("durable_storage_unavailable");
      const verification = body.proofVerification;
      if (typeof verification !== "string" || ["simulation", "stub", ""].includes(verification.trim())) reasons.push("simulation_fallback");
    }
    results.push({ component: c.component, status: reasons.length ? "failed" : "passed", reasons, observedAt: o.observedAt });
  }
  for (const o of valid.filter(o => !manifest.components.some(c => c.component === o.component))) {
    results.push({ component: o.component, status: "failed", reasons: ["component_not_in_manifest"], observedAt: o.observedAt });
  }
  if (malformed) results.push({ component: "unknown", status: "failed", reasons: [`observation_malformed:${malformed}`], observedAt: null });
  const status = results.some(r => r.status === "failed") ? "failed" as const : results.some(r => r.status === "blocked") ? "blocked" as const : "passed" as const;
  return immutable({ manifestDigest: manifest.manifestDigest, sourceRevision: manifest.sourceRevision, expectedMode, status, components: results,
    deployment: "not_run" as const, limitation: "Readback compares observations; it does not deploy, roll back or approve financial use." });
}
