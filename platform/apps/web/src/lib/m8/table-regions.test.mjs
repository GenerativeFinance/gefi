// #96: every horizontally scrolling table wrapper (`.tw`) in the workspace is a named, keyboard-focusable region,
// so all columns of a dense table stay reachable at 320 CSS px and 400% zoom. Files that open PRs are rewriting
// are listed with the PR that owns them; remove an entry once that PR lands and its wrappers are named.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const root = new URL("../../", import.meta.url).pathname;
const DEFERRED = new Map([
  ["components/m8/module-workbench.tsx", "#460, #462, #464"],
  ["components/m8/financial-journey.tsx", "#434, #462"],
  ["app/(workspace)/evaluation/page.tsx", "#434"],
  ["app/(workspace)/governance/page.tsx", "#434"],
  ["app/(workspace)/reviews/page.tsx", "#434"],
  ["app/(workspace)/reports/page.tsx", "#434"],
  ["app/(workspace)/scenarios/page.tsx", "#434"],
  ["app/(workspace)/marketplace/page.tsx", "Session 14"],
  ["app/(workspace)/portfolio/page.tsx", "#460"],
  ["app/(workspace)/collaboration/page.tsx", "#464"],
]);

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(tsx|jsx)$/.test(name) ? [path] : [];
  });
}

test("workspace table wrappers are named, focusable regions", () => {
  const missing = [];
  for (const path of [...sources(join(root, "components/m8")), ...sources(join(root, "app/(workspace)"))]) {
    const file = relative(root, path);
    if (DEFERRED.has(file)) continue;
    const text = readFileSync(path, "utf8");
    for (const match of text.matchAll(/<div className="tw"([^>]*)>/g)) {
      const attrs = match[1];
      const ok = /role="region"/.test(attrs) && /tabIndex=\{0\}/.test(attrs) && /aria-label(ledby)?=/.test(attrs);
      if (!ok) missing.push(`${file}: <div className="tw"${attrs}>`);
    }
  }
  assert.deepEqual(missing, []);
});

test("deferred entries still exist, so the list cannot silently go stale", () => {
  for (const file of DEFERRED.keys()) assert.ok(statSync(join(root, file)).isFile(), file);
});
