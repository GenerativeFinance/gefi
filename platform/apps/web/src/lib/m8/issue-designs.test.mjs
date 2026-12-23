import assert from "node:assert/strict";
import test from "node:test";
import {
  ISSUE_SECTIONS, KIND_LABEL, STATE_KEYS, allDesigns, designFor, designProblems, issueHref, parseIssueParam, primaryActionIndex,
} from "./issue-designs.ts";

const ROADMAP = {
  s1: [82, 1280, 1288, 1292, 1293, 1294, 1295, 1535],
  s2: [1529, 1530, 1531, 1532, 1533, 1534, 1558],
  s3: [1540, 1541, 1542, 1543, 1544, 1545, 1546],
  s4: [1549, 1550, 1559, 1560, 1561, 1562, 1563],
  s5: [1551, 1552, 1553, 1554, 1555, 1556, 1557],
  s6: [1566, 1567, 1568, 1569, 1570, 1571, 1572, 1573],
  s7: [1536, 1537, 1538, 1539],
  s8: [1517, 1518, 1522, 1523, 1527, 1576, 1577, 1578],
  s9: [1574, 1575],
};

test("every issue listed on #1513 has exactly one design, in roadmap order", () => {
  assert.deepEqual(ISSUE_SECTIONS.map((s) => s.key), Object.keys(ROADMAP));
  for (const s of ISSUE_SECTIONS) {
    assert.deepEqual(s.designs.map((d) => d.n), ROADMAP[s.key], s.name);
    assert.deepEqual(s.issues, ROADMAP[s.key], s.name);
  }
  const numbers = allDesigns().map((d) => d.n);
  assert.equal(numbers.length, 58);
  assert.equal(new Set(numbers).size, 58);
});

test("every design passes the structural and content checks", () => {
  assert.deepEqual(allDesigns().flatMap(designProblems), []);
});

test("held actions never lead anywhere and every screen has one action that opens the next step", () => {
  for (const d of allDesigns()) {
    const i = primaryActionIndex(d);
    assert.ok(i >= 0, `#${d.n}`);
    assert.notEqual(d.actions[i].kind, "held");
    assert.ok(Object.keys(KIND_LABEL).includes(d.actions[i].kind));
    for (const key of STATE_KEYS.slice(1)) assert.ok(d.states[key].head.length > 0, `#${d.n} ${key}`);
  }
});

test("a design that breaks the rules is reported", () => {
  const good = designFor(1541).design;
  const bad = { ...good, actions: good.actions.map((a) => ({ ...a, kind: "held" })), table: { ...good.table, widths: [50, 50] }, lede: "See https://example.test" };
  const problems = designProblems(bad);
  assert.ok(problems.some((p) => p.includes("every action is held")));
  assert.ok(problems.some((p) => p.includes("widths")));
  assert.ok(problems.some((p) => p.includes("forbidden text")));
});

test("issue routes parse strictly and link to neighbours in reading order", () => {
  assert.equal(parseIssueParam("1541"), 1541);
  for (const v of ["01541", "1541a", "", "-1", "1e3", "9999999"]) assert.equal(parseIssueParam(v), null, v);
  assert.equal(designFor(9999), null);
  const first = designFor(82);
  assert.equal(first.previous, null);
  assert.equal(first.next.n, 1280);
  assert.equal(designFor(1575).next, null);
  assert.equal(designFor(1529).section.key, "s2");
  assert.equal(issueHref(1541), "/issue-designs/1541");
});
