// #1230 step 2: the five PR journeys against one build and one isolated synthetic application.
//
// Uses the web app's existing `next build` output (`platform/apps/web/.next`, which `build:pages` also produces). It
// starts one `next start` on loopback in demo mode with no real backend: the control API is unset, or with
// `--api-down` points at a closed port. Journeys that bring their own fixture servers start them from the same
// build. Each journey runs with one Chromium, its own WEB_TEST_EVIDENCE directory and node:assert calls counted
// (count-assertions.mjs).
//
// A journey passes only when it exits 0, passed at least one assertion and no assertion failed (a failure the check
// caught itself included). A journey that needs a fixture this runner cannot provide (the env var is unset, or a file
// it names is missing) is listed as `excluded` with the reason, never as passed. The summary always states coverage
// (passed of selected); `--require-all` makes any exclusion fail the run.
//
// `--force-failure <journey>` is the deliberate-failure control: that journey's first assertion fails and the summary
// names it. The control must be exercised: forcing an excluded journey is refused before anything runs, and a forced
// journey that ends without reaching an assertion is reported as `control-not-exercised`, which fails the run.
//
// Child processes receive only the allowlisted environment (CHILD_ENV plus the journey's own fixture inputs), never
// the runner's whole environment. Nothing a journey printed is shown until the evidence has been scanned: every file
// under --evidence, plus each journey's failure detail, is checked for token shapes and for the values of the env vars
// named in GEFI_PRIVATE_ENV. Archives and files over 50 MiB cannot be scanned as text and count as hits ("unscanned"),
// so unvetted evidence is never reported as clean. A hit fails the run, names the file (never the value), and
// replaces that journey's detail with "withheld".
//
//   node platform/ci/browser/run-journeys.mjs --evidence /tmp/journeys [--journeys a,b] [--api-down]
//        [--force-failure comparison-outcome] [--require-all] [--revision <sha>]
//
// `--journeys` also takes any check that inventory.json has in a batch, by name, to repeat one nightly check alone.
//
// `--batch <name>[,<name>]` runs those batches of inventory.json instead (step 3, the nightly run). Each check gets the same
// treatment as a journey, and its owner from the inventory is in the summary.
//
// Writes <evidence>/summary.json and <evidence>/summary.md. Exit 1 if any journey failed, a control was not exercised,
// --require-all saw an exclusion, or the scan hit. Needs no credentials; run it in a job with `contents: read` only.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as wait } from "node:timers/promises";

export const JOURNEYS = ["runway-workspace", "workspace-access", "cash-export-scope", "comparison-outcome", "a11y-structure"];
/** The inventory rows of the named batches, by check name. An unknown or empty batch is refused, never run as nothing. */
export function batchRows(names, rows) {
  const found = new Map();
  for (const batch of names) {
    const members = rows.filter((row) => row.batch === batch);
    if (!members.length) throw new Error(`no browser check is in batch ${batch}`);
    for (const row of members) found.set(row.script.replace(/-browser-check\.mjs$/, ""), row);
  }
  return found;
}
// Two checks need the synthetic failure route, which the server offers only with this flag.
const RECOVERY = new Set(["route-recovery", "service-recovery"]);
const HERE = fileURLToPath(new URL(".", import.meta.url));
const APP = resolve(HERE, "../../apps/web");
const PRELOAD = resolve(HERE, "count-assertions.mjs");
// Fixtures this runner does not synthesise; runway-fixture.sh does. The journey is excluded, by name, when they are absent.
const REQUIRES = { "runway-workspace": ["TEST_RUNWAY_EVIDENCE", "TEST_RUNWAY_API_URL"] };
// Files the fixture inputs must point at; the runway journey reads the receipt and its companion artifact.
const REQUIRED_FILES = { "runway-workspace": (env) => [env.TEST_RUNWAY_EVIDENCE, `${env.TEST_RUNWAY_EVIDENCE}.artifact.json`] };
// Optional fixture inputs a journey may read when present.
const OPTIONAL = { "runway-workspace": ["TEST_RUNWAY_BEARER"] };
// The only parent environment a journey inherits: what Node, Playwright and Chromium need to start.
export const CHILD_ENV = ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "TZ", "CHROMIUM_EXECUTABLE_PATH", "CHROMIUM_BIN", "PLAYWRIGHT_BROWSERS_PATH",
  "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "SystemRoot", "PROGRAMFILES"];
