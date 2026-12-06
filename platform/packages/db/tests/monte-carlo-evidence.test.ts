import { spawn } from "node:child_process";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import { ExperimentResult } from "../../schemas/src/domain/evidence.js";
import { OutputReceipt } from "../../schemas/src/domain/manifests.js";

const database = process.env.TEST_MONTE_CARLO_EVIDENCE_URL;
const platform = fileURLToPath(new URL("../../../", import.meta.url));
const hash = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const experiment = "GF-M88";
const hostedBundleSha256 = "3ff49c7a744ff2c1d801e6bdf5845f0a318d36c281c45371753be29adeab6218";
const hostedReportSha256 = "4650cc92113440bca510174e8cc2197a9c0ce648e661098987d35b3284ac532e";

async function startServer(mode: "writer" | "reader", org: string, subject: string) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/fixtures/monte-carlo-evidence-server.ts", mode], {
    cwd: join(platform, "apps/api"), stdio: ["ignore", "ignore", "inherit", "ipc"],
    env: { ...process.env, NODE_ENV: "test", TEST_MONTE_CARLO_ORG: org, TEST_MONTE_CARLO_SUBJECT: subject },
  });
  const exited = once(child, "exit");
  const stop = async () => {
    child.kill("SIGTERM");
    try {
      const [code, signal] = await Promise.race([exited, once(AbortSignal.timeout(5_000), "abort").then(() => {
        throw new Error(`GF-M88 ${mode} process did not stop`);
      })]);
      expect([code, signal]).toEqual([0, null]);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
  };
  try {
    const [{ port }] = await Promise.race([
      once(child, "message", { signal: AbortSignal.timeout(10_000) }),
      exited.then(([code, signal]) => { throw new Error(`GF-M88 ${mode} exited during startup: ${code}/${signal}`); }),
    ]);
    if (!Number.isInteger(port) || port <= 0) throw new Error("Invalid GF-M88 fixture port");
    return {
      pid: child.pid,
      request: (path: string, request: RequestInit) => fetch(`http://127.0.0.1:${port}${path}`, {
        ...request, signal: AbortSignal.timeout(10_000),
      }),
      stop,
    };
  } catch (error) {
    child.kill("SIGKILL");
    throw error;
  }
}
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
  if (database) it("downloads the exact hosted report after the writer API process exits", async () => {
    const url = new URL(database!);
    if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_monte_carlo_evidence_test") {
      throw new Error("Use an isolated loopback monte_carlo evidence database");
    }
    const path = process.env.TEST_MONTE_CARLO_BUNDLE;
    if (!path) throw new Error("Set TEST_MONTE_CARLO_BUNDLE to the financial tier's exact gfm-admissions/GF-M88.json");
    const bundleBytes = readFileSync(path);
    expect(hash(bundleBytes)).toBe(hostedBundleSha256);
    const options = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: platform });
    if (!options) throw new Error("Financial tier bundle verification is unavailable");
    const bundle = await options.verify(JSON.parse(bundleBytes.toString("utf8")));
    const expectedReport = Buffer.from(bundle.report.content, "utf8");
    expect(hash(expectedReport)).toBe(hostedReportSha256);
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
    const sql = postgres(database!);
    let server: Awaited<ReturnType<typeof startServer>> | undefined;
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

      server = await startServer("writer", org, subject);
      const writer = server;
      const base = `/v1/projects/${project}`;
      const adopt = () => writer.request(base + "/model-evidence/admission-bundles", {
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

      server = undefined;
      await writer.stop();
      const reopened = await startServer("reader", org, subject);
      server = reopened;
      expect(reopened.pid).not.toBe(writer.pid);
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
        expect(download.headers.get("Content-Type")).toBe(output.artifact.mediaType);
        const bytes = Buffer.from(await download.arrayBuffer());
        expect(bytes.byteLength).toBe(output.artifact.bytes);
        expect(bytes.equals(expectedReport)).toBe(true);
        expect(hash(bytes)).toBe(hostedReportSha256);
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
      expect((await reopened.request("/v1/projects/other-project" + receiptPath + "/artifact", { headers })).status).toBe(404);
      await sql`update domain_project_grants set permissions = array_remove(permissions, 'evidence:publish')
        where organization_id = ${org} and project_id = ${project}`;
      expect((await get(evidence)).status).toBe(200);
      expect((await get(evidence + "/publication")).status).toBe(404);
      await sql`delete from domain_project_grants where organization_id = ${org} and project_id = ${project}`;
      expect((await get(evidence)).status).toBe(404);
      expect((await get(receiptPath + "/artifact")).status).toBe(404);
    } finally {
      await Promise.all([server?.stop(), sql.end()]);
    }
  }, 45_000);
});
