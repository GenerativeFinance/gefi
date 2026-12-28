// #1261: builds the venture round pack board's data and tables from the executed Northwind fixture, so every figure
// on the board has a JSON path behind it. The fixture itself comes from evaluation/northwind_vc_fixture.py.
//   node --import ./scripts/ts-extension-hook.mjs scripts/venture-round-pack-board.mjs --write | --check
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatMinor, ratioText } from "../src/lib/m8/report-format.ts";
import { vcRefusal } from "../src/lib/m8/vc-valuation-refusals.ts";
import { fill, table } from "./run-record-board.mjs";

const platform = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, platform), "utf8");
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const FOLDER = "docs/design/g11-workbench/data/";
export const FIXTURE = `${FOLDER}northwind-vc.json`;
export const DATA = `${FOLDER}g11-venture-round-pack.json`;
/** Every generated table cell of this board that prints a percentage or amount, whole, so a number alone traces nothing. */
export const VALUES = `${FOLDER}g11-venture-round-pack.figures.json`;
export const DIGESTS = `${FOLDER}DIGESTS.sha256`;
export const BOARD = "docs/design/g11-workbench/g11-venture-round-pack.md";
const STUDY = "apps/web/src/lib/m8/vc-valuation-evidence.json";
const MISSING = "Not in the fixture file";

/** Reads "a.b[0].c" from an object. Absent is an error: the board never shows a figure it cannot trace. */
export function at(root, path) {
  const value = path.split(/\.|\[|\]\.?/).filter(Boolean).reduce((node, key) => node?.[key], root);
  if (value === undefined) throw new Error(`${path} is not in the source file`);
  return value;
}

const money = (v) => (v === null ? "Undefined" : formatMinor(v, 2, "USD"));
/** An exact amount is a fraction of a minor unit: divide, then round half to even as GF-M32 does. */
export const exactMoney = ({ numerator, denominator }) => {
  const n = BigInt(numerator), d = BigInt(denominator);
  if (d <= 0n) throw new Error("an exact amount needs a positive denominator");
  const size = n < 0n ? -n : n, twice = 2n * (size % d);
  const whole = size / d + (twice > d || (twice === d && (size / d) % 2n === 1n) ? 1n : 0n);
  return money(String(n < 0n ? -whole : whole));
};
const share = (v) => (v === null ? "Undefined" : `${ratioText((100n * BigInt(v.numerator)).toString(), v.denominator)}% (${v.numerator}/${v.denominator})`);
const multiple = (ppm) => `${ratioText(String(ppm), "1000000").replace(/\.0$/, "")}×`;
const points = (ppm) => `${ratioText(String(ppm), "10000").replace(/\.0$/, "")}%`;
const crossing = (v) => (v.status === "not_reached" ? "Not reached" : v.date);
const months = (v) => (v.status === "finite" ? `${ratioText(v.numerator, v.denominator)} months` : "Unbounded");
const same = (v) => String(v);

