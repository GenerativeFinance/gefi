import { test } from "node:test";
import assert from "node:assert/strict";
import {
  againstCeiling, buildExport, checkWindow, costUnits, coverageSummary, fieldErrors, formOutcome, jobsLabel,
  parseMonth, formatMonth, percent, presetOf, recordedTotal, stageDurations, windowTiles, WINDOW_PRESETS,
} from "./developer-work.ts";
import { getScreen, resolveState, stateTables, stateView } from "./developer-board.ts";
import { SCREEN_KEYS, SCREEN_ROUTES, isScreenKey, keptQuery, screenHref } from "./developer-board-types.ts";

const FULL = WINDOW_PRESETS["Full coverage · Jan 2023 – Jun 2026 (42 months)"];

test("months parse as Mon YYYY and round-trip", () => {
  assert.equal(formatMonth(parseMonth("Jan 2023")), "Jan 2023");
  assert.equal(formatMonth(parseMonth("Dec 2024") + 1), "Jan 2025");
  assert.equal(parseMonth("2023-01"), null);
  assert.equal(parseMonth("Sept 2023"), null);
});

test("the full-coverage window is 24 + 6 + 12 = 42 months with 35 matured as of 1 Dec 2026", () => {
  const check = checkWindow(FULL);
  assert.equal(check.kind, "ok");
  assert.deepEqual(check.counts, { training: 24, validation: 6, heldOut: 12, total: 42, matured: { training: 24, validation: 6, heldOut: 5, total: 35 } });
});

test("presets: last 36 months has 29 of 36 matured; matured-only has every label matured", () => {
  const last36 = checkWindow(WINDOW_PRESETS["Last 36 months · Jul 2023 – Jun 2026"]);
  assert.equal(last36.counts.total, 36);
  assert.equal(last36.counts.training, 18);
  assert.equal(last36.counts.matured.total, 29);
  const matured = checkWindow(WINDOW_PRESETS["Matured labels only · Jan 2023 – Nov 2025 (35 months)"]);
  assert.equal(matured.counts.total, 35);
  assert.equal(matured.counts.matured.total, 35);
  assert.equal(presetOf(FULL), "Full coverage · Jan 2023 – Jun 2026 (42 months)");
  assert.equal(presetOf({ ...FULL, ts: "Feb 2023" }), "Custom");
});

test("all 12 held-out months mature by the later demo date of 1 Jul 2027", () => {
  const check = checkWindow(FULL, undefined, "Jul 2027");
  assert.equal(check.counts.matured.total, 42);
});

test("a start before coverage is corrected to Jan 2023 and counts the 6 months outside", () => {
  const check = checkWindow({ ...FULL, ts: "Jul 2022" });
  assert.deepEqual(check, { kind: "outside", field: "ts", corrected: "Jan 2023", monthsOutside: 6 });
});

test("a held-out start inside training is corrected to the month after validation ends", () => {
  const check = checkWindow({ ...FULL, hs: "Oct 2024" });
  assert.equal(check.kind, "overlap");
  assert.equal(check.corrected, "Jul 2025");
  assert.equal(check.overlapMonths, 3); // Oct, Nov and Dec 2024
});

test("parts out of order are refused on the field that breaks the order", () => {
  assert.deepEqual(checkWindow({ ...FULL, te: "Feb 2025" }), { kind: "order", field: "vs" });
  assert.deepEqual(checkWindow({ ...FULL, he: "Jun 2025", hs: "Jul 2025" }).kind, "order");
  assert.deepEqual(checkWindow({ ...FULL, ts: "Jan 23" }), { kind: "invalid", field: "ts" });
});

test("coverage: a missing month is not a zero; 11 of 12 = 91.7%, 2,530 rows, 230.0 per covered month", () => {
  const chart = getScreen("coverage").chart;
  const summary = coverageSummary(chart.labels, chart.series[0].values);
  assert.deepEqual(summary, { requested: 12, covered: 11, missing: ["Aug 2026"], coveredShare: "91.7%", totalRows: 2530, meanPerCoveredMonth: "230.0" });
  const zero = coverageSummary(chart.labels, chart.series[0].values.map((v) => v ?? 0));
  assert.equal(zero.coveredShare, "100.0%");
  assert.equal(zero.meanPerCoveredMonth, "210.8");
});

test("percent rounds to one decimal and refuses a share of nothing", () => {
  assert.equal(percent(6, 90), "6.7%");
  assert.equal(percent(0, 0.5), "0.0%");
  assert.throws(() => percent(1, 0));
});

