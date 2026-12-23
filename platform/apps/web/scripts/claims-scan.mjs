#!/usr/bin/env node
// #1290: served-page claim scan over the #1288 sweep scope, reading the one phrase list
// (platform/ci/claim-phrases.json). Shared by src/lib/site/claims-register.test.mjs and this CLI.
//   node scripts/claims-scan.mjs            # unregistered and stale rows against claims-register.json; exit 1 on any
//   node scripts/claims-scan.mjs --add-new  # append newly found matches to the register as evidence "none" rows
// --add-new never removes or edits a row, and the test pins the number of "none" rows, so it cannot hide growth.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { blankComments, servedFiles } from "./public-claims-sweep.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
export const PHRASES_PATH = join(web, "../../ci/claim-phrases.json");
export const REGISTER_PATH = join(web, "src/lib/site/claims-register.json");
const WINDOW = 120;
const CONTEXT = 30;

/** Files in the served scope that hold the register itself, not served text. */
export const NOT_SERVED = new Set(["src/lib/site/claims-register.ts", "src/lib/site/claims-register.json"]);

export function loadPhrases(scope = "served", path = PHRASES_PATH) {
  const { phrases } = JSON.parse(readFileSync(path, "utf8"));
  return phrases
    .filter((p) => p.scope === scope || p.scope === "both")
    .map((p) => ({ ...p, re: new RegExp(p.pattern, `g${p.flags}`), unlessRe: p.unless ? new RegExp(p.unless, p.flags.includes("i") ? "i" : "") : null }));
}

export const normalise = (s) => s.replace(/\s+/g, " ").trim();

/** Every claim hit in one file's text: phrase id, matched string and a short normalised context. */
export function scanText(text, file, phrases, { exclude = () => false } = {}) {
  const body = /\.tsx?$/.test(file) ? blankComments(text) : text;
  const hits = [];
  body.split("\n").forEach((line, i) => {
    if (exclude(line)) return;
    for (const p of phrases) {
      for (const m of line.matchAll(p.re)) {
        const around = line.slice(Math.max(0, m.index - WINDOW), m.index + m[0].length + WINDOW);
        if (p.unlessRe?.test(around)) continue;
        const context = normalise(line.slice(Math.max(0, m.index - CONTEXT), m.index + m[0].length + CONTEXT));
        hits.push({ file, line: i + 1, phrase: p.id, category: p.category, match: m[0], text: context });
      }
    }
  });
  return hits;
}

const key = (r) => `${r.file}\u0000${r.phrase}\u0000${r.text}`;

/** Group hits into register-shaped rows (identical file, phrase and context are counted, not repeated). */
export function groupHits(hits) {
  const rows = new Map();
  for (const h of hits) {
    const k = key(h);
    const row = rows.get(k) ?? { file: h.file, phrase: h.phrase, category: h.category, text: h.text, count: 0, lines: [] };
    row.count += 1;
    row.lines.push(h.line);
    rows.set(k, row);
  }
  return [...rows.values()];
}

export function scanServed({ root = web, phrases = loadPhrases("served"), exclusions = [], files } = {}) {
  const list = files ?? Object.fromEntries(servedFiles(root).scanned.map((f) => [relative(root, f), readFileSync(f, "utf8")]));
  const hits = [];
  for (const [file, text] of Object.entries(list)) {
    if (NOT_SERVED.has(file)) continue;
    const excluded = exclusions.filter((x) => x.file === file);
    hits.push(...scanText(text, file, phrases, { exclude: (line) => excluded.some((x) => line.includes(x.lineIncludes)) }));
  }
  return groupHits(hits);
}

/** Compare current rows with the register: unregistered (new or grown) and stale (gone or shrunk) entries. */
export function compare(current, registered) {
  const reg = new Map(registered.map((r) => [key(r), r]));
  const cur = new Map(current.map((r) => [key(r), r]));
  const unregistered = current.filter((r) => (reg.get(key(r))?.count ?? 0) < r.count).map((r) => ({ ...r, registered: reg.get(key(r))?.count ?? 0 }));
  const stale = registered.filter((r) => (cur.get(key(r))?.count ?? 0) < r.count).map((r) => ({ ...r, found: cur.get(key(r))?.count ?? 0 }));
  return { unregistered, stale };
}

// Owner and display status for a newly registered row. Status values are #1289 display labels.
export function classify(file, phrase) {
  if (/certifications\.ts$/.test(file) || phrase.startsWith("cert-")) return { owner: "Company owner, with legal counsel", status: "Not run", issue: 1254 };
  if (/\/pricing\//.test(file) || /pending-facts\.ts$/.test(file)) return { owner: "Commercial owner", status: "Not run", issue: 1255 };
  if (/\/(privacy|legal)\//.test(file)) return { owner: "Privacy policy owner", status: "Not run", issue: 1254 };
  if (/cash-flow-runway|runway-|use-cases\/forecast-cash-runway/.test(file)) return { owner: "Public site owner", status: "Runs in this browser", issue: 328 };
  if (/credit-oracle/.test(file)) return { owner: "Catalogue research owner", status: "Sample result shown", issue: 328 };
  if (/resources\/methods\/|explore\/models\/|model-leads\.json$|inventory\.ts$|model-research-links\.json$|commodity-coverage|waterfall-research/.test(file)) {
    return { owner: "Catalogue research owner", status: "Research specification", issue: 328 };
  }
  return { owner: "Public site owner", status: "No admitted evidence", issue: 1290 };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const register = JSON.parse(readFileSync(REGISTER_PATH, "utf8"));
  const current = scanServed({ exclusions: register.exclusions });
  const { unregistered, stale } = compare(current, register.claims);
  if (process.argv.includes("--add-new")) {
    for (const r of unregistered) {
      const existing = register.claims.find((x) => key(x) === key(r));
      if (existing) existing.count = r.count;
      else {
        const { owner, status, issue } = classify(r.file, r.phrase);
        register.claims.push({ file: r.file, phrase: r.phrase, category: r.category, text: r.text, count: r.count, evidence: "none", owner, status, issue });
      }
    }
    writeFileSync(REGISTER_PATH, `${JSON.stringify(register, null, 2)}\n`);
    console.log(`added or grew ${unregistered.length} rows; the no-evidence pin in claims-register.ts still applies`);
  } else {
    for (const r of unregistered) console.log(`UNREGISTERED ${r.file}:${r.lines.join(",")} [${r.phrase}] "${r.text}"`);
    for (const r of stale) console.log(`STALE ${r.file} [${r.phrase}] "${r.text}" (registered ${r.count}, found ${r.found})`);
    console.log(`${current.length} current rows; ${unregistered.length} unregistered; ${stale.length} stale`);
    process.exitCode = unregistered.length || stale.length ? 1 : 0;
  }
}
