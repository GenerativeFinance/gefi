import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TONE_STYLE } from "../../components/site/model-evidence.ts";
import { SAMPLE_EVALUATION } from "../m8/model-results.ts";
import { runRecords } from "../m8/model-register-record.ts";
import { INVENTORY } from "./inventory.ts";
import { selectRows, tableOf } from "./model-chart.ts";
import { CHART_MODELS, loadModelCharts } from "./model-charts/index.ts";
import { CHIP_TONES, MODEL_EVIDENCE_REGISTER, modelEvidenceFor } from "./model-evidence.ts";
import leads from "./model-leads.json" with { type: "json" };
import { CASE_CHARTS, MADE_UP_DATA, NO_TEST, ORIGIN_NOT_STATED, PASSED_MEANS, passedMeans, viewsSentence } from "./model-measure.ts";
import { EXAMPLE_ANCHOR, MODEL_PARTS, SAMPLE_ANCHOR, TONE_ICONS, VALUE_LENGTH, asSentence, partAnchor, shortValue, withoutReferences } from "./model-page-parts.ts";
import {
  ACTION_STATES, INTENDED, LEAD_LENGTH, SHORT_LEAD_LENGTH, NO_QUESTION, USE_UNKNOWN, loadModelPage, mainLinkOf, modelActions, openingOf, testIdOf,
} from "./model-page-view.ts";

const ADDRESSES = ["public", "workspace"];
const pages = {};
for (const address of ADDRESSES) pages[address] = await Promise.all(INVENTORY.map((entry) => loadModelPage(entry.sourceSlug, address)));
const every = [...pages.public, ...pages.workspace];
const page = (id, address = "workspace") => pages[address].find(({ record }) => record.id === id);
const anchors = new Set([...MODEL_PARTS.map(({ id }) => `#${partAnchor(id)}`), `#${EXAMPLE_ANCHOR}`, `#${SAMPLE_ANCHOR}`]);

