// #91: evidence retrieval, exact replay and approximate rerun, run against the real D1 migrations in SQLite so the
// attempt table's checks and immutability triggers are enforced, not mocked.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { DeterministicProvider, type InferenceProvider, type InferenceRequest } from "./providers.js";
import {
  deterministicReplayRunner,
  listReplayAttempts,
  liveReplayRunner,
  replayRun,
  retrieveRun,
  runModel,
  type ReplayRunner,
} from "./run.js";

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "../../../workers/api/migrations");

/** Minimal D1 surface over node:sqlite with foreign keys on, as D1 enforces them. */
function sqliteD1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of readdirSync(MIGRATIONS).filter((f: string) => f.endsWith(".sql")).sort()) db.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
  const now = 1_764_892_800;
  db.exec(`INSERT INTO tenants (id, slug, display_name, jurisdiction, entity_type, created_at, updated_at) VALUES
    ('t1','t1','Tenant 1','us','professional',${now},${now}), ('t2','t2','Tenant 2','us','professional',${now},${now});
    INSERT INTO models (id, slug, developer_tenant_id, jurisdiction, name, category, risk_class, created_at, updated_at)
    VALUES ('m1','m1','t1','us','Model 1','other','low',${now},${now});
    INSERT INTO model_versions (id, model_id, version, artifact_r2_key, artifact_sha256, artifact_size, created_at)
    VALUES ('v1','m1','1.0.0','k','${"0".repeat(64)}',1,${now});`);
  const d1 = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const statement = {
        bind(...values: unknown[]) { args = values.map((v) => (v === undefined ? null : v)); return statement; },
        async first<T>() { return (db.prepare(sql).get(...(args as never[])) ?? null) as T | null; },
        async all<T>() { return { results: db.prepare(sql).all(...(args as never[])) as T[], success: true }; },
        async run() { const r = db.prepare(sql).run(...(args as never[])); return { meta: { changes: Number(r.changes) }, success: true }; },
      };
      return statement;
    },
  } as unknown as D1Database;
  return { d1, db };
}

const request: InferenceRequest = { prompt: "Summarise the runway risk", region: "us", maxTokens: 64, temperature: 0.7 };
const input = { modelId: "m1", versionId: "v1", tenantId: "t1", userId: null, jurisdiction: "us" as const, request };

/** A stand-in live provider: same identity every call, different text every call, as a sampled LLM would be. */
function sampledProvider(): InferenceProvider {
  let call = 0;
  return {
    id: "openai", modelString: "gpt-test", region: "us",
    async generate() {
      call += 1;
      return { text: `sampled answer ${call}`, tokensIn: 5, tokensOut: 3, latencyMs: 1, provider: "openai", modelString: "gpt-test" };
    },
  };
}

