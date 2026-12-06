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

const database = process.env.TEST_MONTE_CARLO_EVIDENCE_URL;
const platform = fileURLToPath(new URL("../../../", import.meta.url));
const hash = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const experiment = "GF-M88";
describe("GF-M88 synthetic Monte Carlo evidence", () => {
  it("keeps the simulation execution declaration distinct from the synthetic reference study", () => {
    const protocol = JSON.parse(readFileSync(join(platform, "evaluation/gfm_protocols/GF-M88.json"), "utf8"));
    const declaration = JSON.parse(readFileSync(join(platform, "services/quant-engine/declarations/monte-carlo-run-1.0.0.json"), "utf8"));
    expect(protocol.population).toMatchObject({ study: "monte-carlo-2026-12-04" });
    expect(declaration).toMatchObject({ experimentId: experiment,
      producer: { numericalVersion: "monte-carlo-1.0.0", modelVersionId: "monte-carlo-run-1_0_0" },
    });
  });

  // The authorization fixture needs a separate loopback database and verified tier bundle.
  if (database) it("adopts the exact tier result and reopens its authorized result and receipt", async () => {
    const url = new URL(database!);
    if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_monte_carlo_evidence_test") {
      throw new Error("Use an isolated loopback monte_carlo evidence database");
    }
    const path = process.env.TEST_MONTE_CARLO_BUNDLE;
    if (!path) throw new Error("Set TEST_MONTE_CARLO_BUNDLE to the financial tier's exact gfm-admissions/GF-M88.json");
    const bundleBytes = readFileSync(path);
    const options = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: platform });
    if (!options) throw new Error("Financial tier bundle verification is unavailable");
    const bundle = await options.verify(JSON.parse(bundleBytes.toString("utf8")));
    expect(bundle.producer).toMatchObject({
      version: "monte-carlo-1.0.0", modelVersionId: "monte-carlo-1_0_0",
      modelDefinitionId: "model-monte-carlo-simulation-service",
    });
    expect(bundle.result).toMatchObject({ experimentId: experiment, wire: { status: "passed" }, states: { review: "unreviewed" } });

    const org = randomUUID();
    const user = randomUUID();
    const subject = `github|${Number.parseInt(user.slice(0, 8), 16) + 1}`;
    const project = "monte_carlo-research";
    const headers = { authorization: "Bearer gho_montecarlofixture", "X-Content-SHA256": hash(bundleBytes) };
    const security: ApiSecurity = {
      mode: "authenticated", audience: "monte_carlo-evidence-fixture",
      async verifyIdentity(request) {
        if (request.headers.get("authorization") !== headers.authorization) return { active: false };
        const now = Math.floor(Date.now() / 1000);
        return { active: true, credential_type: "user", claims: {
          iss: "https://github.com", sub: subject, aud: "monte_carlo-evidence-fixture", iat: now, exp: now + 60,
        } };
      },
    };

    const sql = postgres(database!);
    const writer = postgresRepository(database!);
    const reader = postgresRepository(database!);
    try {
      await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
      await sql`insert into organizations (id, name, slug) values (${org}, 'Synthetic monte_carlo fixture', ${org})`;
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
      expect(metrics.get("reexecution-mismatch-count")).toMatchObject({ value: 0, denominator: 58 });
      expect(metrics.get("market-calibration-error")).toMatchObject({ value: null, denominator: null, interval: null });
      const receiptPath = `/receipts/${adopted.receipt.id}`;
      const output = OutputReceipt.parse(await (await get(receiptPath)).json());
      expect(output).toMatchObject({ artifact: { sha256: hash(bundle.report.content) }, modelVersionId: bundle.producer.modelVersionId,
        manifestId: adopted.manifestId, attemptId: adopted.attemptId });
      const attempt = await get(`/attempts/${adopted.attemptId}`);
      expect(attempt.status).toBe(200);
      expect(await attempt.json()).toMatchObject({
        attempt: { id: adopted.attemptId },
        receipts: [{ id: adopted.receipt.id }],
        evidence: { id: adopted.resultId, status: "passed" },
      });
      const download = await get(receiptPath + "/artifact");
      if (download.ok) {
        expect(download.headers.get("X-Content-SHA256")).toBe(output.artifact.sha256);
        expect(hash(new Uint8Array(await download.arrayBuffer()))).toBe(output.artifact.sha256);
      } else {
        expect.soft(download.status, await download.text()).toBe(200);
      }
      const exported = await get(evidence + "/publication");
      expect(exported.status).toBe(200);
      expect(await exported.json()).toMatchObject({
        experimentId: experiment, sourceRevision: result.wire.sourceRevision, status: "passed", computation: "passed",
        review: "unreviewed", manifestId: adopted.manifestId, attemptId: adopted.attemptId, resultId: adopted.resultId,
      });
      for (const version of [bundle.producer.modelVersionId, "monte-carlo-run-1_0_0"]) {
        expect((await get(`/model-registry/${version}`)).status).toBe(404);
      }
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