/** One or more whole sentences: a capital at the start, a full stop at the end, no code and no empty place. */
const plain = (text, at) => {
  assert.match(text, /^["“]?[A-Z0-9][^\n]*[.?!…]$/, `${at}: ${text}`);
  assert.doesNotMatch(text, /undefined|null|NaN|\[object|_|platform\/|#\d/, `${at}: ${text}`);
};

test("each of the 92 models has one page view on both addresses, and a key can be a slug, a public slug or a model id", async () => {
  assert.equal(INVENTORY.length, 92);
  assert.equal(new Set(pages.public.map(({ record }) => record.id)).size, 92);
  for (const key of ["startup-runway-tracker", "cash-flow-runway", "GF-M38"]) assert.equal((await loadModelPage(key, "public")).record.id, "GF-M38");
  await assert.rejects(loadModelPage("no-such-model", "public"), /model_page_model_unknown:no-such-model/);
});

test("the first screen answers with a question or a marked summary, up to three outputs, one use answer and the evidence of the register", () => {
  for (const { address, record, lead, summaryFirst, outputs, use, answer, measured, passed } of every) {
    const at = `${record.id} ${address}`;
    assert.ok(lead.text.length <= LEAD_LENGTH + 2, at);
    assert.ok(lead.whole === null || (lead.text.endsWith("\u00a0…") && lead.whole.startsWith(lead.text.slice(0, -2)) && lead.whole.length > (summaryFirst ? SHORT_LEAD_LENGTH : LEAD_LENGTH)), at);
    // A recorded purpose that asks nothing stands one step away, and the written summary leads.
    const asks = record.question.state === "recorded" && record.question.main.text.includes("?");
    assert.deepEqual(lead.purpose?.text ?? null, record.question.state === "recorded" && !asks ? record.question.main.text : null, at);
    if (asks) assert.deepEqual([lead.kind, lead.whole ?? lead.text], ["question", record.question.main.text], at);
    else assert.deepEqual([lead.kind, lead.whole ?? lead.text, lead.note], ["summary", leads[record.slug], `${NO_QUESTION} ${INTENDED}`], at);
    plain(lead.note, at);

    if (record.outputs.state === "absent") assert.deepEqual(outputs, { fields: [], note: record.outputs.sentence });
    else {
      assert.deepEqual(outputs.fields.map(({ label }) => label), record.outputs.main.slice(0, 3).map(({ label }) => label), at);
      assert.ok(outputs.fields.length > 0 && outputs.fields.every(({ unit }) => unit.length > 2), at);
      assert.equal(outputs.note === null, record.outputs.state === "declared", at);
    }
    if (outputs.note) plain(outputs.note, at);

    assert.match(use.answer, /^(No|Yes)\b.*\.$/, at);
    plain(use.text, at);

    const evidence = modelEvidenceFor(record.slug);
    assert.deepEqual([answer.label, answer.tone, `Recorded evidence: ${answer.label}. ${answer.sentence}`], [evidence.headline.label, evidence.headline.tone, evidence.sentence], at);
    const count = (outcome) => measured.tests.filter((item) => item.outcome === outcome).length;
    if (measured.tests.length === 0) assert.equal(answer.tests, NO_TEST, at);
    else for (const outcome of ["failed", "inconclusive", "passed"]) {
      const shown = new RegExp(`\\b(\\d+) ${outcome}\\b`).exec(answer.tests)?.[1];
      assert.equal(Number(shown ?? 0), count(outcome), `${at}: ${answer.tests}`);
    }
    // What did not pass is read first, and "passed" is explained wherever it stands.
    if (count("failed") + count("inconclusive") > 0) assert.match(answer.tests, /: \d+ (failed|inconclusive)\b/, at);
    assert.equal(answer.passed, count("passed") > 0 || answer.tone === "passed" ? passed : null, at);
    // The register admits nothing, while a stored test passed.
    assert.equal(answer.stored !== null, evidence.headline.tone === "absent" && count("passed") > 0, at);
    if (answer.stored) assert.match(answer.stored, /not yet part of the register’s evidence\.$/, at);
  }
});

test("there is one main link, chosen by the first rule that applies, and its target exists", () => {
  const kinds = {};
  for (const { address, record, main, other, views, entry } of every) {
    const at = `${record.id} ${address}`;
    (kinds[main.kind] ??= new Set()).add(record.id);
    assert.ok(main.href.startsWith("#") ? anchors.has(main.href) : ["/explore/models/cash-flow-runway#try", SAMPLE_EVALUATION.href].includes(main.href), `${at}: ${main.href}`);
    assert.equal(main.kind === "results", views.length > 0 && !["run", "sample"].includes(entry.availability), at);
    assert.equal(other.href, address === "public" ? `/models/${record.slug}` : `/explore/models/${entry.slug}`, at);
  }
  assert.deepEqual([...kinds.calculator], ["GF-M38"]);
  assert.deepEqual([...kinds.sample], ["GF-M06"]);
  assert.equal(page("GF-M06", "public").main.href, `#${SAMPLE_ANCHOR}`);
  assert.equal(page("GF-M06").main.href, SAMPLE_EVALUATION.href);
  // Without rows the page leads to the worked example, then to the method, then to what is missing.
  const none = { ...page("GF-M10"), views: [] };
  const absent = { state: "absent", sentence: "Nothing is recorded." };
  assert.deepEqual([mainLinkOf(none).kind, mainLinkOf(none).href], ["example", `#${EXAMPLE_ANCHOR}`]);
  assert.equal(mainLinkOf({ ...none, record: { ...none.record, example: absent } }).kind, "method");
  assert.deepEqual(mainLinkOf({ ...none, record: { ...none.record, example: absent, method: absent } }), { kind: "missing", label: "Read what is missing", href: `#${partAnchor("limits")}` });
  assert.equal(page("GF-M76").main.kind, "method");
});

test("every part that no record holds has one plain sentence", () => {
  for (const { address, record, views, noViews, measured, run, register } of every) {
    const at = `${record.id} ${address}`;
    for (const name of ["version", "question", "outputs", "inputs", "method", "example", "units", "period", "rounding", "missingValues", "allowedUse", "prohibitedUse", "limits", "checks"])
      if (record[name].state === "absent") plain(record[name].sentence, `${at} ${name}`);
    for (const side of [record.outputs, record.inputs]) if (side.state === "names_only") plain(side.sentence, at);
    assert.equal(noViews === null, views.length > 0, at);
    if (noViews) plain(noViews, at);
    for (const set of [measured.accuracy, measured.portfolio, measured.speed]) {
      assert.equal(set.absence === null, set.state === "measured", at);
      if (set.absence) { plain(set.absence.sentence, at); plain(set.absence.reason, at); }
    }
    for (const sentence of [...measured.people.sentences, run.sentence, ...runRecords(register).missing]) plain(sentence, at);
  }
  assert.deepEqual(pages.public.filter(({ views }) => views.length === 0).map(({ record }) => record.id), pages.public.map(({ record }) => record.id).filter((id) => !CHART_MODELS.includes(id)));
});

test("a recorded test has one name on the whole page, and two tests never share one", async () => {
  let renamed = 0;
  for (const { record, views, measured } of pages.workspace) {
    const names = new Map(measured.tests.map(({ id, name }) => [id, name]));
    const ids = [...names.keys()];
    assert.equal(ids.length, measured.tests.length, record.id);
    assert.equal(new Set(names.values()).size, ids.length, `${record.id}: two tests share a name`);
    // A test with nothing but an id starts with its kind in words.
    for (const [id, name] of names) assert.match(name, /^[A-Z][a-z]+[ -]/, `${record.id}: ${id}: ${name}`);
    for (const { measures } of [measured.accuracy, measured.portfolio, measured.speed]) for (const { test: { id, name } } of measures) assert.equal(name, names.get(id), `${record.id}: ${id}`);
    const recorded = (await loadModelCharts(record.id))?.views ?? [];
    assert.equal(recorded.length, views.length, record.id);
    views.forEach((view, index) => {
      const own = recorded[index], id = testIdOf(view, ids);
      if (id === null) {
        assert.deepEqual(view, own, record.id);
        assert.ok(![...names.values()].includes(view.test.name), `${record.id}: ${view.id} looks like a recorded test`);
      } else {
        assert.equal(view.test.name, names.get(id), `${record.id}: ${view.id}`);
        if (view.test.name !== own.test.name) renamed += 1;
      }
      // Only the name and the note may differ from the file.
      assert.deepEqual({ ...view, test: { ...view.test, name: "", note: "" } }, { ...own, test: { ...own.test, name: "", note: "" } });
      assert.ok(view.test.note === own.test.note || view.test.note === `Run shown here: ${own.test.name}.${own.test.note ? ` ${own.test.note}` : ""}`, `${record.id}: ${view.id}`);
    });
  }
  assert.ok(renamed > 0);
});

test("a view of another run of the same test says which run it shows and keeps that run's outcome", () => {
  const notes = pages.workspace.flatMap(({ record, views }) => views.filter(({ test: { note } }) => note?.startsWith("Run shown here: "))
    .map(({ id, test: { note, outcome } }) => [record.id, id, outcome, note.slice(0, note.indexOf(".") + 1)]));
  assert.deepEqual(notes, [
    ["GF-M51", "difference-by-market", "inconclusive", "Run shown here: First run on other made-up markets."],
    ["GF-M51", "difference-by-market-without-trend", "inconclusive", "Run shown here: First run on other made-up markets."],
    ["GF-M68", "index-first-attempt", "failed", "Run shown here: Replay of made-up share prices with their publication dates, first attempt."],
    ["GF-M75", "three-ways-in-practice", "passed", "Run shown here: Practice run before the test of trading costs."],
  ]);
  for (const { test: { name } } of page("GF-M68").views) assert.equal(name, "Replay of made-up share prices with their publication dates");
});

test("the sentence above the charts counts views and never calls them tests", () => {
  for (const { record, views } of pages.public.filter((item) => item.views.length > 1)) {
    const text = viewsSentence(views.map(({ test: { outcome } }) => outcome)), at = `${record.id}: ${text}`;
    assert.match(text, new RegExp(`^${views.length} views of recorded rows\\. .+\\. Several views can show the same test\\.$`), at);
    assert.doesNotMatch(text, /tests behind|\d+ (?:tests?|failed|passed)\b/, at);
    const counts = [...text.matchAll(/(\d+) shows? /g)].map(([, count]) => Number(count));
    if (counts.length > 0) assert.equal(counts.reduce((sum, count) => sum + count, 0), views.length, at);
    assert.equal(/a test that failed/.test(text), views.some((view) => view.test.outcome === "failed"), at);
  }
});

test("every chart belongs to a listed test, or its record is named beside the tests", () => {
  const named = pages.public.filter(({ chartOnly }) => chartOnly.length > 0);
  assert.deepEqual(named.map(({ record }) => record.id), ["GF-M03", "GF-M11", "GF-M26", "GF-M29", "GF-M32", "GF-M38"]);
  // The study that chose pairs keeps its name in its files, without the word "study".
  const pairs = page("GF-M57", "public");
  for (const view of pairs.views) assert.notEqual(testIdOf(view, pairs.measured.tests.map(({ id }) => id)), null, view.id);
  assert.deepEqual(page("GF-M38").chartOnly.map(({ name }) => name), ["Fixed cases for the code of this model, not for the public calculator"]);
});

test("passed tests are called made-up only where the record says so", () => {
  assert.equal(passedMeans([MADE_UP_DATA]), PASSED_MEANS);
  assert.doesNotMatch(passedMeans([ORIGIN_NOT_STATED]), /made/);
  assert.match(passedMeans([MADE_UP_DATA, ORIGIN_NOT_STATED]), /Some are made up, and for others the record does not state the origin\./);
  assert.match(page("GF-M24").passed, /does not state the origin/);
  assert.match(page("GF-M38").passed, /does not state the origin/);
  assert.equal(page("GF-M06").passed, PASSED_MEANS);
});

test("a missing measure does not deny a chart of the page that shows such values", () => {
  for (const [id, kinds] of Object.entries(CASE_CHARTS)) for (const [kind, view] of Object.entries(kinds)) {
    const { measured, views } = page(id);
    assert.ok(views.some((item) => item.id === view), `${id}: ${view}`);
    assert.equal(measured[kind].absence.chart, view, id);
    assert.doesNotMatch(measured[kind].absence.reason, /None of them records|No committed record holds/, id);
  }
  for (const { record, measured, views } of pages.public) if (measured.portfolio.state === "not_measured" && !measured.portfolio.absence.chart && !["GF-M66", "GF-M69", "GF-M74"].includes(record.id))
    for (const view of views) assert.doesNotMatch(view.title, /\b(?:gains?|loss(?:es)?|returns?|profit)\b/i, `${record.id} ${view.id}`);
});

test("a long number is cut and never rounded, and a value that could be misread is shown in full", () => {
  for (const [text, short] of [
    ["0.123456789012345", "0.123456789…"], ["-0.12345678901234", "-0.12345678…"], ["16.98765432109", "16.98765432…"], ["0.9999999999999999", "0.999999999…"],
    ["0.1234567890", null], ["123456789012345", null], ["1234567890123.45", null], ["0.00000000000123", null], ["0.0000000012345", "0.000000001…"],
    ["1.234567890123e-7", null], ["123456789/987654321", null], ["a long word of many letters", null], ["2026-12-04T00:00:00Z", null], ["", null],
  ]) assert.equal(shortValue(text), short, text);
  let cut = 0, whole = 0;
  const check = (text) => {
    const short = shortValue(text);
    if (short === null) { whole += 1; return; }
    cut += 1;
    assert.ok(text.startsWith(short.slice(0, -1)) && short.endsWith("…") && short.length === VALUE_LENGTH && text.length > VALUE_LENGTH, `${text}: ${short}`);
    assert.ok(/[1-9]/.test(short) && /\.\d/.test(short) && !/e/i.test(text), `${text}: ${short}`);
  };
  for (const { record, views, measured } of pages.workspace) {
    for (const view of views) for (const row of tableOf(selectRows(view, { series: view.series.map(({ id }) => id) })).rows) row.forEach(check);
    for (const { measures } of [measured.accuracy, measured.portfolio, measured.speed])
      for (const { rows } of measures) for (const { figures } of rows) for (const { value, range } of figures) [value, range?.low, range?.high].forEach((text) => text && check(text));
    if (record.example.state === "recorded") for (const row of [...record.example.inputs, ...record.example.outputs]) (row.form === "value" ? [row.value] : row.form === "list" ? row.values : []).forEach((text) => text && check(text));
  }
  assert.ok(cut > 100 && whole > 100, `${cut} cut, ${whole} whole`);
});

test("a long question is cut after a sentence or a word, with its whole text one step away", () => {
  assert.equal(openingOf("Short."), null);
  assert.equal(openingOf("One sentence that is long enough. Another sentence that does not fit any more.", 50), "One sentence that is long enough.\u00a0…");
  assert.equal(openingOf("No end here, only words, and then more words", 24), "No end here, only words\u00a0…");
  assert.equal(openingOf("Yes. The first sentence is too short to stand alone here", 40), "Yes. The first sentence is too short to\u00a0…");
});

test("a recorded text names no file, issue or commit where everybody reads it, and nothing else in it changes", () => {
  for (const [text, shown] of [
    ["precision and minor-unit money follow #65. Shares are canonical", "precision and minor-unit money follow [issue]. Shares are canonical"],
    ["platform/evaluation/copilot_grounding.py, version copilot-grounding-1.0.0. Standard-library", "[file], version copilot-grounding-1.0.0. Standard-library"],
    ["limit pre-registered in real-options-reference-protocol.json (commit 133bec9).", "limit pre-registered in [file] (commit [id])."],
    ["The input starts from: services/quant-engine/declarations/fund-cash-model-1.0.0-example.json.", "The input starts from: [file]."],
    ["the #790 study and the #899 view (#85)", "the [issue] study and the [issue] view ([issue])"],
    ...["at most 1.5 per year and/or 3/5, e.g. for case A#1", "runway-1.0.0 pays s_i <= 0.25 in USD_minor/day"].map((text) => [text, text]),
  ]) assert.equal(withoutReferences(text), shown);
  assert.deepEqual(["Score", "Is the loan limit kept?", "Percentile interval, nearest rank."].map(asSentence), ["Score.", "Is the loan limit kept?", "Percentile interval, nearest rank."]);
  const texts = new Set();
  const collect = (value) => { for (const [key, item] of Object.entries(value ?? {})) if (typeof item === "object") collect(item); else if (key === "text" && typeof item === "string") texts.add(item); };
  for (const { record, measured } of pages.workspace) collect([record, measured]);
  const changed = [...texts].filter((text) => withoutReferences(text) !== text);
  assert.ok(texts.size > 1000 && changed.length > 10 && changed.length < 60, `${changed.length} of ${texts.size}`);
  for (const text of changed) assert.doesNotMatch(withoutReferences(text), /#\d|\.(json|py|md)\b/, text);
});

test("the shared pieces bring no record and no register into the browser, and their icons are those of the evidence chips", () => {
  const imports = (file) => [...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/^import (?!type )[^;]*?"([^"]+)";$/gm)].map(([, from]) => from);
  assert.deepEqual(imports("./model-page-parts.ts"), []);
  assert.deepEqual(imports("../../components/site/model-page/pieces.tsx"), ["next/link", "react", "@/lib/site/model-page-parts", "./model-page.module.css"]);
  assert.deepEqual(TONE_ICONS, Object.fromEntries(CHIP_TONES.map((tone) => [tone, TONE_STYLE[tone].icon])));
});

test("an action is open only where the page holds it, and nothing says that a model runs, is ready or is approved", () => {
  const texts = new Set();
  for (const view of every) {
    const { address, record, views, entry, use, answer, main, other } = view, at = `${record.id} ${address}`;
    for (const download of [false, true]) {
      const actions = modelActions(view, download);
      assert.deepEqual(actions.map(({ id }) => id), ["read", "rows", "download", "run", "keep", "deploy"], at);
      const open = actions.filter(({ state }) => state === "available").map(({ id }) => id);
      assert.deepEqual(open, ["read", ...(views.length ? ["rows"] : []), ...(views.length && download ? ["download"] : [])], at);
      assert.equal(actions.find(({ id }) => id === "run").state, entry.availability === "run" ? "separate" : "not_available", at);
      for (const { action, state, why, link } of actions) {
        assert.ok(ACTION_STATES[state], at);
        plain(why, `${at} ${action}`);
        assert.ok(link === null || link === main || anchors.has(link.href), `${at} ${action}`);
        texts.add(why).add(action);
      }
    }
    for (const text of [use.answer, use.text, answer.tests, answer.stored ?? "", main.label, other.label]) texts.add(text);
  }
  for (const text of texts) assert.doesNotMatch(text, /\b(runnable|can run|ready|approved|certified|validated|live|accurate|production)\b/i, text);
});

test("the public calculator is never shown as a result of GF-M38, and no other model names it", () => {
  for (const { address, record, use, run } of every) {
    if (record.id !== "GF-M38") { assert.equal(run.calculator, null); assert.doesNotMatch(use.text, /MDL-0007/, record.id); continue; }
    assert.equal(use.answer, "Yes, with a separate calculator.", address);
    assert.match(use.text, /^The public calculator of this model is a separate calculation: MDL-0007, version 1\.3\. The recorded tests ran .* They did not measure the calculator\. Not deployed\./);
  }
});

test("a model whose experiment and study disagree keeps both, and every model keeps the outcome of the register", () => {
  const pairs = MODEL_EVIDENCE_REGISTER.models.filter(({ disagreements }) => disagreements.length > 0).map(({ experimentId }) => experimentId);
  assert.deepEqual(pages.public.filter(({ evidence }) => evidence.pairs.length > 0).map(({ record }) => record.id), pairs);
  for (const { record, evidence, answer } of pages.public) if (evidence.pairs.length > 0) assert.match(answer.tests, /failed|inconclusive/, record.id);
});

test("the written summary stands below a question and is never printed twice; the workspace leaves out the outdated one of GF-M01", () => {
  for (const { address, record, lead, summary } of every) {
    const outdated = record.id === "GF-M01" && address === "workspace";
    assert.equal(summary, lead.kind === "question" && !outdated ? leads[record.slug] : null, `${address} ${record.id}`);
  }
  // The public page keeps the outdated sentence and says beside it which tests are on record.
  assert.deepEqual(every.filter(({ summaryNote }) => summaryNote !== null).map(({ address, record }) => `${address} ${record.id}`), ["public GF-M01"]);
  assert.equal(page("GF-M01", "public").summaryNote, `This summary is out of date where it speaks of accuracy studies. ${page("GF-M01", "public").answer.tests}`);
  assert.match(page("GF-M01", "public").answer.tests, /2 failed/);
  assert.ok(!JSON.stringify(page("GF-M01")).includes(leads["macro-nowcast"].slice(0, 60)));
});

test("a question that was not written for readers has the summary beside it on the first screen, except the outdated one", () => {
  for (const { address, record, summary, summaryFirst } of every)
    assert.equal(summaryFirst, summary !== null && record.id !== "GF-M01" && record.question.main.kind !== "readers", `${address} ${record.id}`);
  assert.equal(page("GF-M02").summaryFirst, true);
  assert.equal(page("GF-M06").summaryFirst, false);
});

test("a register that could not be read leaves plain sentences and no guess", async () => {
  for (const address of ADDRESSES) for (const id of ["GF-M10", "GF-M38", "GF-M06", "GF-M76"]) {
    const view = await loadModelPage(id, address, null);
    assert.deepEqual(view.use, { answer: "No.", text: USE_UNKNOWN }, id);
    assert.equal(view.answer.label, "Evidence not loaded", id);
    assert.equal(view.answer.tone, "unavailable", id);
    plain(view.answer.tests, id);
    if (id !== "GF-M38") assert.equal(modelActions(view, false).find((action) => action.id === "run").why, USE_UNKNOWN, id);
  }
});
