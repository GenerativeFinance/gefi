import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { ExperimentResult } from "../../schemas/src/domain/evidence.js";
import { OutputReceipt } from "../../schemas/src/domain/manifests.js";
import { postgresRepository } from "../src/repository.js";

const database = process.env.TEST_UNDERWRITING_EVIDENCE_URL;
const platform = fileURLToPath(new URL("../../../", import.meta.url));
const hash = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const experiment = "GF-M91";
const unmeasured = [
  "holdout-deviance", "loss-ratio-calibration", "tail-error", "subgroup-performance",
  "out-of-time-rate-stability", "actuarial-review-findings",
];

describe("GF-M91 technical-pricing evidence", () => {
  it("binds the frozen inputs and preserves the research limits of the observed quote", () => {
    const protocol = JSON.parse(readFileSync(join(platform, "evaluation/gfm_protocols/GF-M91.json"), "utf8"));
    const study = join(platform, "services/quant-engine/tests/reference_studies", protocol.population.study);
    const inputs = readFileSync(study + "-inputs.json");
    const observed = JSON.parse(readFileSync(study + "-observed.json", "utf8"));
    const inputSha256 = hash(inputs);
    expect(protocol.population.inputSha256).toBe(inputSha256);
    expect(observed.inputSha256).toBe(inputSha256);
    expect(observed.cases.map((item: { id: string }) => item.id)).toEqual(protocol.population.caseIds);
    expect(observed.cases.find((item: { id: string }) => item.id === "reference-experience").observed).toMatchObject({
      modelVersion: "underwriting-pricing-1.0.0",
      rateStatus: "technical_indication_not_approved_or_filed_rate",
      statisticalEvaluation: "not_run_permitted_policy_and_claims_data_required",
      quote: { premiumMinor: "13101", status: "technical_indication_not_approved_rate" },
    });
    expect(protocol.descriptiveMetrics.filter((item: { availability?: string }) => item.availability)
      .map((item: { metricId: string }) => item.metricId).sort()).toEqual([...unmeasured].sort());
  });

  // The authorization fixture needs a separate loopback database and verified tier bundle.
  if (database) it("adopts the exact tier result and preserves the actual review state in its export", async () => {
    const url = new URL(database!);
    if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_underwriting_evidence_test") {
      throw new Error("Use an isolated loopback underwriting evidence database");
    }
    const path = process.env.TEST_UNDERWRITING_BUNDLE;
    if (!path) throw new Error("Set TEST_UNDERWRITING_BUNDLE to the financial tier's exact gfm-admissions/GF-M91.json");
    const bundleBytes = readFileSync(path);
    const options = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: platform });
    if (!options) throw new Error("Financial tier bundle verification is unavailable");
    const bundle = await options.verify(JSON.parse(bundleBytes.toString("utf8")));
    expect(bundle.producer).toMatchObject({
      version: "underwriting-pricing-1.0.0", modelVersionId: "underwriting-pricing-1_0_0",
      modelDefinitionId: "model-underwriting-pricing-engine",
    });
    expect(bundle.result).toMatchObject({ experimentId: experiment, wire: { status: "passed" }, states: { review: "unreviewed" } });

    const org = randomUUID();
    const user = randomUUID();
    const subject = `github|${Number.parseInt(user.slice(0, 8), 16) + 1}`;
    const project = "underwriting-research";
    const headers = { authorization: "Bearer gho_underwritingfixture", "X-Content-SHA256": hash(bundleBytes) };
    const security: ApiSecurity = {
      mode: "authenticated", identityEnvironment: "dev", audience: "underwriting-evidence-fixture",
      async verifyIdentity(request) {
        if (request.headers.get("authorization") !== headers.authorization) return { active: false };
        const now = Math.floor(Date.now() / 1000);
        return { active: true, credential_type: "user", claims: {
          iss: "https://github.com", sub: subject, aud: "underwriting-evidence-fixture", iat: now, exp: now + 60,
        } };
      },
    };

    const sql = postgres(database!);
    const writer = postgresRepository(database!);
    const reader = postgresRepository(database!);
    try {
      await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
      await sql`insert into organizations (id, name, slug) values (${org}, 'Synthetic underwriting fixture', ${org})`;
      await sql`insert into users (id, email, display_name, identity_subject)
        values (${user}, ${user + "@example.test"}, 'Fixture operator', ${subject})`;
      await sql`insert into memberships (organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
      await sql`insert into domain_projects (organization_id, id) values (${org}, ${project}), (${org}, 'other-project')`;
      const permissions = ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish", "models:read"];
      await sql`insert into domain_project_grants (organization_id, project_id, user_id, permissions)
        values (${org}, ${project}, ${user}, ${permissions}), (${org}, 'other-project', ${user}, ${permissions})`;

      const app = createApp(writer, org, security, undefined, undefined, undefined, undefined, undefined, options);
      const base = `/v1/projects/${project}`;
      const adopt = () => app.request(base + "/model-evidence/admission-bundles", {
        method: "POST", headers, body: new Uint8Array(bundleBytes),
      });
      const adoption = await adopt();
      expect(adoption.status).toBe(201);
      const adopted = await adoption.json();
      expect(adopted).toMatchObject({
        meaning: "experiment_result_in_project_not_activation", bundle: { sha256: hash(bundleBytes) },
        resultId: bundle.result.id, attemptId: bundle.attempt.id, version: { id: bundle.producer.modelVersionId },
      });
      const retried = await adopt();
      expect(retried.status).toBe(200);
      expect(await retried.json()).toEqual({ ...adopted, status: "already_adopted" });

      const reopened = createApp(reader, org, security);
      const get = (suffix: string) => reopened.request(base + suffix, { headers });
      const evidence = `/evidence/${adopted.resultId}`;
      const response = await get(evidence);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const result = ExperimentResult.parse(await response.json());
      expect(result).toEqual({ ...bundle.result, scope: { tenantId: org, projectId: project }, manifestId: adopted.manifestId });
      const metrics = new Map(result.metrics.map(metric => [metric.id, metric]));
      for (const [id, denominator] of [
        ["exposure-normalisation-residual-max", 75], ["premium-decomposition-residual-max", 38],
        ["technical-rate-recompute-mismatch-count", 180], ["forbidden-feature-policy-violation-count", 7],
        ["reexecution-mismatch-count", 27],
      ] as const) {
        expect(metrics.get(id)).toMatchObject({ value: 0, denominator });
      }
      for (const id of unmeasured) expect(metrics.get(id)).toMatchObject({ value: null, denominator: null, interval: null });
      const output = OutputReceipt.parse(await (await get(`/receipts/${adopted.receipt.id}`)).json());
      expect(output).toMatchObject({ artifact: { sha256: hash(bundle.report.content) }, modelVersionId: bundle.producer.modelVersionId,
        manifestId: adopted.manifestId, attemptId: adopted.attemptId });
      const exported = await get(evidence + "/publication");
      expect(exported.status).toBe(200);
      expect(await exported.json()).toMatchObject({
        experimentId: experiment, sourceRevision: result.wire.sourceRevision, status: "passed", computation: "passed",
        review: "unreviewed", manifestId: adopted.manifestId, attemptId: adopted.attemptId, resultId: adopted.resultId,
      });
      expect((await get(`/model-registry/${bundle.producer.modelVersionId}`)).status).toBe(404);
      expect((await reopened.request("/v1/projects/other-project" + evidence, { headers })).status).toBe(404);
      await sql`update domain_project_grants set permissions = array_remove(permissions, 'evidence:publish')
        where organization_id = ${org} and project_id = ${project}`;
      expect((await get(evidence)).status).toBe(200);
      expect((await get(evidence + "/publication")).status).toBe(404);
      await sql`delete from domain_project_grants where organization_id = ${org} and project_id = ${project}`;
      expect((await get(evidence)).status).toBe(404);
    } finally {
      await Promise.all([reader.close(), writer.close(), sql.end()]);
    }
  }, 45_000);
});
