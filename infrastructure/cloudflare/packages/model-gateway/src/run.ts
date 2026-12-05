/**
 * The model-gateway run service.
 *
 *   - `runModel(...)`: pick a provider chain, try each in order, persist a
 *     `model_runs` row with `input_sha`/`output_sha`, optionally stream
 *     the output as Server-Sent Events.
 *   - `retrieveRun(runId)`: return the saved evidence of a run. Nothing is
 *     executed; the stored input and output are re-hashed against the
 *     recorded digests.
 *   - `replayRun(runId, { mode })`, two distinct operations (#91):
 *       * `exact_replay` re-executes only through a deterministic runner with
 *         the original provider and model string, and passes only on an
 *         identical output digest. With no such runner it is `blocked`; it
 *         never substitutes another provider.
 *       * `approximate_rerun` re-executes through the original provider as a
 *         new attempt and makes no claim of reproducing the original output.
 *     Every attempt, including a blocked one, is appended to
 *     `model_run_attempts` with an immutable link to its parent run.
 */

import type { Region } from "@gefi/shared-types";
import {
  DeterministicProvider,
  type InferenceProvider,
  type InferenceRequest,
  type InferenceResponse,
  RegionRefused,
} from "./providers.js";

export interface RunDeps {
  db: D1Database;
}

export interface RunInput {
  modelId: string;
  versionId: string;
  tenantId: string;
  userId: string | null;
  jurisdiction: Region;
  request: InferenceRequest;
  isPaper?: boolean;
  ts?: number;
}

export interface RunResult {
  runId: string;
  response: InferenceResponse;
  inputSha: string;
  outputSha: string;
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Canonicalise the request so the same logical input always produces the
 * same sha. We do a true deep canonical JSON: sort object keys recursively
 * and serialise the result with no replacer. The previous implementation
 * passed `Object.keys(stable).sort()` as JSON.stringify's replacer ARRAY,
 * which globally filtered properties — nested context fields like
 * `id`/`text` were stripped, so materially different prompts could collide
 * on the same input_sha. That undermines audit replay guarantees.
 */
function canonicaliseValue(v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(canonicaliseValue);
  const src = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src).sort()) {
    out[k] = canonicaliseValue(src[k]);
  }
  return out;
}

export function canonicaliseRequest(req: InferenceRequest): string {
  const stable = {
    prompt: req.prompt,
    system: req.system ?? "",
    max_tokens: req.maxTokens ?? null,
    temperature: req.temperature ?? null,
    region: req.region,
    context: (req.context ?? []).map((c) => ({ id: c.id, text: c.text })),
  };
  return JSON.stringify(canonicaliseValue(stable));
}

