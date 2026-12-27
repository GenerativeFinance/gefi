/**
 * A value in the address that the page does not have. The page then falls back to its usual content, so without a word
 * the reader could take that content for the record, version or period that the link named.
 */
type Param = string | string[] | undefined;
export type AddressValue = {
  /** What the value names, as in "No bounty …". */
  what: string;
  asked: Param;
  known: readonly string[] | ((value: string) => boolean);
  /** What the page shows in its place, as in "This page shows … instead." */
  shown: string;
};

const LONGEST = 60;
/** No control or direction marks: the value comes from the address, so it must not change the sentence around it. */
const printed = (value: string) => {
  const text = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text;
};

/** One sentence pair for each value that is not known. A value that is absent or blank asks for nothing. */
export function addressProblems(values: readonly AddressValue[]): string[] {
  return values.flatMap(({ what, asked, known, shown }) => {
    const all = (Array.isArray(asked) ? asked : [asked]).filter((value): value is string => typeof value === "string" && value.trim() !== "");
    if (!all.length) return [];
    if (new Set(all).size > 1) return [`The address names more than one ${what}. This page shows ${shown} instead.`];
    const has = typeof known === "function" ? known(all[0]) : known.includes(all[0]);
    return has ? [] : [`This page has no ${what} “${printed(all[0])}”, which the address asks for. It shows ${shown} instead.`];
  });
}
