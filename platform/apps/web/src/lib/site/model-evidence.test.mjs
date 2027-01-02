import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_DISPLAY_LABELS, STATUS_MAPPINGS, modelDisplayLabel } from "@gefi/schemas";
import {
  CHIP_TONES, LEGEND_PATH, MODEL_CARD_VERSIONS, MODEL_EVIDENCE_REGISTER, MODEL_LABEL_NOTES, REFERENCE_STUDIES_WITHOUT_RESULT,
  REGISTER_STUDY_STATES, STUDY_RESULT_FOLDERS, modelEvidenceFor, registerEntry,
} from "./model-evidence.ts";
import {
  CHIP_BASE, EvidenceChipLink, EvidenceLegend, ModelEvidencePairs, ModelEvidenceSection, TONE_STYLE, modelLabelMeaning,
} from "../../components/site/model-evidence.ts";
import { INVENTORY } from "./inventory.ts";
import { legendOrigin } from "./legend-origin.ts";

// #1280 PR 1: the public model detail page reads the model evidence register (#1277) through the #1289 contract.
const web = new URL("../../../", import.meta.url);
const platform = new URL("../../", web);
const read = (relative, base = web) => readFileSync(new URL(relative, base), "utf8");
const page = read("src/app/(public)/explore/models/[slug]/page.tsx");
const legendPage = read("src/app/(public)/resources/evidence-labels/page.tsx");
const committed = JSON.parse(read("docs/financial/model-evidence-register.json", platform));
const row = (slug) => committed.models.find((m) => m.slug === slug);

/** What the page serves for one entry: the header chip and pairs, then the evidence section. */
const render = (slug) => {
  const evidence = modelEvidenceFor(slug);
  return renderToStaticMarkup(createElement("div", null,
    createElement(EvidenceChipLink, { chip: evidence.headline, axis: "Evidence" }),
    createElement(ModelEvidencePairs, { evidence }),
    createElement(ModelEvidenceSection, { evidence })));
};
/** Visible text of rendered markup: strips tags until none is left, so no tag can survive a single pass. */
const textOf = (markup) => {
  let text = markup;
  for (let previous = ""; previous !== text;) { previous = text; text = text.replace(/<[^<>]*>/g, ""); }
  return text;
};
const chips = (html) => [...html.matchAll(/<a href="([^"]*)" data-evidence-chip="([a-z_]+)" style="([^"]*)">(.*?)<\/a>/g)]
  .map(([, href, tone, style, body]) => ({ href, tone, style, text: textOf(body) }));
const sizeAndWeight = (style) => style.split(";").filter((d) => /^(font-size|font-weight|min-height|padding|border-width|line-height|border-radius)/.test(d)).join(";");
const sha256 = (path) => createHash("sha256").update(readFileSync(new URL(path, platform))).digest("hex");

test("the page takes its evidence chip, sentence and list from the register, never a hand-written fallback", () => {
  assert.doesNotMatch(page, /Not evaluated/);
  assert.doesNotMatch(page, /Sample evaluation only|Synthetic evidence only|Synthetic conformance only|Synthetic studies and source metadata/);
  assert.match(page, /const evidence = modelEvidenceFor\(e\.sourceSlug\);/);
  assert.match(page, /<EvidenceChipLink chip=\{evidence\.headline\} axis="Evidence" \/>/);
  assert.match(page, /<ModelEvidencePairs evidence=\{evidence\} \/>/);
  assert.match(page, /<ModelEvidenceSection evidence=\{evidence\} \/>/);
  // The evidence sentence follows the info panel's branches, so every entry prints it once, whatever text comes first.
  assert.equal(page.split("{evidence.sentence}").length, 2);
  assert.match(page, /<b>This is a research specification, not a working model\.<\/b><\/>\s*\)\}\s*<span data-evidence-sentence [^>]*\}>\{evidence\.sentence\}<\/span>\s*<\/span>/);
  // The served module is the committed register, unchanged.
  assert.deepEqual(MODEL_EVIDENCE_REGISTER, committed);
});