test("JOB-0412 stage seconds come from recorded events: 1 + 1 + 61 + 17 + 2 = 82, evaluating has no value", () => {
  const rows = getScreen("queue").tables[0].rows.map(([time, attempt, stage]) => ({ time, attempt, stage }));
  const stages = stageDurations(rows);
  assert.deepEqual(stages.map((s) => s.seconds), [1, 1, 61, 17, 2, null]);
  assert.equal(stages.reduce((sum, s) => sum + (s.seconds ?? 0), 0), 82);
  assert.deepEqual(getScreen("queue").chart.series[0].values, stages.map((s) => s.seconds));
});

test("use against ceilings: within, over by one byte, and not measured are distinct", () => {
  assert.equal(againstCeiling(6, 90), "Within ceiling · 6.7%");
  assert.equal(againstCeiling(134_217_728, 1_073_741_824), "Within ceiling · 12.5%");
  assert.equal(againstCeiling(1_073_741_825, 1_073_741_824, "byte"), "Over by 1 byte");
  assert.equal(againstCeiling(null, 90), "Not measured");
  assert.equal(againstCeiling(0, 90), "Within ceiling · 0.0%");
});

test("cost totals count recorded values only and say how many jobs they cover", () => {
  assert.equal(costUnits(118_000), "0.118 units");
  assert.equal(costUnits(0), "0.000 units");
  assert.equal(costUnits(null), "Not measured");
  const cost = recordedTotal([118_000, 0, null, null, null, null]);
  assert.deepEqual(cost, { total: 118_000, jobs: 2 });
  assert.equal(percent(0.118, 0.5), "23.6%");
  const cpu = recordedTotal([41, 9, null, 6, null, null]);
  assert.equal(`${cpu.total} s (${jobsLabel(cpu.jobs)})`, "56 s (3 jobs)");
  const total = getScreen("bench").tables[0].rows.at(-1);
  assert.equal(total[2], "56 s (3 jobs)");
  assert.equal(total[5], "0.118 units (2 jobs)");
});

test("the default export is the spec's file: 1 project, 1 version and 6 jobs, no dataset rows, no receipt", () => {
  const file = buildExport({ projects: "PRJ-011 SME Credit Pilot", versions: "Selected version only · MDL-0012 v0.6 (draft)", format: "JSON file saved on this device" });
  assert.equal(file.fileName, "gefi-developer-work-PRJ-011-MDL-0012-v0.6-2026-12-01.json");
  assert.deepEqual(file.counts, { project: 1, "model version": 1, "training job": 6 });
  const body = JSON.parse(file.content);
  assert.equal(body.datasetRows, "not included");
  assert.match(body.notice, /no receipt/);
  assert.match(body.notice, /Demo fixture/);
});

