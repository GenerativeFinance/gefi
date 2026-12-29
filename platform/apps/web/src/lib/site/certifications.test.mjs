import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CAPABILITY_TRUTH } from "../m8/capability-truth.ts";
import { CERTIFICATION_DECISION, certificationWording, CERTIFICATIONS } from "./certifications.ts";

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
  assert.equal(CERTIFICATION_DECISION.state, "answered");
  assert.match(CERTIFICATION_DECISION.answerUrl, /\/issues\/1254#issuecomment-\d+$/, "the answer itself is linked");
  assert.equal(CERTIFICATION_DECISION.answeredOn, "24 Dec 2026");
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

test("the copyable wording is built from the row and never outruns its status", () => {
  for (const row of CERTIFICATIONS) {
    const wording = certificationWording(row);
    assert.ok(wording.includes(row.name), row.name);
    assert.match(wording, /is not certified to /);
    assert.ok(wording.includes(row.asOf), `${row.name}: as-of date`);
  }
  const [row] = CERTIFICATIONS;
  const evidence = "https://example.com/record";
  for (const status of ["Engagement recorded", "Certified"]) {
    assert.equal(certificationWording({ ...row, status }), null, `${status} without evidence gets no wording`);
    const backed = certificationWording({ ...row, status, evidence });
    assert.equal(backed, `GeFi’s recorded status for ${row.name} is “${status}” as of ${row.asOf}. Record: ${evidence}`);
  }
  assert.equal(certificationWording({ ...row, evidence }), null, "evidence beside Not certified is a contradiction");
});

test("each claim shows its status while closed, and its record, need, owner, decision and date when open", () => {
  const summary = securitySection.match(/<summary>.*<\/summary>/)[0];
  assert.ok(summary.includes("{row.name}") && summary.includes("{row.status}"));
  for (const field of ["row.note", "row.needs", "row.ownerRole", "row.decision", "row.asOf", "CERTIFICATION_DECISION.state", "CERTIFICATION_DECISION.answeredOn"]) {
    assert.ok(securitySection.includes(`{${field}}`), field);
  }
  assert.match(securitySection, /<CopyWording text=\{wording\} about=\{row\.name\}/);
  for (const row of CERTIFICATIONS) assert.ok(row.needs.length > 0, `${row.name}: what a record would need`);
  assert.equal(securitySection.match(/href=\{CERTIFICATION_DECISION\.answerUrl\}/g).length, 2, "the intro and each row link the answer");
  assert.doesNotMatch(securitySection, /open decision/);
  // Counsel's review is outstanding. This fails if someone records it here without updating the page text.
  assert.equal(CERTIFICATION_DECISION.counselReviewed, false);
  assert.match(securitySection, /counselReviewed \? null : " Legal counsel has not reviewed that decision\."/);
  assert.match(securitySection, /counselReviewed \? null : " Counsel has not reviewed it\."/);
});

test("the assurance report request stays unavailable, with its reason", () => {
  assert.match(securitySection, /<button[^>]*aria-disabled="true" aria-describedby="assurance-reason">Request an assurance report</);
  assert.match(securitySection, /id="assurance-reason"[^>]*>Unavailable\. No assurance report exists, so there is nothing to request\./);
});

test("the sign-in row comes from capability truth, and the page links to the full table", () => {
  const rows = CAPABILITY_TRUTH.filter((r) => r.capability === "Sign-in and sessions");
  assert.equal(rows.length, 1, "/privacy selects this row by name; update the page if it is renamed");
  assert.match(privacy, /CAPABILITY_TRUTH\.find\(\(row\) => row\.capability === "Sign-in and sessions"\)/);
  for (const field of ["capability", "status", "detail"]) assert.ok(securitySection.includes(`{SIGN_IN.${field}}`), field);
  assert.ok(!privacy.includes(rows[0].status), "no hard-coded sign-in status");
  assert.match(securitySection, /href="\/programme#h-truth">Open the capability table in the demo workspace</);
  const programme = readFileSync(join(web, "src/app/(workspace)/programme/page.tsx"), "utf8");
  assert.match(programme, /id="h-truth"/, "the link target exists");
});

test("no independent security test is claimed while the external test is not commissioned", () => {
  assert.match(securitySection, /No independent security test is recorded\./);
  const gate = readFileSync(join(web, "../../docs/security/gate-reviews/README.md"), "utf8");
  assert.match(gate, /external penetration test[^\n]*Not commissioned/, "the record changed; update the sentence on /privacy");
});