// Journeys that read the app's demo fixtures and never call the control API, so --api-down cannot affect them. The
// summary says so instead of counting their pass as evidence that an unavailable API is handled.
const NO_CONTROL_API = new Set(["comparison-outcome", "a11y-structure"]);
// Journeys that start their own fixture upstream (and next start); --api-down does not reach that upstream.
const OWN_UPSTREAM = new Set(["workspace-access", "cash-export-scope"]);
const OWN_URL = "own loopback next start on a random port (not the runner's app)";
const ARCHIVE = /\.(zip|gz|tgz|br|zst|7z|tar)$/i;
const SCAN_LIMIT = 50 * 1024 * 1024;
const TOKEN_SHAPES = [/\bgh[opsu]_[A-Za-z0-9]{8,}/, /\bBearer\s+[A-Za-z0-9._~+/-]{16,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk_(live|test)_[A-Za-z0-9]{8,}/];

async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

/** The failures of a check that collects them and prints a JSON summary, without what was compared: that can be page content. */
function collected(output) {
  const lines = output.split("\n").map((line) => line.trimEnd());
  for (let start = lines.length - 1; start >= 0; start--) {
    if (!lines[start].startsWith("{")) continue;
    const end = lines[start] === "{" ? lines.indexOf("}", start) : start;
    try {
      const summary = JSON.parse(lines.slice(start, end + 1).join("\n")), list = summary.failures ?? summary.faults;
      if (Array.isArray(list)) return list.map((item) => (typeof item === "string" ? item : item?.name ?? item?.check ?? item?.message)).filter((item) => typeof item === "string" && item);
    } catch { /* not a summary */ }
  }
  return [];
}

/** One line that says what failed: the first collected failure, the first error with its place, or the last line that has words. */
export function firstFailure(output) {
  const found = collected(output);
  if (found.length) return `${found.length} failure${found.length === 1 ? "" : "s"}, first: ${found[0].replace(/\s+/g, " ")}`.slice(0, 400);
  const lines = output.split("\n").map((line) => line.trim()).filter(Boolean);
  const named = lines.find((line) => /^(AssertionError|Error|TypeError|TimeoutError|(locator|page|browser\w*|frame\w*)\.\w+:)/.test(line)
    || /\bError\b.*:/.test(line));
  if (named?.endsWith(":")) {
    // The values that follow stay in the log. The line of the check that compared them is enough to find it.
    const place = lines.slice(lines.indexOf(named)).map((line) => /^at .*?([\w-]+\.mjs:\d+)/.exec(line)?.[1]).find((at) => at && !at.startsWith("count-assertions.mjs"));
    return `${named.slice(0, 340)}${place ? ` at ${place}` : ""}`;
  }
  return (named ?? lines.findLast((line) => /[A-Za-z]{2}/.test(line)) ?? (lines.length ? "failed without a message" : "no output")).slice(0, 400);
}

export function childEnv(parent, name, extra) {
  const env = {};
  for (const key of [...CHILD_ENV, ...(REQUIRES[name] ?? []), ...(OPTIONAL[name] ?? [])]) {
    if (parent[key] !== undefined) env[key] = parent[key];
  }
  if (env.CHROMIUM_EXECUTABLE_PATH) env.CHROMIUM_BIN ??= env.CHROMIUM_EXECUTABLE_PATH; // Some checks read the older name.
  return { ...env, ...extra };
}

export function exclusion(name, env, exists = existsSync) {
  const missing = (REQUIRES[name] ?? []).filter((key) => !env[key]);
  if (missing.length) return `needs ${missing.join(", ")}: a prepared fixture (runway-fixture.sh creates it)`;
  const absent = (REQUIRED_FILES[name]?.(env) ?? []).filter((path) => !exists(path));
  if (absent.length) return `fixture file(s) missing: ${absent.length} of ${REQUIRED_FILES[name](env).length} named by ${(REQUIRES[name] ?? []).join(", ")}`;
  return null;
}

export function classify({ code, assertions, failedAssertions = 0, output, excluded, forced = false, forcedAssertion = null }) {
  if (excluded) return { state: "excluded", detail: excluded };
  if (forced) {
    return forcedAssertion
      ? { state: "failed", detail: `deliberate-failure control: ${forcedAssertion} forced to fail` }
      : { state: "control-not-exercised", detail: `the forced journey ended before any assertion (exit ${code ?? "timeout"})` };
  }
  if (code === 0 && failedAssertions > 0) return { state: "failed", detail: `exited 0 but ${failedAssertions} assertion(s) failed and were caught` };
  if (code === 0 && assertions > 0) return { state: "passed", detail: `${assertions} assertions` };
  if (code === 0) return { state: "failed", detail: "exited 0 having passed no assertion" };
  const detail = code === null ? "timed out" : firstFailure(output);
  const unavailable = /ECONNREFUSED|service unavailable|unavailable|\b503\b|fetch failed|control_api_not_ready/i.test(detail);
  return { state: "failed", detail: unavailable ? `service unavailable: ${detail}` : detail };
}

export function scanText(text, values) {
  const shape = TOKEN_SHAPES.find((pattern) => pattern.test(text));
  if (shape) return `token shape ${shape.source.slice(0, 24)}`;
  return values.some((v) => v && v.length >= 6 && text.includes(v)) ? "private env value" : null;
}

export function scanEvidence(root, values) {
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { walk(path); continue; }
      if (!entry.isFile()) continue;
      if (ARCHIVE.test(entry.name)) { hits.push({ file: relative(root, path), kind: "unscanned: compressed archive" }); continue; }
      if (statSync(path).size > SCAN_LIMIT) { hits.push({ file: relative(root, path), kind: "unscanned: larger than 50 MiB" }); continue; }
      const kind = scanText(readFileSync(path).toString("latin1"), values);
      if (kind) hits.push({ file: relative(root, path), kind });
    }
  };
  if (existsSync(root)) walk(root);
  return hits;
}

