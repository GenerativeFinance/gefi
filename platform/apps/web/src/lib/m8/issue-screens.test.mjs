// #1513 finished screens: every registered screen has a view, a logic module and notes; every state builds at both
// layouts; and nothing in them names a real address, a private document or an outside service.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { ISSUE_SECTIONS, designFor } from "./issue-designs.ts";
import { SCREEN_TABS, ScreenLogic, layoutFor } from "./issue-screens/screen-logic.mjs";

const LOGIC = new URL("./issue-screens/", import.meta.url);
const VIEWS = new URL("../../components/m8/issue-screens/", import.meta.url);
const notesOf = (key) => JSON.parse(readFileSync(new URL(`notes-${key}.json`, LOGIC), "utf8"));
const FINISHED = ISSUE_SECTIONS.flatMap((s) => notesOf(s.key).map((d) => ({ ...d, section: s })));
const filesIn = (dir, pattern) => readdirSync(dir).filter((f) => pattern.test(f)).map((f) => Number(f.match(/\d+/)[0])).sort((a, b) => a - b);
const sorted = (list) => [...list].sort((a, b) => a - b);

test("each section registers exactly the screens it has notes for", () => {
  for (const s of ISSUE_SECTIONS) {
    const source = readFileSync(new URL(`section-${s.key.slice(1)}.ts`, VIEWS), "utf8");
    const entries = [...source.matchAll(/^\s+(\d+): dynamic\(\(\) => import\("\.\/i(\d+)"\)/gm)];
    for (const [, n, file] of entries) assert.equal(n, file, `section ${s.key} loads the wrong file for #${n}`);
    const registered = entries.map((m) => Number(m[1]));
    assert.deepEqual(registered, notesOf(s.key).map((d) => d.n), s.key);
    for (const n of registered) assert.ok(s.issues.includes(n), `#${n} is not in ${s.key}`);
  }
  const all = sorted(FINISHED.map((d) => d.n));
  assert.ok(all.length > 0);
  assert.deepEqual(filesIn(LOGIC, /^i\d+\.mjs$/), all, "logic modules");
  assert.deepEqual(filesIn(VIEWS, /^i\d+\.tsx$/), all, "views");
});

test("every finished screen has a title and usable notes", () => {
  for (const d of FINISHED) {
    assert.ok(designFor(d.n), `#${d.n}`);
    assert.ok(d.title && d.line && d.notes.length >= 5, `#${d.n}`);
    for (const note of d.notes) {
      assert.ok(note.title, `#${d.n}`);
      assert.ok(note.paragraphs.length + note.items.length > 0, `#${d.n} ${note.title} is empty`);
      for (const text of [...note.paragraphs, ...note.items]) assert.ok(text.trim(), `#${d.n} ${note.title}`);
    }
  }
});

test("every state of every screen builds at both layouts, and each tab changes the shown state", async () => {
  const seen = globalThis.window;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1440 };
  try {
    for (const { n } of FINISHED) {
      const { Screen } = await import(new URL(`i${n}.mjs`, LOGIC).href);
      for (const width of [1440, 390]) {
        const logic = new Screen();
        assert.ok(logic instanceof ScreenLogic, `#${n}`);
        logic.setWidth(width);
        for (const tab of SCREEN_TABS) {
          logic.setState({ tab });
          assert.doesNotThrow(() => logic.renderVals(), `#${n} ${tab} at ${width}`);
          assert.equal(logic.state.tab, tab, `#${n}`);
        }
      }
    }
  } finally {
    if (seen === undefined) delete globalThis.window;
    else globalThis.window = seen;
  }
});

test("the layout follows the frame's width", () => {
  assert.deepEqual([1440, 1001, 1000, 761, 760, 320].map(layoutFor), ["w1440", "w1440", "w1024", "w1024", "w390", "w390"]);
});

test("a screen only reaches into its own frame, so nothing it starts outlives it on another page", () => {
  for (const { n } of FINISHED) {
    const text = readFileSync(new URL(`i${n}.mjs`, LOGIC), "utf8");
    assert.doesNotMatch(text, /\b(?:document|window)\.addEventListener|setInterval|closest\("main/, `#${n}`);
    assert.doesNotMatch(text, /role=tab|aria-selected/, `#${n} looks for tabs; the app has state buttons`);
  }
});

// Pull requests that are on main. A merge is final, so this list never goes stale; add a number when a screen cites one more.
const ON_MAIN = [1864, 1881, 1889, 1892, 1905, 1917, 1922, 1924, 1925, 1933, 1947, 1948, 1956, 2012, 2049, 2054];

test("no screen or note calls a pull request that is on main open, a draft or not merged", () => {
  const stale = new RegExp(
    `(?:\\bopen (?:draft )?(?:pull requests?|change)|\\bproposed (?:change|(?:code|in)(?: of| in)?(?: pull request)?)) #(?:${ON_MAIN.join("|")})\\b` +
      `|#(?:${ON_MAIN.join("|")})\\b[^.;#]{0,100}(?:, open\\b|\\bopen and not merged|\\bnot on main|, proposed\\b|\\bopen pull request)`,
    "i",
  );
  assert.match("Rules in open pull request #1892.", stale);
  assert.match("#1892 pull request with the rules of this screen, open, not on main", stale);
  for (const dir of [LOGIC, VIEWS])
    for (const file of readdirSync(dir)) {
      const text = readFileSync(new URL(file, dir), "utf8").replace(/\s+/g, " ");
      assert.equal(text.match(stale)?.[0], undefined, file);
    }
});

test("no screen or note carries a real address, a private document or an outside service", () => {
  // Reserved example domains are the only addresses a fictional record may use; the one real
  // address allowed is this repository, where the public evidence files are.
  const forbidden = [
    /drive\.google|docs\.google|claude\.ai/i,
    /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/,
    /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/,
    /https?:\/\/(?=[\w$])(?!www\.w3\.org\/2000\/svg|github\.com\/GenerativeFinance\/gefi\/|\$\{HOSTS\[|(?:[\w-]+\.)*example(?:\.(?:com|org|net|test))?\b|[\w.-]+\.(?:example|test|invalid)\b)/i,
    /[\w.+-]+@(?!(?:[\w-]+\.)*(?:example(?:\.(?:com|org|net))?|test|invalid)\b)[\w-]+\.[a-z]{2,}/i,
  ];
  const files = [
    ...FINISHED.flatMap((d) => [new URL(`i${d.n}.mjs`, LOGIC), new URL(`i${d.n}.tsx`, VIEWS)]),
    ...ISSUE_SECTIONS.map((s) => new URL(`notes-${s.key}.json`, LOGIC)),
  ];
  for (const file of files) {
    assert.ok(existsSync(file), file.pathname);
    const text = readFileSync(file, "utf8");
    for (const pattern of forbidden) assert.doesNotMatch(text, pattern, file.pathname.split("/").pop());
  }
});