describe("#91 replay modes on the model gateway", () => {
  it("retrieves saved evidence without executing anything", async () => {
    const { d1, db } = sqliteD1();
    const live = sampledProvider();
    const run = await runModel({ db: d1 }, [live], input);
    const retrieved = await retrieveRun({ db: d1 }, run.runId);
    expect(retrieved).toMatchObject({ mode: "retrieve_evidence", executed: false, output: "sampled answer 1", inputShaMatches: true, outputShaMatches: true });
    expect(retrieved.run).toMatchObject({ provider: "openai", modelString: "gpt-test", tenantId: "t1" });
    expect(db.prepare("SELECT count(*) AS n FROM model_run_attempts").get()).toEqual({ n: 0 });
  });

  it("blocks exact replay of a live-provider run instead of echoing through the deterministic provider", async () => {
    const { d1 } = sqliteD1();
    const run = await runModel({ db: d1 }, [sampledProvider()], input);
    const runners: ReplayRunner[] = [deterministicReplayRunner(), liveReplayRunner(sampledProvider())];
    const receipt = await replayRun({ db: d1 }, run.runId, { mode: "exact_replay", runners, requestedBy: "u1", now: 10 });
    expect(receipt).toMatchObject({ status: "blocked", reason: "original_provider_not_deterministic", output: null, outputSha: null, outputShaMatches: null,
      originalProvider: "openai", runnerProvider: null });
    // With no runner for the original provider at all, it is still blocked; the deterministic runner is never substituted.
    const none = await replayRun({ db: d1 }, run.runId, { mode: "exact_replay", runners: [deterministicReplayRunner()], requestedBy: "u1", now: 11 });
    expect(none).toMatchObject({ status: "blocked", reason: "exact_runner_unavailable", runnerProvider: null });
  });

  it("passes exact replay only for a deterministic run with an identical output digest", async () => {
    const { d1 } = sqliteD1();
    const run = await runModel({ db: d1 }, [new DeterministicProvider()], input);
    const receipt = await replayRun({ db: d1 }, run.runId, { mode: "exact_replay", runners: [deterministicReplayRunner()], requestedBy: "u1", now: 20 });
    expect(receipt).toMatchObject({ status: "passed", reason: "exact_output_digest_match", outputShaMatches: true, outputSha: run.outputSha,
      runnerProvider: "deterministic", runnerModelString: "deterministic-echo-v1", parentRunId: run.runId });
    // A deterministic runner whose bytes changed fails; it does not pass on identity alone.
    const drifted: ReplayRunner = { ...deterministicReplayRunner(), generate: async (req) => ({ ...(await new DeterministicProvider().generate(req)), text: "changed" }) };
    expect(await replayRun({ db: d1 }, run.runId, { mode: "exact_replay", runners: [drifted], requestedBy: "u1", now: 21 }))
      .toMatchObject({ status: "failed", reason: "output_digest_mismatch", outputShaMatches: false });
  });

  it("reruns approximately through the original provider as a new attempt without a reproduction claim", async () => {
    const { d1 } = sqliteD1();
    const live = sampledProvider();
    const run = await runModel({ db: d1 }, [live], input);
    const receipt = await replayRun({ db: d1 }, run.runId, { mode: "approximate_rerun", runners: [deterministicReplayRunner(), liveReplayRunner(live)], requestedBy: "u1", now: 30 });
    expect(receipt).toMatchObject({ status: "inconclusive", reason: "new_attempt_no_exact_reproduction_claim", runnerProvider: "openai",
      output: "sampled answer 2", outputShaMatches: null });
    expect(receipt.outputSha).not.toBe(run.outputSha);
    // Unavailable original provider or a refused preflight blocks the rerun; nothing executes.
    expect(await replayRun({ db: d1 }, run.runId, { mode: "approximate_rerun", runners: [deterministicReplayRunner()], requestedBy: "u1", now: 31 }))
      .toMatchObject({ status: "blocked", reason: "original_provider_unavailable" });
    expect(await replayRun({ db: d1 }, run.runId, { mode: "approximate_rerun", runners: [liveReplayRunner(live)], requestedBy: "u1", now: 32, preflight: async () => "quota_exceeded" }))
      .toMatchObject({ status: "blocked", reason: "quota_exceeded", output: null });
  });

  it("retains every attempt with an immutable parent link, and the parent run's evidence cannot change", async () => {
    const { d1, db } = sqliteD1();
    const run = await runModel({ db: d1 }, [new DeterministicProvider()], input);
    for (const [mode, now] of [["exact_replay", 40], ["approximate_rerun", 41], ["exact_replay", 42]] as const)
      await replayRun({ db: d1 }, run.runId, { mode, runners: [deterministicReplayRunner()], requestedBy: "u1", now });
    const attempts = await listReplayAttempts({ db: d1 }, run.runId);
    expect(attempts.map((a) => [a.mode, a.status])).toEqual([["exact_replay", "passed"], ["approximate_rerun", "inconclusive"], ["exact_replay", "passed"]]);
    expect(() => db.prepare("UPDATE model_run_attempts SET status = 'failed'").run()).toThrow(/immutable_model_run_attempt/);
    expect(() => db.prepare("DELETE FROM model_run_attempts").run()).toThrow(/immutable_model_run_attempt/);
    expect(() => db.prepare("UPDATE model_runs SET output_json = '{}'").run()).toThrow(/immutable_model_run_evidence/);
    expect(() => db.prepare("DELETE FROM model_runs WHERE id = ?").run(run.runId)).toThrow(/retained_replayed_model_run/);
  });

  it("refuses an attempt that does not match its parent, and a pass that is not an exact digest match", () => {
    const { db } = sqliteD1();
    const sha = "a".repeat(64), other = "b".repeat(64);
    db.prepare(`INSERT INTO model_runs (id, model_id, version_id, tenant_id, user_id, jurisdiction, provider, model_string, input_sha, output_sha,
      input_json, output_json, created_at) VALUES ('r1','m1','v1','t1',NULL,'us','openai','gpt-test',?,?,'{}','{"text":"x"}',1)`).run(sha, sha);
    const insert = (values: Record<string, unknown>) => {
      const row = { id: "a1", parent_run_id: "r1", tenant_id: "t1", mode: "exact_replay", status: "blocked", reason: "r", original_provider: "openai",
        original_model_string: "gpt-test", runner_provider: null, runner_model_string: null, input_sha: sha, original_output_sha: sha, output_sha: null,
        output_json: null, created_at: 1, ...values };
      const keys = Object.keys(row);
      db.prepare(`INSERT INTO model_run_attempts (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...(Object.values(row) as never[]));
    };
    expect(() => insert({ tenant_id: "t2" })).toThrow(/parent_mismatch/);
    expect(() => insert({ original_provider: "deterministic" })).toThrow(/parent_mismatch/);
    expect(() => insert({ status: "passed", runner_provider: "deterministic", runner_model_string: "deterministic-echo-v1", output_sha: sha })).toThrow(/CHECK/);
    expect(() => insert({ mode: "approximate_rerun", status: "passed", runner_provider: "openai", runner_model_string: "gpt-test", output_sha: sha })).toThrow(/CHECK/);
    expect(() => insert({ status: "passed", runner_provider: "openai", runner_model_string: "gpt-test", output_sha: other })).toThrow(/CHECK/);
    insert({});
  });

  it("fails rather than replays when the stored evidence no longer matches its digests", async () => {
    const { d1, db } = sqliteD1();
    const run = await runModel({ db: d1 }, [new DeterministicProvider()], input);
    // Simulate evidence altered before this migration's guard existed.
    db.exec("DROP TRIGGER immutable_model_run_evidence");
    db.prepare("UPDATE model_runs SET output_json = ? WHERE id = ?").run(JSON.stringify({ text: "tampered" }), run.runId);
    expect((await retrieveRun({ db: d1 }, run.runId)).outputShaMatches).toBe(false);
    expect(await replayRun({ db: d1 }, run.runId, { mode: "exact_replay", runners: [deterministicReplayRunner()], requestedBy: "u1", now: 50 }))
      .toMatchObject({ status: "failed", reason: "stored_evidence_digest_mismatch", output: null });
  });
});

// #1218: 0005's CHECK compares runner identity with NULL-tolerant `=`, so 0006 refuses a passed attempt without one.
describe("#1218 exact-replay runner identity in storage", () => {
  const sha = "a".repeat(64), other = "b".repeat(64);
  const matching = { status: "passed", runner_provider: "openai", runner_model_string: "gpt-test", output_sha: sha };
  const MATRIX: [string, Record<string, unknown>, "stored" | RegExp][] = [
    ["passed, matching provider, model and digest", matching, "stored"],
    ["passed, wrong provider", { ...matching, runner_provider: "deterministic" }, /CHECK/],
    ["passed, wrong model", { ...matching, runner_model_string: "gpt-other" }, /CHECK/],
    ["passed, wrong output digest", { ...matching, output_sha: other }, /CHECK/],
    ["passed, no output digest", { ...matching, output_sha: null }, /CHECK/],
    ["blocked, no runner", { status: "blocked" }, "stored"],
    ["failed, no runner", { status: "failed" }, "stored"],
    ["inconclusive, no runner, with an output digest", { status: "inconclusive", output_sha: other }, "stored"],
    ["approximate rerun claiming a pass", { ...matching, mode: "approximate_rerun" }, /CHECK/],
    ["passed, runner provider NULL", { ...matching, runner_provider: null }, /exact_replay_identity_required/],
    ["passed, runner model NULL", { ...matching, runner_model_string: null }, /exact_replay_identity_required/],
    ["passed, both NULL", { ...matching, runner_provider: null, runner_model_string: null }, /exact_replay_identity_required/],
    ["passed, runner provider blank", { ...matching, runner_provider: "" }, /exact_replay_identity_required/],
    ["passed, runner model whitespace", { ...matching, runner_model_string: "  " }, /exact_replay_identity_required/],
  ];

  function attemptTable() {
    const { db } = sqliteD1();
    db.prepare(`INSERT INTO model_runs (id, model_id, version_id, tenant_id, user_id, jurisdiction, provider, model_string, input_sha, output_sha,
      input_json, output_json, created_at) VALUES ('r1','m1','v1','t1',NULL,'us','openai','gpt-test',?,?,'{}','{"text":"x"}',1)`).run(sha, sha);
    let next = 0;
    const insert = (values: Record<string, unknown>) => {
      const row = { id: `a${++next}`, parent_run_id: "r1", tenant_id: "t1", mode: "exact_replay", status: "blocked", reason: "r", original_provider: "openai",
        original_model_string: "gpt-test", runner_provider: null, runner_model_string: null, input_sha: sha, original_output_sha: sha, output_sha: null,
        output_json: null, created_at: next, ...values };
      const keys = Object.keys(row);
      db.prepare(`INSERT INTO model_run_attempts (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...(Object.values(row) as never[]));
      return row.id;
    };
    return { db, insert };
  }

  for (const [name, values, expected] of MATRIX) {
    it(`${name}: ${expected === "stored" ? "stored" : "refused"}`, () => {
      const { db, insert } = attemptTable();
      if (expected === "stored") {
        const id = insert(values);
        expect(db.prepare("SELECT status FROM model_run_attempts WHERE id = ?").get(id)).toEqual({ status: values.status });
      } else {
        expect(() => insert(values)).toThrow(expected);
        expect(db.prepare("SELECT COUNT(*) AS n FROM model_run_attempts").get()).toEqual({ n: 0 });
      }
    });
  }

  it("the exception query finds no row on a database built with 0006", () => {
    const { db, insert } = attemptTable();
    insert(matching);
    insert({ status: "blocked" });
    const query = readFileSync(join(MIGRATIONS, "../queries/exact_replay_identity_exceptions.sql"), "utf8");
    expect(db.prepare(query).all()).toEqual([]);
  });

  it("leaves 0005 byte-for-byte as applied", () => {
    const bytes = readFileSync(join(MIGRATIONS, "0005_model_run_attempts.sql"));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("3437bf1df60682f194550b7a1471189696a43c99c8343029cdc76ed548e06c1d");
  });
});