const BASE = "results.valuation.base";
const RUNWAY = "results.runway.comparison";
/** [screen, label, "You edit" | "Calculated", path, format, provenance hint] */
const FIGURES = [
  ["G11-S20", "Investment", "You edit", `${BASE}.input.investmentMinor`, money, "Amount offered in this round"],
  ["G11-S20", "Exit metric (revenue)", "You edit", `${BASE}.input.exitMetricMinor`, money, "Your assumption for the exit year"],
  ["G11-S20", "Exit multiple", "You edit", `${BASE}.input.exitMultiplePpm`, multiple, "Your assumption; no market data is read"],
  ["G11-S20", "Net debt at exit", "You edit", `${BASE}.input.exitNetDebtMinor`, money, "Negative means net cash"],
  ["G11-S20", "Valuation date", "You edit", `${BASE}.input.valuationDate`, same, "Date of this round"],
  ["G11-S20", "Exit date", "You edit", `${BASE}.input.exitDate`, same, "Must follow every future round"],
  ["G11-S20", "Target multiple", "You edit", `${BASE}.input.target.valuePpm`, multiple, "Fixed multiple; takes no day count"],
  ["G11-S20", "First future round, date", "You edit", `${BASE}.input.dilutionRounds[0].date`, same, "Also the next round in the runway panel"],
  ["G11-S20", "First future round, dilution", "You edit", `${BASE}.input.dilutionRounds[0].dilutionPpm`, points, "Share sold in that round"],
  ["G11-S20", "Second future round, date", "You edit", `${BASE}.input.dilutionRounds[1].date`, same, "In date order"],
  ["G11-S20", "Second future round, dilution", "You edit", `${BASE}.input.dilutionRounds[1].dilutionPpm`, points, "Share sold in that round"],
  ["G11-S21", "Retained after the first round", "Calculated", `${BASE}.output.dilutionPath[0].retention`, share, "GF-M32"],
  ["G11-S21", "Retained after the second round", "Calculated", `${BASE}.output.dilutionPath[1].retention`, share, "GF-M32"],
  ["G11-S22", "Exit enterprise value", "Calculated", `${BASE}.output.exitEnterpriseValueExactMinor`, exactMoney, "Exit metric × exit multiple"],
  ["G11-S22", "Exit equity value", "Calculated", `${BASE}.output.exitEquityValueExactMinor`, exactMoney, "Enterprise value less net debt, not below zero"],
  ["G11-S22", "Implied post-money", "Calculated", `${BASE}.output.impliedPostMoneyMinor`, money, "GF-M32"],
  ["G11-S22", "Implied pre-money", "Calculated", `${BASE}.output.impliedPreMoneyMinor`, money, "Post-money less the investment"],
  ["G11-S22", "Ownership needed now", "Calculated", `${BASE}.output.requiredCurrentOwnership`, share, "Investment ÷ post-money"],
  ["G11-S22", "Ownership needed at exit", "Calculated", `${BASE}.output.requiredExitOwnership`, share, "After every future round"],
  ["G11-S24", "Opening cash", "You edit", "results.runway.base.input.cash.openingCashMinor", money, "Balance on the start date"],
  ["G11-S24", "Monthly receipts, first month", "You edit", "results.runway.base.input.cash.monthlyReceiptsMinor", money, "Collected after the delay you enter"],
  ["G11-S24", "Monthly payments", "You edit", "results.runway.base.input.cash.monthlyPaymentsMinor", money, "Paid at month end"],
  ["G11-S24", "Monthly receipts growth", "You edit", "results.runway.base.input.cash.growthPpm", points, "Per month"],
  ["G11-S24", "Collection delay", "You edit", "results.runway.base.input.cash.collectionDelayDays", (v) => `${v} days`, "Between earning and receiving cash"],
  ["G11-S24", "First hire, start date", "You edit", "results.runway.base.input.hires[0].startDate", same, "Prorated in the starting month"],
  ["G11-S24", "First hire, monthly cost", "You edit", "results.runway.base.input.hires[0].monthlyCostMinor", money, "Paid at month end"],
  ["G11-S24", "Second hire, start date", "You edit", "results.runway.base.input.hires[1].startDate", same, "Prorated in the starting month"],
  ["G11-S24", "Second hire, monthly cost", "You edit", "results.runway.base.input.hires[1].monthlyCostMinor", money, "Paid at month end"],
  ["G11-S24", "Cash floor", "You edit", "results.runway.base.input.cash.thresholdMinor", money, "The balance you want to stay above"],
  ["G11-S24", "Static runway", "Calculated", `${RUNWAY}.staticRunway`, months, "Leaves out growth, hiring and funding"],
  ["G11-S24", "Zero-cash date", "Calculated", `${RUNWAY}.zeroCashCrossing`, crossing, "Within the projected months only"],
  ["G11-S24", "First date below the cash floor", "Calculated", `${RUNWAY}.thresholdCrossing`, crossing, "GF-M38"],
  ["G11-S24", "Next round", "You edit", `${RUNWAY}.nextRoundDate`, same, "The first future round above"],
  ["G11-S24", "Projection ends before", "Calculated", `${RUNWAY}.horizonEndExclusive`, same, "Nothing is known after this date"],
  ["G11-S24", "Age of the cash balance", "Calculated", `${RUNWAY}.dataFreshness.ageDays`, (v) => `${v} days`, "Start date less the date you observed it"],
];

/** The page's own messages for reasons outside vc-valuation-refusals.ts. The board test compares them with the page. */
const PAGE_MESSAGES = {
  no_exit_equity: ["inconclusive", "Net debt at exit is at least the exit enterprise value, so nothing is left for shareholders. Valuation and ownership are undefined."],
  WHOLE_365_DAY_YEARS_REQUIRED: ["failed", "An annual target needs a whole number of 365-day years between the valuation and exit dates. This case produced no valuation."],
  DILUTION_LIMIT: ["failed", "There are more future rounds than the model accepts. This case produced no valuation."],
  FUTURE_OBSERVATION: ["failed", "The cash balance is dated after the start date. This case produced no runway."],
  STALE_INPUT: ["failed", "The cash balance is older than the age you allow. This case produced no runway."],
  stale_source_observation: ["passed", "The cash balance is older than the age you allow. The runway is shown with this warning because you chose to continue."],
};
const FIELD = {
  "full-future-dilution": "the round that sells everything", "ownership-above-100": "investment", "dilution-after-exit": "the round after exit",
  "fixed-multiple-with-day-count": "target", "annual-target-part-year": "exit date", "zero-exit-equity": "net debt at exit",
  "too-many-rounds": "the last round added", "future-dated-input": "observation date", "stale-input-blocked": "observation date", "stale-input-warned": "observation date",
};

