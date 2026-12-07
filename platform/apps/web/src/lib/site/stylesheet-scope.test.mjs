// #95: the public and workspace stylesheets stay loaded after client navigation between the two areas, so every
// rule must be scoped to its own root. Tokens live on that root (not :root) so the next/font variables they use,
// which are set on the same element, resolve, and so the two token sets cannot overwrite each other.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sheets = [
  { file: new URL("../../app/(public)/site.css", import.meta.url), scope: ".site" },
  { file: new URL("../../app/(workspace)/m8.css", import.meta.url), scope: ".app" },
];

/** Top-level and @media rule selectors, comments removed. */
function selectors(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  const walk = (body) => {
    let i = 0;
    while (i < body.length) {
      const open = body.indexOf("{", i);
      if (open === -1) break;
      const prelude = body.slice(i, open).trim();
      let depth = 0, j = open;
      for (; j < body.length; j++) {
        if (body[j] === "{") depth++;
        else if (body[j] === "}" && --depth === 0) break;
      }
      const inner = body.slice(open + 1, j);
      if (prelude.startsWith("@")) walk(inner);
      else {
        let d = 0, cur = "";
        for (const ch of prelude) {
          if (ch === "(" || ch === "[") d++;
          if (ch === ")" || ch === "]") d--;
          if (ch === "," && d === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
        }
        out.push(cur.trim());
      }
      i = j + 1;
    }
  };
  walk(text);
  return out.filter(Boolean);
}

for (const { file, scope } of sheets) {
  test(`every rule in ${scope} stylesheet is scoped to ${scope}`, () => {
    const all = selectors(readFileSync(file, "utf8"));
    assert.ok(all.length > 100, `parsed ${all.length} selectors`);
    const scoped = (s) =>
      s === scope || s.startsWith(`${scope} `) || s.startsWith(`${scope}.`) || s.startsWith(`${scope}:`) ||
      s === `:where(${scope})` || s.startsWith(`:where(${scope}) `) ||
      // One intentional cross-area rule: the pending-fact chip may appear inside the workspace.
      s === ".app a.pending-chip";
    assert.deepEqual(all.filter((s) => !scoped(s)), []);
  });

  test(`${scope} stylesheet declares no :root, html or body tokens`, () => {
    const all = selectors(readFileSync(file, "utf8"));
    assert.deepEqual(all.filter((s) => /(^|\s|,):root\b|^(html|body)\b/.test(s)), []);
  });
}
