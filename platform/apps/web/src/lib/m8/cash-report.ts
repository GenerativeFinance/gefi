import { digest } from "@gefi/schemas/domain/common";
import { verifyManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import { CASH_FILE_LIMIT, type checkCashReceipt } from "./cash-receipt";
import { formatMinor } from "./report-format";

export type MatchedCashReceipt = Extract<
  Awaited<ReturnType<typeof checkCashReceipt>>,
  { kind: "match" }
>;

export const cashReportSettings = z.object({
  purpose: z.enum(["Cash planning", "Threshold review"]),
  audience: z.enum(["Finance team", "Board review"]),
  classification: z.enum(["unconfirmed", "synthetic"]),
});

const manifestSource = z.object({ manifest: z.unknown() });
const artifactSource = z.object({
  input: z.record(z.string(), z.json()),
  result: z.record(z.string(), z.json()),
});

export async function prepareCashReport(
  record: File,
  receipt: MatchedCashReceipt,
  settings: z.infer<typeof cashReportSettings>,
) {
  const { run, artifact } = receipt;
  const { manifest: rawManifest } = manifestSource.parse(
    JSON.parse(await record.text()),
  );
  const manifest = await verifyManifest(rawManifest);
  const source = artifactSource.parse(
    JSON.parse(new TextDecoder().decode(receipt.bytes)),
  );
  const inputDigest = await digest("cash-input-v1", source.input);
  if (
    !run.receipt ||
    manifest.manifestId !== artifact.manifestId ||
    inputDigest !== manifest.body.parameters.inputDigest ||
    inputDigest !==
      (await digest("cash-input-v1", manifest.body.parameters.input))
  ) {
    throw new Error(
      "Report assumptions do not match the supplied manifest and artifact.",
    );
  }

  return {
    reportKind: "local cash report",
    state: "private local draft",
    review: "unreviewed",
    sharingAuthorization: "unavailable",
    ...settings,
    source: {
      scope: artifact.scope,
      modelDefinitionId: manifest.body.modelDefinitionId,
      modelVersionId: manifest.body.modelVersionId,
      scenarioId: run.input.scenarioId,
      runId: artifact.runId,
      attemptId: artifact.attemptId,
      receiptId: run.receipt.id,
      artifact: run.receipt.artifact,
      manifestId: manifest.manifestId,
      sourceRevision: artifact.sourceRevision,
      engineDigest: artifact.engineDigest,
      environmentDigest: artifact.environmentDigest,
      inputDigest,
    },
    methodology: {
      calculation: artifact.result.numericsVersion,
      periodBasis: "UTC, end date exclusive",
      amountBasis: "signed integer strings in the stated currency minor unit",
      basis: "exact values from the supplied cash artifact",
    },
    assumptions: source.input,
    result: { ...artifact.result, ...source.result },
  } as const;
}

export type CashReport = Awaited<ReturnType<typeof prepareCashReport>>;

/** The exact text of the downloaded report file. */
export const cashReportText = (report: CashReport) => JSON.stringify(report, null, 2) + "\n";

export type ReportDifference = { field: string; saved: string; rebuilt: string };
type Settings = z.infer<typeof cashReportSettings>;
export type SavedReportCheck =
  | { kind: "error"; message: string }
  | { kind: "another-run"; sha256: string; savedRunId: string }
  | { kind: "match" | "resaved"; sha256: string; settings: Settings }
  | { kind: "mismatch"; sha256: string; settings: Settings; total: number; differences: ReportDifference[] };

const SHOWN_DIFFERENCES = 50;
const ABSENT = Symbol("absent");
const isGroup = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const short = (text: string) => (text.length > 120 ? `${text.slice(0, 120)}…` : text);

/**
 * Checks a saved private cash report against the two source files it should come from (#1552).
 * The report is rebuilt from those files and compared byte for byte. The field comparison only
 * explains a difference. Purpose, audience and classification exist nowhere but in the saved
 * file, so a change to one of them cannot be detected here.
 */
export async function checkSavedCashReport(
  saved: File,
  record: File,
  receipt: MatchedCashReceipt,
): Promise<SavedReportCheck> {
  const refuse = (message: string): SavedReportCheck => ({ kind: "error", message });
  if (saved.size > CASH_FILE_LIMIT) return refuse("The saved report must be at most 4 MiB.");
  const bytes = new Uint8Array(await saved.arrayBuffer());
  const sha256 = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (value) => value.toString(16).padStart(2, "0"),
  ).join("");
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return refuse("The saved report must be readable UTF-8 JSON.");
  }
  if (!isGroup(value) || value.reportKind !== "local cash report")
    return refuse("This is not a private cash report made on this page. Reports from the demo run are checked on the reports page.");
  const settings = cashReportSettings.safeParse(value);
  if (!settings.success)
    return refuse("The saved report's purpose, audience or source classification is not one this page can write.");

  const report = await prepareCashReport(record, receipt, settings.data);
  const source = isGroup(value.source) ? value.source : {};
  const artifact = isGroup(source.artifact) ? source.artifact : {};
  if (
    (typeof source.runId === "string" && source.runId !== report.source.runId) ||
    (typeof artifact.sha256 === "string" && artifact.sha256 !== report.source.artifact.sha256)
  )
    return {
      kind: "another-run",
      sha256,
      savedRunId: typeof source.runId === "string" ? short(source.runId) : "not stated",
    };

  const text = cashReportText(report);
  const expected = new TextEncoder().encode(text);
  if (bytes.length === expected.length && bytes.every((byte, index) => byte === expected[index]))
    return { kind: "match", sha256, settings: settings.data };

  const { currency, minorDigits } = report.result;
  const show = (item: unknown, key: string) => {
    if (item === ABSENT) return "Not present";
    if (Array.isArray(item)) return `A list of ${item.length} ${item.length === 1 ? "item" : "items"}`;
    if (isGroup(item)) return `A group of ${Object.keys(item).length} ${Object.keys(item).length === 1 ? "field" : "fields"}`;
    // A canonical 64-bit amount is shown as money beside its exact text; anything else is shown as it is.
    if (key.endsWith("Minor") && typeof item === "string" && /^(0|-?[1-9]\d{0,18})$/.test(item))
      return `${formatMinor(item, minorDigits, currency)} (${item})`;
    return short(JSON.stringify(item));
  };
  const differences: ReportDifference[] = [];
  let total = 0;
  const compare = (a: unknown, b: unknown, path: string, key: string) => {
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.max(a.length, b.length); i++)
        compare(i < a.length ? a[i] : ABSENT, i < b.length ? b[i] : ABSENT, `${path}[${i}]`, key);
    } else if (isGroup(a) && isGroup(b)) {
      for (const name of new Set([...Object.keys(b), ...Object.keys(a)]))
        compare(
          Object.hasOwn(a, name) ? a[name] : ABSENT,
          Object.hasOwn(b, name) ? b[name] : ABSENT,
          path ? `${path}.${name}` : name,
          name,
        );
    } else if (a !== b) {
      total++;
      if (differences.length < SHOWN_DIFFERENCES)
        differences.push({ field: short(path), saved: show(a, key), rebuilt: show(b, key) });
    }
  };
  compare(value, JSON.parse(text), "", "");
  return total
    ? { kind: "mismatch", sha256, settings: settings.data, total, differences }
    : { kind: "resaved", sha256, settings: settings.data };
}