test("GF-M32 shows its recorded experiment from the register instead of \"Not evaluated\"", () => {
  const m32 = row("vc-method-valuation");
  assert.equal(m32.experimentId, "GF-M32");
  const evidence = modelEvidenceFor("vc-method-valuation");
  assert.equal(evidence.headline.label, modelDisplayLabel(registerEntry(m32)));
  assert.equal(evidence.headline.label, "Synthetic experiment passed");
  const experiment = evidence.items.find((item) => item.kind === "experiment");
  assert.ok(experiment, "the registered experiment is listed");
  assert.equal(experiment.id, `GF-M32 · protocol ${m32.experiment.protocolVersion}`);
  assert.equal(experiment.chip.label, STATUS_MAPPINGS.find((m) => m.value === m32.evidenceState).label);
  assert.equal(experiment.chip.date, `Protocol registered ${m32.experiment.registeredAt}`);
  const html = render("vc-method-valuation");
  assert.doesNotMatch(html, /Not evaluated/);
  assert.match(html, /Evidence:<\/span> <span data-chip-label="true">Synthetic experiment passed<\/span>/);
  assert.match(html, /GF-M32 · protocol v1/);
  assert.ok(html.includes(`Protocol registered ${m32.experiment.registeredAt}`));
  for (const study of m32.referenceStudies) assert.ok(html.includes(study.studyId), study.studyId);
});

test("GF-M64 shows its failed experiment beside every registered study's outcome, same size and weight, direction named, never combined", () => {
  const m64 = row("options-vol-arb-engine");
  assert.equal(m64.evidenceState, "experiment_failed");
  const evidence = modelEvidenceFor("options-vol-arb-engine");
  assert.equal(evidence.headline.label, "Experiment failed");

  // One item per record, each with its own outcome: the experiment, every reference study and every registered study.
  const items = evidence.items;
  assert.equal(items.length, 1 + m64.referenceStudies.length + m64.registeredStudies.length);
  assert.deepEqual(items.filter((i) => i.kind === "experiment").map((i) => i.chip.tone), ["failed"]);
  for (const study of m64.referenceStudies) assert.equal(items.find((i) => i.id === study.studyId).chip.tone, study.status);
  for (const study of m64.registeredStudies) {
    assert.equal(items.find((i) => i.id === `${study.studyId} · ${study.experimentId}`).chip.tone, study.outcome.recordedStatus);
  }

  const html = render("options-vol-arb-engine");
  const drawn = chips(html);
  // Header chip, two chips per disagreement pair, one chip per evidence item.
  assert.equal(drawn.length, 1 + 2 * m64.disagreements.length + items.length);
  assert.equal(new Set(drawn.map((c) => sizeAndWeight(c.style))).size, 1, "every chip has the same size and weight");
  const cards = [...html.matchAll(/<li data-evidence-item="[a-z_]+" style="([^"]*)">/g)].map((m) => m[1]);
  assert.equal(cards.length, items.length);
  assert.equal(new Set(cards).size, 1, "every evidence card has the same size and position style");

  // The disagreement is shown as both outcomes, side by side, with the register's direction.
  assert.equal(evidence.pairs.length, m64.disagreements.length);
  for (const pair of m64.disagreements) {
    assert.equal(pair.direction, "experiment_failed_study_passed");
    const shown = evidence.pairs.find((p) => p.studyId === pair.studyId);
    assert.equal(shown.experiment.tone, "failed");
    assert.equal(shown.study.tone, "passed");
    assert.ok(html.includes(`data-evidence-pair="${pair.direction}"`));
    assert.ok(html.includes(`Direction recorded in the register: <code class="mono">${pair.direction}</code>`));
    assert.match(shown.sentence, new RegExp(`Experiment GF-M64: Experiment failed\\. Study ${pair.studyId} \\(${pair.studyExperimentId}\\): Passed`));
  }
  assert.match(html, /data-pair-side="experiment".*data-evidence-chip="failed".*data-pair-side="study".*data-evidence-chip="passed"/s);
  // Never one combined status: no chip states both outcomes.
  for (const chip of drawn) assert.ok(!(/fail/i.test(chip.text) && /pass/i.test(chip.text)), chip.text);
});