/** Whether a check, or a script beside it that it imports, names workspace TypeScript: in an import, or in the path of one it loads later. */
export function importsTypeScript(path, read = (file) => readFileSync(file, "utf8"), seen = new Set()) {
  if (seen.has(path)) return false;
  seen.add(path);
  const source = read(path);
  return /"@gefi\/|\.ts"/.test(source)
    || [...source.matchAll(/from "(\.[^"]*\.mjs)"/g)].some(([, file]) => importsTypeScript(resolve(dirname(path), file), read, seen));
}

/** Such a check needs tsx, which the API package installs. The others run on plain Node. */
export function loaders(path, read) {
  if (!importsTypeScript(path, read)) return ["--import", PRELOAD];
  return ["--import", pathToFileURL(createRequire(resolve(APP, "../api/package.json")).resolve("tsx")).href, "--import", PRELOAD];
}

async function startApp(apiUrl, extra = {}) {
  const port = await freePort();
  const require = createRequire(join(APP, "package.json"));
  const env = childEnv(process.env, "app", { GEFI_MODE: "demo", NEXT_TELEMETRY_DISABLED: "1", ...extra });
  if (apiUrl) env.API_INTERNAL_URL = apiUrl;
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
  const env = childEnv(process.env, name, { WEB_TEST_URL: url, WEB_TEST_EVIDENCE: dir, GEFI_ASSERTION_COUNT_FILE: countFile,
    GEFI_FORCE_FAILURE: force ? "1" : "0", NEXT_TELEMETRY_DISABLED: "1" });
  const started = performance.now();
  const script = join(APP, "scripts", `${name}-browser-check.mjs`);
  const child = spawn(process.execPath, [...loaders(script), script],
    { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
  return once(child, "close").then(([code, signal]) => {
    clearTimeout(timer);
    writeFileSync(join(dir, "log.txt"), output);
    const record = existsSync(countFile) ? JSON.parse(readFileSync(countFile, "utf8")) : { passed: 0, failed: 0, forced: null };
    rmSync(countFile, { force: true });
    return { code: signal === "SIGKILL" ? null : code, assertions: record.passed, failedAssertions: record.failed,
      forcedAssertion: record.forced, output, ms: Math.round(performance.now() - started) };
  });
}

function markdown(summary) {
  const rows = summary.journeys.map((j) =>
    `| ${j.journey} | ${j.batch ? `${j.batch} | ${j.owner} | ` : ""}${j.state} | ${j.assertions} | ${j.ms ?? ""} | ${j.detail.replaceAll("|", "\\|")} | \`${j.evidence}\` |`);
  const extra = summary.journeys.some((j) => j.batch) ? ["Batch | Owner | ", "---|---|"] : ["", ""];
  const c = summary.coverage;
  return [`### Browser journeys (${summary.mode})`, "",
    `Runner app: ${summary.url} · revision \`${summary.revision}\` · ${summary.passed ? "**passed**" : "**failed**"}`,
    `Coverage: **${c.passed} of ${c.selected} selected journeys passed**, ${c.excluded} excluded, ${c.failed} failed${summary.requireAll ? " (--require-all)" : ""}`, "",
    `| Journey | ${extra[0]}State | Assertions | ms | Detail | Evidence |`, `|---|${extra[1]}---|---|---|---|---|`, ...rows, "",
    summary.leaks.length ? `Evidence scan: **${summary.leaks.length} file(s) hold a private value**: ${summary.leaks.map((l) => l.file).join(", ")}`
      : "Evidence scan: no private fixture value found.", ""].join("\n");
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: {
    evidence: { type: "string" }, journeys: { type: "string" }, batch: { type: "string" }, "api-down": { type: "boolean", default: false },
    "force-failure": { type: "string" }, revision: { type: "string" }, "timeout-minutes": { type: "string", default: "15" },
    "require-all": { type: "boolean", default: false },
  } });
  if (!values.evidence) throw new Error("--evidence <dir> is required");
  const evidence = resolve(values.evidence);
  if (values.batch && values.journeys) throw new Error("--batch and --journeys cannot be used together");
  const inventory = JSON.parse(readFileSync(join(HERE, "inventory.json"), "utf8")).scripts;
  const rows = values.batch ? batchRows(values.batch.split(","), inventory) : new Map();
  const selected = values.batch ? [...rows.keys()] : values.journeys ? values.journeys.split(",") : JOURNEYS;
  const unknown = values.batch ? [] : selected.filter((name) => !JOURNEYS.includes(name) && !inventory.some((row) => row.batch && row.script === `${name}-browser-check.mjs`));
  if (unknown.length) throw new Error(`unknown journeys: ${unknown.join(", ")}`);
  const force = values["force-failure"];
  if (force && !selected.includes(force)) throw new Error("--force-failure must name a selected journey");
  if (force && exclusion(force, process.env)) throw new Error(`--force-failure ${force}: that journey would be excluded (${exclusion(force, process.env)}), so the control could not be exercised`);
  if (!existsSync(join(APP, ".next", "BUILD_ID"))) throw new Error("no web build: run `pnpm --filter @gefi/web build` (or build:pages) first");
  mkdirSync(evidence, { recursive: true });
  const revision = values.revision ?? process.env.GITHUB_SHA ?? "local";
  const down = values["api-down"] ? `http://127.0.0.1:${await freePort()}` : undefined; // reserved, then closed: nothing listens
  const { child, url } = await startApp(down);
  const journeys = [];
  try {
    for (const name of selected) {
      const excluded = exclusion(name, process.env);
      const forced = force === name;
      // The runway journey needs an app that talks to its fixture's API; the others keep the plain one.
      const own = excluded ? null : name === "runway-workspace" ? await startApp(down ?? process.env.TEST_RUNWAY_API_URL)
        : RECOVERY.has(name) ? await startApp(down, { GEFI_RECOVERY_CHECK: "1" }) : null;
      const appUrl = own?.url ?? url;
      let run = { code: null, assertions: 0, failedAssertions: 0, output: "", ms: 0 };
      try {
        if (!excluded) run = await runJourney(name, appUrl, evidence, { force: forced, timeoutMs: Number(values["timeout-minutes"]) * 60_000 });
      } finally {
        own?.child.kill("SIGTERM");
      }
      const verdict = classify({ ...run, excluded, forced });
      if (values["api-down"] && verdict.state === "passed") {
        if (NO_CONTROL_API.has(name)) verdict.detail += "; does not use the control API (demo fixtures), so --api-down is not exercised";
        if (OWN_UPSTREAM.has(name)) verdict.detail += "; uses its own fixture upstream, which --api-down does not stop";
      }
      journeys.push({ journey: name, ...verdict, assertions: run.assertions, failedAssertions: run.failedAssertions,
        ms: run.ms, url: OWN_UPSTREAM.has(name) || rows.get(name)?.runner === "self_hosted" ? OWN_URL : appUrl, revision,
        ...(rows.has(name) && { batch: rows.get(name).batch, owner: rows.get(name).owner }),
        evidence: relative(process.cwd(), join(evidence, name)) || ".", forced });
      // Only the state: a journey's own text is printed after the evidence scan.
      console.error(`${name}: ${verdict.state}`);
    }
  } finally {
    child.kill("SIGTERM");
  }
  const privateValues = (process.env.GEFI_PRIVATE_ENV ?? "").split(",").map((key) => process.env[key.trim()]).filter(Boolean);
  const leaks = scanEvidence(evidence, privateValues);
  for (const journey of journeys) {
    const kind = scanText(journey.detail, privateValues);
    const fileHit = leaks.some((leak) => leak.file === journey.journey || leak.file.startsWith(`${journey.journey}/`));
    if (kind) leaks.push({ file: `${journey.journey} (failure detail)`, kind });
    if (kind || fileHit) journey.detail = "withheld: the evidence scan hit this journey's output";
  }
  const count = (state) => journeys.filter((j) => j.state === state).length;
  const coverage = { selected: journeys.length, passed: count("passed"), excluded: count("excluded"),
    failed: journeys.length - count("passed") - count("excluded") };
  const summary = { mode: values["api-down"] ? "api-down" : values.batch ?? "synthetic", url, revision, requireAll: values["require-all"],
    coverage, complete: coverage.passed === coverage.selected, journeys, leaks,
    passed: coverage.failed === 0 && leaks.length === 0 && coverage.passed > 0 && (!values["require-all"] || coverage.excluded === 0) };
  writeFileSync(join(evidence, "summary.json"), JSON.stringify(summary, null, 2));
  writeFileSync(join(evidence, "summary.md"), markdown(summary));
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, markdown(summary), { flag: "a" });
  console.log(JSON.stringify({ passed: summary.passed, coverage, journeys: journeys.map(({ journey, state, assertions, detail }) => ({ journey, state, assertions, ...(state === "failed" && { detail }) })), leaks: leaks.length }));
  return summary.passed ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (error) => { console.error(String(error.message ?? error)); process.exit(2); });
}
