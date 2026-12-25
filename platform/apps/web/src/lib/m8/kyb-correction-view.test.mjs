import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import raw from "./kyb-correction-observed.json" with { type: "json" };
import { KYB_RESULT, dayText, decodeKybCorrections, readKybCorrections, shareText } from "./kyb-correction-view.ts";
import { modelEvidenceFor } from "../site/model-evidence.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, PLATFORM), "utf8");
/** Changes one recorded case and gives it a matching digest, so only the schema or the agreement checks can refuse it. */
function resealed(index, change) {
  const copy = structuredClone(raw);
  const { record } = copy.cases[index];
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}

test("the source is the committed result, and its own index names the same digest", () => {
  assert.equal(sha(read(KYB_RESULT.path)), KYB_RESULT.sha256);
  assert.equal(JSON.parse(read(KYB_RESULT.path.replace("result.json", "index.json"))).files["result.json"].sha256, KYB_RESULT.sha256);
  assert.deepEqual(raw.source, KYB_RESULT);
});

test("the dates keep what was known apart from when it applies", () => {
  assert.deepEqual(decodeKybCorrections(raw).dates, { first: "31 January 2026", note: "1 February 2026", correction: "10 February 2026", effective: "1 January 2026" });
  assert.equal(dayText("2026-12-05"), "5 December 2026");
});

test("a link leaves competing claims and no share", () => {
  const [link] = decodeKybCorrections(raw).cases;
  assert.deepEqual([link.before.grouping, link.before.members, link.before.unattributed], ["Two separate entities", "Record A", "40% (2/5)"]);
  assert.equal(link.before.reason, "This is the 40% held by B, because B names no owner.");
  assert.deepEqual([link.after.grouping, link.after.members], ["One entity", "Records A and B"]);
  assert.equal(link.after.unattributed, "Not calculated: the ownership claims conflict");
  assert.equal(link.after.reason, "The earlier claims of 40% and 60% now compete for the same holding, so no share is calculated.");
  assert.deepEqual(link.after.claims, ["Records A and B, as one entity: claims of 40% and 60% compete, so no holding is stated"]);
  assert.doesNotMatch(JSON.stringify(link.after), /\b0%|"0"|null|""/);
});

test("a split adds the share of B to the share of U", () => {
  const split = decodeKybCorrections(raw).cases[1];
  assert.deepEqual([split.before.grouping, split.before.members, split.before.unattributed], ["One entity", "Records A and B", "40% (2/5)"]);
  assert.deepEqual([split.after.grouping, split.after.members, split.after.unattributed], ["Two separate entities", "Record A", "70% (7/10)"]);
  assert.equal(split.after.reason, "This is the 30% held by B plus the 40% held by U, because B and U name no owner.");
  assert.deepEqual(split.after.claims, ["Record A: 30%", "Record B: 30%, but names no owner of its own", "Record U: 40%, but names no owner of its own"]);
});

test("a missing share is never a zero or another number", () => {
  assert.doesNotMatch(shareText(null), /\d/);
  for (const forced of [{ numerator: "0", denominator: "1" }, { numerator: "2", denominator: "5" }, "0", 0, undefined])
    assert.equal(readKybCorrections(resealed(0, (value) => { value.after.unattributedShare = forced; })).kind, "unavailable", JSON.stringify(forced));
  assert.throws(() => decodeKybCorrections(resealed(1, (value) => { value.after.unattributedShare = null; })), /do not agree/);
  assert.throws(() => decodeKybCorrections(resealed(1, (value) => { value.after.unattributedShare = { numerator: "2", denominator: "5" }; })), /do not agree/);
});

test("records, versions and dates that do not fit the correction are refused", () => {
  const changes = [
    (value) => { value.after.groups = value.before.groups; },
    (value) => { value.after.claims[0].members = ["A"]; },
    (value) => { value.membershipChanges[0].afterMembers = ["A"]; },
    (value) => { value.note.sourceVersionId = value.after.source.id; },
    (value) => { value.note.recordedOn = "2026-02-10"; },
    (value) => { value.correction.availableOn = "2026-01-31"; },
    (value) => { value.correction.kind = "split"; },
  ];
  for (const change of changes) assert.throws(() => decodeKybCorrections(resealed(0, change)), /do not agree/, change.toString());
});

test("altered bytes, unknown fields and a claimed review show nothing", () => {
  const tampered = structuredClone(raw);
  tampered.cases[0].record.json = tampered.cases[0].record.json.replace("2026-02-10", "2026-01-31");
  assert.deepEqual(readKybCorrections(tampered), { kind: "unavailable", message: "A recorded case does not match its digest." });
  const unreadable = { kind: "unavailable", message: "The recorded corrections could not be read." };
  for (const report of [
    { ...raw, extra: true }, { ...raw, source: { ...raw.source, sha256: "0".repeat(64) } }, { ...raw, cases: [...raw.cases].reverse() }, null,
    resealed(0, (value) => { value.extra = 1; }), resealed(0, (value) => { value.after.reviewStatus = "reviewed"; }),
    resealed(1, (value) => { value.refusals.pop(); }), resealed(1, (value) => { value.requiresIndependentNewReview = false; }),
  ]) assert.deepEqual(readKybCorrections(report), unreadable);
  assert.equal(readKybCorrections().kind, "ready");
});

test("only the KYB Graph page shows the section, and it claims no review or approval", () => {
  const page = read("apps/web/src/app/(workspace)/models/[slug]/page.tsx");
  assert.equal((page.match(/<KybCorrectionView/g) ?? []).length, 1);
  assert.match(page, /\{model\.slug === "kyb-graph" && <KybCorrectionView \/>\}/);
  const view = read("apps/web/src/components/m8/kyb-correction-view.tsx");
  assert.doesNotMatch(view + JSON.stringify(decodeKybCorrections(raw)), /\b(approved|verified|compliant|certified|passed)\b/i);
  assert.doesNotMatch(view, /<(button|form|input|select)\b|1556|reviewer.s note/i);
});

test("the note about the register matches what the register record says", () => {
  const study = modelEvidenceFor("kyb-graph").items.find((item) => item.id.startsWith("gfm15-kyb-registry-corrections "));
  assert.equal(study?.chip.label, "Results not read");
});
