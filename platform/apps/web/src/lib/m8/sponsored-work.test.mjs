// What the sponsorship and bounty page says, and how a brief from the tab becomes an offer (#1570).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { explainFunding } from "./funding-records.ts";
import { blankOffer, changedTerms, formOf, formOfBrief, offerOf, sponsoredResponse, stepText, SUBMISSION } from "./sponsored-work.ts";

const workflow = readFileSync(new URL("../../../../../packages/schemas/src/domain/funding-workflow.ts", import.meta.url), "utf8"), rules = workflow.slice(0, workflow.indexOf("Application package (#1571)"));
const person = (n) => `15700000-0000-4000-8000-00000000000${n}`, place = { projectId: "treasury", sponsorId: person(1), revision: 1 }, name = (id) => `P${id.at(-1)}`;
const full = { ...blankOffer(), id: "reader", purpose: "Calibrate", deliverables: "A tested reader\n\nA note", rights: "Author keeps copyright", amount: "5000", evaluationRules: "Matches the key", milestones: [{ id: "m1", dueOn: "2027-04-01" }], reviewerId: person(2), maintenanceOwnerId: person(3), invited: [person(3)], withdrawalTerms: "Before a claim", disputeTerms: "Another reviewer" };

test("every refusal of the rules has a sentence, and every state a name", () => {
  const codes = [...rules.matchAll(/no\("([a-z_]+)"\)/g), ...rules.matchAll(/new Error\("([a-z_]+)"\)/g), ...rules.matchAll(/\? no\("([a-z_]+)"\)/g)].map((m) => m[1]).filter((code) => !["not_found", "record_duplicate"].includes(code));
  assert.ok(new Set(codes).size > 18, `${new Set(codes).size} codes`);
  for (const code of new Set(codes)) assert.ok(!explainFunding(`sponsored_${code}`).includes("The service answered"), code);
  assert.deepEqual([...rules.match(/submissionId: string\): ([^{]+)\{/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort(), Object.keys(SUBMISSION).sort());
});

test("a brief fills in only what it knows, and never the made-up project of the brief", () => {
  const form = formOfBrief({ instrument: "rd_sponsorship", subject: "model", amount: "400050", deliverable: "Draft", evidence: "Passing test", milestone: "15 Dec 2026", rights: "Author", reviewer: "Somebody", dispute: "Talk", projectId: "PRJ-014" });
  assert.equal(form.type, "research_sponsorship"); assert.equal(form.amount, "4000.50"); assert.equal(form.origin, "imported_draft");
  assert.deepEqual([form.id, form.reviewerId, form.maintenanceOwnerId, form.invited, form.milestones], ["", "", "", [], [{ id: "", dueOn: "" }]]);
  assert.doesNotMatch(JSON.stringify(form), /PRJ-014|Somebody|15 Dec/);
  assert.equal(formOfBrief({ amount: "4 000" }).amount, "");
});

test("an offer is complete and names three different people, or says what is wrong", () => {
  const made = offerOf(full, place, "500000"); assert.ok("offer" in made); assert.deepEqual(made.offer.deliverables, ["A tested reader", "A note"]); assert.equal(made.offer.projectId, "treasury");
  assert.deepEqual(formOf(made.offer), { ...full, deliverables: "A tested reader\nA note", amount: "5000.00" });
  assert.match(offerOf(full, place, null).problem, /above zero/); assert.match(offerOf({ ...full, invited: [] }, place, "1").problem, /Invite/);
  for (const change of [{ reviewerId: person(1) }, { reviewerId: person(3) }, { invited: [person(1)] }]) assert.match(offerOf({ ...full, ...change }, place, "1").problem, /different people/);
  assert.match(offerOf({ ...full, rights: "" }, place, "1").problem, /missing/);
  const sponsorship = offerOf({ ...full, type: "research_sponsorship" }, place, "1"); assert.ok(!("claimRule" in sponsorship.offer));
  assert.deepEqual(changedTerms(made.offer, { ...made.offer, purpose: "Other" }, name), [{ label: "Purpose", before: "Calibrate", after: "Other" }]);
});

test("every step is a sentence with its reason, and an answer that claims a payment or a qualified model is refused", () => {
  const event = { id: "step-1", actorId: person(1), submissionId: "step-0", successorId: person(2), reviewerId: person(2), holderId: person(2), decision: "reject", ground: "rights", rationale: "Because.", reason: "Because." };
  for (const kind of [...rules.matchAll(/kind: z\.literal\("([a-z_]+)"\), id: Id, actorId/g)].map((m) => m[1])) { const text = stepText({ termsVersion: 1, at: "2027-03-01T12:00:00.000Z", event: { ...event, kind } }, name); assert.match(text, /^P1 /, kind); if (!["claim", "release", "submit"].includes(kind)) assert.match(text, /Because\.$/, kind); }
  const answer = { readerId: person(1), projectId: "treasury", offers: [], people: [], versions: [], may: { write: true }, paidByGefiMinor: "0", qualifiesModel: false };
  assert.equal(sponsoredResponse.safeParse(answer).success, true);
  assert.equal(sponsoredResponse.safeParse({ ...answer, paidByGefiMinor: "1" }).success, false); assert.equal(sponsoredResponse.safeParse({ ...answer, qualifiesModel: true }).success, false);
});
