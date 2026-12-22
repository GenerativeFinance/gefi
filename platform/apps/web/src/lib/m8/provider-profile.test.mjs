import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PROVIDER_STATES, PROVIDER_STATE_KEYS, PROVIDER_PAGE_ACTIONS, localDraftRows, parseProviderState, providerOverview, providerRows,
  providerTiles, registeredCount,
} from "./provider-profile.ts";
import { GRANTS, REGISTERED_DATASETS, recipientsNow, sharingNow, usedBy } from "./provider-sharing.ts";
import { RUNS } from "./fixtures.ts";

const draft = (n, purpose = "evaluation") => ({
  id: `LOCAL-DATA-${n}`, version: 1, name: `Draft ${n}`, owner: "Demo custodian", currency: "USD", columns: ["amount"],
  eventTime: "2026-11-30T00:00:00Z", availableTime: "2026-12-01T00:00:00Z", connection: "not_connected",
  purpose: "pending_review", rights: "unreviewed", source: "local_metadata_draft", location: "Local", license: "L-1",
  proposal: { fields: [{ name: "amount", type: "number", unit: "USD" }], artifactOrigin: "x", storageBoundary: "participant_local",
    publicationTime: "2026-12-02T00:00:00Z", requestedPurpose: purpose, sensitiveFields: [] },
});
const tile = (key, drafts, label) => providerTiles(key, drafts).find(([l]) => l === label)?.[1];

test("all eight designed states exist and an unknown ?state falls back to enrolled", () => {
  assert.deepEqual([...PROVIDER_STATE_KEYS].sort(), Object.keys(PROVIDER_STATES).sort());
  assert.equal(PROVIDER_STATE_KEYS.length, 8);
  assert.equal(parseProviderState("pending"), "pending");
  for (const bad of [undefined, "", "approved", ["pending"]]) assert.equal(parseProviderState(bad), "enrolled");
  assert.equal(PROVIDER_STATES.denied.announce, "alert");
  assert.equal(PROVIDER_STATES.lapsed.announce, "alert");
  assert.equal(PROVIDER_STATES.enrolled.cta.label, "Connect a source");
  assert.ok("retry" in PROVIDER_STATES.offline.cta && "retry" in PROVIDER_STATES.unavailable.cta);
});

test("registered datasets: 2 when enrolled or ended, 0 when empty, no count where the read is not answered", () => {
  assert.equal(registeredCount("enrolled"), REGISTERED_DATASETS.length);
  assert.equal(registeredCount("enrolled"), 2);
  assert.equal(registeredCount("empty"), 0);
  for (const key of ["noprofile", "pending", "offline", "unavailable", "denied"]) assert.equal(registeredCount(key), null);
  assert.equal(tile("enrolled", 1, "Registered datasets"), "2");
  assert.equal(tile("lapsed", 1, "Registered datasets"), "2 · still readable");
  assert.equal(tile("empty", 1, "Registered datasets"), "0");
  assert.equal(tile("unavailable", 1, "Registered datasets"), "Unknown");
  for (const key of ["noprofile", "offline", "denied"]) assert.equal(tile(key, 1, "Registered datasets"), undefined, `${key}: no count`);
});

test("local drafts are counted from the tab and never as registered datasets", () => {
  for (const n of [0, 1, 3]) {
    const drafts = Array.from({ length: n }, (_, i) => draft(i));
    assert.equal(tile("enrolled", n, "Local drafts in this tab").split(" · ")[0], String(n));
    assert.equal(tile("enrolled", n, "Registered datasets"), "2");
    assert.equal(providerRows("enrolled", drafts).length, 2 + n);
    assert.equal(providerRows("empty", drafts).length, n, "empty shows only the local drafts");
    assert.equal(providerRows("noprofile", drafts).length, n);
  }
  assert.equal(providerRows("denied", [draft(1)]), null, "no write permission: no table");
  assert.deepEqual(providerTiles("denied", 1).map(([l]) => l), ["Sharing as", "Your access", "Provider writes"]);
});

