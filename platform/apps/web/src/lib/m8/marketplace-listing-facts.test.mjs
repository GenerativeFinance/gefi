// #106: every listing states its limitations and links its evaluation record when one exists, before any licence
// action; the record anchors exist on /evaluation; the static example states one price fact (no approved price).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MARKET_LISTINGS } from "./marketplace.ts";
import { MODELS } from "./model-workspace.ts";

const page = (path) => readFileSync(new URL(`../../app/(workspace)/${path}`, import.meta.url), "utf8");
const evaluation = page("evaluation/page.tsx");

test("every listing has a limitations line and an evaluation link or an explicit absence", () => {
  assert.deepEqual(Object.keys(MARKET_LISTINGS).sort(), MODELS.map(model => model.id).sort());
  for (const [id, listing] of Object.entries(MARKET_LISTINGS)) {
    assert.ok(listing.limitations.length > 20, `${id} limitations`);
    assert.ok(listing.evaluation === null || /^\/evaluation#[a-z]+$/.test(listing.evaluation.href), `${id} href`);
  }
  assert.deepEqual(Object.entries(MARKET_LISTINGS).filter(([, l]) => l.evaluation).map(([id]) => id), ["MDL-0007", "MDL-0012", "MDL-0015"]);
});

test("each linked record exists on /evaluation under that anchor and names the same model and version", () => {
  for (const [id, listing] of Object.entries(MARKET_LISTINGS)) {
    if (!listing.evaluation) continue;
    const anchor = listing.evaluation.href.split("#")[1];
    const section = evaluation.match(new RegExp(`<section[^>]*id="${anchor}"[^>]*>[\\s\\S]*?<h3[^>]*>([^<]*)</h3>`));
    assert.ok(section, `${id}: /evaluation has a section #${anchor}`);
    const version = MODELS.find(model => model.id === id).version;
    assert.ok(section[1].includes(`${id} v${version}`), `${id}: heading "${section[1]}" names v${version}`);
    assert.ok(section[1].startsWith(listing.evaluation.label.split(" · ")[0]), `${id}: label matches the record`);
  }
});

test("listing text does not contradict the evaluation page", () => {
  // EVAL-0452 exists for MDL-0015, so its listing must cite it rather than say no evaluation exists.
  assert.match(MARKET_LISTINGS["MDL-0015"].evidence, /EVAL-0452/);
  assert.match(MARKET_LISTINGS["MDL-0015"].limitations, /86\.4%.*90%/);
  assert.ok(evaluation.includes("86.4% (target 90%)"));
  for (const listing of Object.values(MARKET_LISTINGS)) if (listing.evaluation) assert.doesNotMatch(listing.evidence, /no evaluation/i);
});

test("the static marketplace example states no price", () => {
  const marketplace = page("marketplace/page.tsx");
  assert.doesNotMatch(marketplace, /\$\s?\d/);
  assert.doesNotMatch(marketplace, /end of paid period|renews/);
  assert.equal((marketplace.match(/no approved price/g) ?? []).length, 3);
  assert.match(marketplace, /No price has been approved/);
});