function refusal(group, index, item) {
  const output = item.output;
  const code = output.errorCode ?? output.reason ?? (output.feasibility === "infeasible_ownership_above_one" ? output.feasibility : null) ?? output.warnings?.[0];
  if (!code) throw new Error(`${item.id} has no refusal reason`);
  const known = vcRefusal(code), onPage = PAGE_MESSAGES[code];
  if (!known && !onPage) throw new Error(`${code} has no message`);
  const kept = output.impliedPreMoneyMinor ? `Pre-money ${money(output.impliedPreMoneyMinor)}; ownership needed now ${share(output.requiredCurrentOwnership)}` : "No value is shown";
  return {
    id: `G11-S2${group === "runway" ? 4 : 2}.${item.id.replaceAll("-", "")}`, case: item.id, code, fileState: item.state,
    runStatus: known?.runStatus ?? onPage[0], rule: item.rule, message: known?.message ?? onPage[1],
    messageSource: known ? "vc-valuation-refusals.ts" : code === "stale_source_observation" ? "round-pack-view.tsx" : "round-pack-results.ts", shown: item.id === "stale-input-warned" ? "The runway panel, with the warning first" : kept,
    focus: FIELD[item.id], path: `results.${group}.cases[${index}]`,
  };
}

/** [id, state, shown when, message, main action] */
const OTHER = [
  ["G11-S20.empty", "Nothing entered", "first visit", "Enter the round to see a value. No example figures are filled in for you.", "Enter the investment"],
  ["G11-S20.changed", "Inputs changed", "an input differs from the calculated run", "These results are from before your last change.", "Calculate again"],
  ["G11-S20.reopened", "Earlier run reopened", "opened from a run record", "You are viewing a stored run. Its inputs cannot be edited.", "Copy these inputs to a new round"],
  ["G11-S22.computed", "Calculated", "file state `computed`, feasible", "The figures above, with the model version and run record.", "Open the run record"],
  ["G11-S22.loading", "Calculating", "request in flight", "Calculating the round.", "Stop waiting"],
  ["G11-S22.failedrun", "Failed run kept", "run status `failed`", "The run failed: <recorded reason>. Your inputs are kept.", "Open the run record"],
  ["G11-S22.unavailable", "Unavailable", "no answer from the service", "The model service did not answer; nothing is shown in its place. Your inputs are kept.", "Try the same request again"],
  ["G11-S23.notrun", "Cell not run", "no run id for the cell", "Not run", "Run this cell"],
  ["G11-S24.datesdiffer", "Dates differ", "the two runs date the next round differently", "These two runs use different dates for the next round, so they are not compared.", "Use the round date from the valuation"],
  ["G11-S24.sameday", "Same day", "zero-cash date equals the next round", "Cash runs out on the day of the next round. This page does not say whether that is enough.", "Review the payment dates"],
  ["G11-S24.beyond", "Round after the projection", "no zero-cash date, and the next round on or after the projection's end", "The projection ends before the next round, so it cannot say whether cash lasts.", "Lengthen the projection"],
  ["G11-S26.notready", "Cannot send yet", "a result is missing, refused or out of date", "Calculate both parts before sending for review.", "Go to the part that needs work"],
  ["G11-S20.noaccess", "No current access", "project not in the session's grants", "You do not have access to this project now. No figures are shown.", "Ask a project owner"],
  ["G11-S20.signin", "Session ended", "service answers 401", "Your session has ended. Sign in to continue.", "Sign in again"],
];

