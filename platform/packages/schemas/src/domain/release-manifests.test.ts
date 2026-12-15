import { describe, expect, it } from "vitest";
import { assessComponentReadback, buildReleaseManifest, linkStagedRelease, migrationManifestDigest, verifyReleaseManifest,
  type ReleaseManifestInput } from "./release-manifests";

// Synthetic revisions, registry and digests only; no image was built or pushed.
const rev = "1".repeat(40);
const img = (name: string, c: string) => `registry.example.invalid/gefi/${name}@sha256:${c.repeat(64)}`;
const migrations = [
  { idx: 0, tag: "0000_first", sha256: "a".repeat(64), folderMillis: 1000 },
  { idx: 1, tag: "0001_second", sha256: "b".repeat(64), folderMillis: 2000 },
  // A skipped journal number, as main's 0031 after 0029, is valid.
  { idx: 3, tag: "0003_third", sha256: "c".repeat(64), folderMillis: 3000 },
];
const input = (environment: "staging" | "production" = "staging"): ReleaseManifestInput => ({
  sourceRevision: rev,
  components: [
    { component: "verifier", image: img("verifier", "3"), revisionLabel: rev },
    { component: "api", image: img("api", "1"), revisionLabel: rev },
    { component: "quant", image: img("quant", "2"), revisionLabel: rev },
  ],
  configuration: { environment, sha256: (environment === "staging" ? "d" : "e").repeat(64), secretNames: ["DATABASE_URL", "OIDC_CLIENT_SECRET"] },
  migrations,
});

describe("image release manifest", () => {
  it("has one digest regardless of component input order, and verifies against it", async () => {
    const a = await buildReleaseManifest(input());
    const b = await buildReleaseManifest({ ...input(), components: [...input().components].reverse() });
    expect(a.manifestDigest).toBe(b.manifestDigest);
    expect(a.components.map(c => c.component)).toEqual(["api", "quant", "verifier"]);
    expect(a.migrationManifestDigest).toBe(await migrationManifestDigest(migrations));
    expect(await verifyReleaseManifest(a, a.manifestDigest)).toEqual({ ok: true, reasons: [] });
  });

  it("gives a different digest, refused against the approved one, for any packaging change", async () => {
    const approved = await buildReleaseManifest(input());
    const changes: Record<string, ReleaseManifestInput> = {
      image: { ...input(), components: input().components.map(c => c.component === "quant" ? { ...c, image: img("quant", "9") } : c) },
      configuration: { ...input(), configuration: { ...input().configuration, sha256: "f".repeat(64) } },
      secretName: { ...input(), configuration: { ...input().configuration, secretNames: ["DATABASE_URL"] } },
      migrationBytes: { ...input(), migrations: migrations.map((m, i) => i === 1 ? { ...m, sha256: "9".repeat(64) } : m) },
      migrationAdded: { ...input(), migrations: [...migrations, { idx: 4, tag: "0004_fourth", sha256: "4".repeat(64), folderMillis: 4000 }] },
      migrationRemoved: { ...input(), migrations: migrations.slice(0, 2) },
      componentAdded: { ...input(), components: [...input().components, { component: "web", image: img("web", "5"), revisionLabel: rev }] },
    };
    for (const [name, changed] of Object.entries(changes)) {
      const rebuilt = await buildReleaseManifest(changed);
      expect(rebuilt.manifestDigest, name).not.toBe(approved.manifestDigest);
      expect(await verifyReleaseManifest(rebuilt, approved.manifestDigest), name).toEqual({ ok: false, reasons: ["manifest_not_approved"] });
    }
  });

  it("refuses an edited stored manifest even when it claims the approved digest", async () => {
    const approved = await buildReleaseManifest(input());
    const edited = structuredClone(approved) as Record<string, any>;
    edited.components[0].image = img("api", "8");
    expect((await verifyReleaseManifest(edited, approved.manifestDigest)).reasons).toEqual(["manifest_digest_mismatch"]);
    const reordered = structuredClone(approved) as Record<string, any>;
    reordered.migrations = [reordered.migrations[1], reordered.migrations[0], reordered.migrations[2]];
    expect((await verifyReleaseManifest(reordered, approved.manifestDigest)).reasons).toEqual(
      ["migration_order_invalid:0000_first", "migration_manifest_digest_mismatch", "manifest_digest_mismatch"]);
    expect(await verifyReleaseManifest({ ...approved, extra: 1 }, approved.manifestDigest)).toEqual({ ok: false, reasons: ["manifest_malformed"] });
  });

  it("refuses tag-only images, other revisions, duplicates and misordered migrations when building", async () => {
    await expect(buildReleaseManifest({ ...input(), components: [{ component: "api", image: "gefi/api:latest", revisionLabel: rev }] }))
      .rejects.toThrow("image_not_pinned_by_digest");
    await expect(buildReleaseManifest({ ...input(), components: [{ component: "api", image: img("api", "1"), revisionLabel: "2".repeat(40) }] }))
      .rejects.toThrow("release_manifest_invalid:revision_label_mismatch:api");
    await expect(buildReleaseManifest({ ...input(), components: [...input().components, input().components[0]] }))
      .rejects.toThrow("component_duplicated:verifier");
    await expect(buildReleaseManifest({ ...input(), migrations: [migrations[0], { ...migrations[1], folderMillis: 500 }] }))
      .rejects.toThrow("migration_order_invalid:0001_second");
    await expect(buildReleaseManifest({ ...input(), configuration: { ...input().configuration, secretNames: ["B_NAME", "A_NAME"] } }))
      .rejects.toThrow("secret_names_not_sorted_unique");
  });
});

