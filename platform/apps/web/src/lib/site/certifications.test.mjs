import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CERTIFICATION_DECISION, CERTIFICATIONS } from "./certifications.ts";

// #1288: /privacy may not show a certification status the repository cannot back.
const web = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const privacy = readFileSync(join(web, "src/app/(public)/privacy/page.tsx"), "utf8");
const securitySection = privacy.slice(privacy.indexOf('id="security-status"'));

test("SOC 2 Type II, ISO 27001 and ISO 42001 each read Not certified", () => {
  for (const name of ["SOC 2 Type II", "ISO 27001", "ISO 42001"]) {
    const row = CERTIFICATIONS.find((c) => c.name === name);
    assert.ok(row, `${name} is listed`);
    assert.equal(row.status, "Not certified", name);
  }
});

test("no row reads In progress, and any other status links a dated evidence record", () => {
  for (const row of CERTIFICATIONS) {
    assert.doesNotMatch(`${row.status} ${row.note}`, /in progress/i, row.name);
    if (row.status !== "Not certified") {
      assert.ok(row.evidence && /^https:\/\//.test(row.evidence), `${row.name}: "${row.status}" needs an evidence link`);
    }
  }
});

test("every row cites #1254 and names its owner role and as-of date", () => {
  assert.equal(CERTIFICATION_DECISION.issue, 1254);
  assert.notEqual(CERTIFICATION_DECISION.state, "answered", "update this test with the answer's link once #1254 is answered");
  for (const row of CERTIFICATIONS) {
    assert.equal(row.decision, 1254, row.name);
    assert.ok(row.ownerRole.length > 0, `${row.name}: owner role`);
    assert.match(row.asOf, /^\d{1,2} [A-Z][a-z]{2} \d{4}$/, `${row.name}: as-of date`);
  }
});

test("the self-assessment row stays off until it cites #1254 with a counsel-reviewed record", () => {
  const regulatory = CERTIFICATIONS.filter((c) => /GDPR|AI Act/i.test(c.name));
  for (const row of regulatory) assert.ok(row.evidence, `${row.name} needs a dated, counsel-reviewed self-assessment`);
  assert.doesNotMatch(securitySection, /Self-assessed|GDPR|AI Act/);
});

test("/privacy renders its certification cards from the list, and names the list", () => {
  assert.match(securitySection, /CERTIFICATIONS\.map\(/, "cards are read from CERTIFICATIONS");
  for (const name of ["SOC 2", "ISO 27001", "ISO 42001"]) {
    assert.doesNotMatch(securitySection, new RegExp(`<p className="b">${name}`), `no hard-coded ${name} card`);
  }
  assert.doesNotMatch(privacy, /In progress/);
  assert.doesNotMatch(privacy, /one shared status list/, "the sentence names the actual list");
  assert.match(securitySection, /lib\/site\/certifications\.ts/);
});