test("every entry's chip and sentence are modelDisplayLabel over its register row; one entry of each kind", () => {
  for (const r of committed.models) {
    const evidence = modelEvidenceFor(r.slug);
    const label = modelDisplayLabel(registerEntry(r));
    assert.equal(evidence.headline.label, label, r.slug);
    assert.ok(evidence.sentence.startsWith(`Recorded evidence: ${label}.`), r.slug);
  }
  const kinds = {
    experiment: committed.models.find((m) => m.experiment),
    referenceStudiesOnly: committed.models.find((m) => m.evidenceState === "reference_studies_only"),
    nothing: committed.models.find((m) => !m.experiment && !m.referenceStudies.length && !m.registeredStudies.length),
  };
  assert.equal(modelEvidenceFor(kinds.experiment.slug).headline.label, "Synthetic experiment passed");
  assert.equal(modelEvidenceFor(kinds.referenceStudiesOnly.slug).headline.label, "Reference studies only");
  // A row with no experiment or study shows what the function returns for it.
  const none = modelEvidenceFor(kinds.nothing.slug);
  assert.equal(none.headline.label, modelDisplayLabel({ catalogueAvailability: kinds.nothing.availability.catalogue, evidenceState: "no_admitted_evidence", latestExperimentOutcome: null }));
  assert.equal(none.headline.label, "Research specification");
  assert.equal(none.headline.tone, "absent");
  assert.deepEqual(none.items, []);
  assert.match(renderToStaticMarkup(createElement(ModelEvidenceSection, { evidence: none })), /data-evidence-chip="absent"/);
  // A register that cannot be read is "Evidence not loaded", never "Not evaluated".
  const unloaded = modelEvidenceFor("vc-method-valuation", null);
  assert.equal(unloaded.headline.label, "Evidence not loaded");
  assert.equal(unloaded.headline.tone, "unavailable");
});

test("failed, absent, unavailable and inconclusive chips differ in printed text and in drawing, not colour alone", () => {
  const sample = (tone, label) => chips(renderToStaticMarkup(createElement(EvidenceChipLink, { chip: { label, tone, href: `${LEGEND_PATH}#x`, date: "d" } })))[0];
  const states = { failed: "Experiment failed", absent: "No admitted evidence", unavailable: "Evidence not loaded", inconclusive: "Experiment inconclusive" };
  const drawn = Object.entries(states).map(([tone, label]) => ({ tone, ...sample(tone, label), ...TONE_STYLE[tone] }));
  assert.equal(new Set(drawn.map((d) => d.text)).size, 4);
  assert.equal(new Set(drawn.map((d) => `${d.icon}|${d.border}|${d.background}`)).size, 4);
  assert.equal(new Set(drawn.map((d) => d.icon)).size, 4, "each has its own icon");
  assert.equal(new Set(CHIP_TONES.map((t) => TONE_STYLE[t].icon)).size, CHIP_TONES.length);
  for (const d of drawn) assert.equal(sizeAndWeight(d.style), sizeAndWeight(drawn[0].style));
  assert.equal(CHIP_BASE.fontWeight, 600);
  // Real register rows reach each of these states.
  const tones = new Set(committed.models.flatMap((m) => {
    const e = modelEvidenceFor(m.slug);
    return [e.headline.tone, ...e.items.map((i) => i.chip.tone)];
  }));
  for (const tone of ["failed", "absent", "unavailable", "inconclusive", "passed"]) assert.ok(tones.has(tone), tone);
});