test("CSV export escapes cells and carries the notice; both projects include the assignment", () => {
  const file = buildExport({ projects: "PRJ-011 and PRJ-014", versions: "Every version I can read in these projects", format: "CSV file saved on this device" }, true);
  assert.equal(file.mime, "text/csv");
  assert.match(file.fileName, /PRJ-011-PRJ-014-all-versions-2026-12-01\.csv$/);
  assert.match(file.content, /^# Demo fixture records/);
  assert.match(file.content, /kept list read before going offline/);
  assert.match(file.content, /TSK-0044/);
  const nonDraft = buildExport({ projects: "PRJ-011 SME Credit Pilot", versions: "Non-draft versions only", format: "JSON file saved on this device" });
  assert.equal(nonDraft.counts["training job"], undefined);
  assert.equal(nonDraft.counts["model version"], 3);
});

test("export refuses dataset rows with the field message", () => {
  const fields = getScreen("overview").fields;
  const errors = fieldErrors(fields, { xp: "PRJ-011 SME Credit Pilot", xv: "Selected version only · MDL-0012 v0.6 (draft)", xc: "Also include dataset rows", xf: "JSON file saved on this device" });
  assert.deepEqual(Object.keys(errors), ["xc"]);
  assert.match(errors.xc, /compute-only/);
});

const example = (screen) => Object.fromEntries(getScreen(screen).fields.map(([id, , , value]) => [id, value]));

test("every form's example values are valid and lead to the screen's saved state", () => {
  for (const key of SCREEN_KEYS) {
    const screen = getScreen(key);
    if (!screen.fields) continue;
    const outcome = formOutcome(key, screen.fields, example(key), screen.savedState);
    assert.deepEqual(outcome, { kind: "state", state: screen.savedState, saved: true }, key);
  }
});

test("cross-field refusals lead to the spec's states, not to a saved draft", () => {
  const submit = getScreen("submit");
  assert.equal(formOutcome("submit", submit.fields, { ...example("submit"), mv: "MDL-0007 v1.3 (deterministic)" }, "reviewed").state, "notrainable");
  assert.equal(formOutcome("submit", submit.fields, { ...example("submit"), ds: "DS-0111 v2 (currency EUR, model expects USD)" }, "reviewed").state, "refused");
  const deployed = formOutcome("submit", submit.fields, { ...example("submit"), mv: "MDL-0012 v0.5 (deployed, read only)" }, "reviewed");
  assert.deepEqual(Object.keys(deployed.errors), ["mv"]);
  const bad = formOutcome("submit", submit.fields, { ...example("submit"), lr: "0", rounds: "5", depth: "13", seed: "123456789" }, "reviewed");
  assert.deepEqual(Object.keys(bad.errors), ["lr", "rounds", "depth", "seed"]);
  const approve = getScreen("approve");
  assert.equal(formOutcome("approve", approve.fields, { ...example("approve"), who: "Kenji Mori (owner of this version)" }, "draft").state, "self");
  const build = getScreen("build");
  assert.equal(formOutcome("build", build.fields, { ...example("build"), data: "DS-0111 v2 (currency EUR vs USD expected)" }, "local").state, "incompatible");
  assert.deepEqual(Object.keys(formOutcome("build", build.fields, { ...example("build"), nm: "short" }, "local").errors), ["nm"]);
});

test("the coverage form fills in corrections and names the state", () => {
  const fields = getScreen("coverage").fields;
  const outside = formOutcome("coverage", fields, { ...example("coverage"), ts: "Jul 2022" }, "gap");
  assert.equal(outside.state, "outside");
  assert.equal(outside.values.ts, "Jan 2023");
  assert.equal(outside.values.wp, "Custom");
  const overlap = formOutcome("coverage", fields, { ...example("coverage"), hs: "Oct 2024" }, "gap");
  assert.equal(overlap.state, "overlap");
  assert.equal(overlap.values.hs, "Jul 2025");
});

test("board routes, kept query and state resolution", () => {
  assert.equal(new Set(Object.values(SCREEN_ROUTES)).size, SCREEN_KEYS.length);
  assert.equal(SCREEN_ROUTES.submit, "/deployments/jobs/new");
  assert.equal(SCREEN_ROUTES.live, "/deployments/production");
  assert.equal(screenHref("queue", "recovered", { project: "PRJ-011", version: "v0.6" }), "/deployments/jobs/mine?project=PRJ-011&version=v0.6&state=recovered");
  assert.deepEqual(keptQuery({ project: "PRJ-011", version: "<script>" }), { project: "PRJ-011" });
  assert.equal(isScreenKey("bench"), true);
  assert.equal(isScreenKey("nope"), false);
  const overview = getScreen("overview");
  assert.equal(resolveState(overview, undefined).state.key, "ready");
  assert.deepEqual([resolveState(overview, "made-up").state.key, resolveState(overview, "made-up").unknown], ["ready", true]);
  const signedOut = stateView(overview, resolveState(overview, "signedout").state);
  assert.deepEqual([signedOut.kv.length, signedOut.cards.length], [0, 0]);
});

test("every link in the board fixture points at a screen and an existing state", () => {
  for (const key of SCREEN_KEYS) {
    const screen = getScreen(key);
    const targets = [];
    for (const state of screen.states) {
      if (state.to) targets.push([state.to, state.toSt]);
      if (state.next) targets.push([key, state.next]);
      for (const card of state.cards ?? []) if (card.to) targets.push([card.to, card.st]);
      for (const row of state.rows ?? []) for (const cell of row) if (typeof cell === "object") targets.push([cell.to, cell.st]);
    }
    for (const card of screen.cards ?? []) if (card.to) targets.push([card.to, card.st]);
    for (const row of screen.rows ?? []) for (const cell of row) if (typeof cell === "object") targets.push([cell.to, cell.st]);
    for (const [, to, , st] of screen.actions) targets.push([to, st]);
    if (screen.savedState) targets.push([key, screen.savedState]);
    for (const [to, st] of targets) {
      assert.ok(isScreenKey(to), `${key} → ${to}`);
      if (st) assert.ok(getScreen(to).states.some((s) => s.key === st), `${key} → ${to}?state=${st}`);
    }
  }
});

test("the fixture says it is demo data and never claims a held function happened", () => {
  const text = JSON.stringify(SCREEN_KEYS.map(getScreen));
  assert.match(text, /Northwind Analytics \(demo\)/);
  assert.doesNotMatch(text, /@[a-z0-9-]+\.[a-z]/i); // no email addresses
  assert.doesNotMatch(text, /drive\.google|GeneratedArt/);
  const live = getScreen("live");
  assert.ok(live.gate, "production start and stop is a decision panel");
  assert.ok(live.states.every((state) => /If|Held/.test(state.title)));
});

test("every board route has a page file that git will commit (a route named after an ignored path never ships)", async () => {
  const { existsSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const app = new URL("../../app/(workspace)", import.meta.url).pathname;
  for (const route of Object.values(SCREEN_ROUTES)) {
    const file = `${app}${route}/page.tsx`;
    assert.ok(existsSync(file), `${route}: ${file} exists`);
    const ignored = spawnSync("git", ["check-ignore", "-q", file], { cwd: app });
    if (ignored.error) continue; // git is not installed here; the file check above still ran
    assert.notEqual(ignored.status, 0, `${route}: page file is git-ignored, so it would not be committed`);
  }
});

test("window tiles are worked out from the checked months and reproduce the spec's tiles", () => {
  const gap = getScreen("coverage").states.find((state) => state.key === "gap");
  const full = new Map(getScreen("coverage").kv);
  const tiles = new Map(windowTiles(FULL));
  assert.ok(gap);
  assert.equal(tiles.get("MDL-0012 window"), full.get("MDL-0012 window"));
  assert.equal(tiles.get("Labels matured by part"), full.get("Labels matured by part"));
  const preset = new Map(getScreen("coverage").states.find((state) => state.key === "preset").kv);
  const last36 = new Map(windowTiles(WINDOW_PRESETS["Last 36 months · Jul 2023 – Jun 2026"]));
  assert.equal(last36.get("MDL-0012 window"), preset.get("MDL-0012 window"));
  assert.equal(last36.get("Labels matured in window"), preset.get("Labels matured in window"));
  const matured = new Map(windowTiles(WINDOW_PRESETS["Matured labels only · Jan 2023 – Nov 2025 (35 months)"]));
  assert.equal(matured.get("Labels matured by part"), "Training 24 of 24 · validation 6 of 6 · held-out 5 of 5 · comparison possible");
  assert.equal(windowTiles({ ...FULL, ts: "Jul 2022" }), null);
});

test("a checked Last 36 months window leads to the Preset applied state; other windows to Gap found", () => {
  const fields = getScreen("coverage").fields;
  const values = { ...example("coverage"), wp: "Custom", ...WINDOW_PRESETS["Last 36 months · Jul 2023 – Jun 2026"] };
  assert.deepEqual(formOutcome("coverage", fields, values, "gap"), { kind: "state", state: "preset", saved: true });
  const matured = { ...example("coverage"), ...WINDOW_PRESETS["Matured labels only · Jan 2023 – Nov 2025 (35 months)"] };
  assert.equal(formOutcome("coverage", fields, matured, "gap").state, "gap");
});

test("ledgers follow the state: hidden without a session, grant or job; event log as of the state; withheld values", () => {
  const state = (screen, key) => getScreen(screen).states.find((s) => s.key === key);
  const overview = getScreen("overview");
  assert.equal(stateTables(overview, state("overview", "ready")).length, 1);
  assert.equal(stateTables(overview, state("overview", "signedout")).length, 0);
  assert.equal(stateTables(overview, state("overview", "denied")).length, 0);
  const queue = getScreen("queue");
  assert.equal(stateTables(queue, state("queue", "empty")).length, 0);
  const retryLog = stateTables(queue, state("queue", "retry"))[0].rows;
  assert.equal(retryLog.at(-1)[0], "12:01:03");
  // The exhausted chart (…, Evaluating 43 s) is exactly what its event log gives: 82 + 43 = 125 s.
  const exhausted = state("queue", "exhausted");
  const log = stateTables(queue, exhausted)[0].rows.map(([time, attempt, stage]) => ({ time, attempt, stage }));
  const seconds = stageDurations(log).slice(0, -1).map((s) => s.seconds);
  assert.deepEqual(seconds, exhausted.chart.series[0].values);
  assert.equal(seconds.reduce((sum, value) => sum + value, 0), 125);
  const monitor = getScreen("monitor");
  const withheld = stateTables(monitor, state("monitor", "withheld"))[0].rows.map((row) => row[1]);
  assert.deepEqual(withheld.slice(0, 3), ["Withheld", "Withheld", "Withheld"]);
  assert.ok(withheld.slice(3).every((value) => value.startsWith("Unknown")));
  assert.ok(!JSON.stringify(withheld).includes("3,412"));
});

test("the board does not say the live workspace cannot run a runway projection", () => {
  const text = JSON.stringify(SCREEN_KEYS.map(getScreen));
  assert.doesNotMatch(text, /Running or activating a model is not offered here/);
  assert.match(text, /In the live workspace, a runway projection runs only when a person asks for it\./);
});
