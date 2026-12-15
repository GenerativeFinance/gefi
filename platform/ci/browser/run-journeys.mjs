// #1230 step 2: the five PR journeys against one build and one isolated synthetic application.
//
// Uses the web app's existing `next build` output (`platform/apps/web/.next`, which `build:pages` also produces). It
// starts one `next start` on loopback in demo mode with no real backend: the control API is unset, or with
// `--api-down` points at a closed port. Journeys that bring their own fixture servers start them from the same
// build. Each journey runs with one Chromium, its own WEB_TEST_EVIDENCE directory and node:assert calls counted
// (count-assertions.mjs).
//
// A journey passes only when it exits 0 *and* made at least one assertion. A journey that needs a fixture this
// runner cannot provide is listed as `excluded` with the reason, never as passed. `--force-failure <journey>` is the
// deliberate-failure control: that journey's first assertion fails and the summary names it. After the runs, every
// evidence file is scanned for private fixture values (token shapes, and the values of the env vars named in
// GEFI_PRIVATE_ENV); a hit fails the run and names the file, not the value.
//
//   node platform/ci/browser/run-journeys.mjs --evidence /tmp/journeys [--journeys a,b] [--api-down]
//        [--force-failure comparison-outcome] [--revision <sha>]
//
// Writes <evidence>/summary.json and <evidence>/summary.md. Exit 1 if any journey failed, made no assertion, or
// leaked a private value. Needs no credentials; run it in a job with `contents: read` only.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as wait } from "node:timers/promises";

export const JOURNEYS = ["runway-workspace", "workspace-access", "cash-export-scope", "comparison-outcome", "a11y-structure"];
const HERE = fileURLToPath(new URL(".", import.meta.url));
const APP = resolve(HERE, "../../apps/web");
const PRELOAD = resolve(HERE, "count-assertions.mjs");
// Fixtures this runner does not synthesise. The journey is excluded, by name, when they are absent.
const REQUIRES = { "runway-workspace": ["TEST_RUNWAY_EVIDENCE"] };
// Journeys that read the app's demo fixtures and never call the control API, so --api-down cannot affect them. The
// summary says so instead of counting their pass as evidence that an unavailable API is handled.
const NO_CONTROL_API = new Set(["comparison-outcome", "a11y-structure"]);
// Journeys that start their own fixture upstream (and next start); --api-down does not reach that upstream.
const OWN_UPSTREAM = new Set(["workspace-access", "cash-export-scope"]);
const TOKEN_SHAPES = [/\bgh[opsu]_[A-Za-z0-9]{8,}/, /\bBearer\s+[A-Za-z0-9._~+/-]{16,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk_(live|test)_[A-Za-z0-9]{8,}/];

async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

export function firstFailure(output) {
  const lines = output.split("\n").map((line) => line.trim()).filter(Boolean);
  const named = lines.find((line) => /^(AssertionError|Error|TypeError|TimeoutError|locator\.|page\.)/.test(line)
    || /\bError\b.*:/.test(line));
  return (named ?? lines.at(-1) ?? "no output").slice(0, 400);
}

export function classify({ code, assertions, output, excluded }) {
  if (excluded) return { state: "excluded", detail: excluded };
  if (code === 0 && assertions > 0) return { state: "passed", detail: `${assertions} assertions` };
  if (code === 0) return { state: "failed", detail: "exited 0 having made no assertion" };
  const detail = code === null ? "timed out" : firstFailure(output);
  const unavailable = /ECONNREFUSED|service unavailable|unavailable|\b503\b|fetch failed|control_api_not_ready/i.test(detail);
  return { state: "failed", detail: unavailable ? `service unavailable: ${detail}` : detail };
}

export function scanEvidence(root, values) {
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { walk(path); continue; }
      if (!entry.isFile() || statSync(path).size > 50 * 1024 * 1024) continue;
      const text = readFileSync(path).toString("latin1");
      const shape = TOKEN_SHAPES.find((pattern) => pattern.test(text));
      const value = values.find((v) => v && v.length >= 6 && text.includes(v));
      if (shape || value) hits.push({ file: relative(root, path), kind: shape ? `token shape ${shape.source.slice(0, 24)}` : "private env value" });
    }
  };
  if (existsSync(root)) walk(root);
  return hits;
}

async function startApp(apiDown) {
  const port = await freePort();
  const require = createRequire(join(APP, "package.json"));
  const env = { ...process.env, GEFI_MODE: "demo", NEXT_TELEMETRY_DISABLED: "1" };
  delete env.API_INTERNAL_URL;
  if (apiDown) env.API_INTERNAL_URL = `http://127.0.0.1:${await freePort()}`; // reserved, then closed: nothing listens
  const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
    { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (chunk) => { log += chunk; });
  child.stderr.on("data", (chunk) => { log += chunk; });
  const url = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) throw new Error(`next start exited ${child.exitCode}: ${log.slice(-400)}`);
    try {
      if ((await fetch(`${url}/home`, { redirect: "manual" })).status === 200) return { child, url };
    } catch { /* not listening yet */ }
    await wait(500);
  }
  child.kill("SIGTERM");
  throw new Error(`next start did not serve /home within 60 s: ${log.slice(-400)}`);
}