describe("staging-to-release linkage", () => {
  it("links a release whose images and migrations were staged, comparing per component", async () => {
    const staged = await buildReleaseManifest(input("staging"));
    const release = await buildReleaseManifest(input("production"));
    const link = linkStagedRelease(staged, release);
    expect(link).toMatchObject({ linked: true, reasons: [] });
    expect(link.components.map(c => c.result)).toEqual(["linked", "linked", "linked"]);
  });
  it("refuses, keeping every component's result, when an image differs, a component was never staged or migrations differ", async () => {
    const staged = await buildReleaseManifest(input("staging"));
    const release = await buildReleaseManifest({ ...input("production"),
      components: [...input().components.map(c => c.component === "quant" ? { ...c, image: img("quant", "7") } : c),
        { component: "web", image: img("web", "5"), revisionLabel: rev }],
      migrations: migrations.slice(0, 2) });
    const link = linkStagedRelease(staged, release);
    expect(link.linked).toBe(false);
    expect(link.reasons).toEqual(["migrations_differ", "image_differs:quant", "not_staged:web"]);
    expect(link.components.map(c => [c.component, c.result])).toEqual([["api", "linked"], ["quant", "image_differs"], ["verifier", "linked"], ["web", "not_staged"]]);
    expect(linkStagedRelease(release, release).reasons).toEqual(["staged_manifest_not_staging"]);
  });
});

describe("per-component readback", () => {
  const ready = (extra: Record<string, unknown> = {}) => ({ status: 200, body: { ok: true, ...extra } });
  const apiReady = ready({ mode: "staging", storage: "postgres", proofVerification: "fzkml_groth16" });
  const at = "2026-12-14T12:00:00Z";
  const observed = (component: string, image: string | null, readiness: unknown = ready(), revisionLabel: string | null = rev) =>
    ({ component, observedAt: at, image, revisionLabel, readiness });

  it("passes when every component runs its manifest image and revision and is ready", async () => {
    const manifest = await buildReleaseManifest(input());
    const result = assessComponentReadback(manifest, [observed("api", img("api", "1"), apiReady), observed("quant", img("quant", "2")),
      observed("verifier", img("verifier", "3"))], "staging");
    expect(result.status).toBe("passed");
    expect(result.components.map(c => c.status)).toEqual(["passed", "passed", "passed"]);
  });

  it("keeps every component's result when one fails, one is unreadable and one is unobserved", async () => {
    const manifest = await buildReleaseManifest(input());
    const result = assessComponentReadback(manifest, [
      observed("api", img("api", "1"), { status: 200, body: { ok: true, mode: "demo", storage: "memory", proofVerification: "simulation" } }),
      { ...observed("quant", null, null), unavailableReason: "connection_refused" },
    ], "staging");
    expect(result.status).toBe("failed");
    expect(result.components).toEqual([
      { component: "api", status: "failed", reasons: ["mode_mismatch", "durable_storage_unavailable", "simulation_fallback"], observedAt: at },
      { component: "quant", status: "blocked", reasons: ["component_unreadable:connection_refused"], observedAt: at },
      { component: "verifier", status: "blocked", reasons: ["component_unobserved"], observedAt: null },
    ]);
  });

  it("fails an older healthy image, another revision label, a not-ready service and an unexpected component", async () => {
    const manifest = await buildReleaseManifest(input());
    const result = assessComponentReadback(manifest, [
      observed("api", img("api", "0"), apiReady),
      observed("quant", img("quant", "2"), ready(), "2".repeat(40)),
      observed("verifier", img("verifier", "3"), { status: 503, body: { ok: false } }),
      observed("web", img("web", "5")),
      { component: "api" },
    ], "staging");
    expect(result.components.map(c => [c.component, c.status, c.reasons])).toEqual([
      ["api", "failed", ["image_digest_mismatch"]],
      ["quant", "failed", ["revision_label_mismatch"]],
      ["verifier", "failed", ["not_ready"]],
      ["web", "failed", ["component_not_in_manifest"]],
      ["unknown", "failed", ["observation_malformed:1"]],
    ]);
    const blocked = assessComponentReadback(manifest, [observed("api", img("api", "1"), apiReady), observed("quant", img("quant", "2"))], "staging");
    expect(blocked.status).toBe("blocked");
  });
});