export async function runModel(
  deps: RunDeps,
  chain: InferenceProvider[],
  input: RunInput,
): Promise<RunResult> {
  const ts = input.ts ?? Math.floor(Date.now() / 1000);
  const canonicalInput = canonicaliseRequest(input.request);
  const inputSha = await sha256Hex(canonicalInput);

  let response: InferenceResponse | null = null;
  const errors: string[] = [];
  for (const provider of chain) {
    try {
      response = await provider.generate(input.request);
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${provider.id}:${msg}`);
      if (err instanceof RegionRefused) continue;
      // Non-region errors fall through — the gateway is best-effort.
      continue;
    }
  }
  if (!response) throw new Error(`gateway_no_provider_succeeded:${errors.join(",")}`);

  const outputSha = await sha256Hex(response.text);
  const runId = newId("run");
  await deps.db
    .prepare(
      `INSERT INTO model_runs (id, model_id, version_id, tenant_id, user_id, jurisdiction,
       provider, model_string, input_sha, output_sha, input_json, output_json,
       tokens_in, tokens_out, latency_ms, is_paper, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      runId,
      input.modelId,
      input.versionId,
      input.tenantId,
      input.userId,
      input.jurisdiction,
      response.provider,
      response.modelString,
      inputSha,
      outputSha,
      canonicalInput,
      JSON.stringify({ text: response.text }),
      response.tokensIn,
      response.tokensOut,
      response.latencyMs,
      input.isPaper ? 1 : 0,
      ts,
    )
    .run();

  return { runId, response, inputSha, outputSha };
}

/**
 * Convert a stored canonical-JSON record (snake_case fields, see
 * `canonicaliseRequest`) back into a typed `InferenceRequest`
 * (camelCase). The stored shape uses `max_tokens`/`temperature` while
 * the type uses `maxTokens`/`temperature`; without this conversion the
 * deterministic provider sees `undefined` for those fields and the
 * recomputed canonical hash diverges from the stored `input_sha`.
 */
function storedRecordToRequest(j: Record<string, unknown>): InferenceRequest {
  const ctxRaw = j.context;
  const context = Array.isArray(ctxRaw)
    ? ctxRaw.map((c) => {
        const cc = c as Record<string, unknown>;
        return { id: String(cc.id ?? ""), text: String(cc.text ?? "") };
      })
    : undefined;
  return {
    prompt: String(j.prompt ?? ""),
    system: typeof j.system === "string" && j.system ? j.system : undefined,
    maxTokens:
      j.max_tokens === null || j.max_tokens === undefined ? undefined : Number(j.max_tokens),
    temperature:
      j.temperature === null || j.temperature === undefined ? undefined : Number(j.temperature),
    region: j.region as Region,
    context,
  };
}

export type ReplayMode = "exact_replay" | "approximate_rerun";
export type ReplayStatus = "blocked" | "failed" | "passed" | "inconclusive";

/**
 * A backend that can re-execute a stored run. `provider` and `modelString`
 * must equal the run's recorded values to be used at all. `deterministic`
 * declares that the same input always yields the same bytes; only such a
 * runner may serve an exact replay.
 */
export interface ReplayRunner {
  provider: string;
  modelString: string;
  deterministic: boolean;
  generate(req: InferenceRequest): Promise<InferenceResponse>;
}

/** The deterministic echo provider as a replay runner (exact for runs it produced). */
export function deterministicReplayRunner(provider = new DeterministicProvider()): ReplayRunner {
  return { provider: provider.id, modelString: provider.modelString, deterministic: true, generate: (req) => provider.generate(req) };
}

/** A live provider as a replay runner: usable for approximate reruns only. */
export function liveReplayRunner(provider: InferenceProvider): ReplayRunner {
  return { provider: provider.id, modelString: provider.modelString, deterministic: provider.id === "deterministic",
    generate: (req) => provider.generate(req) };
}

export interface StoredRun {
  id: string;
  modelId: string;
  versionId: string;
  tenantId: string;
  provider: string;
  modelString: string;
  inputSha: string;
  outputSha: string;
  createdAt: number;
}

async function loadRun(deps: RunDeps, runId: string) {
  const row = await deps.db
    .prepare("SELECT * FROM model_runs WHERE id = ?")
    .bind(runId)
    .first<Record<string, unknown>>();
  if (!row) return null;
  const stored = JSON.parse(String(row.input_json)) as Record<string, unknown>;
  const request = storedRecordToRequest(stored);
  const output = (JSON.parse(String(row.output_json)) as { text: string }).text;
  const run: StoredRun = {
    id: String(row.id), modelId: String(row.model_id), versionId: String(row.version_id), tenantId: String(row.tenant_id),
    provider: String(row.provider), modelString: String(row.model_string), inputSha: String(row.input_sha),
    outputSha: String(row.output_sha), createdAt: Number(row.created_at),
  };
  // Recompute through `canonicaliseRequest` (not just the stored text) so
  // drift in the canonical form surfaces instead of re-blessing a new shape.
  const inputShaMatches = (await sha256Hex(canonicaliseRequest(request))) === run.inputSha;
  const outputShaMatches = (await sha256Hex(output)) === run.outputSha;
  return { run, request, output, inputShaMatches, outputShaMatches };
}

export interface RetrievedRun {
  mode: "retrieve_evidence";
  executed: false;
  run: StoredRun;
  output: string;
  inputShaMatches: boolean;
  outputShaMatches: boolean;
  limitation: string;
}

/** Saved evidence of a run. No provider is called. */
export async function retrieveRun(deps: RunDeps, runId: string): Promise<RetrievedRun> {
  const loaded = await loadRun(deps, runId);
  if (!loaded) throw new Error("run_not_found");
  return {
    mode: "retrieve_evidence", executed: false, run: loaded.run, output: loaded.output,
    inputShaMatches: loaded.inputShaMatches, outputShaMatches: loaded.outputShaMatches,
    limitation: "Retrieval returns the recorded output and re-checks its digests. It does not re-execute the model.",
  };
}

export interface ReplayReceipt {
  attemptId: string;
  parentRunId: string;
  mode: ReplayMode;
  status: ReplayStatus;
  reason: string;
  originalProvider: string;
  originalModelString: string;
  runnerProvider: string | null;
  runnerModelString: string | null;
  inputSha: string;
  inputShaMatches: boolean;
  originalOutputSha: string;
  outputSha: string | null;
  /** Exact replay only; `null` for blocked attempts and approximate reruns. */
  outputShaMatches: boolean | null;
  output: string | null;
  requestedBy: string | null;
  createdAt: number;
  limitations: string[];
}

export interface ReplayOptions {
  mode: ReplayMode;
  runners: ReplayRunner[];
  requestedBy: string | null;
  now?: number;
  /** Called just before an approximate rerun executes; a returned reason blocks it (quota, entitlement). */
  preflight?: () => Promise<string | null>;
}

const LIMITATIONS: Record<ReplayMode, string> = {
  exact_replay: "An exact replay matches output bytes for the recorded provider and model string. The original run did not record a runner code digest, so equality does not prove the same code ran.",
  approximate_rerun: "An approximate rerun is a new attempt through the original provider. Its output may differ and is not evidence that the original output was reproduced.",
};

/**
 * Exact replay or approximate rerun of a stored run, recorded as an
 * immutable attempt linked to the run. Never falls back to a provider other
 * than the original one.
 */
export async function replayRun(deps: RunDeps, runId: string, options: ReplayOptions): Promise<ReplayReceipt> {
  if (options.mode !== "exact_replay" && options.mode !== "approximate_rerun") throw new Error("replay_mode_invalid");
  const loaded = await loadRun(deps, runId);
  if (!loaded) throw new Error("replay_run_not_found");
  const { run, request } = loaded;
  const same = options.runners.filter((r) => r.provider === run.provider && r.modelString === run.modelString);
  const runner = options.mode === "exact_replay" ? same.find((r) => r.deterministic) : same[0];
  let receipt: ReplayReceipt = {
    attemptId: newId("att"), parentRunId: run.id, mode: options.mode, status: "blocked", reason: "",
    originalProvider: run.provider, originalModelString: run.modelString,
    runnerProvider: runner?.provider ?? null, runnerModelString: runner?.modelString ?? null,
    inputSha: run.inputSha, inputShaMatches: loaded.inputShaMatches, originalOutputSha: run.outputSha,
    outputSha: null, outputShaMatches: null, output: null, requestedBy: options.requestedBy,
    createdAt: options.now ?? Math.floor(Date.now() / 1000), limitations: [LIMITATIONS[options.mode]],
  };
  if (!loaded.inputShaMatches || !loaded.outputShaMatches) {
    receipt = { ...receipt, status: "failed", reason: "stored_evidence_digest_mismatch" };
  } else if (!runner) {
    receipt = { ...receipt, reason: options.mode === "exact_replay"
      ? (same.length ? "original_provider_not_deterministic" : "exact_runner_unavailable")
      : "original_provider_unavailable" };
  } else {
    const refused = options.mode === "approximate_rerun" && options.preflight ? await options.preflight() : null;
    if (refused) {
      receipt = { ...receipt, reason: refused };
    } else {
      try {
        const response = await runner.generate(request);
        const outputSha = await sha256Hex(response.text);
        const identity = response.provider === run.provider && response.modelString === run.modelString;
        receipt = { ...receipt, outputSha, output: response.text };
        if (options.mode === "approximate_rerun") {
          receipt = { ...receipt, status: identity ? "inconclusive" : "failed",
            reason: identity ? "new_attempt_no_exact_reproduction_claim" : "runner_identity_mismatch" };
        } else {
          const matched = identity && outputSha === run.outputSha;
          receipt = { ...receipt, outputShaMatches: matched, status: matched ? "passed" : "failed",
            reason: !identity ? "runner_identity_mismatch" : matched ? "exact_output_digest_match" : "output_digest_mismatch" };
        }
      } catch (err) {
        receipt = { ...receipt, status: "failed", reason: `runner_failed:${err instanceof Error ? err.message : String(err)}`.slice(0, 200) };
      }
    }
  }
  await deps.db
    .prepare(
      `INSERT INTO model_run_attempts (id, parent_run_id, tenant_id, requested_by, mode, status, reason,
       original_provider, original_model_string, runner_provider, runner_model_string,
       input_sha, original_output_sha, output_sha, output_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      receipt.attemptId, run.id, run.tenantId, receipt.requestedBy, receipt.mode, receipt.status, receipt.reason,
      run.provider, run.modelString, receipt.runnerProvider, receipt.runnerModelString,
      run.inputSha, run.outputSha, receipt.outputSha, receipt.output === null ? null : JSON.stringify({ text: receipt.output }),
      receipt.createdAt,
    )
    .run();
  return receipt;
}

/** Every recorded replay or rerun attempt of a run, oldest first. */
export async function listReplayAttempts(deps: RunDeps, runId: string) {
  const { results } = await deps.db
    .prepare(
      `SELECT id, mode, status, reason, runner_provider, runner_model_string, output_sha, requested_by, created_at
       FROM model_run_attempts WHERE parent_run_id = ? ORDER BY created_at, id`,
    )
    .bind(runId)
    .all<Record<string, unknown>>();
  return results;
}

/**
 * Convert an `InferenceResponse` into a Server-Sent Events stream. The
 * stream emits one `data:` chunk per ~32 chars and a final `event: done`
 * marker, matching what the marketing-site SDK expects.
 */
export function responseToSseStream(resp: InferenceResponse): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const text = resp.text;
      const chunkSize = 32;
      for (let i = 0; i < text.length; i += chunkSize) {
        const piece = text.slice(i, i + chunkSize);
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ delta: piece })}\n\n`));
      }
      controller.enqueue(
        enc.encode(
          `event: done\ndata: ${JSON.stringify({ tokens_in: resp.tokensIn, tokens_out: resp.tokensOut })}\n\n`,
        ),
      );
      controller.close();
    },
  });
}