test("local draft rows say what a draft cannot do", () => {
  const [row] = localDraftRows([draft(7, "derived_artifact")]);
  assert.deepEqual(row.cells.slice(1), [
    "None · a draft has no version", "Requested: derived artifact (intent only)", "Cannot be shared", "Cannot be used",
    "Local draft · this tab only · unsubmitted",
  ]);
  assert.equal(row.action.label, "Continue draft");
  assert.equal(row.action.href, "/data?dataset=LOCAL-DATA-7%401");
});

test("registered rows are derived from the fixture: grants, results and rights", () => {
  assert.deepEqual(sharingNow(GRANTS, "SNP-0031"), { active: 3, unused: 1 });
  assert.deepEqual(sharingNow(GRANTS, "SNP-0031", "2027-02-01T00:00:00Z"), { active: 2, unused: 0 }, "GRT-0046 expired");
  assert.deepEqual(sharingNow(GRANTS, "SNP-0031", "2026-12-01T00:00:00Z"), { active: 0, unused: 0 }, "not yet started");
  assert.deepEqual(usedBy("SNP-0031"), ["RUN-2291", "RUN-2292"]);
  for (const id of usedBy("SNP-0031")) assert.ok(id in RUNS);
  assert.deepEqual(usedBy("SNP-0029"), []);
  const [billing, bank] = providerRows("enrolled", []);
  assert.deepEqual(billing.cells, [
    "Billing export · DS-0131", "SNP-0031 · version 1 · as of 1 Dec 2026", "Internal analysis · POL-0131 v1",
    "3 active grants, 1 of them unused", "RUN-2291, RUN-2292", "Registered · read back 2 Dec 2026",
  ]);
  assert.deepEqual(bank.cells, [
    "Bank statement · DS-0129", "SNP-0029 · version 1 · as of 28 Nov 2026", "Unknown · no policy recorded",
    "None · no method is eligible", "No recorded result", "Registered · rights missing",
  ]);
  assert.equal(billing.action.label, "Open version");
  assert.equal(bank.action.label, "Check rights");
});

test("overview: recipients from active grants, quality unavailable rather than 0", () => {
  const rows = Object.fromEntries(providerOverview("enrolled"));
  assert.equal(rows["People who may use your data now"], recipientsNow(GRANTS, ["SNP-0031", "SNP-0029"]).join(", "));
  assert.match(rows["Quality summary"], /^Unavailable/);
  assert.equal(rows["Latest activity"], "10 Dec 2026 13:40 UTC · direct read of Billing export under GRT-0044");
  assert.equal(rows["Latest refusal"], "8 Dec 2026 16:30 UTC · request REQ-0052 refused (training not permitted) · no access changed");
  assert.deepEqual(Object.fromEntries(providerOverview("empty"))["People who may use your data now"], "Nobody · no grants");
  for (const key of ["noprofile", "pending", "denied", "offline", "unavailable"]) assert.equal(providerOverview(key), null);
});

test("no product copy carries design commentary, and unknown values never read 0", () => {
  const copy = JSON.stringify([PROVIDER_STATES, PROVIDER_PAGE_ACTIONS,
    ...PROVIDER_STATE_KEYS.map((k) => [providerTiles(k, 1), providerRows(k, [draft(1)]), providerOverview(k)])]);
  assert.doesNotMatch(copy, /OBSERVED|PROPOSED|proposed|#\d+|△|▲/);
  for (const key of ["noprofile", "pending", "offline", "unavailable", "denied"])
    for (const [label, value] of providerTiles(key, 1))
      if (label !== "Local drafts in this tab") assert.doesNotMatch(value, /^0\b/, `${key} ${label}`);
  assert.equal(tile("enrolled", 1, "Earnings"), "Not shown here · payments not implemented");
});
