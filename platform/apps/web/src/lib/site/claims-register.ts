/**
 * Public claims register (#1290).
 *
 * Every served-page string that matches platform/ci/claim-phrases.json is a row in
 * claims-register.json, with its evidence (a repository path or URL, or "none"), owner role and a
 * #1289 display status. A served page is a file in the #1288 sweep scope: src/app/(public)/**,
 * src/components/site/** and src/lib/site/*.{ts,json}. The register started from the #1288 sweep
 * (platform/docs/claims/2026-12-14-public-claims-sweep.md).
 *
 * claims-register.test.mjs fails when a served page gains an unregistered match, when a registered
 * text disappears or shrinks (remove its row), or when the number of evidence "none" rows rises above
 * NO_EVIDENCE_PINNED. claims-evidence.test.mjs recomputes every linked figure from its source. Rows with an evidence link may be added. Slugs whose lead is being rewritten by
 * an open PR are excluded by name in `exclusions`, each with its PR.
 */
import register from "./claims-register.json" with { type: "json" };

export type ClaimRow = Readonly<{
  file: string;
  phrase: string;
  category: string;
  /** The match with up to 30 characters either side, whitespace collapsed. */
  text: string;
  count: number;
  /** A repository path (relative to platform/) or https URL that backs the claim, or "none". */
  evidence: string;
  owner: string;
  /** A #1289 display label (STATUS_MAPPINGS label or MODEL_DISPLAY_LABELS). */
  status: string;
  /** Issue that owns the wording decision. */
  issue: number;
}>;

export type ClaimExclusion = Readonly<{ file: string; lineIncludes: string; pr: number; reason: string }>;

export const CLAIMS: readonly ClaimRow[] = register.claims;
export const CLAIM_EXCLUSIONS: readonly ClaimExclusion[] = register.exclusions;

/** Rows with evidence "none" after registering matches that landed on main before this branch merged it. The test fails if this number rises. Lower it as rows gain evidence or disappear. */
export const NO_EVIDENCE_PINNED = 131;

export const noEvidenceCount = (rows: readonly ClaimRow[] = CLAIMS) => rows.filter((r) => r.evidence === "none").length;