test("every chip prints text and a date and links to the legend, and every legend anchor exists", () => {
  const legend = renderToStaticMarkup(createElement(EvidenceLegend));
  const ids = new Set([...legend.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  for (const r of committed.models) {
    for (const chip of chips(render(r.slug))) {
      assert.ok(chip.href.startsWith(`${LEGEND_PATH}#`), `${r.slug}: ${chip.href}`);
      assert.ok(ids.has(chip.href.split("#")[1]), `${r.slug}: legend has no ${chip.href}`);
      assert.match(chip.text, /\S · (Protocol registered \d{4}-\d{2}-\d{2}|Date not recorded in the register)$/, `${r.slug}: ${chip.text}`);
    }
  }
});

test("the legend lists every #1289 display label with its meaning", () => {
  const legend = renderToStaticMarkup(createElement(EvidenceLegend)).replaceAll("&quot;", "\"").replaceAll("&#x27;", "'");
  for (const label of MODEL_DISPLAY_LABELS) {
    assert.ok(legend.includes(`<span data-chip-label="true">${label}</span>`), label);
    assert.ok(legend.includes(modelLabelMeaning(label)), label);
  }
  assert.deepEqual(Object.keys(MODEL_LABEL_NOTES).sort(), ["Evidence not loaded", "Runnable in this project"],
    "only labels without a contract row carry a note");
  for (const m of STATUS_MAPPINGS) {
    assert.ok(legend.includes(`<b>${m.label}</b>`), m.label);
    assert.ok(legend.includes(m.meaning), m.meaning);
  }
  for (const s of Object.values(REGISTER_STUDY_STATES)) assert.ok(legend.includes(s.label) && legend.includes(s.meaning), s.label);
  assert.match(legendPage, /<EvidenceLegend \/>/);
  assert.match(legendPage, /publicPageMetadata\("\/resources\/evidence-labels"/);
});

test("record links name files whose digest the register records", () => {
  for (const r of committed.models) {
    for (const item of modelEvidenceFor(r.slug).items) {
      const path = item.record.label.replace(/^platform\//, "");
      assert.ok(existsSync(new URL(path, platform)), `${r.slug}: ${item.record.label}`);
      if (item.kind === "experiment") {
        const version = [r.experiment, ...(r.experiment.earlierVersions ?? [])].find((v) => item.id === `${r.experimentId} · protocol ${v.protocolVersion}`);
        assert.equal(sha256(path), version.protocolSha256, item.record.label);
      }
      if (item.kind === "registered_study") {
        assert.equal(sha256(path), r.registeredStudies.find((s) => item.id.startsWith(`${s.studyId} · `)).protocolSha256, item.record.label);
      }
    }
  }
});

test("a model whose experiment measured a corrected version also shows the earlier experiment, with its result and model version", () => {
  const revised = committed.models.filter((r) => r.experiment?.earlierVersions);
  assert.ok(revised.length > 0);
  for (const r of revised) {
    const html = render(r.slug);
    const shown = modelEvidenceFor(r.slug).items.filter((item) => item.kind === "experiment");
    assert.equal(shown.length, 1 + r.experiment.earlierVersions.length, r.slug);
    for (const earlier of r.experiment.earlierVersions) {
      for (const text of [`Measured ${earlier.modelVersion}, an earlier version of this model`, `Protocol sha256 ${earlier.protocolSha256}`]) assert.ok(html.includes(text), `${r.slug}: ${text}`);
    }
  }
});

const BLOB_PLATFORM = "https://github.com/GenerativeFinance/gefi/blob/main/platform/";
const recordAt = (href) => {
  assert.ok(href.startsWith(BLOB_PLATFORM), href);
  const path = href.slice(BLOB_PLATFORM.length);
  assert.ok(existsSync(new URL(path, platform)), path);
  return JSON.parse(read(path, platform));
};
/** The status an attempt file records, read as ci/registered-studies.mts reads it. */
const recordedStatus = (r) => r.status ?? r.decision?.status ?? r.contract?.states?.computation ?? r.syntheticOutcome ?? null;

test("each study links to its own result, and that file records the outcome on its chip", () => {
  let studies = 0;
  let references = 0;
  let unrecorded = 0;
  for (const r of committed.models) {
    const { items } = modelEvidenceFor(r.slug);
    const html = render(r.slug);
    for (const item of items) if (item.result) assert.ok(html.includes(`href="${item.result.href}"`), item.id);
    for (const study of r.registeredStudies) {
      const { result, record } = items.find((i) => i.id === `${study.studyId} · ${study.experimentId}`);
      assert.match(record.label, /evaluation\/protocols\//, "the protocol link stays");
      if (!study.outcome) { assert.equal(result, null, study.studyId); continue; }
      // An attempt that records no outcome is not called a result: its chip says "Outcome not recorded".
      assert.equal(result.label, `${study.outcome.recordedStatus === null ? "Attempt file" : "Result"} of ${study.studyId}`);
      if (study.outcome.recordedStatus === null) unrecorded += 1;
      const file = recordAt(result.href);
      assert.equal(recordedStatus(file), study.outcome.recordedStatus, study.studyId);
      if (STUDY_RESULT_FOLDERS[study.studyId]) assert.equal(file.protocolSha256, study.protocolSha256, study.studyId);
      studies += 1;
    }
    for (const study of r.referenceStudies) {
      const { result } = items.find((i) => i.kind === "reference_study" && i.id === study.studyId);
      if (REFERENCE_STUDIES_WITHOUT_RESULT.includes(study.studyId)) {
        assert.equal(result, null);
        assert.ok(!existsSync(new URL(`services/quant-engine/tests/reference_studies/${study.studyId}-observed.json`, platform)), study.studyId);
        continue;
      }
      assert.equal(recordAt(result.href).status, study.status, study.studyId);
      references += 1;
    }
  }
  assert.ok(studies > 0 && references > 0 && unrecorded > 0);
});

test("a model card is linked only where the admitted version has one", () => {
  const names = readdirSync(new URL("docs/models/cards/", platform)).filter((n) => n.endsWith(".md")).map((n) => n.slice(0, -3));
  assert.deepEqual([...MODEL_CARD_VERSIONS].sort(), names.sort());
  const declared = /CARD_VERSIONS = (\[[^\]]*\])/.exec(read("ci/model-cards.mts", platform))[1];
  assert.deepEqual([...MODEL_CARD_VERSIONS], JSON.parse(declared));
  for (const [slug, version] of [["vc-method-valuation", "vc-valuation-1.0.0"], ["startup-financial-model", "startup-1.0.0"]]) {
    const html = render(slug);
    assert.ok(html.includes(`href="${BLOB_PLATFORM}docs/models/cards/${version}.md"`), slug);
    assert.ok(html.includes(`Model card for ${version}: intended use, prohibited use, limits and recorded evidence`), slug);
    const card = read(`docs/models/cards/${version}.md`, platform);
    for (const heading of ["Intended use", "Prohibited use", "Limitations", "Recorded evidence"]) assert.ok(card.includes(`\n## ${heading}\n`), heading);
  }
  assert.doesNotMatch(render("options-vol-arb-engine"), /model card/i);
  assert.equal(modelEvidenceFor("vc-method-valuation", null).card, null);
});

test("the evidence section says how current the register is", () => {
  for (const slug of ["vc-method-valuation", "options-vol-arb-engine", "credit-oracle"]) {
    assert.match(render(slug), /This page shows the register from its last build\. A result added since then appears after the next build\./);
  }
});

test("the default reason Run is unavailable does not claim the model is unbuilt, and Run stays disabled", () => {
  assert.doesNotMatch(page, /built yet/);
  assert.match(page, /: "Run is unavailable on this public page\. It describes the model and creates no run\. Recorded evidence does not change that\."\}/);
  assert.match(page, /<button className="btn" type="button" disabled aria-describedby="run-why">Run · not available<\/button>/);
});

test("the legend marks the row a label opened, in words as well as an outline, without a script", () => {
  const legend = renderToStaticMarkup(createElement(EvidenceLegend));
  const rows = [...legend.matchAll(/<tr id="[^"]+" tabindex="-1" class="legend-row">(.*?)<\/tr>/gs)].map((m) => m[1]);
  assert.equal(rows.length, [...legend.matchAll(/<tr id=/g)].length);
  assert.ok(rows.length > MODEL_DISPLAY_LABELS.length);
  for (const r of rows) assert.equal(r.split("The label you followed").length, 2);
  const css = read("src/app/(public)/site.css");
  assert.match(css, /\.legend-followed\{display:none\}/);
  assert.match(css, /\.legend-row:target\{outline:2px solid/);
  assert.match(css, /\.legend-row:target \.legend-followed\{display:block/);
});

test("the legend leads back only to a known model page on this site that opened it", () => {
  const origin = "https://gefi.example";
  const at = (referrer, openedAt = `${origin}${LEGEND_PATH}#model-experiment-failed`) =>
    legendOrigin({ referrer, origin, openedAt, legendPath: LEGEND_PATH, models: INVENTORY });
  assert.equal(at(`${origin}/explore/models/options-vol-arb-engine`)?.name, "Options Volatility Arbitrage Engine");
  assert.equal(at(`${origin}/explore/models/options-vol-arb-engine/?from=x`)?.slug, "options-vol-arb-engine");
  for (const referrer of ["", "not a url", `${origin}/`, `${origin}/explore/models`, `${origin}/explore/models/unknown-model`,
    `${origin}/explore/models/options-vol-arb-engine/more`, "https://other.example/explore/models/options-vol-arb-engine"]) {
    assert.equal(at(referrer), null, referrer);
  }
  // In-app navigation keeps the first document's referrer: it does not say where the reader came from.
  assert.equal(at(`${origin}/explore/models/options-vol-arb-engine`, `${origin}/resources`), null);
  assert.equal(at(`${origin}/explore/models/options-vol-arb-engine`, ""), null);
  assert.equal(legendPage.split("<LegendReturn models={MODELS} legendPath={LEGEND_PATH} />").length, 3);
  assert.match(legendPage, /Back to the model catalogue/);
});

test("every registered experiment links the protocol version that ran, with the digest the register records", () => {
  const experiments = committed.models.filter((m) => m.experiment);
  assert.ok(experiments.some((m) => m.experiment.protocolVersion === "v2"));
  for (const model of experiments) {
    const item = modelEvidenceFor(model.slug).items.find((i) => i.kind === "experiment");
    const path = item.record.label.replace(/^platform\//, "");
    assert.equal(sha256(path), model.experiment.protocolSha256, model.experimentId);
    assert.ok(item.record.href.endsWith(item.record.label), model.experimentId);
  }
});
