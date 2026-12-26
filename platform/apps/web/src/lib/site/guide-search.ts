/** The search behind the model guides (#1533). Safe in a browser page: the passages are handed to it. */
export type GuideHit = { also?: string; title: string; where: string; href: string; text: string };
type Passage = GuideHit & { words: Set<string>; strong: Set<string> };

/** Everyday words for the terms the guides use. Each group finds the others. */
const SAME = [
  ["cash", "money", "bank"], ["negative", "short", "shortfall", "zero", "out", "below", "crossing"], ["valuation", "price", "worth", "money"],
  ["ownership", "stake", "share", "equity"], ["dilution", "rounds", "round"], ["return", "moic", "irr", "target"], ["error", "refused", "refusal", "fails", "failed", "rejected"],
  ["hire", "hires", "hiring", "salary", "payroll"], ["stale", "old", "freshness", "age"], ["reproduce", "replay", "check", "verify", "rerun"],
  ["export", "download", "archive"], ["months", "monthly", "month"], ["compare", "comparison", "scenario"], ["customers", "churn"], ["unit", "units", "cents"],
];
const STOP = new Set("a an and are as at be by can do does for from how i if in is it me my of on or run runs the this to was what when where which who why will with".split(" "));
const words = (text: string) => text.toLowerCase().replaceAll(/[^a-z0-9]+/g, " ").split(" ").filter((word) => word && !STOP.has(word));
const passage = (hit: GuideHit): Passage => ({ ...hit, words: new Set(words(`${hit.title} ${hit.where} ${hit.text}`)), strong: new Set(words(`${hit.title} ${hit.also ?? ""}`)) });

/** Whole-word search over current guides only, with everyday synonyms. A title match counts most. Nothing is stored or sent. */
export function searchGuides(query: string, passages: readonly GuideHit[], limit = 6): GuideHit[] {
  const asked = words(query);
  if (asked.length === 0) return [];
  const scored = passages.map(passage).map((hit, order) => {
    let score = 0;
    for (const word of asked) {
      const near = SAME.filter((group) => group.includes(word)).flat();
      score += hit.strong.has(word) ? 6 : hit.words.has(word) ? 3 : near.some((other) => hit.strong.has(other)) ? 2 : near.some((other) => hit.words.has(other)) ? 1 : 0;
    }
    return { hit, order, score };
  }).filter((row) => row.score >= Math.min(3, asked.length * 2));
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).slice(0, limit)
    .map(({ hit: { title, where, href, text } }) => ({ title, where, href, text }));
}
