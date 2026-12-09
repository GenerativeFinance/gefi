import { expect, it, vi } from "vitest";
import { admission, scope } from "./fixtures";
import { assessPromotionReadback } from "./releases";

const actor = { ...admission, permissions: [...admission.permissions, "releases:assess"] };
const now = "2026-12-08T12:05:00Z";
const promotion = {
  releaseId: "dry-run-release", scope, environmentDigest: "a".repeat(64), artifactDigest: "b".repeat(64),
  migrationManifestDigest: "c".repeat(64), recordedAt: "2026-12-08T12:00:00Z",
};
const readback = {
  releaseId: promotion.releaseId, scope, environmentDigest: promotion.environmentDigest,
  deployedArtifactDigest: promotion.artifactDigest, migrationManifestDigest: promotion.migrationManifestDigest,
  observedAt: "2026-12-08T12:02:00Z",
  smoke: { status: "passed", observedAt: "2026-12-08T12:01:00Z",
    actualServiceArtifactDigest: promotion.artifactDigest, persistence: "postgres" },
};

it("reconciles a recorded promotion with its release, image, migration and smoke readback", async () => {
  const read = vi.fn(async () => readback);
  const result = await assessPromotionReadback(promotion, actor, read, now);
  expect(read).toHaveBeenCalledExactlyOnceWith(promotion.releaseId, actor);
  expect(result).toEqual({ status: "passed", reason: null, promotion, observed: readback });
});

it("retains the recorded promotion and the failed smoke observed after it", async () => {
  const failed = { ...readback, smoke: { ...readback.smoke, status: "failed" } };
  expect(await assessPromotionReadback(promotion, actor, async () => failed, now)).toEqual({
    status: "failed", reason: "post_promotion_smoke_failed", promotion, observed: failed,
  });
});

it.each([
  ["absent", async (): Promise<undefined> => undefined],
  ["transport error", async () => { throw new Error("private transport diagnostic"); }],
] as const)("retains the promotion but makes no observation claim when readback is %s", async (_, read) => {
  expect(await assessPromotionReadback(promotion, actor, read, now)).toEqual({
    status: "blocked", reason: "post_promotion_readback_unavailable", promotion, observed: null,
  });
});

it.each([
  { releaseId: "another-release" }, { deployedArtifactDigest: "d".repeat(64) },
  { migrationManifestDigest: "d".repeat(64) }, { environmentDigest: "d".repeat(64) },
])("rejects a substituted release identity field (%o)", async (patch) => {
  const observed = { ...readback, ...patch };
  expect(await assessPromotionReadback(promotion, actor, async () => observed, now)).toEqual({
    status: "failed", reason: "deployed_release_identity_mismatch", promotion, observed,
  });
});

it.each([
  [{ observedAt: promotion.recordedAt }, "readback_outside_post_promotion_window"],
  [{ observedAt: "2026-12-08T12:06:00Z" }, "readback_outside_post_promotion_window"],
  [{ smoke: { ...readback.smoke, observedAt: promotion.recordedAt } }, "smoke_outside_post_promotion_window"],
  [{ smoke: { ...readback.smoke, observedAt: now } }, "smoke_outside_post_promotion_window"],
  [{ smoke: { ...readback.smoke, persistence: "memory" } }, "post_promotion_smoke_identity_mismatch"],
  [{ smoke: { ...readback.smoke, actualServiceArtifactDigest: "d".repeat(64) } }, "post_promotion_smoke_identity_mismatch"],
] as const)("refuses stale or mismatched observation (%o)", async (patch, reason) => {
  expect(await assessPromotionReadback(promotion, actor, async () => ({ ...readback, ...patch }), now))
    .toMatchObject({ status: "failed", reason, promotion });
});

it.each([null, { ...readback.smoke, status: "blocked", actualServiceArtifactDigest: null, persistence: null }])(
  "retains the deployment readback when smoke is unavailable (%o)", async (smoke) => {
    const observed = { ...readback, smoke };
    expect(await assessPromotionReadback(promotion, actor, async () => observed, now)).toEqual({
      status: "blocked", reason: "post_promotion_smoke_unavailable", promotion, observed,
    });
  },
);

it("refuses unauthorized lookup and withholds any foreign observation", async () => {
  const read = vi.fn(async () => ({ ...readback, scope: { ...scope, tenantId: "another-tenant" } }));
  await expect(assessPromotionReadback(promotion, { ...actor, tenantId: "another-tenant" }, read, now)).rejects.toThrow("not_found");
  expect(read).not.toHaveBeenCalled();
  expect(await assessPromotionReadback(promotion, actor, read, now)).toEqual({
    status: "failed", reason: "promotion_scope_mismatch", promotion, observed: null,
  });
});

it("refuses a caller success flag in place of the deployment readback", async () => {
  expect(await assessPromotionReadback(promotion, actor, async () => ({ status: "passed" }), now)).toEqual({
    status: "failed", reason: "invalid_post_promotion_readback", promotion, observed: null,
  });
});


it("rejects a future promotion record before reading the deployment", async () => {
  const future = { ...promotion, recordedAt: "2026-12-08T12:06:00Z" };
  const read = vi.fn(async () => readback);
  expect(await assessPromotionReadback(future, actor, read, now)).toEqual({
    status: "failed", reason: "promotion_timestamp_in_future", promotion: future, observed: null,
  });
  expect(read).not.toHaveBeenCalled();
});
