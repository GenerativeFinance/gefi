// #1577: the record the web app prints on /evidence. It is built here from the merged reference code
// (computation-receipt.ts) and from the decision record's own table, and must equal the committed file
// platform/contracts/v1/assurance-levels.json. A changed sentence, level, refusal code or route outcome fails this test
// until the file is written again with GEFI_WRITE_ASSURANCE_VIEW=1. Keys and receipts are synthetic and made for each
// run; nothing random (key, signature, payload digest) goes into the file. No route uses the reference code.
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASSURANCE, STANDING_GAP, checkReceipt, compareRoutes, signingBytes, type Assurance, type ReceiptCode, type ReceiptPolicy, type ReceiptResult } from "./computation-receipt.js";

const MODULE = "platform/apps/api/src/computation-receipt.ts", DOCUMENT = "platform/docs/decision-packets/1577-assurance-levels.md";
const committed = new URL("../../../contracts/v1/assurance-levels.json", import.meta.url);
const document = readFileSync(new URL("../../../docs/decision-packets/1577-assurance-levels.md", import.meta.url), "utf8");

const pair = generateKeyPairSync("ed25519");
const input = "a".repeat(64), output = "b".repeat(64), image = "c".repeat(64), now = new Date("2026-12-24T12:00:00Z");
const scope = { organization: "synthetic-institution", project: "synthetic-project", purpose: "test" };
const payload = {
  schema: "gefi.computation-receipt.v1", receiptId: "R-1", keyId: "K-1", scope, software: { name: "synthetic-workload", version: "1.0.0", sourceRevision: "d".repeat(40), imageSha256: image },
  inputSha256: input, outputSha256: output, origin: { operator: "Synthetic operator", architecture: "x86_64" }, issuedAt: "2026-12-24T11:00:00Z", expiresAt: "2026-12-25T11:00:00Z", gaps: ["No log was kept"],
};
const key = { keyId: "K-1", operator: "Synthetic operator", publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(), validFrom: "2026-12-01T00:00:00Z", validTo: "2027-01-01T00:00:00Z", revokedAt: null as string | null, approvedBy: "Synthetic approver" };
const policy: ReceiptPolicy = { keys: [key], maxAgeSeconds: 7200, scope, images: [image] };
const signed = (changes: Record<string, unknown> = {}) => { const value = { ...payload, ...changes }; return { payload: value, signature: sign(null, signingBytes(value), pair.privateKey).toString("base64") }; };
const withKey = (changes: Partial<typeof key>): ReceiptPolicy => ({ ...policy, keys: [{ ...key, ...changes }] });
const check = (value: unknown, rules = policy, at = now, seen = new Map<string, string>()) => checkReceipt(value, rules, { inputSha256: input, outputSha256: output }, at, seen);

// One synthetic receipt for every refusal code. The Record type makes a code added to or removed from the module a type error here.
const REFUSALS: Record<ReceiptCode, () => ReceiptResult> = {
  receipt_malformed: () => check(signed({ ledgerRow: "not allowed" })),
  receipt_unsigned: () => check({ payload }),
  receipt_key_unknown: () => check(signed({ keyId: "K-2" })),
  receipt_key_not_approved: () => check(signed(), withKey({ approvedBy: " " })),
  receipt_key_expired: () => check(signed(), withKey({ validTo: "2026-12-24T10:59:59Z" })),
  receipt_key_revoked: () => check(signed(), withKey({ revokedAt: "2026-12-24T11:30:00Z" })),
  receipt_operator_mismatch: () => check(signed(), withKey({ operator: "Another operator" })),
  receipt_signature_invalid: () => check({ ...signed(), payload: { ...payload, outputSha256: "e".repeat(64) } }),
  receipt_not_yet_valid: () => check(signed(), policy, new Date("2026-12-24T10:59:59Z")),
  receipt_expired: () => check(signed({ expiresAt: "2026-12-24T11:59:59Z" })),
  receipt_stale: () => check(signed(), policy, new Date("2026-12-24T13:00:01Z")),
  receipt_scope_mismatch: () => check(signed({ scope: { ...scope, purpose: "another purpose" } })),
  receipt_image_not_approved: () => check(signed({ software: { ...payload.software, imageSha256: "f".repeat(64) } })),
  receipt_input_changed: () => check(signed({ inputSha256: "e".repeat(64) })),
  receipt_output_changed: () => check(signed({ outputSha256: "e".repeat(64) })),
  receipt_reused_with_other_content: () => check(signed(), policy, now, new Map([["R-1", "0".repeat(64)]])),
};