function runJourney(name, url, evidence, { force, timeoutMs }) {
  const dir = join(evidence, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const countFile = join(dir, ".assertions");
  const env = { ...process.env, WEB_TEST_URL: url, WEB_TEST_EVIDENCE: dir, GEFI_ASSERTION_COUNT_FILE: countFile,
    GEFI_FORCE_FAILURE: force ? "1" : "0", NEXT_TELEMETRY_DISABLED: "1" };
  const started = performance.now();
  const child = spawn(process.execPath, ["--import", PRELOAD, join(APP, "scripts", `${name}-browser-check.mjs`)],
    { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
  return once(child, "close").then(([code, signal]) => {
    clearTimeout(timer);
    writeFileSync(join(dir, "log.txt"), output);
    const assertions = existsSync(countFile) ? Number(readFileSync(countFile, "utf8")) : 0;
    rmSync(countFile, { force: true });
    return { code: signal === "SIGKILL" ? null : code, assertions, output, ms: Math.round(performance.now() - started) };
  });
}

function markdown(summary) {
  const rows = summary.journeys.map((j) =>
    `| ${j.journey} | ${j.state} | ${j.assertions} | ${j.ms ?? ""} | ${j.detail.replaceAll("|", "\\|")} | \`${j.evidence}\` |`);
  return [`### Browser journeys (${summary.mode})`, "",
    `App: ${summary.url} · revision \`${summary.revision}\` · ${summary.passed ? "**passed**" : "**failed**"}`, "",
    "| Journey | State | Assertions | ms | Detail | Evidence |", "|---|---|---|---|---|---|", ...rows, "",
    summary.leaks.length ? `Evidence scan: **${summary.leaks.length} file(s) hold a private value**: ${summary.leaks.map((l) => l.file).join(", ")}`
      : "Evidence scan: no private fixture value found.", ""].join("\n");
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: {
    evidence: { type: "string" }, journeys: { type: "string" }, "api-down": { type: "boolean", default: false },
    "force-failure": { type: "string" }, revision: { type: "string" }, "timeout-minutes": { type: "string", default: "15" },
  } });
  if (!values.evidence) throw new Error("--evidence <dir> is required");
  const evidence = resolve(values.evidence);
  const selected = values.journeys ? values.journeys.split(",") : JOURNEYS;
  const unknown = selected.filter((name) => !JOURNEYS.includes(name));
  if (unknown.length) throw new Error(`unknown journeys: ${unknown.join(", ")}`);
  if (values["force-failure"] && !selected.includes(values["force-failure"])) throw new Error("--force-failure must name a selected journey");
  if (!existsSync(join(APP, ".next", "BUILD_ID"))) throw new Error("no web build: run `pnpm --filter @gefi/web build` (or build:pages) first");
  mkdirSync(evidence, { recursive: true });
  const revision = values.revision ?? process.env.GITHUB_SHA ?? "local";
  const { child, url } = await startApp(values["api-down"]);
  const journeys = [];
  try {
    for (const name of selected) {
      const missing = (REQUIRES[name] ?? []).filter((key) => !process.env[key]);
      const excluded = missing.length ? `needs ${missing.join(", ")}: a prepared fixture this runner does not create` : null;
      const run = excluded ? { code: null, assertions: 0, output: "", ms: 0 }
        : await runJourney(name, url, evidence, { force: values["force-failure"] === name, timeoutMs: Number(values["timeout-minutes"]) * 60_000 });
      const verdict = classify({ ...run, excluded });
      if (values["api-down"] && verdict.state === "passed") {
        if (NO_CONTROL_API.has(name)) verdict.detail += "; does not use the control API (demo fixtures), so --api-down is not exercised";
        if (OWN_UPSTREAM.has(name)) verdict.detail += "; uses its own fixture upstream, which --api-down does not stop";
      }
      journeys.push({ journey: name, ...verdict, assertions: run.assertions, ms: run.ms, url, revision,
        evidence: relative(process.cwd(), join(evidence, name)) || ".", forced: values["force-failure"] === name });
      console.error(`${name}: ${verdict.state} (${verdict.detail})`);
    }
  } finally {
    child.kill("SIGTERM");
  }
  const privateValues = (process.env.GEFI_PRIVATE_ENV ?? "").split(",").map((key) => process.env[key.trim()]).filter(Boolean);
  const leaks = scanEvidence(evidence, privateValues);
  const failed = journeys.filter((j) => j.state === "failed");
  const summary = { mode: values["api-down"] ? "api-down" : "synthetic", url, revision, journeys, leaks,
    passed: failed.length === 0 && leaks.length === 0 && journeys.some((j) => j.state === "passed") };
  writeFileSync(join(evidence, "summary.json"), JSON.stringify(summary, null, 2));
  writeFileSync(join(evidence, "summary.md"), markdown(summary));
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, markdown(summary), { flag: "a" });
  console.log(JSON.stringify({ passed: summary.passed, journeys: journeys.map(({ journey, state, assertions }) => ({ journey, state, assertions })), leaks: leaks.length }));
  return summary.passed ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (error) => { console.error(String(error.message ?? error)); process.exit(2); });
}
