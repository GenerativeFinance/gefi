/**
 * What the components of a model page share: the parts of the page with their anchors, the short forms of recorded texts,
 * and the icons of the outcomes.
 *
 * A browser component may import this file, `model-chart.ts` and the pieces in `components/site/model-page/pieces.tsx`.
 * The other `model-*.ts` files load the records of all models or the evidence register, so a browser component gets
 * finished text from them as a prop.
 */
import type { ChipTone } from "./model-evidence.ts";

/* ---------- the parts of the page ---------- */

/**
 * The parts below the first screen, in their standard order. A reader's choice of a role may move the parts that are not
 * `fixed`; the fixed ones always stand last. `own` is left out where a page has nothing of its own to show.
 */
export const MODEL_PARTS = [
  { id: "glance", title: "At a glance", fixed: false },
  { id: "now", title: "What you can do now", fixed: false },
  { id: "method", title: "How it works", fixed: false },
  { id: "inputs", title: "What goes in", fixed: false },
  { id: "outputs", title: "What it outputs", fixed: false },
  { id: "charts", title: "Charts", fixed: false },
  { id: "measured", title: "What was measured", fixed: false },
  { id: "tests", title: "Tests and studies on record", fixed: false },
  { id: "limits", title: "Limits", fixed: false },
  { id: "use", title: "How to use it", fixed: false },
  { id: "questions", title: "Questions about this model", fixed: false },
  { id: "statistics", title: "Statistics", fixed: false },
  { id: "people", title: "Contributors and ratings", fixed: false },
  { id: "deployment", title: "Where it runs", fixed: false },
  { id: "own", title: "More about this model", fixed: true },
  { id: "technical", title: "Technical record", fixed: true },
] as const;
export type ModelPartId = (typeof MODEL_PARTS)[number]["id"];

/** The id of the heading of a part. The prefix keeps it apart from the ids that the pages already use. */
export const partAnchor = (id: ModelPartId): string => `part-${id}`;
export const partTitle = (id: ModelPartId): string => MODEL_PARTS.find((part) => part.id === id)!.title;
/** The id of the heading of a chart view. An address that ends with it opens the view. */
export const viewAnchor = (id: string): string => `view-${id}`;
/** The heading of the worked example, inside "What it outputs". */
export const EXAMPLE_ANCHOR = "part-example";
/** The table on the public page of the one model with a sample evaluation. */
export const SAMPLE_ANCHOR = "sample-record";

/* ---------- recorded words and numbers in the text of a page ---------- */

/** A recorded text or a name as a sentence of its own: with a full stop, unless a sign stands at its end. */
export const asSentence = (text: string): string => /[.?!]$/.test(text) ? text : `${text}.`;

/** The most characters of a recorded number that a page shows at once. */
export const VALUE_LENGTH = 12;
/**
 * The short form of a long recorded decimal: its first characters and "…". It is cut and never rounded, and the page
 * shows every recorded digit one step away in the same place. Null when the text is shown as it stands: when it fits,
 * when it is no plain decimal (a word, a fraction, a power of ten), or when its beginning could be read as another value,
 * because the cut would fall before the decimal point or leave only zeros.
 */
export function shortValue(text: string): string | null {
  if (text.length <= VALUE_LENGTH || !/^-?\d+\.\d+$/.test(text)) return null;
  const start = text.slice(0, VALUE_LENGTH - 1);
  return /\.\d/.test(start) && /[1-9]/.test(start) ? `${start}…` : null;
}

const REFERENCES: readonly (readonly [RegExp, string])[] = [
  [/[\w./-]+\.(?:py|json|mjs|tsx?|md|ya?ml|csv|sql)\b/g, "[file]"],
  [/\bcommit [0-9a-f]{7,40}\b/g, "commit [id]"],
  [/(?<!\w)#\d+/g, "[issue]"],
];
/**
 * A recorded text for the parts that everybody reads: "[file]", "[issue]" and "commit [id]" stand in place of the name of
 * a file, the number of an issue and the id of a commit. The brackets mark the change, as in any quotation, and every
 * other word stays as it was recorded. The technical record links the files with the full words.
 */
export const withoutReferences = (text: string): string => REFERENCES.reduce((shown, [name, word]) => shown.replace(name, word), text);

/* ---------- the icons of the outcomes ---------- */

/** The icon of each tone on a grid of 16 px. A test compares them with the chips of the evidence register. */
export const TONE_ICONS: Readonly<Record<ChipTone, string>> = Object.freeze({
  passed: "M3 8.5l3 3 7-7",
  failed: "M4 4l8 8M12 4l-8 8",
  inconclusive: "M6 6a2 2 0 1 1 3 1.7c-.6.4-1 .8-1 1.6v.4M8 11.8v.1",
  blocked: "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM3.6 12.4l8.8-8.8",
  not_run: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z",
  absent: "M4 8h8",
  unavailable: "M2.5 2.5l11 11M5 3.6A5.5 5.5 0 0 1 13.5 8M12.4 11.4A5.5 5.5 0 0 1 3.6 5",
});
