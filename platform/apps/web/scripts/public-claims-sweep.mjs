#!/usr/bin/env node
// #1288: report-only sweep of public claim tokens. Exits 0 whatever it finds; #1290 turns this list
// into a register and a failing lint. Usage, from platform/apps/web:
//   node scripts/public-claims-sweep.mjs            # Markdown report
//   node scripts/public-claims-sweep.mjs --json     # machine-readable rows
//
// Scope (the #1288 served-page scope): src/app/(public)/**, src/components/site/** and
// src/lib/site/*.{ts,json}. Tests and stylesheets in that scope are not served text and are counted,
// not scanned. Workspace pages, src/app/(workspace)/** and src/app/(services)/**, are reported as a
// count only. Comments are blanked before matching; line numbers are kept.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Tokens from the #1288 issue body, in its order. Each pattern also compiles under Python `re`. */
export const TOKENS = [
  { id: "percentage", pattern: "\\b\\d+(?:\\.\\d+)?\\s?%", flags: "g" },
  { id: "currency", pattern: "[$€£]\\s?\\d[\\d,]*(?:\\.\\d+)?|\\b(?:USD|EUR|GBP)\\s?\\d[\\d,]*", flags: "g" },
  { id: "latency-ms", pattern: "\\b\\d+(?:\\.\\d+)?\\s?ms\\b", flags: "g" },
  { id: "uptime-sla", pattern: "\\buptime\\b|\\bSLA\\b", flags: "gi" },
  { id: "soc", pattern: "\\bSOC\\s?[12]?\\b", flags: "g" },
  { id: "iso", pattern: "\\bISO[\\s-]?\\d{4,5}\\b", flags: "g" },
  { id: "certified", pattern: "\\bcertified\\b", flags: "gi" },
  { id: "live", pattern: "\\blive\\b", flags: "gi" },
  { id: "real-time", pattern: "\\breal[\\s-]?time\\b", flags: "gi" },
  { id: "verified", pattern: "\\bverified\\b", flags: "gi" },
  { id: "federated", pattern: "\\bfederated\\b", flags: "gi" },
  { id: "production", pattern: "\\bproduction\\b", flags: "gi" },
  { id: "ga", pattern: "\\bGA\\b", flags: "g" },
];

// Owner role and destination issue for each match. The destination is the issue that owns the wording
// decision; every row also enters the #1290 register.
const OWNER = {
  legal: ["Company owner, with legal counsel", 1254],
  commercial: ["Commercial owner", 1255],
  privacy: ["Privacy policy owner", 1254],
  catalogue: ["Catalogue research owner", 328],
  site: ["Public site owner", 328],
  lint: ["Public site owner", 1290],
};

export function route(file, token) {
  if (["soc", "iso", "certified"].includes(token)) return OWNER.legal;
  if (/\/pricing\//.test(file) || (/pending-facts\.ts$/.test(file) && token === "currency")) return OWNER.commercial;
  if (/\/(privacy|legal)\//.test(file)) return OWNER.privacy;
  if (/lib\/site\/(model-leads|market-leads|commodity-coverage|model-research-links)\.json$|inventory\.ts$/.test(file)) return OWNER.catalogue;
  if (["uptime-sla", "latency-ms"].includes(token)) return OWNER.lint;
  return OWNER.site;
}

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

/** Blank // line comments that start a line and every block comment, keeping offsets and line breaks. */
export function blankComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/^(\s*)\/\/.*$/gm, (m, lead) => lead + " ".repeat(m.length - lead.length));
}

export function servedFiles(root = web) {
  const app = join(root, "src/app/(public)");
  const site = join(root, "src/components/site");
  const lib = join(root, "src/lib/site");
  const all = [...walk(app), ...walk(site), ...readdirSync(lib).map((f) => join(lib, f)).filter((f) => statSync(f).isFile())];
  const isTest = (f) => /\.test\.m?[jt]sx?$/.test(f);
  const inLib = (f) => dirname(f) === lib;
  const scanned = all.filter((f) => !isTest(f) && (inLib(f) ? /\.(ts|json)$/.test(f) : /\.(tsx?|json|mdx?)$/.test(f)));
  const skipped = all.filter((f) => !scanned.includes(f));
  return { scanned: scanned.sort(), skipped: skipped.sort() };
}

export function sweepText(text, file) {
  const body = /\.tsx?$/.test(file) ? blankComments(text) : text;
  const lines = body.split("\n");
  const rows = [];
  lines.forEach((line, i) => {
    for (const token of TOKENS) {
      for (const m of line.matchAll(new RegExp(token.pattern, token.flags))) {
        const start = Math.max(0, m.index - 50);
        const snippet = line.slice(start, m.index + m[0].length + 50).replace(/\s+/g, " ").trim();
        const [owner, issue] = route(file, token.id);
        rows.push({ file, line: i + 1, token: token.id, match: m[0], text: snippet, owner, issue });
      }
    }
  });
  return rows;
}

export function sweep(root = web) {
  const { scanned, skipped } = servedFiles(root);
  const rows = scanned.flatMap((f) => sweepText(readFileSync(f, "utf8"), relative(root, f)));
  const workspace = ["src/app/(workspace)", "src/app/(services)"]
    .flatMap((d) => walk(join(root, d)))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .reduce((n, f) => n + sweepText(readFileSync(f, "utf8"), relative(root, f)).length, 0);
  return { rows, scanned: scanned.map((f) => relative(root, f)), skipped: skipped.map((f) => relative(root, f)), workspace };
}

export function markdown({ rows, scanned, skipped, workspace }) {
  const cell = (s) => String(s).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/`/g, "'");
  const out = [
    `# Public claims sweep (report only, #1288)`,
    ``,
    `Served files scanned: ${scanned.length}. Not scanned (tests, stylesheets, other assets): ${skipped.length}. Matches: ${rows.length}.`,
    `Workspace pages ((workspace) and (services)): ${workspace} matches, count only.`,
    ``,
    `| Token | Count |`,
    `|---|---:|`,
    ...TOKENS.map((t) => `| ${t.id} | ${rows.filter((r) => r.token === t.id).length} |`),
    ``,
    `| File:line | Token | Matched string (context) | Owner role | Target issue |`,
    `|---|---|---|---|---|`,
    ...rows.map((r) => `| ${cell(r.file)}:${r.line} | ${r.token} | ${cell(r.text)} | ${r.owner} | #${r.issue} |`),
  ];
  return out.join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = sweep();
  process.stdout.write(process.argv.includes("--json") ? `${JSON.stringify(result, null, 2)}\n` : `${markdown(result)}\n`);
  process.exitCode = 0;
}