export function build() {
  const text = read(FIXTURE), source = JSON.parse(text), study = JSON.parse(read(STUDY));
  const grid = at(source, "results.valuation.grid");
  const outcome = at(source, `${RUNWAY}.outcome`);
  if (outcome !== "reaches_next_round") throw new Error("the board's runway sentence no longer matches the fixture outcome");
  return {
    identity: `${source.label}: ${source.case} / ${source.project.id} ${source.project.name}`,
    meta: { g: "G11", title: "Venture round pack", issues: ["#1261", "#1294", "#1260", "#145", "#113"], route: "/venture-round-pack?project=<project id>",
      generatedBy: "apps/web/scripts/venture-round-pack-board.mjs", fixture: FIXTURE, fixtureSha256: sha256(text), fixtureOutputSha256: source.outputSha256 },
    datasetStatement: source.datasetStatement, runRecordLabel: source.runRecordLabel,
    figures: FIGURES.map(([screen, label, kind, path, format, hint]) => ({ screen, label, kind, text: format(at(source, path)), path, hint })),
    grid: {
      multiples: grid.exitMultiplePpm.map(multiple), roundCounts: grid.roundCounts,
      cells: grid.cells.map((cell, i) => ({ multiple: multiple(cell.exitMultiplePpm), rounds: cell.roundCount, base: cell.baseCase, preMoney: money(cell.output.impliedPreMoneyMinor),
        run: cell.storedRunId ?? source.runRecordLabel, path: `results.valuation.grid.cells[${i}].output.impliedPreMoneyMinor` })),
    },
    runwaySentence: `Cash does not reach zero before the next round on ${at(source, `${RUNWAY}.nextRoundDate`)}. It falls below your floor on ${crossing(at(source, `${RUNWAY}.thresholdCrossing`))}.`,
    referenceCheck: { label: "GeFi reference check", studyId: study.study, status: study.experimentStatus, checks: study.checks, executions: study.executions, origin: "Synthetic fixture", source: STUDY },
    states: [
      ...source.results.valuation.cases.map((c, i) => refusal("valuation", i, c)),
      ...source.results.runway.cases.map((c, i) => refusal("runway", i, c)),
      ...OTHER.map(([id, name, condition, message, action]) => ({ id, name, condition, message, action })),
    ],
    missing: MISSING,
  };
}

export function tables(data) {
  const refusals = data.states.filter((s) => s.code), others = data.states.filter((s) => !s.code);
  const cell = (m, r) => { const c = data.grid.cells.find((x) => x.multiple === m && x.rounds === r); return c.base ? `**${c.preMoney}** (base case)` : c.preMoney; };
  const reference = data.referenceCheck;
  return {
    figures: table(["Screen", "Field", "Kind", "Value", "Path in `northwind-vc.json`", "Hint"], data.figures.map((f) => [f.screen, f.label, f.kind, f.text, `\`${f.path}\``, f.hint])),
    grid: table(["Exit multiple", ...data.grid.roundCounts.map((r) => `${r} future round${r === 1 ? "" : "s"}`)], data.grid.multiples.map((m) => [m, ...data.grid.roundCounts.map((r) => cell(m, r))])),
    refusals: table(["State ID", "Rule", "Code", "Run status", "Message", "Still shown", "Focus goes to", "Message source"], refusals.map((s) => [`\`${s.id}\``, s.rule, `\`${s.code}\``, s.runStatus, s.message, s.shown, s.focus, s.messageSource])),
    states: table(["State ID", "State", "Shown when", "Message", "Main action"], others.map((s) => [`\`${s.id}\``, s.name, s.condition, s.message, s.action])),
    runway: `> ${data.runwaySentence}`,
    reference: table(["Label", "Study", "Outcome", "Counts", "Origin"], [[reference.label, `\`${reference.studyId}\``, reference.status, `${reference.checks} reference checks, ${reference.executions} executions`, reference.origin]]),
  };
}

export function figureCells(data) {
  const cells = Object.values(tables(data)).flatMap((block) => block.split("\n")).filter((line) => line.startsWith("|"))
    .flatMap((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  return [...new Set(cells.filter((cell) => /\d ?%|USD ?[−-]?\d/.test(cell)))].sort();
}

export function outputs() {
  const data = build();
  const values = `${JSON.stringify({ board: BOARD, cells: figureCells(data) }, null, 1)}\n`;
  // ci/design_claims.py accepts a figure on this board only when its whole cell is in a file listed here with a matching digest.
  const digests = `${sha256(values)}  ${VALUES.slice(FOLDER.length)}\n`;
  return { [DATA]: `${JSON.stringify(data, null, 1)}\n`, [VALUES]: values, [DIGESTS]: digests, [BOARD]: fill(read(BOARD), tables(data)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = outputs();
  if (process.argv.includes("--write")) for (const [path, text] of Object.entries(want)) writeFileSync(new URL(path, platform), text);
  else {
    const stale = Object.entries(want).filter(([path, text]) => { try { return read(path) !== text; } catch { return true; } }).map(([path]) => path);
    if (stale.length) { console.error(`Stale: ${stale.join(", ")}. Run with --write.`); process.exit(1); }
    console.log("The venture round pack board matches its fixture.");
  }
}