const plain = (markdown: string) => markdown.replaceAll("**", "").trim();
const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(plain);
/** The rows of the markdown table that follows `heading`, without its header and rule lines. */
function tableAfter(heading: string) {
  const lines = document.split("\n"), start = lines.indexOf(heading);
  if (start < 0) throw new Error(`heading not found: ${heading}`);
  const first = lines.findIndex((line, index) => index > start && line.startsWith("|"));
  const rows: string[][] = [];
  for (let index = first; index >= 0 && lines[index]?.startsWith("|"); index += 1) rows.push(cells(lines[index]!));
  return { header: rows[0]!, rows: rows.slice(2) };
}

function buildView() {
  const status = document.split("\n").find((line) => line.startsWith("Status: "));
  if (!status) throw new Error("the decision record has no status line");
  const table = tableAfter("## Three levels");
  expect(table.header).toEqual(["Level", "What it rests on", "What it does not show"]);
  const fromDocument = new Map(table.rows.map(([name, , doesNotShow]) => [name!.toLowerCase().replace(/[ -]/g, "_"), { name: name!, doesNotShow: doesNotShow! }]));
  expect([...fromDocument.keys()]).toEqual(Object.keys(ASSURANCE));
  const routeSentence = "No such pair of runs exists, so no route is supported.";
  expect(plain(document)).toContain(routeSentence);

  const accepted = check(signed());
  if (!accepted.accepted) throw new Error(`the synthetic receipt was refused: ${accepted.code}`);
  const route = compareRoutes({ registeredAt: "2026-12-01T00:00:00Z", workload: "synthetic-workload", version: "1.0.0", inputSha256: input, money: ["total"], tolerances: {} }, []);
  if (route.outcome !== "no_evidence") throw new Error("a comparison with no runs must give no evidence");

  return {
    schema: "gefi.assurance-levels-view.v1",
    synthetic: true,
    source: { module: MODULE, document: DOCUMENT, documentStatus: plain(status.slice("Status: ".length)) },
    levels: (Object.keys(ASSURANCE) as Assurance[]).map((id) => ({ id, name: fromDocument.get(id)!.name, restsOn: ASSURANCE[id], doesNotShow: fromDocument.get(id)!.doesNotShow })),
    standingGap: STANDING_GAP,
    acceptedReceipt: { assurance: accepted.assurance, declaredGapsKept: accepted.gaps.includes("No log was kept"), standingGapAdded: accepted.gaps.at(-1) === STANDING_GAP },
    // An unordered set, sorted by name. This test reaches each code once; it does not show which refusal comes first when a receipt has two defects.
    refusalCodes: Object.keys(REFUSALS).sort(),
    route: { outcome: route.outcome, supported: route.supported, reason: route.reason, documentSentence: routeSentence },
  };
}

describe("assurance levels record for /evidence (#1577)", () => {
  it("reaches every refusal code with a synthetic receipt", () => {
    for (const [code, refuse] of Object.entries(REFUSALS)) expect(refuse()).toEqual({ accepted: false, code });
    expect(Object.keys(REFUSALS)).toHaveLength(16);
  });

  it("accepts a receipt only as imported evidence and supports no route without runs", () => {
    const view = buildView();
    expect(view.acceptedReceipt).toEqual({ assurance: "imported_evidence", declaredGapsKept: true, standingGapAdded: true });
    expect(view.route).toMatchObject({ outcome: "no_evidence", supported: false });
    expect(view.source.documentStatus).toMatch(/^draft; nothing here is enabled/);
  });

  it("equals the committed record that the web app reads", () => {
    const text = `${JSON.stringify(buildView(), null, 2)}\n`;
    if (process.env.GEFI_WRITE_ASSURANCE_VIEW === "1") writeFileSync(committed, text);
    expect(readFileSync(committed, "utf8")).toBe(text);
  });
});
