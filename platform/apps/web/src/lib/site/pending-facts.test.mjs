import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OWNERS, PENDING_AS_OF, PENDING_FACTS, pendingFacts } from "./pending-facts.ts";

// #328 trust path: an unconfirmed public fact is either a <PendingFact> backed by the
// registry, or it is not on the site. Raw "[...]" placeholders and notes written for
// designers must not reach visitors.

const web = fileURLToPath(new URL("../../../", import.meta.url));
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const publicFiles = [...walk(join(web, "src", "app", "(public)")), ...walk(join(web, "src", "components", "site"))]
  .filter((file) => file.endsWith(".tsx"));
const sources = publicFiles.map((file) => ({ file: file.slice(web.length), text: readFileSync(file, "utf8") }));

test("every registry entry has an owner, a dated status and a meanwhile step", () => {
  assert.match(PENDING_AS_OF, /^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
  for (const fact of pendingFacts()) {
    assert.match(fact.asOf, /^\d{1,2} [A-Z][a-z]{2} \d{4}$/, fact.id);
    assert.ok(Date.parse(fact.asOf) >= Date.parse(PENDING_AS_OF), `${fact.id}: its own date is later than the common one`);
    assert.ok(fact.item.length > 10, fact.id);
    assert.ok(Object.values(OWNERS).includes(fact.ownerName), fact.id);
    assert.ok(fact.meanwhile.endsWith("."), `${fact.id}: meanwhile should be a full sentence`);
    assert.ok(["/privacy", "/legal", "/pricing", "/contact"].includes(fact.page), fact.id);
  }
});

test("pages reference only registered facts, and every registered fact is shown somewhere", () => {
  const used = new Set();
  for (const { file, text } of sources)
    for (const [, id] of text.matchAll(/<PendingFact id="([a-z-]+)"/g)) {
      assert.ok(id in PENDING_FACTS, `${file} uses unregistered fact ${id}`);
      used.add(id);
    }
  const legal = sources.find(({ file }) => file.endsWith("legal/page.tsx")).text;
  for (const [, id] of legal.matchAll(/pending: "([a-z-]+)"/g)) used.add(id);
  assert.deepEqual([...used].sort(), Object.keys(PENDING_FACTS).sort());
});

test("no raw placeholders or internal review notes on public pages", () => {
  const banned = [
    /\[(period|date|policy text|legal entity)[^\]]*\]/i,
    /\[[^\]]*to confirm[^\]]*\]/i,
    /TO_CONFIRM/,
    /Design review note/,
    /See the handoff/,
    /text to migrate/,
    /contact the GeFi team directly/,
  ];
  for (const { file, text } of sources)
    for (const pattern of banned) assert.doesNotMatch(text, pattern, `${file} contains ${pattern}`);
});

test("the legal page lists every open item and never presents an unpublished policy as a version", () => {
  const legal = sources.find(({ file }) => file.endsWith("legal/page.tsx")).text;
  assert.match(legal, /pendingFacts\(\)/);
  assert.match(legal, /id="open-items"/);
  assert.doesNotMatch(legal, /Version \d|effective \[/);
});
