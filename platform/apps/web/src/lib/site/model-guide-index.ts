/**
 * Which model versions have a guide (#1533). Safe to import in a browser page: it holds identities, not guide text.
 * A guide belongs to one declaration digest. A version whose declaration changed, or that is not listed, has no guide.
 */
export type GuideEntry = { versionId: string; catalogueId: string; name: string; declarationSha256: string; revision: number; revisedOn: string };

export const MODEL_GUIDES: readonly GuideEntry[] = [
  { versionId: "vc-valuation-1_0_0", catalogueId: "GF-M32", name: "VC method valuation", revision: 1, revisedOn: "2026-12-24",
    declarationSha256: "37d872e340c3799283ce5616777d0f8f0b18487a762ed0d12df73de563ea5268" },
  { versionId: "runway-1_0_0", catalogueId: "GF-M38", name: "Startup runway", revision: 1, revisedOn: "2026-12-24",
    declarationSha256: "2c7c31dcc095de4531006b1fd42b17d88a3cedb2fadbcc458ee85df7b3d99915" },
  { versionId: "startup-1_0_0", catalogueId: "GF-M31", name: "Startup financial model", revision: 1, revisedOn: "2026-12-24",
    declarationSha256: "639029ea95adcfdc901e502ac88d9d4c7833c2fe0b9b2a60abd6c49dfe728b1c" },
];

export const GUIDE_SECTIONS = ["purpose", "inputs", "steps", "outputs", "refusals", "limits", "example", "reproduce"] as const;
export type GuideSection = (typeof GUIDE_SECTIONS)[number];
export const GUIDES_PATH = "/resources/model-guides";

export const guideEntry = (versionId: string) => MODEL_GUIDES.find((guide) => guide.versionId === versionId) ?? null;

/** Public addresses use hyphens only: `runway-1_0_0` is at `runway-1-0-0`. */
export const guideSlug = (versionId: string) => versionId.replaceAll("_", "-");
export function versionOfSlug(slug: string): string | null {
  const parts = /^([a-z][a-z0-9]*(?:-[a-z0-9]+){0,8})-(\d+)-(\d+)-(\d+)$/.exec(slug);
  return parts && slug.length < 80 ? `${parts[1]}-${parts.slice(2).join("_")}` : null;
}

/** The address of the guide for exactly this version. An unlisted version keeps its own address, which says there is none. */
export function guideHref(versionId: string, section?: GuideSection) {
  return `${GUIDES_PATH}/${encodeURIComponent(guideSlug(versionId))}${section ? `#${section}` : ""}`;
}

/** `current` may be read; `withheld` was written for another declaration; `none` was never written. */
export function guideState(versionId: string, currentDeclarationSha256: string | null): "current" | "withheld" | "none" {
  const entry = guideEntry(versionId);
  return !entry ? "none" : entry.declarationSha256 === currentDeclarationSha256 ? "current" : "withheld";
}
